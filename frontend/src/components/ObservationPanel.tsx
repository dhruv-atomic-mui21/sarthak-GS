import React, { useState } from 'react';
import { Send, CheckCircle, XCircle } from 'lucide-react';
import { useGreenSync } from '../context/GreenSyncContext';
import { LightState } from '../types/greensync';

export const ObservationPanel: React.FC = () => {
  const { selectedIntersection, currentLocation, submitObservation } = useGreenSync();
  const [selectedState, setSelectedState] = useState<LightState>(LightState.UNKNOWN);
  const [confidence, setConfidence] = useState<number>(0.8);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const handleSubmit = async () => {
    if (!selectedIntersection || !currentLocation) return;

    setIsSubmitting(true);
    setSubmitStatus('idle');

    try {
      await submitObservation({
        node_id: `node_${Math.random().toString(36).substr(2, 9)}`,
        intersection_id: selectedIntersection.id,
        location: currentLocation,
        bearing: 0,
        state: selectedState,
        confidence,
        source: 'manual',
      });

      setSubmitStatus('success');
      setTimeout(() => setSubmitStatus('idle'), 3000);
    } catch (error) {
      console.error('Failed to submit observation:', error);
      setSubmitStatus('error');
      setTimeout(() => setSubmitStatus('idle'), 3000);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!selectedIntersection) {
    return (
      <div className="bg-white rounded-xl shadow-lg p-6">
        <div className="text-center text-slate-500">
          <p className="font-medium">No intersection selected</p>
          <p className="text-sm mt-1">Select an intersection on the map to submit observations</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 space-y-6">
      <div>
        <h3 className="text-lg font-bold text-slate-800 mb-2">Submit Observation</h3>
        <p className="text-sm text-slate-500">
          Help improve predictions by reporting the current signal state
        </p>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-3">
          Current Signal State
        </label>
        <div className="grid grid-cols-3 gap-3">
          <button
            onClick={() => setSelectedState(LightState.RED)}
            className={`py-4 px-4 rounded-lg border-2 transition-all ${
              selectedState === LightState.RED
                ? 'border-red-500 bg-red-50 shadow-md'
                : 'border-slate-200 hover:border-red-300'
            }`}
          >
            <div className="w-8 h-8 rounded-full bg-red-500 mx-auto mb-2"></div>
            <div className="text-sm font-medium text-slate-700">Red</div>
          </button>
          <button
            onClick={() => setSelectedState(LightState.YELLOW)}
            className={`py-4 px-4 rounded-lg border-2 transition-all ${
              selectedState === LightState.YELLOW
                ? 'border-yellow-500 bg-yellow-50 shadow-md'
                : 'border-slate-200 hover:border-yellow-300'
            }`}
          >
            <div className="w-8 h-8 rounded-full bg-yellow-500 mx-auto mb-2"></div>
            <div className="text-sm font-medium text-slate-700">Yellow</div>
          </button>
          <button
            onClick={() => setSelectedState(LightState.GREEN)}
            className={`py-4 px-4 rounded-lg border-2 transition-all ${
              selectedState === LightState.GREEN
                ? 'border-green-500 bg-green-50 shadow-md'
                : 'border-slate-200 hover:border-green-300'
            }`}
          >
            <div className="w-8 h-8 rounded-full bg-green-500 mx-auto mb-2"></div>
            <div className="text-sm font-medium text-slate-700">Green</div>
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          Confidence Level: {Math.round(confidence * 100)}%
        </label>
        <input
          type="range"
          min="0"
          max="1"
          step="0.1"
          value={confidence}
          onChange={(e) => setConfidence(parseFloat(e.target.value))}
          className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
        />
        <div className="flex justify-between text-xs text-slate-500 mt-1">
          <span>Low</span>
          <span>High</span>
        </div>
      </div>

      <button
        onClick={handleSubmit}
        disabled={isSubmitting || selectedState === LightState.UNKNOWN}
        className={`w-full py-3 px-4 rounded-lg font-medium flex items-center justify-center space-x-2 transition-all ${
          selectedState === LightState.UNKNOWN || isSubmitting
            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
            : 'bg-blue-600 text-white hover:bg-blue-700 active:scale-95'
        }`}
      >
        {submitStatus === 'idle' && (
          <>
            <Send className="w-5 h-5" />
            <span>{isSubmitting ? 'Submitting...' : 'Submit Observation'}</span>
          </>
        )}
        {submitStatus === 'success' && (
          <>
            <CheckCircle className="w-5 h-5" />
            <span>Submitted Successfully!</span>
          </>
        )}
        {submitStatus === 'error' && (
          <>
            <XCircle className="w-5 h-5" />
            <span>Submission Failed</span>
          </>
        )}
      </button>
    </div>
  );
};
