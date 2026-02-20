# TODO: Add Destination Input and Route Monitoring with AI-Enhanced Routing

## Overview
Add functionality to set a destination, compute route using A* algorithm (inspired by Google Maps' graph theory and pathfinding), and monitor intersections along the route in real-time with dynamic ETA predictions.

## Architectural Integration from Guidance
- **Graph Layer**: Implement intersection graph as weighted directed graph (nodes: intersections, edges: roads with weights based on distance/time).
- **Pathfinding**: Use A* algorithm with Euclidean distance heuristic for optimal routing (admissible and efficient).
- **Intelligence Layer**: Dynamic edge weighting using real-time predictions and historical data for ETA calculations.
- **Localization**: Leverage GNSS for user position, integrate Trilateration concepts if needed.
- **Crowdsourcing**: Use aggregated observations for traffic-aware routing.

## Steps

1. **Implement Graph Data Structure in Backend**:
   - Create intersection graph in backend (e.g., using networkx or custom dict-based graph).
   - Nodes: Intersections with Geo locations.
   - Edges: Connect nearby intersections with weights (initially Euclidean distance, later dynamic based on predictions).
   - Add graph utilities for A* implementation.

2. **Implement A* Pathfinding Algorithm**:
   - Add A* function: f(x) = g(x) + h(x), where h(x) is Euclidean distance to destination.
   - Compute shortest path in terms of intersections from start to end.
   - Return sequence of intersections along route.

3. **Update /route Endpoint with A* Routing**:
   - Replace placeholder: Use A* to compute route based on current location and destination.
   - Return intersections along route, with estimated distances/times.
   - Integrate predictions for dynamic weighting (e.g., adjust edge weights based on current signal states).

4. **Add Dynamic ETA Calculation**:
   - For each route intersection, compute ETA using predictor.py (residual time + travel time).
   - Update route response with ETAs, confidences.
   - Use crowdsourced data (observations) for real-time traffic adjustments.

5. **Update GreenSyncContext for Route Data**:
   - Add routeETAs: Map<string, number> for estimated arrival times.
   - Update setDestination to handle ETAs from backend.
   - Add routePolyline: LatLng[] for map display.

6. **Update RealtimeService for Route Monitoring**:
   - Modify startPollingRouteIntersections: Poll only for route intersections, update ETAs dynamically.
   - Add polling for route-specific predictions and ETAs.

7. **Wire SettingsPanel "Set Destination" Button**:
   - Already has lat/lon inputs and setDestination call.
   - Add validation for route computation success.

8. **Update MapView for Route Visualization**:
   - Display Polyline from backend routePolyline.
   - Show route intersections with ETA overlays.
   - Highlight route vs nearby intersections.

9. **Update IntersectionCard for Route Monitoring**:
   - Add route position (e.g., "Intersection 2 of 5").
   - Show ETA and predicted state at arrival time.
   - Distinguish route intersections in UI.

10. **Integrate Localization Enhancements**:
    - Improve geolocationService with error filtering (inspired by WAAS augmentation).
    - Add Geocoding for destination input (optional: allow address input).

## Progress
- [x] Step 1: Implement Graph Data Structure
- [x] Step 2: Implement A* Algorithm
- [x] Step 3: Add /route endpoint (placeholder, needs A*)
- [x] Step 6: Update realtimeService (basic polling, needs route-specific)
- [x] Step 7: Wire SettingsPanel (done)
- [x] Step 8: Update MapView (Polyline and route intersections done, needs ETAs)
- [x] Step 4: Add Dynamic ETA Calculation
- [ ] Step 9: Update IntersectionCard
- [ ] Step 10: Integrate Localization Enhancements
