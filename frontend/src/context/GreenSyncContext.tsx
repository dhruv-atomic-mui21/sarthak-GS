import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type {
  Intersection,
  SPATObservation,
  AggregateState,
  PredictionResponse,
  NetworkMetrics,
  Geo,
} from '../types/greensync';
import { LightState } from '../types/greensync';
import { geolocationService } from '../services/geolocationService';
import { realtimeService } from '../services/realtimeService';
import { createWebSocketService } from '../services/websocketService';

const mockLocations: Record<string, Geo> = {
  'ahmedabad_1': { lat: 23.0258, lon: 72.6000 }, // Near Ahmedabad Railway Station
  'ahmedabad_2': { lat: 23.0380, lon: 72.5660 }, // Near Sardar Patel Stadium
  'ahmedabad_3': { lat: 23.0600, lon: 72.5800 }, // Near Sabarmati Riverfront
  'ahmedabad_4': { lat: 23.0225, lon: 72.5714 }, // Near Law Garden
  'ahmedabad_5': { lat: 23.0300, lon: 72.5800 }, // Near Ellis Bridge
};

interface GreenSyncContextType {
  currentLocation: Geo | null;
  destination: Geo | null;
  nearbyIntersections: Intersection[];
  routeIntersections: Intersection[];
  selectedIntersection: Intersection | null;
  observations: Map<string, SPATObservation[]>;
  aggregateStates: Map<string, AggregateState>;
  predictions: Map<string, PredictionResponse>;
  networkMetrics: NetworkMetrics;
  isTracking: boolean;
  selectIntersection: (intersection: Intersection | null) => void;
  setDestination: (destination: Geo) => Promise<void>;
  submitObservation: (observation: Omit<SPATObservation, 'msg_id' | 'timestamp_ms'>) => Promise<void>;
  requestPrediction: (intersectionId: string) => Promise<PredictionResponse | null>;
  startTracking: () => Promise<void>;
  stopTracking: () => void;
}

const GreenSyncContext = createContext<GreenSyncContextType | undefined>(undefined);

