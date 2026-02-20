import React, { useEffect, useState } from 'react';
import { Clock, MapPin, TrendingUp, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useGreenSync } from '../context/GreenSyncContext';
import type { Intersection, PredictionResponse } from '../types/greensync';
import { LightState } from '../types/greensync';
import Intersection3D from './ThreeDIntersection';

interface IntersectionCardProps {
  intersection: Intersection;
}

export const IntersectionCard: React.FC<IntersectionCardProps> = ({ intersection }) => {
  const { predictions, requestPrediction } = useGreenSync();
  const [countdown, setCountdown] = useState<number | null>(null);
  const [prediction, setPrediction] = useState<PredictionResponse | null>(null);

  useEffect(() => {
    const fetchPrediction = async () => {
      const pred = await requestPrediction(intersection.id);
      if (pred) {
        setPrediction(pred);
        setCountdown(Math.round(pred.residual_seconds));
      }
    };

    fetchPrediction();
    const interval = setInterval(fetchPrediction, 10000);

    return () => clearInterval(interval);
  }, [intersection.id, requestPrediction]);

  useEffect(() => {
    if (countdown === null || countdown <= 0) return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) return null;
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [countdown]);

  useEffect(() => {
    const cached = predictions.get(intersection.id);
    if (cached) {
      setPrediction(cached);
      setCountdown(Math.round(cached.residual_seconds));
    }
  }, [predictions, intersection.id]);

  const getLightStateLabel = (state?: LightState): string => {
    switch (state) {
      case LightState.RED:
        return 'Red';
      case LightState.YELLOW:
        return 'Yellow';
      case LightState.GREEN:
        return 'Green';
      default:
        return 'Unknown';
    }
  };

  const getLightStateColor = (state?: LightState): string => {
    switch (state) {
      case LightState.RED:
        return 'text-red-600';
      case LightState.YELLOW:
        return 'text-yellow-600';
      case LightState.GREEN:
        return 'text-green-600';
      default:
        return 'text-gray-600';
    }
  };

  const getRecommendedSpeed = (): number | null => {
    if (!prediction || !countdown || prediction.confidence < 0.7) return null;
    const distanceMeters = 100;
    const timeSeconds = countdown;
    const speedMps = distanceMeters / timeSeconds;
    const speedKph = speedMps * 3.6;
    return Math.round(speedKph);
  };

  const recommendedSpeed = getRecommendedSpeed();

  const [show3D, setShow3D] = useState(false);

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-xl font-bold text-slate-800">Intersection {intersection.id.slice(0, 8)}</h3>
          <div className="flex items-center space-x-2 mt-1 text-sm text-slate-500">
            <MapPin className="w-4 h-4" />
            <span>
              {intersection.location.lat.toFixed(4)}, {intersection.location.lon.toFixed(4)}
            </span>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setShow3D(!show3D)}
            className="p-2 rounded-lg hover:bg-slate-100 transition-colors"
            title={show3D ? "Show 2D View" : "Show 3D View"}
          >
            {show3D ? <EyeOff className="w-5 h-5 text-slate-600" /> : <Eye className="w-5 h-5 text-slate-600" />}
          </button>
          <div className="text-right">
            <div className={`text-2xl font-bold ${getLightStateColor(intersection.current_state)}`}>
              {getLightStateLabel(intersection.current_state)}
            </div>
            {intersection.confidence !== undefined && (
              <div className="text-sm text-slate-500 mt-1">
                {Math.round(intersection.confidence * 100)}% confidence
              </div>
            )}
          </div>
        </div>
      </div>

      {show3D && (
        <Intersection3D
          state={intersection.current_state}
          confidence={intersection.confidence}
          countdown={countdown || undefined}
        />
      )}

      {countdown !== null && countdown > 0 && (
        <div className="bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg p-6 text-center">
          <div className="flex items-center justify-center space-x-2 text-slate-600 mb-2">
            <Clock className="w-5 h-5" />
            <span className="text-sm font-medium">Time Until Change</span>
          </div>
          <div className="text-6xl font-bold text-blue-600 mb-2">{countdown}s</div>
          {prediction && (
            <div className="text-sm text-slate-600">
              Confidence: {Math.round(prediction.confidence * 100)}%
            </div>
          )}
        </div>
      )}

      {recommendedSpeed && (
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <TrendingUp className="w-5 h-5 text-green-600" />
              <span className="font-medium text-slate-700">Recommended Speed</span>
            </div>
            <div className="text-2xl font-bold text-green-600">{recommendedSpeed} km/h</div>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Maintain this speed to catch the green light
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-200">
        <div>
          <div className="text-sm text-slate-500 mb-1">Avg Cycle</div>
          <div className="text-lg font-semibold text-slate-700">
            {Math.round(intersection.avg_cycle_seconds)}s
          </div>
        </div>
        <div>
          <div className="text-sm text-slate-500 mb-1">Last Update</div>
          <div className="text-lg font-semibold text-slate-700">
            {new Date(intersection.last_update).toLocaleTimeString()}
          </div>
        </div>
      </div>

      {prediction?.explanation && (
        <div className="bg-slate-50 rounded-lg p-4">
          <div className="flex items-start space-x-2">
            <AlertTriangle className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
            <div>
              <div className="text-xs font-medium text-slate-600 mb-1">Prediction Details</div>
              <div className="text-xs text-slate-500">{prediction.explanation}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
