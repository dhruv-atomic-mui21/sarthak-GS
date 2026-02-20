import type { SPATObservation, Geo } from '../types/greensync';
import type { P2PAnchor } from './geolocationService';

interface PeerConnection {
  id: string;
  connection: RTCPeerConnection;
  dataChannel: RTCDataChannel | null;
  lastLocation?: Geo;
  lastSeen?: number;
  isStationary?: boolean;
}

/**
 * Message types for P2P communication.
 */
type P2PMessageType = 'observation' | 'anchor' | 'heartbeat';

interface P2PMessage {
  type: P2PMessageType;
  payload: unknown;
  from: string;
  timestamp: number;
}

interface HeartbeatPayload {
  location: Geo;
  speed: number;
  isStationary: boolean;
}

export class P2PService {
  private peers: Map<string, PeerConnection> = new Map();
  private localId: string;
  private messageHandlers: Set<(observation: SPATObservation, peerId: string) => void> = new Set();
  private connectionHandlers: Set<(peerId: string, connected: boolean) => void> = new Set();
  private anchorHandlers: Set<(anchor: P2PAnchor) => void> = new Set();
  private heartbeatInterval: number | null = null;
  private localLocation: Geo | null = null;
  private localSpeed: number = 0;

  constructor() {
    this.localId = `peer_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  async createPeerConnection(peerId: string): Promise<RTCPeerConnection> {
    const config: RTCConfiguration = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    };

    const pc = new RTCPeerConnection(config);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        console.log('ICE candidate:', event.candidate);
      }
    };

    pc.onconnectionstatechange = () => {
      console.log(`Connection state with ${peerId}:`, pc.connectionState);

      if (pc.connectionState === 'connected') {
        this.connectionHandlers.forEach((handler) => handler(peerId, true));
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        this.connectionHandlers.forEach((handler) => handler(peerId, false));
        this.removePeer(peerId);
      }
    };

    return pc;
  }

  async connectToPeer(peerId: string): Promise<void> {
    if (this.peers.has(peerId)) {
      console.log(`Already connected to peer ${peerId}`);
      return;
    }

    const pc = await this.createPeerConnection(peerId);
    const dataChannel = pc.createDataChannel('observations', {
      ordered: true,
    });

    this.setupDataChannel(dataChannel, peerId);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    this.peers.set(peerId, {
      id: peerId,
      connection: pc,
      dataChannel,
    });

    console.log(`Connected to peer ${peerId}`);
  }

  async handleOffer(peerId: string, offer: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
    const pc = await this.createPeerConnection(peerId);

    pc.ondatachannel = (event) => {
      this.setupDataChannel(event.channel, peerId);
    };

    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    this.peers.set(peerId, {
      id: peerId,
      connection: pc,
      dataChannel: null,
    });

    return answer;
  }

  async handleAnswer(peerId: string, answer: RTCSessionDescriptionInit): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) {
      throw new Error(`No peer connection found for ${peerId}`);
    }

    await peer.connection.setRemoteDescription(new RTCSessionDescription(answer));
  }

  async handleIceCandidate(peerId: string, candidate: RTCIceCandidateInit): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) {
      console.warn(`No peer connection found for ${peerId}`);
      return;
    }

    await peer.connection.addIceCandidate(new RTCIceCandidate(candidate));
  }

  private setupDataChannel(channel: RTCDataChannel, peerId: string): void {
    channel.onopen = () => {
      console.log(`Data channel opened with ${peerId}`);
    };

    channel.onclose = () => {
      console.log(`Data channel closed with ${peerId}`);
    };

    channel.onmessage = (event) => {
      try {
        const message: P2PMessage = JSON.parse(event.data);
        const latency = Date.now() - message.timestamp;

        if (message.type === 'observation') {
          this.messageHandlers.forEach((handler) => 
            handler(message.payload as SPATObservation, peerId)
          );
        } else if (message.type === 'heartbeat') {
          this.handleHeartbeat(peerId, message.payload as HeartbeatPayload, latency);
        } else if (message.type === 'anchor') {
          // Direct anchor update from peer
          const anchor = message.payload as P2PAnchor;
          anchor.signalLatencyMs = latency;
          this.anchorHandlers.forEach((handler) => handler(anchor));
        }
      } catch (error) {
        console.error('Failed to parse P2P message:', error);
      }
    };

    const peer = this.peers.get(peerId);
    if (peer) {
      peer.dataChannel = channel;
    }
  }

  /**
   * Handle heartbeat from peer - update their position for trilateration.
   */
  private handleHeartbeat(peerId: string, payload: HeartbeatPayload, latencyMs: number): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;

    peer.lastLocation = payload.location;
    peer.lastSeen = Date.now();
    peer.isStationary = payload.isStationary;

    // Create anchor from this peer's position
    const anchor: P2PAnchor = {
      nodeId: peerId,
      location: payload.location,
      confidence: payload.isStationary ? 0.9 : 0.6, // Stationary peers are better anchors
      signalLatencyMs: latencyMs,
      lastSeen: Date.now(),
      isStationary: payload.isStationary,
    };

    this.anchorHandlers.forEach((handler) => handler(anchor));
  }

  /**
   * Start broadcasting heartbeats for trilateration anchoring.
   */
  startHeartbeat(intervalMs: number = 5000): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }

    this.heartbeatInterval = window.setInterval(() => {
      if (this.localLocation) {
        this.broadcastHeartbeat();
      }
    }, intervalMs);
  }

  /**
   * Stop heartbeat broadcasting.
   */
  stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /**
   * Update local position for heartbeat broadcasts.
   */
  updateLocalPosition(location: Geo, speed: number): void {
    this.localLocation = location;
    this.localSpeed = speed;
  }

  /**
   * Broadcast heartbeat with current position.
   */
  private broadcastHeartbeat(): void {
    if (!this.localLocation) return;

    const payload: HeartbeatPayload = {
      location: this.localLocation,
      speed: this.localSpeed,
      isStationary: this.localSpeed < 1, // < 1 m/s = stationary
    };

    this.broadcast('heartbeat', payload);
  }

  /**
   * Generic broadcast to all peers.
   */
  private broadcast(type: P2PMessageType, payload: unknown): void {
    const message: P2PMessage = {
      type,
      payload,
      from: this.localId,
      timestamp: Date.now(),
    };

    const messageStr = JSON.stringify(message);

    this.peers.forEach((peer) => {
      if (peer.dataChannel?.readyState === 'open') {
        peer.dataChannel.send(messageStr);
      }
    });
  }

  broadcastObservation(observation: SPATObservation): void {
    this.broadcast('observation', observation);
  }

  onObservation(handler: (observation: SPATObservation, peerId: string) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  /**
   * Subscribe to anchor updates from peers.
   */
  onAnchorUpdate(handler: (anchor: P2PAnchor) => void): () => void {
    this.anchorHandlers.add(handler);
    return () => this.anchorHandlers.delete(handler);
  }

  onConnectionChange(handler: (peerId: string, connected: boolean) => void): () => void {
    this.connectionHandlers.add(handler);
    return () => this.connectionHandlers.delete(handler);
  }

  removePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.dataChannel?.close();
      peer.connection.close();
      this.peers.delete(peerId);
    }
  }

  disconnectAll(): void {
    this.stopHeartbeat();
    this.peers.forEach((peer) => {
      peer.dataChannel?.close();
      peer.connection.close();
    });
    this.peers.clear();
  }

  getConnectedPeers(): string[] {
    return Array.from(this.peers.keys());
  }

  /**
   * Get peer locations for visualization.
   */
  getPeerLocations(): Array<{ id: string; location: Geo; isStationary: boolean }> {
    const result: Array<{ id: string; location: Geo; isStationary: boolean }> = [];
    
    this.peers.forEach((peer, id) => {
      if (peer.lastLocation && peer.lastSeen && Date.now() - peer.lastSeen < 30000) {
        result.push({
          id,
          location: peer.lastLocation,
          isStationary: peer.isStationary || false,
        });
      }
    });
    
    return result;
  }

  getPeerCount(): number {
    return this.peers.size;
  }

  getLocalId(): string {
    return this.localId;
  }
}

export const p2pService = new P2PService();
