import React, { useState } from 'react';
import { Settings, Bell, MapPin, Wifi, Save } from 'lucide-react';
import { useGreenSync } from '../context/GreenSyncContext';

export const SettingsPanel: React.FC = () => {
  const { isTracking, startTracking, stopTracking } = useGreenSync();
  const [notifications, setNotifications] = useState(true);
  const [highAccuracy, setHighAccuracy] = useState(true);
  const [autoSubmit, setAutoSubmit] = useState(false);
  const [p2pEnabled, setP2pEnabled] = useState(true);

  const handleTrackingToggle = async () => {
    if (isTracking) {
      stopTracking();
    } else {
      try {
        await startTracking();
      } catch (error) {
        console.error('Failed to start tracking:', error);
        alert('Failed to start tracking. Please enable location permissions.');
      }
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 space-y-6">
      <div>
        <div className="flex items-center space-x-2 mb-2">
          <Settings className="w-5 h-5 text-slate-700" />
          <h3 className="text-lg font-bold text-slate-800">Settings</h3>
        </div>
        <p className="text-sm text-slate-500">Configure GreenSync preferences</p>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between py-3 border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <MapPin className="w-5 h-5 text-slate-600" />
            <div>
              <div className="font-medium text-slate-700">Location Tracking</div>
              <div className="text-xs text-slate-500">Enable GPS tracking for nearby intersections</div>
            </div>
          </div>
          <button
            onClick={handleTrackingToggle}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              isTracking ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                isTracking ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between py-3 border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <Bell className="w-5 h-5 text-slate-600" />
            <div>
              <div className="font-medium text-slate-700">Notifications</div>
              <div className="text-xs text-slate-500">Get alerts for signal changes</div>
            </div>
          </div>
          <button
            onClick={() => setNotifications(!notifications)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              notifications ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                notifications ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between py-3 border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <MapPin className="w-5 h-5 text-slate-600" />
            <div>
              <div className="font-medium text-slate-700">High Accuracy GPS</div>
              <div className="text-xs text-slate-500">Use more battery for better accuracy</div>
            </div>
          </div>
          <button
            onClick={() => setHighAccuracy(!highAccuracy)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              highAccuracy ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                highAccuracy ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between py-3 border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <Wifi className="w-5 h-5 text-slate-600" />
            <div>
              <div className="font-medium text-slate-700">P2P Networking</div>
              <div className="text-xs text-slate-500">Connect with nearby devices</div>
            </div>
          </div>
          <button
            onClick={() => setP2pEnabled(!p2pEnabled)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              p2pEnabled ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                p2pEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between py-3">
          <div className="flex items-center space-x-3">
            <Save className="w-5 h-5 text-slate-600" />
            <div>
              <div className="font-medium text-slate-700">Auto-Submit Observations</div>
              <div className="text-xs text-slate-500">Automatically submit detected signals</div>
            </div>
          </div>
          <button
            onClick={() => setAutoSubmit(!autoSubmit)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              autoSubmit ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                autoSubmit ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200">
        <div className="text-xs text-slate-500 space-y-1">
          <p>
            <strong>Note:</strong> Location data is used only for providing traffic signal predictions
            and is never shared without your consent.
          </p>
        </div>
      </div>
    </div>
  );
};
