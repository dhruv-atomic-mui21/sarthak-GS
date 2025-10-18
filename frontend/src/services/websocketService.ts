import type { SPATObservation, PredictionRequest, PredictionResponse } from '../types/greensync';

export class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private messageQueue: any[] = [];
  private isConnecting = false;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  constructor(private brokerUrl: string) {}

  connect(): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.isConnecting) {
      return new Promise((resolve) => {
        const checkConnection = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            clearInterval(checkConnection);
            resolve();
          }
        }, 100);
      });
    }

    this.isConnecting = true;

    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.brokerUrl);

        this.ws.onopen = () => {
          console.log('WebSocket connected to regional broker');
          this.reconnectAttempts = 0;
          this.isConnecting = false;
          this.flushMessageQueue();
          this.emit('status', { status: 'connected' });
          resolve();
        };

        this.ws.onmessage = (event) => {
          this.handleMessage(event.data);
        };

        this.ws.onerror = (error) => {
          console.error('WebSocket error:', error);
          this.emit('status', { status: 'error', error });
        };

        this.ws.onclose = () => {
          console.log('WebSocket disconnected');
          this.isConnecting = false;
          this.emit('status', { status: 'disconnected' });
          this.handleReconnect();
        };
      } catch (error) {
        this.isConnecting = false;
        reject(error);
      }
    });
  }

  private handleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnection attempts reached');
      return;
    }

    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts);
    this.reconnectAttempts++;

    console.log(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);

    setTimeout(() => {
      this.connect().catch(console.error);
    }, delay);
  }

  sendObservation(observation: SPATObservation): void {
    this.send({
      type: 'observation',
      payload: observation,
    });
  }

  requestPrediction(request: PredictionRequest): Promise<PredictionResponse> {
    return new Promise((resolve, reject) => {
      const requestId = `pred_${Date.now()}_${Math.random()}`;

      const timeout = setTimeout(() => {
        this.off('prediction', handler);
        reject(new Error('Prediction request timeout'));
      }, 5000);

      const handler = (data: any) => {
        if (data.requestId === requestId) {
          clearTimeout(timeout);
          this.off('prediction', handler);
          resolve(data.payload);
        }
      };

      this.on('prediction', handler);

      this.send({
        type: 'prediction_request',
        requestId,
        payload: request,
      });
    });
  }

  private send(message: any): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else {
      this.messageQueue.push(message);
      if (!this.isConnecting) {
        this.connect().catch(console.error);
      }
    }
  }

  private flushMessageQueue(): void {
    while (this.messageQueue.length > 0) {
      const message = this.messageQueue.shift();
      this.send(message);
    }
  }

  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data);

      switch (message.type) {
        case 'prediction':
          this.emit('prediction', message);
          break;
        case 'aggregate_state':
          this.emit('aggregate_state', message.payload);
          break;
        case 'ack':
          this.emit('ack', message.payload);
          break;
        default:
          console.warn('Unknown message type:', message.type);
      }
    } catch (error) {
      console.error('Failed to parse WebSocket message:', error);
    }
  }

  on(event: string, handler: (data: any) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  off(event: string, handler: (data: any) => void): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit(event: string, data: any): void {
    this.listeners.get(event)?.forEach((handler) => handler(data));
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.messageQueue = [];
    this.listeners.clear();
  }

  getStatus(): 'connected' | 'disconnected' | 'connecting' {
    if (this.isConnecting) return 'connecting';
    if (this.ws?.readyState === WebSocket.OPEN) return 'connected';
    return 'disconnected';
  }
}

export const createWebSocketService = (brokerUrl?: string): WebSocketService => {
  const url = brokerUrl || import.meta.env.VITE_BROKER_WS_URL || 'ws://localhost:8080';
  return new WebSocketService(url);
};
