import type { SPATObservation } from '../types/greensync';

interface PeerConnection {
  id: string;
  connection: RTCPeerConnection;
  dataChannel: RTCDataChannel | null;
}

export class P2PService {
  private peers: Map<string, PeerConnection> = new Map();
  private localId: string;
  private messageHandlers: Set<(observation: SPATObservation, peerId: string) => void> = new Set();
  private connectionHandlers: Set<(peerId: string, connected: boolean) => void> = new Set();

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
        const message = JSON.parse(event.data);

        if (message.type === 'observation') {
          this.messageHandlers.forEach((handler) => handler(message.payload, peerId));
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

  broadcastObservation(observation: SPATObservation): void {
    const message = JSON.stringify({
      type: 'observation',
      payload: observation,
      from: this.localId,
    });

    this.peers.forEach((peer) => {
      if (peer.dataChannel?.readyState === 'open') {
        peer.dataChannel.send(message);
      }
    });
  }

  onObservation(handler: (observation: SPATObservation, peerId: string) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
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
    this.peers.forEach((peer) => {
      peer.dataChannel?.close();
      peer.connection.close();
    });
    this.peers.clear();
  }

  getConnectedPeers(): string[] {
    return Array.from(this.peers.keys());
  }

  getPeerCount(): number {
    return this.peers.size;
  }

  getLocalId(): string {
    return this.localId;
  }
}

export const p2pService = new P2PService();
