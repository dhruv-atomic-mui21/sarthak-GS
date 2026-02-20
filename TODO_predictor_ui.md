# TODO: Update Predictor and UI for Rolling Average Predictions

## Overview
Update backend predictor to use rolling average of last N=5 cycles, add explanation output. Adjust frontend to display live map with timers, speed recommendations, and confidence.

## Steps

1. **Update Predictor (backend/predictor.py)**:
   - Modify predict() to compute average cycle length from last N=5 green events only.
   - Add 'explanation' string to return dict (e.g., "Rolling average of last X cycles: Ys").
   - Adjust confidence calculation based on available cycles.

2. **Update Backend Response (backend/app.py)**:
   - In /predict/<intersection_id>, map predictor output to include 'explanation' in JSON.

3. **Enhance Frontend Components**:
   - **IntersectionCard.tsx**: Ensure speed recommendation only shows if confidence > 0.7; display explanation prominently.
   - **MapView.tsx**: Add live timer overlays on markers (e.g., countdown text); color markers based on prediction confidence.
   - **GreenSyncContext.tsx**: Ensure polling updates predictions every 5s; handle explanation in PredictionResponse.

4. **Testing**:
   - Run backend and frontend; ingest sample data (e.g., via /ingest).
   - Verify map shows live intersections with timers; card shows countdown, speed, confidence, explanation.
   - Check polling updates UI in real-time.

## Progress
- [ ] Step 1: Update predictor
- [ ] Step 2: Update backend response
- [ ] Step 3: Enhance frontend components
- [ ] Step 4: Testing
