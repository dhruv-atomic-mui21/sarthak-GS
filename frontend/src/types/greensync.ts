export enum LightState {
  UNKNOWN = 0,
  RED = 1,
  YELLOW = 2,
  GREEN = 3,
}

export interface Geo {
  lat: number;
  lon: number;
}

export interface SPATObservation {
  msg_id: string;
  node_id: string;
  intersection_id: string;
  location: Geo;
  bearing: number;
  state: LightState;
  confidence: number;
  timestamp_ms: number;
  cycle_time_estimate?: number;
  remaining_time?: number;
  source: 'camera' | 'sensor' | 'simulator' | 'manual' | 'backend';
}

export interface Heartbeat {
  node_id: string;
  timestamp_ms: number;
  location: Geo;
}

export interface AggregateState {
  intersection_id: string;
  aggregated_state: LightState;
  confidence: number;
  last_update_ms: number;
  corroborations: number;
}

export interface PredictionRequest {
  intersection_id: string;
  approx_location: Geo;
  timestamp_ms: number;
}

export interface PredictionResponse {
  residual_seconds: number;
  confidence: number;
  explanation: string;
}

export interface BootstrapNode {
  id: string;
  host: string;
  port: number;
  region: string;
}

export interface Intersection {
  id: string;
  location: Geo;
  avg_cycle_seconds: number;
  last_n_cycles: number[];
  last_update: Date;
  current_state?: LightState;
  confidence?: number;
}

export interface UserObservation {
  id: string;
  user_id: string;
  intersection_id: string;
  observation: SPATObservation;
  created_at: Date;
}

export interface NetworkMetrics {
  connected_peers: number;
  observations_sent: number;
  observations_received: number;
  predictions_fetched: number;
  average_latency_ms: number;
  websocket_status: 'connected' | 'disconnected' | 'connecting' | 'http';
}
