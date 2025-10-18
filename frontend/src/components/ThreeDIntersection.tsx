import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Text, Sphere, Box, Cylinder } from '@react-three/drei';
import * as THREE from 'three';
import { LightState } from '../types/greensync';

interface ThreeDIntersectionProps {
  state?: LightState;
  confidence?: number;
  countdown?: number;
}

const TrafficLight3D: React.FC<{ state?: LightState; confidence?: number }> = ({
  state,
  confidence
}) => {
  const lightRef = useRef<THREE.Group>(null);

  const getLightColor = (state?: LightState): string => {
    switch (state) {
      case LightState.RED:
        return '#ef4444';
      case LightState.YELLOW:
        return '#eab308';
      case LightState.GREEN:
        return '#22c55e';
      default:
        return '#6b7280';
    }
  };

  const lightColor = getLightColor(state);

  useFrame((state) => {
    if (lightRef.current) {
      lightRef.current.rotation.y += 0.01;
    }
  });

  return (
    <group ref={lightRef}>
      {/* Pole */}
      <Cylinder args={[0.05, 0.05, 3, 8]} position={[0, -1.5, 0]}>
        <meshStandardMaterial color="#374151" />
      </Cylinder>

      {/* Light housing */}
      <Box args={[0.8, 0.8, 0.3]} position={[0, 0.5, 0]}>
        <meshStandardMaterial color="#1f2937" />
      </Box>

      {/* Active light */}
      <Sphere args={[0.2]} position={[0, 0.5, 0.2]}>
        <meshStandardMaterial
          color={lightColor}
          emissive={lightColor}
          emissiveIntensity={0.3}
        />
      </Sphere>

      {/* Confidence indicator */}
      {confidence !== undefined && (
        <Text
          position={[0, -0.2, 0.3]}
          fontSize={0.1}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
        >
          {Math.round(confidence * 100)}%
        </Text>
      )}
    </group>
  );
};

const CountdownRing: React.FC<{ countdown?: number }> = ({ countdown }) => {
  const ringRef = useRef<THREE.Mesh>(null);

  const progress = useMemo(() => {
    if (!countdown) return 0;
    return Math.max(0, countdown / 60); // Assuming 60s cycle
  }, [countdown]);

  useFrame(() => {
    if (ringRef.current) {
      ringRef.current.rotation.z += 0.02;
    }
  });

  return (
    <group>
      {/* Background ring */}
      <Cylinder args={[2, 2, 0.1, 32]} position={[0, -2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <meshStandardMaterial color="#e5e7eb" transparent opacity={0.3} />
      </Cylinder>

      {/* Progress ring */}
      <Cylinder
        ref={ringRef}
        args={[2, 2, 0.15, 32, 1, false, 0, Math.PI * 2 * progress]}
        position={[0, -2, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <meshStandardMaterial color="#3b82f6" />
      </Cylinder>

      {/* Countdown text */}
      {countdown && (
        <Text
          position={[0, -2, 0.1]}
          fontSize={0.3}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          font="/fonts/inter-bold.woff"
        >
          {countdown}s
        </Text>
      )}
    </group>
  );
};

const Intersection3D: React.FC<ThreeDIntersectionProps> = ({
  state,
  confidence,
  countdown
}) => {
  return (
    <div className="w-full h-64 bg-gradient-to-b from-slate-900 to-slate-800 rounded-lg overflow-hidden">
      <Canvas camera={{ position: [0, 0, 5], fov: 50 }}>
        <ambientLight intensity={0.4} />
        <pointLight position={[10, 10, 10]} intensity={0.8} />
        <pointLight position={[-10, -10, -10]} intensity={0.4} />

        <TrafficLight3D state={state} confidence={confidence} />
        <CountdownRing countdown={countdown} />

        {/* Ground plane */}
        <Box args={[10, 0.1, 10]} position={[0, -2.5, 0]}>
          <meshStandardMaterial color="#1f2937" />
        </Box>
      </Canvas>
    </div>
  );
};

export default Intersection3D;
