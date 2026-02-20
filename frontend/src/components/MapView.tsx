import React, { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, Navigation, Zap } from 'lucide-react';
import { useGreenSync } from '../context/GreenSyncContext';
import { LightState } from '../types/greensync';
import 'leaflet/dist/leaflet.css';

// Fix for default markers in react-leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const createCustomIcon = (state?: LightState, isSelected = false) => {
  const getColor = (state?: LightState): string => {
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

  const color = getColor(state);
  const size = isSelected ? 32 : 24;

  return L.divIcon({
    html: `
      <div style="
        width: ${size}px;
        height: ${size}px;
        background-color: ${color};
        border: 3px solid white;
        border-radius: 50%;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        display: flex;
        align-items: center;
        justify-content: center;
        ${isSelected ? 'animation: pulse 2s infinite;' : ''}
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
        </svg>
      </div>
      <style>
        @keyframes pulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.1); }
          100% { transform: scale(1); }
        }
      </style>
    `,
    className: 'custom-intersection-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

const MapController: React.FC<{ center?: [number, number] }> = ({ center }) => {
  const map = useMap();

  useEffect(() => {
    if (center) {
      map.setView(center, 15);
    }
  }, [center, map]);

  return null;
};

export const MapView: React.FC = () => {
  const { currentLocation, nearbyIntersections, routeIntersections, selectIntersection, selectedIntersection } =
    useGreenSync();
  const [mapCenter, setMapCenter] = useState<[number, number]>([23.0225, 72.5714]); // Default to Ahmedabad

  useEffect(() => {
    if (currentLocation) {
      setMapCenter([currentLocation.lat, currentLocation.lon]);
    }
  }, [currentLocation]);

  const userIcon = L.divIcon({
    html: `
      <div style="
        width: 32px;
        height: 32px;
        background-color: #3b82f6;
        border: 3px solid white;
        border-radius: 50%;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        display: flex;
        align-items: center;
        justify-content: center;
        animation: pulse 2s infinite;
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
        </svg>
      </div>
      <style>
        @keyframes pulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.1); }
          100% { transform: scale(1); }
        }
      </style>
    `,
    className: 'custom-user-marker',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

  return (
    <div className="relative w-full h-full bg-slate-50 rounded-xl overflow-hidden">
      <MapContainer
        center={mapCenter}
        zoom={13}
        style={{ height: '100%', width: '100%' }}
        className="z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapController center={mapCenter} />

        {currentLocation && (
          <Marker position={[currentLocation.lat, currentLocation.lon]} icon={userIcon}>
            <Popup>
              <div className="text-center">
                <Navigation className="w-5 h-5 mx-auto mb-2 text-blue-600" />
                <p className="font-medium">You are here</p>
                <p className="text-sm text-slate-600">
                  {currentLocation.lat.toFixed(4)}, {currentLocation.lon.toFixed(4)}
                </p>
              </div>
            </Popup>
          </Marker>
        )}

        {nearbyIntersections.map((intersection) => {
          const isSelected = selectedIntersection?.id === intersection.id;
          const icon = createCustomIcon(intersection.current_state, isSelected);

          return (
            <Marker
              key={intersection.id}
              position={[intersection.location.lat, intersection.location.lon]}
              icon={icon}
              eventHandlers={{
                click: () => selectIntersection(intersection),
              }}
            >
              <Popup>
                <div className="min-w-[200px]">
                  <h3 className="font-bold text-slate-800 mb-2">
                    Intersection {intersection.id.slice(0, 8)}
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center space-x-2">
                      <MapPin className="w-4 h-4 text-slate-500" />
                      <span>
                        {intersection.location.lat.toFixed(4)}, {intersection.location.lon.toFixed(4)}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Zap className="w-4 h-4 text-slate-500" />
                      <span>Avg Cycle: {Math.round(intersection.avg_cycle_seconds)}s</span>
                    </div>
                    {intersection.current_state !== undefined && (
                      <div className="flex items-center space-x-2">
                        <div
                          className={`w-3 h-3 rounded-full ${
                            intersection.current_state === LightState.RED
                              ? 'bg-red-500'
                              : intersection.current_state === LightState.YELLOW
                              ? 'bg-yellow-500'
                              : 'bg-green-500'
                          }`}
                        />
                        <span>
                          {intersection.current_state === LightState.RED
                            ? 'Red'
                            : intersection.current_state === LightState.YELLOW
                            ? 'Yellow'
                            : 'Green'}
                          {intersection.confidence !== undefined &&
                            ` (${Math.round(intersection.confidence * 100)}%)`}
                        </span>
                      </div>
                    )}
                    {/* Live Timer Overlay */}
                    {intersection.current_state !== undefined && (
                      <div className="text-center bg-blue-50 rounded p-2 mt-2">
                        <div className="text-xs text-slate-600">Live Timer</div>
                        <div className="text-lg font-bold text-blue-600">
                          {intersection.current_state === LightState.GREEN ? 'GO' : 'STOP'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* Route Line */}
        {routeIntersections.length > 1 && (
          <Polyline
            positions={routeIntersections.map((i) => [i.location.lat, i.location.lon])}
            pathOptions={{ color: 'blue', weight: 4, opacity: 0.7 }}
          />
        )}

        {/* Route Intersections */}
        {routeIntersections.map((intersection, index) => {
          const isSelected = selectedIntersection?.id === intersection.id;
          const icon = createCustomIcon(intersection.current_state, isSelected);

          return (
            <Marker
              key={`route-${intersection.id}`}
              position={[intersection.location.lat, intersection.location.lon]}
              icon={icon}
              eventHandlers={{
                click: () => selectIntersection(intersection),
              }}
            >
              <Popup>
                <div className="min-w-[200px]">
                  <h3 className="font-bold text-slate-800 mb-2">
                    Route Intersection {index + 1} - {intersection.id.slice(0, 8)}
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center space-x-2">
                      <MapPin className="w-4 h-4 text-slate-500" />
                      <span>
                        {intersection.location.lat.toFixed(4)}, {intersection.location.lon.toFixed(4)}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Zap className="w-4 h-4 text-slate-500" />
                      <span>Avg Cycle: {Math.round(intersection.avg_cycle_seconds)}s</span>
                    </div>
                    {intersection.current_state !== undefined && (
                      <div className="flex items-center space-x-2">
                        <div
                          className={`w-3 h-3 rounded-full ${
                            intersection.current_state === LightState.RED
                              ? 'bg-red-500'
                              : intersection.current_state === LightState.YELLOW
                              ? 'bg-yellow-500'
                              : 'bg-green-500'
                          }`}
                        />
                        <span>
                          {intersection.current_state === LightState.RED
                            ? 'Red'
                            : intersection.current_state === LightState.YELLOW
                            ? 'Yellow'
                            : 'Green'}
                          {intersection.confidence !== undefined &&
                            ` (${Math.round(intersection.confidence * 100)}%)`}
                        </span>
                      </div>
                    )}
                    {/* Live Timer Overlay */}
                    {intersection.current_state !== undefined && (
                      <div className="text-center bg-blue-50 rounded p-2 mt-2">
                        <div className="text-xs text-slate-600">Live Timer</div>
                        <div className="text-lg font-bold text-blue-600">
                          {intersection.current_state === LightState.GREEN ? 'GO' : 'STOP'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {/* Legend */}
      <div className="absolute top-4 left-4 bg-white rounded-lg shadow-lg p-3 z-40">
        <div className="flex items-center space-x-3 text-sm">
          <div className="flex items-center space-x-1">
            <div className="w-3 h-3 rounded-full bg-red-500"></div>
            <span className="text-slate-600">Red</span>
          </div>
          <div className="flex items-center space-x-1">
            <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
            <span className="text-slate-600">Yellow</span>
          </div>
          <div className="flex items-center space-x-1">
            <div className="w-3 h-3 rounded-full bg-green-500"></div>
            <span className="text-slate-600">Green</span>
          </div>
        </div>
      </div>

      {/* Status */}
      {nearbyIntersections.length > 0 && (
        <div className="absolute bottom-4 left-4 bg-white rounded-lg shadow-lg px-4 py-2 z-40">
          <div className="text-sm font-medium text-slate-700">
            {nearbyIntersections.length} intersection{nearbyIntersections.length !== 1 ? 's' : ''} nearby
          </div>
        </div>
      )}

      {!currentLocation && (
        <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-8 text-center max-w-sm mx-4">
            <Navigation className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-slate-700 mb-2">Location Required</h3>
            <p className="text-slate-600 mb-4">
              Please enable location services to see nearby traffic signals and get real-time predictions.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition-colors"
            >
              Refresh Location
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
