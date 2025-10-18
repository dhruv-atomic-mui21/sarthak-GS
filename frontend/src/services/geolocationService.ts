import type { Geo, Intersection } from '../types/greensync';

export interface GeolocationConfig {
  samplingFrequencyMs: number;
  highAccuracy: boolean;
  timeout: number;
  maximumAge: number;
}

export interface ProximityResult {
  intersection: Intersection;
  distance: number;
  bearing: number;
}

export class GeolocationService {
  private watchId: number | null = null;
  private currentPosition: GeolocationPosition | null = null;
  private listeners: Set<(position: GeolocationPosition) => void> = new Set();
  private errorListeners: Set<(error: GeolocationPositionError) => void> = new Set();

  private config: GeolocationConfig = {
    samplingFrequencyMs: 30000,
    highAccuracy: true,
    timeout: 10000,
    maximumAge: 5000,
  };

  constructor(config?: Partial<GeolocationConfig>) {
    if (config) {
      this.config = { ...this.config, ...config };
    }
  }

  startTracking(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation is not supported by this browser'));
        return;
      }

      if (this.watchId !== null) {
        resolve();
        return;
      }

      this.watchId = navigator.geolocation.watchPosition(
        (position) => {
          this.currentPosition = position;
          this.listeners.forEach((listener) => listener(position));
          resolve();
        },
        (error) => {
          this.errorListeners.forEach((listener) => listener(error));
          reject(error);
        },
        {
          enableHighAccuracy: this.config.highAccuracy,
          timeout: this.config.timeout,
          maximumAge: this.config.maximumAge,
        }
      );
    });
  }

  stopTracking(): void {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  getCurrentPosition(): Geo | null {
    if (!this.currentPosition) return null;

    return {
      lat: this.currentPosition.coords.latitude,
      lon: this.currentPosition.coords.longitude,
    };
  }

  onPositionUpdate(callback: (position: GeolocationPosition) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  onError(callback: (error: GeolocationPositionError) => void): () => void {
    this.errorListeners.add(callback);
    return () => this.errorListeners.delete(callback);
  }

  calculateDistance(from: Geo, to: Geo): number {
    const R = 6371e3;
    const φ1 = (from.lat * Math.PI) / 180;
    const φ2 = (to.lat * Math.PI) / 180;
    const Δφ = ((to.lat - from.lat) * Math.PI) / 180;
    const Δλ = ((to.lon - from.lon) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  calculateBearing(from: Geo, to: Geo): number {
    const φ1 = (from.lat * Math.PI) / 180;
    const φ2 = (to.lat * Math.PI) / 180;
    const Δλ = ((to.lon - from.lon) * Math.PI) / 180;

    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);

    const θ = Math.atan2(y, x);
    const bearing = ((θ * 180) / Math.PI + 360) % 360;

    return bearing;
  }

  findNearbyIntersections(
    intersections: Intersection[],
    maxDistance: number = 500
  ): ProximityResult[] {
    const currentPos = this.getCurrentPosition();
    if (!currentPos) return [];

    return intersections
      .map((intersection) => {
        const distance = this.calculateDistance(currentPos, intersection.location);
        const bearing = this.calculateBearing(currentPos, intersection.location);

        return {
          intersection,
          distance,
          bearing,
        };
      })
      .filter((result) => result.distance <= maxDistance)
      .sort((a, b) => a.distance - b.distance);
  }

  isApproachingIntersection(
    intersection: Intersection,
    threshold: number = 200
  ): boolean {
    const currentPos = this.getCurrentPosition();
    if (!currentPos) return false;

    const distance = this.calculateDistance(currentPos, intersection.location);
    return distance <= threshold;
  }

  getGeohash(location: Geo, precision: number = 9): string {
    const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
    let idx = 0;
    let bit = 0;
    let evenBit = true;
    let geohash = '';

    let latMin = -90;
    let latMax = 90;
    let lonMin = -180;
    let lonMax = 180;

    while (geohash.length < precision) {
      if (evenBit) {
        const lonMid = (lonMin + lonMax) / 2;
        if (location.lon > lonMid) {
          idx = (idx << 1) + 1;
          lonMin = lonMid;
        } else {
          idx = idx << 1;
          lonMax = lonMid;
        }
      } else {
        const latMid = (latMin + latMax) / 2;
        if (location.lat > latMid) {
          idx = (idx << 1) + 1;
          latMin = latMid;
        } else {
          idx = idx << 1;
          latMax = latMid;
        }
      }

      evenBit = !evenBit;

      if (++bit === 5) {
        geohash += BASE32[idx];
        bit = 0;
        idx = 0;
      }
    }

    return geohash;
  }

  getSpeed(): number | null {
    if (!this.currentPosition || this.currentPosition.coords.speed === null) {
      return null;
    }
    return this.currentPosition.coords.speed;
  }

  getHeading(): number | null {
    if (!this.currentPosition || this.currentPosition.coords.heading === null) {
      return null;
    }
    return this.currentPosition.coords.heading;
  }
}

export const geolocationService = new GeolocationService();
