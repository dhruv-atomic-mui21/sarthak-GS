import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type {
  Intersection,
  SPATObservation,
  AggregateState,
  PredictionResponse,
  NetworkMetrics,
  Geo,
} from '../types/greensync';
import { geolocationService } from '../services/geolocationService';
import { realtimeService } from '../services/realtimeService';
import { createWebSocketService } from '../services/websocketService';
import { supabase } from '../lib/supabase';

interface GreenSyncContextType {
  currentLocation: Geo | null;
  nearbyIntersections: Intersection[];
  selectedIntersection: Intersection | null;
  observations: Map<string, SPATObservation[]>;
  aggregateStates: Map<string, AggregateState>;
  predictions: Map<string, PredictionResponse>;
  networkMetrics: NetworkMetrics;
  isTracking: boolean;
  selectIntersection: (intersection: Intersection | null) => void;
  submitObservation: (observation: Omit<SPATObservation, 'msg_id' | 'timestamp_ms'>) => Promise<void>;
  requestPrediction: (intersectionId: string) => Promise<PredictionResponse | null>;
  startTracking: () => Promise<void>;
  stopTracking: () => void;
}

const GreenSyncContext = createContext<GreenSyncContextType | undefined>(undefined);

export const GreenSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentLocation, setCurrentLocation] = useState<Geo | null>(null);
  const [nearbyIntersections, setNearbyIntersections] = useState<Intersection[]>([]);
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
    websocket_status: 'disconnected',
  });

  useEffect(() => {
    const unsubscribeIntersections = realtimeService.subscribeToIntersections(
      (intersection) => {
        setNearbyIntersections((prev) => {
          const existing = prev.find((i) => i.id === intersection.id);
          if (existing) {
            return prev.map((i) => (i.id === intersection.id ? intersection : i));
          }
          return [...prev, intersection];
        });
      },
      (error) => console.error('Intersection subscription error:', error)
    );

    return () => {
      unsubscribeIntersections();
      realtimeService.unsubscribeAll();
    };
  }, []);

  useEffect(() => {
    geolocationService.onPositionUpdate((position) => {
      const newLocation = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
      };
      setCurrentLocation(newLocation);

      fetchNearbyIntersections(newLocation);
    });

    wsService.on('status', (data) => {
      setNetworkMetrics((prev) => ({
        ...prev,
        websocket_status: data.status,
      }));
    });

    return () => {
      geolocationService.stopTracking();
      wsService.disconnect();
    };
  }, [wsService]);

  const fetchNearbyIntersections = async (location: Geo) => {
    try {
      const { data, error } = await supabase
        .from('intersections')
        .select('*')
        .order('last_update', { ascending: false })
        .limit(50);

      if (error) throw error;

      if (data) {
        const intersectionsData: Intersection[] = data.map((item) => ({
          id: item.id,
          location: { lat: item.lat, lon: item.lon },
          avg_cycle_seconds: item.avg_cycle_seconds,
          last_n_cycles: item.last_n_cycles || [],
          last_update: new Date(item.last_update),
        }));

        const nearby = geolocationService.findNearbyIntersections(intersectionsData, 1000);
        setNearbyIntersections(nearby.map((r) => r.intersection));
      }
    } catch (error) {
      console.error('Error fetching nearby intersections:', error);
    }
  };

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
        const { error } = await supabase.from('observations').insert({
          msg_id: observation.msg_id,
          node_id: observation.node_id,
          intersection_id: observation.intersection_id,
          lat: observation.location.lat,
          lon: observation.location.lon,
          bearing: observation.bearing,
          state: observation.state,
          confidence: observation.confidence,
          timestamp_ms: observation.timestamp_ms,
          cycle_time_estimate: observation.cycle_time_estimate,
          source: observation.source,
        });

        if (error) throw error;

        wsService.sendObservation(observation);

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
        }));
      } catch (error) {
        console.error('Failed to submit observation:', error);
        throw error;
      }
    },
    [wsService]
  );

  const requestPrediction = useCallback(
    async (intersectionId: string): Promise<PredictionResponse | null> => {
      const location = currentLocation;
      if (!location) return null;

      try {
        const startTime = Date.now();

        const prediction = await wsService.requestPrediction({
          intersection_id: intersectionId,
          approx_location: location,
          timestamp_ms: Date.now(),
        });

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
    [currentLocation, wsService]
  );

  const value: GreenSyncContextType = {
    currentLocation,
    nearbyIntersections,
    selectedIntersection,
    observations,
    aggregateStates,
    predictions,
    networkMetrics,
    isTracking,
    selectIntersection: setSelectedIntersection,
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
