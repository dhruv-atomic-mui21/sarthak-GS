import React, { useState } from 'react';
import { Map, List, Settings, BarChart3, Navigation } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { GreenSyncProvider, useGreenSync } from './context/GreenSyncContext';
import { MapView } from './components/MapView';
import { IntersectionCard } from './components/IntersectionCard';
import { ObservationPanel } from './components/ObservationPanel';
import { MetricsDashboard } from './components/MetricsDashboard';
import { SettingsPanel } from './components/SettingsPanel';

type TabType = 'map' | 'list' | 'metrics' | 'settings';

const AppContent: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabType>('map');
  const { nearbyIntersections, selectedIntersection, isTracking } = useGreenSync();

  const tabs = [
    { id: 'map' as TabType, label: 'Map', icon: Map },
    { id: 'list' as TabType, label: 'List', icon: List },
    { id: 'metrics' as TabType, label: 'Metrics', icon: BarChart3 },
    { id: 'settings' as TabType, label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <header className="bg-white shadow-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="bg-gradient-to-br from-green-500 to-emerald-600 p-2 rounded-lg">
                <Navigation className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-800">GreenSync</h1>
                <p className="text-sm text-slate-500">Smart Traffic Signal Predictions</p>
              </div>
            </div>
            <div
              className={`flex items-center space-x-2 px-4 py-2 rounded-full ${
                isTracking
                  ? 'bg-green-50 text-green-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <div
                className={`w-2 h-2 rounded-full ${
                  isTracking ? 'bg-green-500 animate-pulse' : 'bg-slate-400'
                }`}
              ></div>
              <span className="text-sm font-medium">
                {isTracking ? 'Tracking Active' : 'Tracking Inactive'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 mb-6">
          <nav className="flex space-x-1 p-2">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 flex items-center justify-center space-x-2 py-3 px-4 rounded-lg font-medium transition-all ${
                    activeTab === tab.id
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="grid grid-cols-1 lg:grid-cols-3 gap-6"
          >
            {activeTab === 'map' && (
              <>
                <motion.div
                  className="lg:col-span-2 bg-white rounded-xl shadow-lg overflow-hidden h-[600px]"
                  initial={{ scale: 0.95 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.3 }}
                >
                  <MapView />
                </motion.div>
                <div className="space-y-6">
                  {selectedIntersection && (
                    <motion.div
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.3 }}
                    >
                      <IntersectionCard intersection={selectedIntersection} />
                    </motion.div>
                  )}
                  <motion.div
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.3, delay: 0.1 }}
                  >
                    <ObservationPanel />
                  </motion.div>
                </div>
              </>
            )}

            {activeTab === 'list' && (
              <div className="lg:col-span-3 space-y-4">
                {nearbyIntersections.length === 0 ? (
                  <motion.div
                    className="bg-white rounded-xl shadow-lg p-12 text-center"
                    initial={{ scale: 0.9 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.3 }}
                  >
                    <List className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                    <h3 className="text-xl font-bold text-slate-700 mb-2">
                      No Intersections Found
                    </h3>
                    <p className="text-slate-500">
                      Start tracking to discover nearby traffic signals
                    </p>
                  </motion.div>
                ) : (
                  <motion.div
                    className="grid grid-cols-1 md:grid-cols-2 gap-4"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.3 }}
                  >
                    {nearbyIntersections.map((intersection, index) => (
                      <motion.div
                        key={intersection.id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: index * 0.1 }}
                      >
                        <IntersectionCard intersection={intersection} />
                      </motion.div>
                    ))}
                  </motion.div>
                )}
              </div>
            )}

            {activeTab === 'metrics' && (
              <motion.div
                className="lg:col-span-3"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.3 }}
              >
                <MetricsDashboard />
              </motion.div>
            )}

            {activeTab === 'settings' && (
              <motion.div
                className="lg:col-span-3 max-w-2xl mx-auto w-full"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
              >
                <SettingsPanel />
              </motion.div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="mt-12 pb-6">
        <div className="max-w-7xl mx-auto px-4 text-center text-sm text-slate-500">
          <p>GreenSync - Decentralized SPaT Crowdsourcing System</p>
          <p className="mt-1">Real-time traffic signal predictions powered by community data</p>
        </div>
      </footer>
    </div>
  );
};

function App() {
  return (
    <GreenSyncProvider>
      <AppContent />
    </GreenSyncProvider>
  );
}

export default App;