export const GreenSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentLocation, setCurrentLocation] = useState<Geo | null>(null);
  const [destination, setDestinationState] = useState<Geo | null>(null);
  const [nearbyIntersections, setNearbyIntersections] = useState<Intersection[]>([]);
  const [routeIntersections, setRouteIntersections] = useState<Intersection[]>([]);
  const [selectedIntersection, setSelectedIntersection] = useState<Intersection | null>(null);
  const [observations, setObservations] = useState<Map<string, SPATObservation[]>>(new Map());
  const [aggregateStates, setAggregateStates] = useState<Map<string, AggregateState>>(new Map());
  const [predictions, setPredictions] = useState<Map<string, PredictionResponse>>(new Map());
  const [isTracking, setIsTracking] = useState(false);
  const [wsService] = useState(() => createWebSocketService());

  const [networkMetrics, setNetworkMetrics] = useState<NetworkMetrics>({
    connected_peers: 0,
    observations_sent: 0,
    observations_received: 0,
    predictions_fetched: 0,
    average_latency_ms: 0,
    websocket_status: 'http',
  });

  const pollingUnsubscribers = useRef<(() => void)[]>([]);

  useEffect(() => {
    const unsubscribeIntersections = realtimeService.startPollingIntersections(
      (intersections: Intersection[]) => {
        setNearbyIntersections(intersections);
      }
    );
    pollingUnsubscribers.current.push(unsubscribeIntersections);

    return () => {
      pollingUnsubscribers.current.forEach(unsub => unsub());
      pollingUnsubscribers.current = [];
      realtimeService.stopAllPolling();
    };
  }, []);

  useEffect(() => {
    geolocationService.onPositionUpdate((position) => {
      const newLocation = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
      };
      setCurrentLocation(newLocation);
      // No need to fetch nearby since polling handles it
    });

    return () => {
      geolocationService.stopTracking();
    };
  }, []);



  const startTracking = useCallback(async () => {
    try {
      await geolocationService.startTracking();
      await wsService.connect();
      setIsTracking(true);
    } catch (error) {
      console.error('Failed to start tracking:', error);
      throw error;
    }
  }, [wsService]);

  const stopTracking = useCallback(() => {
    geolocationService.stopTracking();
    wsService.disconnect();
    setIsTracking(false);
  }, [wsService]);

  const submitObservation = useCallback(
    async (observationData: Omit<SPATObservation, 'msg_id' | 'timestamp_ms'>) => {
      const observation: SPATObservation = {
        ...observationData,
        msg_id: `obs_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        timestamp_ms: Date.now(),
      };

      try {
        const startTime = Date.now();
        const response = await fetch('http://localhost:5000/ingest', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            intersection_id: observation.intersection_id,
            phase: observation.state === LightState.GREEN ? 'green' : observation.state === LightState.YELLOW ? 'yellow' : 'red',
            remaining_time: observation.remaining_time || observation.cycle_time_estimate || 30,
            timestamp: new Date(observation.timestamp_ms).toISOString(),
          }),
        });

        if (!response.ok) throw new Error('Failed to submit observation');

        const latency = Date.now() - startTime;

        setObservations((prev) => {
          const key = observation.intersection_id;
          const existing = prev.get(key) || [];
          const updated = new Map(prev);
          updated.set(key, [...existing, observation]);
          return updated;
        });

        setNetworkMetrics((prev) => ({
          ...prev,
          observations_sent: prev.observations_sent + 1,
          average_latency_ms:
            (prev.average_latency_ms * prev.observations_sent + latency) /
            (prev.observations_sent + 1),
        }));
      } catch (error) {
        console.error('Failed to submit observation:', error);
        throw error;
      }
    },
    []
  );

  const setDestination = useCallback(async (dest: Geo) => {
    setDestinationState(dest);
    try {
      const response = await fetch('http://localhost:5000/route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          start: currentLocation,
          end: dest,
        }),
      });
      if (!response.ok) throw new Error('Failed to compute route');
      const data = await response.json();
      // Assume data.intersections is array of intersection_ids
      const intersections: Intersection[] = data.intersections.map((id: string) => ({
        id,
        location: mockLocations[id] || { lat: 0, lon: 0 },
        avg_cycle_seconds: 60,
        last_n_cycles: [],
        last_update: new Date(),
      }));
      setRouteIntersections(intersections);
    } catch (error) {
      console.error('Failed to set destination:', error);
      throw error;
    }
  }, [currentLocation]);

  const requestPrediction = useCallback(
    async (intersectionId: string): Promise<PredictionResponse | null> => {
      const location = currentLocation;
      if (!location) return null;

      try {
        const startTime = Date.now();

        const response = await fetch(`http://localhost:5000/predict?intersection_id=${intersectionId}`);
        if (!response.ok) throw new Error('Failed to fetch prediction');
        const data = await response.json();

        const prediction: PredictionResponse = {
          residual_seconds: data.residual_seconds || 0,
          confidence: data.confidence || 0.5,
          explanation: data.explanation || 'Prediction from backend',
        };

        const latency = Date.now() - startTime;

        setPredictions((prev) => {
          const updated = new Map(prev);
          updated.set(intersectionId, prediction);
          return updated;
        });

        setNetworkMetrics((prev) => ({
          ...prev,
          predictions_fetched: prev.predictions_fetched + 1,
          average_latency_ms:
            (prev.average_latency_ms * prev.predictions_fetched + latency) /
            (prev.predictions_fetched + 1),
        }));

        return prediction;
      } catch (error) {
        console.error('Failed to request prediction:', error);
        return null;
      }
    },
    [currentLocation]
  );

  const value: GreenSyncContextType = {
    currentLocation,
    destination,
    nearbyIntersections,
    routeIntersections,
    selectedIntersection,
    observations,
    aggregateStates,
    predictions,
    networkMetrics,
    isTracking,
    selectIntersection: setSelectedIntersection,
    setDestination,
    submitObservation,
    requestPrediction,
    startTracking,
    stopTracking,
  };

  return <GreenSyncContext.Provider value={value}>{children}</GreenSyncContext.Provider>;
};

export const useGreenSync = (): GreenSyncContextType => {
  const context = useContext(GreenSyncContext);
  if (!context) {
    throw new Error('useGreenSync must be used within GreenSyncProvider');
  }
  return context;
};
