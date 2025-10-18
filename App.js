import React, { useState, useEffect } from 'react';
import './App.css'; // Optional CSS for styling

function App() {
  const [intersections, setIntersections] = useState({});
  const [predictions, setPredictions] = useState({});

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch status
        const statusResponse = await fetch('/status');
        const statusData = await statusResponse.json();
        const storage = statusData.storage || {};
        setIntersections(storage);

        // Fetch predictions for each intersection
        const preds = {};
        for (const id in storage) {
          const predResponse = await fetch(`/predict/${id}`);
          const predData = await predResponse.json();
          preds[id] = predData;
        }
        setPredictions(preds);
      } catch (error) {
        console.error('Error fetching data:', error);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 1000); // Poll every 1s
    return () => clearInterval(interval);
  }, []);

  const getSpeedRecommendation = (residual) => {
    if (residual === null) return 'No data';
    return residual < 10 ? 'Speed up!' : 'Normal speed';
  };

  const getPhaseColor = (phase) => {
    switch (phase) {
      case 'green': return 'green';
      case 'yellow': return 'yellow';
      case 'red': return 'red';
      default: return 'gray';
    }
  };

  return (
    <div className="App">
      <h1>Live Intersection Map</h1>
      <div className="intersections">
        {Object.keys(intersections).map(id => {
          const events = intersections[id];
          const latestEvent = events[events.length - 1];
          const pred = predictions[id] || {};
          return (
            <div key={id} className="intersection">
              <h2>Intersection {id}</h2>
              <div className="map">
                <div
                  className="light"
                  style={{ backgroundColor: getPhaseColor(latestEvent?.phase) }}
                >
                  {latestEvent?.phase}
                </div>
              </div>
              <div className="timer">
                Timer: {latestEvent?.remaining_time || 'N/A'}s
              </div>
              <div className="prediction">
                Residual Time: {pred.residual_time ? `${pred.residual_time.toFixed(1)}s` : 'N/A'}
                <br />
                Confidence: {pred.confidence ? `${(pred.confidence * 100).toFixed(1)}%` : 'N/A'}
              </div>
              <div className="recommendation">
                {getSpeedRecommendation(pred.residual_time)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default App;
