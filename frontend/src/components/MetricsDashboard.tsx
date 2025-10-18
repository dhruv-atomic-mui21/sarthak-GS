import React from 'react';
import { Activity, Wifi, Send, Download, Clock, WifiOff } from 'lucide-react';
import { useGreenSync } from '../context/GreenSyncContext';

export const MetricsDashboard: React.FC = () => {
  const { networkMetrics } = useGreenSync();

  const getStatusColor = () => {
    switch (networkMetrics.websocket_status) {
      case 'connected':
        return 'text-green-600 bg-green-50';
      case 'connecting':
        return 'text-yellow-600 bg-yellow-50';
      default:
        return 'text-red-600 bg-red-50';
    }
  };

  const getStatusIcon = () => {
    switch (networkMetrics.websocket_status) {
      case 'connected':
        return <Wifi className="w-5 h-5" />;
      case 'connecting':
        return <Activity className="w-5 h-5 animate-pulse" />;
      default:
        return <WifiOff className="w-5 h-5" />;
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 space-y-6">
      <div>
        <h3 className="text-lg font-bold text-slate-800 mb-2">Network Statistics</h3>
        <p className="text-sm text-slate-500">Real-time performance metrics</p>
      </div>

      <div className={`flex items-center space-x-3 p-4 rounded-lg ${getStatusColor()}`}>
        {getStatusIcon()}
        <div>
          <div className="font-medium capitalize">{networkMetrics.websocket_status}</div>
          <div className="text-sm opacity-75">WebSocket Status</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-blue-50 rounded-lg p-4">
          <div className="flex items-center space-x-2 text-blue-600 mb-2">
            <Send className="w-5 h-5" />
            <span className="text-sm font-medium">Sent</span>
          </div>
          <div className="text-2xl font-bold text-slate-800">
            {networkMetrics.observations_sent}
          </div>
          <div className="text-xs text-slate-600 mt-1">observations</div>
        </div>

        <div className="bg-purple-50 rounded-lg p-4">
          <div className="flex items-center space-x-2 text-purple-600 mb-2">
            <Download className="w-5 h-5" />
            <span className="text-sm font-medium">Received</span>
          </div>
          <div className="text-2xl font-bold text-slate-800">
            {networkMetrics.observations_received}
          </div>
          <div className="text-xs text-slate-600 mt-1">observations</div>
        </div>

        <div className="bg-green-50 rounded-lg p-4">
          <div className="flex items-center space-x-2 text-green-600 mb-2">
            <Activity className="w-5 h-5" />
            <span className="text-sm font-medium">Predictions</span>
          </div>
          <div className="text-2xl font-bold text-slate-800">
            {networkMetrics.predictions_fetched}
          </div>
          <div className="text-xs text-slate-600 mt-1">requests</div>
        </div>

        <div className="bg-orange-50 rounded-lg p-4">
          <div className="flex items-center space-x-2 text-orange-600 mb-2">
            <Clock className="w-5 h-5" />
            <span className="text-sm font-medium">Latency</span>
          </div>
          <div className="text-2xl font-bold text-slate-800">
            {Math.round(networkMetrics.average_latency_ms)}
          </div>
          <div className="text-xs text-slate-600 mt-1">milliseconds</div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200">
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-600">Connected Peers</span>
          <span className="font-semibold text-slate-800">
            {networkMetrics.connected_peers}
          </span>
        </div>
      </div>
    </div>
  );
};
