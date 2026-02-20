/**
 * GreenTunnel - Visual countdown bar overlay for route intersections.
 * 
 * Shows a shrinking progress bar that indicates time until next green light,
 * creating a "green tunnel" visualization along the route.
 */

import React, { useMemo } from 'react';
import type { Geo, LightState } from '../types/greensync';

interface IntersectionETA {
  intersection_id: string;
  eta_seconds: number;
  wait_penalty: number;
  residual_time: number;
  confidence: number;
  position_in_route: number;
  total_route_intersections: number;
}

interface GreenTunnelProps {
  routeIntersections: string[];
  etas: Record<string, IntersectionETA>;
  currentPhases: Record<string, { phase: string; remaining_time: number }>;
  compact?: boolean;
}

interface CountdownBarProps {
  intersectionId: string;
  name?: string;
  residualSeconds: number;
  phase: string;
  position: number;
  total: number;
  confidence: number;
  compact?: boolean;
}

/**
 * Individual countdown bar for an intersection.
 */
const CountdownBar: React.FC<CountdownBarProps> = ({
  intersectionId,
  name,
  residualSeconds,
  phase,
  position,
  total,
  confidence,
  compact = false,
}) => {
  // Calculate progress (0 = just turned, 1 = about to change)
  const maxCycleTime = 60; // Assume 60s max cycle
  const progress = Math.max(0, Math.min(1, 1 - (residualSeconds / maxCycleTime)));
  
  // Color based on phase
  const getPhaseColor = (phase: string): string => {
    switch (phase) {
      case 'green': return '#22c55e';
      case 'yellow': return '#eab308';
      case 'red': return '#ef4444';
      default: return '#6b7280';
    }
  };
  
  const phaseColor = getPhaseColor(phase);
  const displayTime = Math.max(0, Math.round(residualSeconds));
  
  if (compact) {
    return (
      <div className="green-tunnel-bar-compact" style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '4px 8px',
        background: 'rgba(0, 0, 0, 0.7)',
        borderRadius: '4px',
        fontSize: '12px',
        color: 'white',
      }}>
        <span style={{ 
          width: '8px', 
          height: '8px', 
          borderRadius: '50%', 
          background: phaseColor,
          boxShadow: `0 0 6px ${phaseColor}`,
        }} />
        <span style={{ minWidth: '20px' }}>{position}/{total}</span>
        <div style={{
          flex: 1,
          height: '4px',
          background: 'rgba(255, 255, 255, 0.2)',
          borderRadius: '2px',
          overflow: 'hidden',
        }}>
          <div style={{
            width: `${progress * 100}%`,
            height: '100%',
            background: phaseColor,
            transition: 'width 0.5s ease',
          }} />
        </div>
        <span style={{ minWidth: '35px', textAlign: 'right' }}>
          {displayTime}s
        </span>
      </div>
    );
  }
  
  return (
    <div className="green-tunnel-bar" style={{
      padding: '12px',
      background: 'linear-gradient(135deg, rgba(0, 0, 0, 0.85), rgba(20, 20, 30, 0.9))',
      borderRadius: '8px',
      border: `1px solid ${phaseColor}40`,
      marginBottom: '8px',
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '8px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{
            width: '12px',
            height: '12px',
            borderRadius: '50%',
            background: phaseColor,
            boxShadow: `0 0 10px ${phaseColor}`,
            animation: phase === 'green' ? 'pulse 1.5s infinite' : 'none',
          }} />
          <span style={{ color: 'white', fontWeight: 500 }}>
            {name || intersectionId}
          </span>
          <span style={{ 
            color: 'rgba(255, 255, 255, 0.5)', 
            fontSize: '12px' 
          }}>
            ({position} of {total})
          </span>
        </div>
        <div style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: '4px',
        }}>
          <span style={{
            color: phaseColor,
            fontSize: '24px',
            fontWeight: 'bold',
            fontFamily: 'monospace',
          }}>
            {displayTime}
          </span>
          <span style={{ color: 'rgba(255, 255, 255, 0.6)', fontSize: '14px' }}>
            sec
          </span>
        </div>
      </div>
      
      {/* Progress bar */}
      <div style={{
        height: '6px',
        background: 'rgba(255, 255, 255, 0.1)',
        borderRadius: '3px',
        overflow: 'hidden',
      }}>
        <div style={{
          width: `${progress * 100}%`,
          height: '100%',
          background: `linear-gradient(90deg, ${phaseColor}, ${phaseColor}80)`,
          borderRadius: '3px',
          transition: 'width 0.5s ease',
        }} />
      </div>
      
      {/* Confidence indicator */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        marginTop: '6px',
        fontSize: '11px',
        color: 'rgba(255, 255, 255, 0.4)',
      }}>
        <span>{phase.toUpperCase()}</span>
        <span>Confidence: {Math.round(confidence * 100)}%</span>
      </div>
    </div>
  );
};

