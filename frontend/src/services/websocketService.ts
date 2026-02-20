import type { SPATObservation, PredictionRequest, PredictionResponse } from '../types/greensync';

export class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private messageQueue: any[] = [];
  private isConnecting = false;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  constructor(private brokerUrl: string) {
    // WS disabled for HTTP backend integration
  }

  connect(): Promise<void> {
    // No-op for HTTP backend integration
    console.log('WebSocket disabled; using HTTP backend');
    console.log('Status: http');
    return Promise.resolve();
  }

  sendObservation(observation: SPATObservation): void {
    // No-op for HTTP backend integration; handle in context via HTTP POST
    console.log('WebSocket sendObservation disabled; use HTTP /ingest');
  }

  requestPrediction(request: PredictionRequest): Promise<PredictionResponse> {
    // No-op for HTTP backend integration; handle in context via HTTP GET /predict
    console.log('WebSocket requestPrediction disabled; use HTTP /predict');
    return Promise.reject(new Error('Use HTTP backend for predictions'));
  }

  disconnect(): void {
    // No-op
    console.log('WebSocket disconnect no-op');
  }

  getStatus(): 'connected' | 'disconnected' | 'connecting' | 'http' {
    return 'http';
  }
}

export const createWebSocketService = (brokerUrl?: string): WebSocketService => {
  const url = brokerUrl || import.meta.env.VITE_BROKER_WS_URL || 'ws://localhost:8080';
  return new WebSocketService(url);
};
