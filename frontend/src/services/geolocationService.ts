import type { Geo, Intersection } from '../types/greensync';

export interface GeolocationConfig {
  samplingFrequencyMs: number;
  highAccuracy: boolean;
  timeout: number;
  maximumAge: number;
  useKalmanFilter: boolean;
  useP2PAnchors: boolean;
}

export interface ProximityResult {
  intersection: Intersection;
  distance: number;
  bearing: number;
}

/**
 * Kalman Filter State for position smoothing.
 * Reduces GPS jitter and provides smoother position updates.
 */
interface KalmanState {
  x: number;      // Latitude estimate
  y: number;      // Longitude estimate
  vx: number;     // Velocity in latitude direction (deg/s)
  vy: number;     // Velocity in longitude direction (deg/s)
  P: number[][];  // 4x4 Covariance matrix
  lastUpdate: number; // Timestamp of last update
}

/**
 * P2P Anchor - a nearby vehicle with known high-confidence position.
 * Used for distributed differential GPS (DGPS) approximation.
 */
export interface P2PAnchor {
  nodeId: string;
  location: Geo;
  confidence: number;     // 0-1, higher if stationary at known position
  signalLatencyMs: number;
  lastSeen: number;       // Timestamp
  isStationary: boolean;  // True if vehicle is stopped (higher anchor value)
}

/**
 * Extended position result with accuracy metrics.
 */
export interface EnhancedPosition extends Geo {
  accuracy: number;           // Estimated accuracy in meters
  source: 'raw' | 'kalman' | 'trilaterated';
  anchorCount?: number;       // Number of P2P anchors used
  timestamp: number;
}

/**
 * Kalman Filter for GPS position smoothing.
 * 
 * Implements a simple 2D position + velocity filter to reduce
 * GPS noise and provide smoother position estimates.
 */
class KalmanFilter {
  private state: KalmanState;
  private readonly Q = 0.00001;   // Process noise (position uncertainty growth)
  private readonly R = 0.0001;    // Measurement noise (GPS error ~10m ≈ 0.0001 degrees)
  
  constructor() {
    this.state = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      P: [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1]
      ],
      lastUpdate: 0
    };
  }
  
  /**
   * Initialize the filter with a known position.
   */
  initialize(lat: number, lon: number): void {
    this.state.x = lat;
    this.state.y = lon;
    this.state.vx = 0;
    this.state.vy = 0;
    this.state.lastUpdate = Date.now();
    
    // Reset covariance to initial uncertainty
    this.state.P = [
      [0.001, 0, 0, 0],
      [0, 0.001, 0, 0],
      [0, 0, 0.0001, 0],
      [0, 0, 0, 0.0001]
    ];
  }
  
  /**
   * Predict step - project state forward in time.
   */
  predict(dtSeconds: number): void {
    // State transition: position += velocity * dt
    this.state.x += this.state.vx * dtSeconds;
    this.state.y += this.state.vy * dtSeconds;
    
    // Increase uncertainty due to process noise
    // Simplified: just add Q to diagonal elements
    this.state.P[0][0] += this.Q * dtSeconds;
    this.state.P[1][1] += this.Q * dtSeconds;
    this.state.P[2][2] += this.Q * dtSeconds * 0.1;
    this.state.P[3][3] += this.Q * dtSeconds * 0.1;
  }
  
  /**
   * Update step - correct state with new measurement.
   */
  update(measuredLat: number, measuredLon: number, gpsAccuracy?: number): EnhancedPosition {
    const now = Date.now();
    const dt = (now - this.state.lastUpdate) / 1000; // seconds
    
    // First time update - just initialize
    if (this.state.lastUpdate === 0) {
      this.initialize(measuredLat, measuredLon);
      return {
        lat: measuredLat,
        lon: measuredLon,
        accuracy: gpsAccuracy || 10,
        source: 'kalman',
        timestamp: now
      };
    }
    
    // Predict forward
    if (dt > 0 && dt < 60) {  // Ignore if too long since last update
      this.predict(dt);
    }
    
    // Adjust R based on reported GPS accuracy
    const R = gpsAccuracy ? (gpsAccuracy / 111000) ** 2 : this.R; // Convert meters to degrees approx
    
    // Kalman gain for position measurements
    const K0 = this.state.P[0][0] / (this.state.P[0][0] + R);
    const K1 = this.state.P[1][1] / (this.state.P[1][1] + R);
    
    // Innovation (measurement residual)
    const innovationLat = measuredLat - this.state.x;
    const innovationLon = measuredLon - this.state.y;
    
    // Update velocity estimate from position change
    if (dt > 0.1) {
      this.state.vx = 0.8 * this.state.vx + 0.2 * (innovationLat / dt);
      this.state.vy = 0.8 * this.state.vy + 0.2 * (innovationLon / dt);
    }
    
    // Update position estimate
    this.state.x += K0 * innovationLat;
    this.state.y += K1 * innovationLon;
    
    // Update covariance
    this.state.P[0][0] *= (1 - K0);
    this.state.P[1][1] *= (1 - K1);
    
    this.state.lastUpdate = now;
    
    // Estimate accuracy from covariance
    const estimatedAccuracy = Math.sqrt(this.state.P[0][0] + this.state.P[1][1]) * 111000; // degrees to meters
    
    return {
      lat: this.state.x,
      lon: this.state.y,
      accuracy: Math.max(3, Math.min(estimatedAccuracy, gpsAccuracy || 100)),
      source: 'kalman',
      timestamp: now
    };
  }
  
  /**
   * Get current filtered position without new measurement.
   */
  getPosition(): Geo {
    return { lat: this.state.x, lon: this.state.y };
  }
  
  /**
   * Get estimated velocity in m/s.
   */
  getVelocity(): { vx: number; vy: number; speed: number } {
    // Convert deg/s to m/s (approximate)
    const vxMs = this.state.vx * 111000;
    const vyMs = this.state.vy * 111000 * Math.cos(this.state.x * Math.PI / 180);
    const speed = Math.sqrt(vxMs * vxMs + vyMs * vyMs);
    return { vx: vxMs, vy: vyMs, speed };
  }
}