/**
 * Green Tunnel panel showing all route intersections.
 */
export const GreenTunnel: React.FC<GreenTunnelProps> = ({
  routeIntersections,
  etas,
  currentPhases,
  compact = false,
}) => {
  const bars = useMemo(() => {
    return routeIntersections.map((id, index) => {
      const eta = etas[id];
      const phase = currentPhases[id];
      
      return {
        intersectionId: id,
        residualSeconds: eta?.residual_time || phase?.remaining_time || 0,
        phase: phase?.phase || 'unknown',
        position: index + 1,
        total: routeIntersections.length,
        confidence: eta?.confidence || 0,
      };
    });
  }, [routeIntersections, etas, currentPhases]);
  
  if (routeIntersections.length === 0) {
    return null;
  }
  
  return (
    <div className="green-tunnel" style={{
      position: 'absolute',
      right: '16px',
      top: '16px',
      width: compact ? '200px' : '280px',
      maxHeight: 'calc(100vh - 32px)',
      overflowY: 'auto',
      zIndex: 1000,
    }}>
      <div style={{
        padding: compact ? '8px' : '12px',
        background: 'rgba(0, 0, 0, 0.8)',
        borderRadius: '12px',
        backdropFilter: 'blur(10px)',
      }}>
        <h3 style={{
          margin: '0 0 12px 0',
          color: '#22c55e',
          fontSize: compact ? '14px' : '16px',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}>
          <span style={{ fontSize: '18px' }}>🚦</span>
          Green Tunnel
        </h3>
        
        <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '4px' : '8px' }}>
          {bars.map((bar) => (
            <CountdownBar
              key={bar.intersectionId}
              {...bar}
              compact={compact}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

/**
 * Inline countdown for map markers.
 */
export interface MapCountdownProps {
  residualSeconds: number;
  phase: string;
  size?: 'small' | 'medium' | 'large';
}

export const MapCountdown: React.FC<MapCountdownProps> = ({
  residualSeconds,
  phase,
  size = 'medium',
}) => {
  const getPhaseColor = (phase: string): string => {
    switch (phase) {
      case 'green': return '#22c55e';
      case 'yellow': return '#eab308';
      case 'red': return '#ef4444';
      default: return '#6b7280';
    }
  };
  
  const sizeMap = {
    small: { container: 32, font: 12, bar: 3 },
    medium: { container: 48, font: 16, bar: 4 },
    large: { container: 64, font: 20, bar: 5 },
  };
  
  const s = sizeMap[size];
  const phaseColor = getPhaseColor(phase);
  const displayTime = Math.max(0, Math.round(residualSeconds));
  const progress = Math.max(0, Math.min(1, 1 - (residualSeconds / 60)));
  
  return (
    <div style={{
      width: s.container,
      height: s.container,
      borderRadius: '50%',
      background: 'rgba(0, 0, 0, 0.8)',
      border: `2px solid ${phaseColor}`,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: `0 0 10px ${phaseColor}40`,
    }}>
      <span style={{
        color: phaseColor,
        fontSize: s.font,
        fontWeight: 'bold',
        fontFamily: 'monospace',
        lineHeight: 1,
      }}>
        {displayTime}
      </span>
      <div style={{
        width: '70%',
        height: s.bar,
        background: 'rgba(255, 255, 255, 0.2)',
        borderRadius: s.bar / 2,
        marginTop: 2,
        overflow: 'hidden',
      }}>
        <div style={{
          width: `${progress * 100}%`,
          height: '100%',
          background: phaseColor,
          transition: 'width 0.5s ease',
        }} />
      </div>
    </div>
  );
};

export default GreenTunnel;
