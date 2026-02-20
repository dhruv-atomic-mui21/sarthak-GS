import { LightState } from '../types/greensync';
import type { AggregateState, Intersection, SPATObservation, Geo } from '../types/greensync';

const BACKEND_URL = 'http://localhost:5000';

// Hardcoded sample locations for known intersection_ids (Ahmedabad, Gujarat, India for MVP)
const mockLocations: Record<string, Geo> = {
  'ahmedabad_1': { lat: 23.0258, lon: 72.6000 }, // Near Ahmedabad Railway Station
  'ahmedabad_2': { lat: 23.0380, lon: 72.5660 }, // Near Sardar Patel Stadium
  'ahmedabad_3': { lat: 23.0600, lon: 72.5800 }, // Near Sabarmati Riverfront
  // Add more as needed for expanded graph
};

const phaseToState: Record<string, LightState> = {
  'green': LightState.GREEN,
  'yellow': LightState.YELLOW,
  'red': LightState.RED,
};

export class RealtimeService {
  private pollingIntervals: Map<string, NodeJS.Timeout> = new Map();

  private async pollIntersections(onUpdate: (intersections: Intersection[]) => void): Promise<void> {
    try {
      const response = await fetch(`${BACKEND_URL}/status`);
      if (!response.ok) throw new Error('Failed to fetch status');
      const data = await response.json();
      const storage: Record<string, any[]> = data.storage || {};
      const intersections: Intersection[] = Object.keys(storage)
        .map((id: string): Intersection | null => {
          const events: any[] = storage[id] || [];
          if (events.length === 0) return null;
          const lastEvent = events[events.length - 1];
          const location = mockLocations[id] || { lat: 0, lon: 0 }; // Fallback
          const greenEvents = events.filter((e: any) => e.phase === 'green');
          const cycleTimes: number[] = [];
          for (let i = 1; i < greenEvents.length; i++) {
            const ts1 = new Date(greenEvents[i - 1].timestamp);
            const ts2 = new Date(greenEvents[i].timestamp);
            cycleTimes.push((ts2.getTime() - ts1.getTime()) / 1000);
          }
          const avgCycle = cycleTimes.length > 0 ? cycleTimes.reduce((a: number, b: number) => a + b, 0) / cycleTimes.length : 60;
          return {
            id,
            location,
            avg_cycle_seconds: avgCycle,
            last_n_cycles: cycleTimes.slice(-5),
            last_update: new Date(),
            current_state: phaseToState[lastEvent.phase] || LightState.UNKNOWN,
            confidence: 0.8, // Mock
          };
        })
        .filter((i): i is Intersection => i !== null);
      onUpdate(intersections);
    } catch (error) {
      console.error('Polling error:', error);
    }
  }

  // Poll for intersections from /status
  startPollingIntersections(
    onUpdate: (intersections: Intersection[]) => void,
    intervalMs: number = 5000
  ): () => void {
    const pollId = 'intersections';
    // Initial poll
    this.pollIntersections(onUpdate);
    const interval = setInterval(() => this.pollIntersections(onUpdate), intervalMs);

    this.pollingIntervals.set(pollId, interval);

    return () => {
      const int = this.pollingIntervals.get(pollId);
      if (int) clearInterval(int);
      this.pollingIntervals.delete(pollId);
    };
  }

  private async pollAggregateStates(
    intersectionId: string,
    onUpdate: (state: AggregateState) => void
  ): Promise<void> {
    try {
      const response = await fetch(`${BACKEND_URL}/status`);
      if (!response.ok) throw new Error('Failed to fetch status');
      const data = await response.json();
      const events: any[] = data.storage?.[intersectionId] || [];
      if (events.length === 0) return;
      const lastEvent = events[events.length - 1];
      const ts = new Date(lastEvent.timestamp);
      const state: AggregateState = {
        intersection_id: intersectionId,
        aggregated_state: phaseToState[lastEvent.phase] || LightState.UNKNOWN,
        confidence: 0.8, // Mock based on event count
        last_update_ms: ts.getTime(),
        corroborations: events.length,
      };
      onUpdate(state);
    } catch (error) {
      console.error('Aggregate polling error:', error);
    }
  }

  // Poll for aggregate states for specific intersection
  startPollingAggregateStates(
    intersectionId: string,
    onUpdate: (state: AggregateState) => void,
    intervalMs: number = 5000
  ): () => void {
    const pollId = `aggregate_${intersectionId}`;
    // Initial poll
    this.pollAggregateStates(intersectionId, onUpdate);
    const interval = setInterval(() => this.pollAggregateStates(intersectionId, onUpdate), intervalMs);

    this.pollingIntervals.set(pollId, interval);

    return () => {
      const int = this.pollingIntervals.get(pollId);
      if (int) clearInterval(int);
      this.pollingIntervals.delete(pollId);
    };
  }

  private async pollObservations(
    intersectionId: string,
    onNewObservation: (observation: SPATObservation) => void,
    lastEventCountRef: { count: number }
  ): Promise<void> {
    try {
      const response = await fetch(`${BACKEND_URL}/status`);
      if (!response.ok) throw new Error('Failed to fetch status');
      const data = await response.json();
      const events: any[] = data.storage?.[intersectionId] || [];
      if (events.length <= lastEventCountRef.count) return;
      // New events
      const newEvents = events.slice(lastEventCountRef.count);
      newEvents.forEach((event: any) => {
        const ts = new Date(event.timestamp);
        const observation: SPATObservation = {
          msg_id: `event_${Date.now()}`,
          node_id: 'backend',
          intersection_id: intersectionId,
          location: mockLocations[intersectionId] || { lat: 0, lon: 0 },
          bearing: 0, // Mock
          state: phaseToState[event.phase] || LightState.UNKNOWN,
          confidence: 1.0,
          timestamp_ms: ts.getTime(),
          cycle_time_estimate: event.remaining_time,
          remaining_time: event.remaining_time,
          source: 'backend',
        };
        onNewObservation(observation);
      });
      lastEventCountRef.count = events.length;
    } catch (error) {
      console.error('Observations polling error:', error);
    }
  }

  // Poll for observations (events) for specific intersection
  startPollingObservations(
    intersectionId: string,
    onNewObservation: (observation: SPATObservation) => void,
    intervalMs: number = 5000
  ): () => void {
    const pollId = `observations_${intersectionId}`;
    const lastEventCountRef = { count: 0 };
    // Initial poll
    this.pollObservations(intersectionId, onNewObservation, lastEventCountRef);
    const interval = setInterval(() => this.pollObservations(intersectionId, onNewObservation, lastEventCountRef), intervalMs);

    this.pollingIntervals.set(pollId, interval);

    return () => {
      const int = this.pollingIntervals.get(pollId);
      if (int) clearInterval(int);
      this.pollingIntervals.delete(pollId);
    };
  }

  // Poll for route intersections from /status
  startPollingRouteIntersections(
    onUpdate: (intersections: Intersection[]) => void,
    intervalMs: number = 5000
  ): () => void {
    const pollId = 'route_intersections';
    // Initial poll
    this.pollIntersections(onUpdate);
    const interval = setInterval(() => this.pollIntersections(onUpdate), intervalMs);

    this.pollingIntervals.set(pollId, interval);

    return () => {
      const int = this.pollingIntervals.get(pollId);
      if (int) clearInterval(int);
      this.pollingIntervals.delete(pollId);
    };
  }

  stopAllPolling(): void {
    this.pollingIntervals.forEach((interval) => clearInterval(interval));
    this.pollingIntervals.clear();
  }
}

export const realtimeService = new RealtimeService();