/**
 * P2P Trilateration for position refinement using nearby vehicles.
 * 
 * When nearby vehicles have high-confidence positions (e.g., stopped at
 * known stop lines), they can act as "anchors" to refine our position
 * estimate, similar to Differential GPS.
 */
class TrilaterationEngine {
  private anchors: Map<string, P2PAnchor> = new Map();
  private readonly maxAnchorAge = 30000; // 30 seconds
  private readonly maxAnchorDistance = 0.5; // 500 meters in km
  
  /**
   * Add or update a P2P anchor.
   */
  updateAnchor(anchor: P2PAnchor): void {
    this.anchors.set(anchor.nodeId, {
      ...anchor,
      lastSeen: Date.now()
    });
  }
  
  /**
   * Remove stale anchors.
   */
  pruneStaleAnchors(): void {
    const now = Date.now();
    for (const [nodeId, anchor] of this.anchors) {
      if (now - anchor.lastSeen > this.maxAnchorAge) {
        this.anchors.delete(nodeId);
      }
    }
  }
  
  /**
   * Get all active anchors.
   */
  getActiveAnchors(): P2PAnchor[] {
    this.pruneStaleAnchors();
    return Array.from(this.anchors.values());
  }
  
  /**
   * Calculate haversine distance in km.
   */
  private haversineDistance(from: Geo, to: Geo): number {
    const R = 6371; // Earth radius in km
    const dLat = (to.lat - from.lat) * Math.PI / 180;
    const dLon = (to.lon - from.lon) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(from.lat * Math.PI / 180) *
              Math.cos(to.lat * Math.PI / 180) *
              Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
  
  /**
   * Refine position using P2P anchors via weighted averaging.
   * 
   * This is a simplified trilateration that uses weighted average
   * toward high-confidence anchors, providing DGPS-like correction.
   */
  trilateratePosition(rawGps: Geo): EnhancedPosition {
    this.pruneStaleAnchors();
    
    const nearbyAnchors = Array.from(this.anchors.values()).filter(anchor => {
      const dist = this.haversineDistance(rawGps, anchor.location);
      return dist < this.maxAnchorDistance;
    });
    
    if (nearbyAnchors.length < 2) {
      // Not enough anchors for trilateration
      return {
        ...rawGps,
        accuracy: 10, // Default GPS accuracy
        source: 'raw',
        timestamp: Date.now()
      };
    }
    
    // Weight anchors by confidence and inverse latency
    let totalWeight = 0;
    let adjustedLat = 0;
    let adjustedLon = 0;
    
    for (const anchor of nearbyAnchors) {
      // Stationary anchors are more reliable
      const stationaryBonus = anchor.isStationary ? 2.0 : 1.0;
      
      // Weight = confidence * stationary_bonus / latency
      const weight = (anchor.confidence * stationaryBonus) / Math.max(anchor.signalLatencyMs, 10);
      
      // Estimate distance correction factor from latency
      // Lower latency = closer = more weight for position correction
      const distance = this.haversineDistance(rawGps, anchor.location);
      
      if (distance < this.maxAnchorDistance) {
        adjustedLat += anchor.location.lat * weight;
        adjustedLon += anchor.location.lon * weight;
        totalWeight += weight;
      }
    }
    
    if (totalWeight > 0) {
      // Blend: 70% raw GPS + 30% trilaterated
      const blendFactor = Math.min(0.3, nearbyAnchors.length * 0.1);
      
      return {
        lat: (1 - blendFactor) * rawGps.lat + blendFactor * (adjustedLat / totalWeight),
        lon: (1 - blendFactor) * rawGps.lon + blendFactor * (adjustedLon / totalWeight),
        accuracy: 5, // Improved accuracy with trilateration
        source: 'trilaterated',
        anchorCount: nearbyAnchors.length,
        timestamp: Date.now()
      };
    }
    
    return {
      ...rawGps,
      accuracy: 10,
      source: 'raw',
      timestamp: Date.now()
    };
  }
}

export class GeolocationService {
  private watchId: number | null = null;
  private currentPosition: GeolocationPosition | null = null;
  private enhancedPosition: EnhancedPosition | null = null;
  private listeners: Set<(position: GeolocationPosition) => void> = new Set();
  private enhancedListeners: Set<(position: EnhancedPosition) => void> = new Set();
  private errorListeners: Set<(error: GeolocationPositionError) => void> = new Set();
  
