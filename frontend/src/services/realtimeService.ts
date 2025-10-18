import { supabase } from '../lib/supabase';
import type { AggregateState, Intersection, SPATObservation } from '../types/greensync';
import type { RealtimeChannel } from '@supabase/supabase-js';

export class RealtimeService {
  private channels: Map<string, RealtimeChannel> = new Map();

  subscribeToIntersections(
    onUpdate: (intersection: Intersection) => void,
    onError?: (error: Error) => void
  ): () => void {
    const channel = supabase
      .channel('intersections_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'intersections',
        },
        (payload) => {
          if (payload.new) {
            const intersection = this.mapToIntersection(payload.new);
            onUpdate(intersection);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIPTION_ERROR' && onError) {
          onError(new Error('Failed to subscribe to intersections'));
        }
      });

    this.channels.set('intersections', channel);

    return () => {
      channel.unsubscribe();
      this.channels.delete('intersections');
    };
  }

  subscribeToAggregateStates(
    intersectionId: string,
    onUpdate: (state: AggregateState) => void,
    onError?: (error: Error) => void
  ): () => void {
    const channelKey = `aggregate_states_${intersectionId}`;

    const channel = supabase
      .channel(channelKey)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'aggregate_states',
          filter: `intersection_id=eq.${intersectionId}`,
        },
        (payload) => {
          if (payload.new) {
            const state = this.mapToAggregateState(payload.new);
            onUpdate(state);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIPTION_ERROR' && onError) {
          onError(new Error(`Failed to subscribe to aggregate states for ${intersectionId}`));
        }
      });

    this.channels.set(channelKey, channel);

    return () => {
      channel.unsubscribe();
      this.channels.delete(channelKey);
    };
  }

  subscribeToObservations(
    intersectionId: string,
    onNewObservation: (observation: SPATObservation) => void,
    onError?: (error: Error) => void
  ): () => void {
    const channelKey = `observations_${intersectionId}`;

    const channel = supabase
      .channel(channelKey)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'observations',
          filter: `intersection_id=eq.${intersectionId}`,
        },
        (payload) => {
          if (payload.new) {
            const observation = this.mapToSPATObservation(payload.new);
            onNewObservation(observation);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIPTION_ERROR' && onError) {
          onError(new Error(`Failed to subscribe to observations for ${intersectionId}`));
        }
      });

    this.channels.set(channelKey, channel);

    return () => {
      channel.unsubscribe();
      this.channels.delete(channelKey);
    };
  }

  unsubscribeAll(): void {
    this.channels.forEach((channel) => {
      channel.unsubscribe();
    });
    this.channels.clear();
  }

  private mapToIntersection(data: any): Intersection {
    return {
      id: data.id,
      location: {
        lat: data.lat,
        lon: data.lon,
      },
      avg_cycle_seconds: data.avg_cycle_seconds,
      last_n_cycles: data.last_n_cycles || [],
      last_update: new Date(data.last_update),
    };
  }

  private mapToAggregateState(data: any): AggregateState {
    return {
      intersection_id: data.intersection_id,
      aggregated_state: data.aggregated_state,
      confidence: data.confidence,
      last_update_ms: data.window_end_ms,
      corroborations: data.corroborations,
    };
  }

  private mapToSPATObservation(data: any): SPATObservation {
    return {
      msg_id: data.msg_id,
      node_id: data.node_id,
      intersection_id: data.intersection_id,
      location: {
        lat: data.lat,
        lon: data.lon,
      },
      bearing: data.bearing,
      state: data.state,
      confidence: data.confidence,
      timestamp_ms: data.timestamp_ms,
      cycle_time_estimate: data.cycle_time_estimate,
      source: data.source,
    };
  }
}

export const realtimeService = new RealtimeService();