  private kalmanFilter: KalmanFilter;
  private trilaterationEngine: TrilaterationEngine;

  private config: GeolocationConfig = {
    samplingFrequencyMs: 30000,
    highAccuracy: true,
    timeout: 10000,
    maximumAge: 5000,
    useKalmanFilter: true,
    useP2PAnchors: true,
  };

  constructor(config?: Partial<GeolocationConfig>) {
    if (config) {
      this.config = { ...this.config, ...config };
    }
    this.kalmanFilter = new KalmanFilter();
    this.trilaterationEngine = new TrilaterationEngine();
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
          
          // Apply Kalman filter if enabled
          let enhanced: EnhancedPosition;
          
          if (this.config.useKalmanFilter) {
            enhanced = this.kalmanFilter.update(
              position.coords.latitude,
              position.coords.longitude,
              position.coords.accuracy
            );
          } else {
            enhanced = {
              lat: position.coords.latitude,
              lon: position.coords.longitude,
              accuracy: position.coords.accuracy,
              source: 'raw',
              timestamp: Date.now()
            };
          }
          
          // Apply P2P trilateration if enabled and we have anchors
          if (this.config.useP2PAnchors) {
            const trilaterated = this.trilaterationEngine.trilateratePosition({
              lat: enhanced.lat,
              lon: enhanced.lon
            });
            
            if (trilaterated.source === 'trilaterated') {
              enhanced = {
                ...enhanced,
                lat: trilaterated.lat,
                lon: trilaterated.lon,
                accuracy: Math.min(enhanced.accuracy, trilaterated.accuracy),
                source: 'trilaterated',
                anchorCount: trilaterated.anchorCount
              };
            }
          }
          
          this.enhancedPosition = enhanced;
          
          // Notify listeners
          this.listeners.forEach((listener) => listener(position));
          this.enhancedListeners.forEach((listener) => listener(enhanced));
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
    // Return enhanced position if available
    if (this.enhancedPosition) {
      return {
        lat: this.enhancedPosition.lat,
        lon: this.enhancedPosition.lon
      };
    }
    
    if (!this.currentPosition) return null;

    return {
      lat: this.currentPosition.coords.latitude,
      lon: this.currentPosition.coords.longitude,
    };
  }
  
  /**
   * Get enhanced position with accuracy and source info.
   */
  getEnhancedPosition(): EnhancedPosition | null {
    return this.enhancedPosition;
  }
  
  /**
   * Add a P2P anchor for trilateration.
   */
  addP2PAnchor(anchor: P2PAnchor): void {
    this.trilaterationEngine.updateAnchor(anchor);
  }
  
  /**
   * Get all active P2P anchors.
   */
  getActiveAnchors(): P2PAnchor[] {
    return this.trilaterationEngine.getActiveAnchors();
  }
  
  /**
   * Get estimated velocity from Kalman filter.
   */
  getVelocity(): { vx: number; vy: number; speed: number } | null {
    if (!this.config.useKalmanFilter) return null;
    return this.kalmanFilter.getVelocity();
  }

  onPositionUpdate(callback: (position: GeolocationPosition) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  
  /**
   * Subscribe to enhanced position updates (with Kalman + trilateration).
   */
  onEnhancedPositionUpdate(callback: (position: EnhancedPosition) => void): () => void {
    this.enhancedListeners.add(callback);
    return () => this.enhancedListeners.delete(callback);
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
    // Prefer Kalman filter velocity estimate if available
    if (this.config.useKalmanFilter) {
      const velocity = this.kalmanFilter.getVelocity();
      if (velocity) {
        return velocity.speed;
      }
    }
    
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
