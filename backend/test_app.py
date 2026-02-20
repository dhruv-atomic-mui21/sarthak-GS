"""
Comprehensive Test Suite for GreenSync Enhanced Architecture.

Tests all 4 phases:
- Phase 1: Dynamic Graph & A* Routing
- Phase 2: Optical Flow Vision
- Phase 3: Composite Prediction & Corridor Analysis
- Phase 4: Integration Tests

Run with: python -m pytest test_app.py -v
"""

import unittest
from datetime import datetime, timedelta
from collections import deque
import json

# Import application modules
from graph import (
    a_star, find_nearest_intersection, compute_route_etas,
    dynamic_edge_weight, get_signal_wait_penalty,
    calculate_corridor_velocity, get_all_corridor_statuses,
    haversine_distance, INTERSECTIONS, GRAPH, CORRIDORS
)
from predictor import (
    predict, composite_predict, get_current_phase,
    predict_arrival_state, HISTORICAL_PATTERNS
)

# Import vision modules (with fallback for missing OpenCV)
try:
    from vision.optical_flow_tracker import (
        OpticalFlowTracker, SimulatedOpticalFlowTracker,
        TrackingStatus, create_tracker, OPENCV_AVAILABLE
    )
    from vision.detector import (
        StabilizedDetector, LightState, SimulatedSignalGenerator,
        create_intersection_simulators
    )
    VISION_AVAILABLE = True
except ImportError as e:
    print(f"Vision modules not available: {e}")
    VISION_AVAILABLE = False


class TestDynamicGraph(unittest.TestCase):
    """Phase 1: Test dynamic graph routing."""
    
    def setUp(self):
        """Set up test storage with sample data."""
        self.storage = {}
        
        # Add sample events for intersections
        for intersection_id in INTERSECTIONS:
            self.storage[intersection_id] = deque(maxlen=10)
            
            # Add a green phase event
            self.storage[intersection_id].append({
                'timestamp': datetime.now() - timedelta(seconds=30),
                'intersection_id': intersection_id,
                'phase': 'green',
                'remaining_time': 20,
                'event_type': 'SPaT_update'
            })
    
    def test_graph_structure(self):
        """Test that graph is properly built."""
        self.assertIn('ahmedabad_1', GRAPH)
        self.assertIn('ahmedabad_2', GRAPH)
        self.assertTrue(len(GRAPH) > 0)
        
        # Check edges exist
        for node, edges in GRAPH.items():
            self.assertIsInstance(edges, dict)
    
    def test_haversine_distance(self):
        """Test distance calculation."""
        # Same point should have zero distance
        dist = haversine_distance(23.0, 72.5, 23.0, 72.5)
        self.assertEqual(dist, 0)
        
        # Known distance (approximately)
        dist = haversine_distance(23.0, 72.5, 23.1, 72.5)
        self.assertTrue(10 < dist < 15)  # ~11 km for 0.1 degree latitude
    
    def test_a_star_static(self):
        """Test A* with static weights."""
        path = a_star('ahmedabad_1', 'ahmedabad_3', storage=None, use_dynamic_weights=False)
        
        self.assertIsNotNone(path)
        self.assertEqual(path[0], 'ahmedabad_1')
        self.assertEqual(path[-1], 'ahmedabad_3')
    
    def test_a_star_dynamic(self):
        """Test A* with dynamic signal-based weights."""
        path = a_star('ahmedabad_1', 'ahmedabad_3', storage=self.storage, use_dynamic_weights=True)
        
        self.assertIsNotNone(path)
        self.assertEqual(path[0], 'ahmedabad_1')
        self.assertEqual(path[-1], 'ahmedabad_3')
    
    def test_signal_wait_penalty_green(self):
        """Test that green phase has no wait penalty."""
        # Set up green light
        self.storage['ahmedabad_1'][-1]['phase'] = 'green'
        self.storage['ahmedabad_1'][-1]['remaining_time'] = 25
        
        penalty = get_signal_wait_penalty('ahmedabad_1', self.storage)
        self.assertEqual(penalty, 0.0)
    
    def test_signal_wait_penalty_red(self):
        """Test that red phase has wait penalty."""
        # Set up red light
        self.storage['ahmedabad_1'][-1]['phase'] = 'red'
        self.storage['ahmedabad_1'][-1]['remaining_time'] = 30
        
        penalty = get_signal_wait_penalty('ahmedabad_1', self.storage)
        self.assertEqual(penalty, 30)
    
    def test_dynamic_edge_weight(self):
        """Test dynamic edge weight calculation."""
        # With green light (no penalty)
        self.storage['ahmedabad_2'][-1]['phase'] = 'green'
        weight_green = dynamic_edge_weight('ahmedabad_1', 'ahmedabad_2', self.storage)
        
        # With red light (penalty)
        self.storage['ahmedabad_2'][-1]['phase'] = 'red'
        self.storage['ahmedabad_2'][-1]['remaining_time'] = 30
        weight_red = dynamic_edge_weight('ahmedabad_1', 'ahmedabad_2', self.storage)
        
        # Red should have higher cost
        self.assertGreater(weight_red, weight_green)
    
    def test_find_nearest_intersection(self):
        """Test finding nearest intersection."""
        # Near ahmedabad_1
        nearest = find_nearest_intersection(23.0258, 72.6000)
        self.assertEqual(nearest, 'ahmedabad_1')
    
    def test_compute_route_etas(self):
        """Test ETA computation for route."""
        path = ['ahmedabad_1', 'ahmedabad_5', 'ahmedabad_3']
        etas = compute_route_etas(path, self.storage)
        
        self.assertEqual(len(etas), 3)
        self.assertIn('ahmedabad_1', etas)
        
        # First intersection should have position 1
        self.assertEqual(etas['ahmedabad_1']['position_in_route'], 1)
        
        # Check ETA increases along route
        prev_eta = 0
        for intersection_id in path:
            current_eta = etas[intersection_id]['eta_seconds']
            self.assertGreaterEqual(current_eta, prev_eta)
            prev_eta = current_eta


class TestCorridorAnalysis(unittest.TestCase):
    """Phase 1: Test corridor velocity and green wave detection."""
    
    def setUp(self):
        """Set up corridor test data."""
        self.storage = {}
        
        for intersection_id in INTERSECTIONS:
            self.storage[intersection_id] = deque(maxlen=10)
            self.storage[intersection_id].append({
                'timestamp': datetime.now(),
                'intersection_id': intersection_id,
                'phase': 'red',
                'remaining_time': 30,
                'event_type': 'SPaT_update'
            })
    
    def test_corridor_all_red(self):
        """Test corridor velocity when all lights are red."""
        result = calculate_corridor_velocity('main_corridor', self.storage)
        
        self.assertEqual(result['velocity'], 0.0)
        self.assertFalse(result['is_synchronized'])
        self.assertEqual(result['green_count'], 0)
    
    def test_corridor_all_green(self):
        """Test corridor velocity when all lights are green (green wave)."""
        # Set all main_corridor lights to green
        for intersection_id in CORRIDORS['main_corridor']:
            self.storage[intersection_id][-1]['phase'] = 'green'
        
        result = calculate_corridor_velocity('main_corridor', self.storage)
        
        self.assertEqual(result['velocity'], 1.0)
        self.assertTrue(result['is_synchronized'])
        self.assertEqual(result['green_count'], len(CORRIDORS['main_corridor']))
    
    def test_corridor_partial_green(self):
        """Test corridor velocity with partial green lights."""
        # Set 2 out of 3 to green
        corridor = CORRIDORS['main_corridor']
        self.storage[corridor[0]][-1]['phase'] = 'green'
        self.storage[corridor[1]][-1]['phase'] = 'green'
        
        result = calculate_corridor_velocity('main_corridor', self.storage)
        
        self.assertAlmostEqual(result['velocity'], 2/3, places=2)
        self.assertFalse(result['is_synchronized'])  # < 80%
    
    def test_get_all_corridor_statuses(self):
        """Test getting all corridor statuses."""
        statuses = get_all_corridor_statuses(self.storage)
        
        self.assertIn('main_corridor', statuses)
        self.assertIn('stadium_route', statuses)
        
        for name, status in statuses.items():
            self.assertIn('velocity', status)
            self.assertIn('is_synchronized', status)


class TestCompositePredictor(unittest.TestCase):
    """Phase 3: Test composite prediction engine."""
    
    def setUp(self):
        """Set up predictor test data."""
        self.storage = {}
        
        # Create cycling data for ahmedabad_1
        self.storage['ahmedabad_1'] = deque(maxlen=10)
        base_time = datetime.now() - timedelta(minutes=10)
        
        # Simulate 5 complete cycles (60s each)
        for i in range(5):
            self.storage['ahmedabad_1'].append({
                'timestamp': base_time + timedelta(seconds=i * 60),
                'intersection_id': 'ahmedabad_1',
                'phase': 'green',
                'remaining_time': 25,
                'event_type': 'SPaT_update'
            })
    
    def test_basic_predict(self):
        """Test basic rolling average prediction."""
        result = predict('ahmedabad_1', self.storage)
        
        self.assertIn('residual_time', result)
        self.assertIn('confidence', result)
        self.assertIn('explanation', result)
    
    def test_predict_insufficient_data(self):
        """Test prediction with insufficient data."""
        result = predict('nonexistent_intersection', self.storage)
        
        self.assertIsNone(result['residual_time'])
        self.assertEqual(result['confidence'], 0.0)
    
    def test_composite_predict(self):
        """Test composite prediction blending."""
        result = composite_predict('ahmedabad_1', self.storage, alpha=0.3)
        
        self.assertIn('residual_time', result)
        self.assertIn('source', result)
        self.assertIn('historical_component', result)
        self.assertIn('realtime_component', result)
        
        # Should indicate composite source when real-time available
        self.assertEqual(result['source'], 'composite')
    
    def test_composite_predict_historical_only(self):
        """Test composite prediction with no real-time data."""
        result = composite_predict('nonexistent', self.storage, alpha=0.3)
        
        self.assertEqual(result['source'], 'historical')
        self.assertIsNotNone(result['residual_time'])
        self.assertEqual(result['confidence'], 0.3)
    
    def test_get_current_phase(self):
        """Test getting current phase."""
        self.storage['ahmedabad_1'][-1]['phase'] = 'red'
        self.storage['ahmedabad_1'][-1]['remaining_time'] = 15
        
        result = get_current_phase('ahmedabad_1', self.storage)
        
        self.assertEqual(result['phase'], 'red')
        self.assertEqual(result['remaining_time'], 15)
    
    def test_predict_arrival_state_green(self):
        """Test arrival prediction when we'll make the green."""
        self.storage['ahmedabad_1'][-1]['phase'] = 'green'
        self.storage['ahmedabad_1'][-1]['remaining_time'] = 20
        
        result = predict_arrival_state('ahmedabad_1', self.storage, arrival_seconds=10)
        
        self.assertEqual(result['predicted_phase'], 'green')
        self.assertEqual(result['recommendation'], 'maintain_speed')
    
    def test_predict_arrival_state_red(self):
        """Test arrival prediction when we'll hit red."""
        self.storage['ahmedabad_1'][-1]['phase'] = 'green'
        self.storage['ahmedabad_1'][-1]['remaining_time'] = 5
        
        result = predict_arrival_state('ahmedabad_1', self.storage, arrival_seconds=15)
        
        self.assertEqual(result['predicted_phase'], 'red')
        self.assertEqual(result['recommendation'], 'slow_down')


@unittest.skipUnless(VISION_AVAILABLE, "Vision modules not available")
class TestOpticalFlowTracker(unittest.TestCase):
    """Phase 2: Test optical flow tracking."""
    
    def test_simulated_tracker_init(self):
        """Test simulated tracker initialization."""
        tracker = SimulatedOpticalFlowTracker()
        
        self.assertEqual(tracker.get_status(), TrackingStatus.UNINITIALIZED)
    
    def test_simulated_tracker_tracking(self):
        """Test simulated tracker can track."""
        import numpy as np
        
        tracker = SimulatedOpticalFlowTracker()
        
        # Create dummy frame
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        
        # Initialize tracking
        point = tracker.initialize_tracking(frame, (320, 120, 30, 80))
        
        self.assertEqual(tracker.get_status(), TrackingStatus.TRACKING)
        self.assertIsNotNone(point)
        
        # Update tracking
        new_pos = tracker.update(frame, simulated_offset=(1.0, 0.5))
        
        self.assertIsNotNone(new_pos)
        self.assertEqual(tracker.get_frames_tracked(), 1)
    
    def test_create_tracker_simulation(self):
        """Test creating simulated tracker."""
        tracker = create_tracker(use_simulation=True)
        
        self.assertIsInstance(tracker, SimulatedOpticalFlowTracker)


@unittest.skipUnless(VISION_AVAILABLE, "Vision modules not available")
class TestStabilizedDetector(unittest.TestCase):
    """Phase 2: Test stabilized detector."""
    
    def test_detector_simulation_mode(self):
        """Test detector in simulation mode."""
        import numpy as np
        
        detector = StabilizedDetector(detection_interval=5, use_simulation=True)
        
        # Create dummy frame
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        
        result = detector.process_frame(frame)
        
        self.assertIn(result.state, [LightState.RED, LightState.GREEN, LightState.YELLOW])
        self.assertTrue(result.confidence >= 0)
    
    def test_detector_stability(self):
        """Test that detector provides stable readings."""
        import numpy as np
        
        detector = StabilizedDetector(detection_interval=5, use_simulation=True)
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        
        # Process multiple frames
        states = []
        for _ in range(10):
            result = detector.process_frame(frame)
            states.append(result.state)
        
        # Should have mostly consistent readings
        self.assertTrue(len(set(states)) <= 2)


@unittest.skipUnless(VISION_AVAILABLE, "Vision modules not available")
class TestSimulatedSignalGenerator(unittest.TestCase):
    """Phase 2: Test simulated signal generation."""
    
    def test_generator_creates_valid_state(self):
        """Test signal generator outputs valid state."""
        gen = SimulatedSignalGenerator('test_intersection', cycle_seconds=60)
        
        state = gen.get_current_state()
        
        self.assertEqual(state['intersection_id'], 'test_intersection')
        self.assertIn(state['phase'], ['green', 'yellow', 'red'])
        self.assertTrue(0 <= state['remaining_time'] <= 60)
        self.assertTrue(0 <= state['confidence'] <= 1)
    
    def test_generator_timing(self):
        """Test that generator follows cycle timing."""
        gen = SimulatedSignalGenerator('test', cycle_seconds=60)
        
        # Get initial state
        state1 = gen.get_current_state()
        remaining1 = state1['remaining_time']
        
        # Wait a tiny bit and check remaining decreases or phase changes
        import time
        time.sleep(0.1)
        state2 = gen.get_current_state()
        
        # Either remaining decreased or phase changed
        if state1['phase'] == state2['phase']:
            self.assertLessEqual(state2['remaining_time'], remaining1)
    
    def test_create_intersection_simulators(self):
        """Test factory function for multiple simulators."""
        intersection_ids = ['a', 'b', 'c', 'd']
        simulators = create_intersection_simulators(intersection_ids)
        
        self.assertEqual(len(simulators), 4)
        
        for id in intersection_ids:
            self.assertIn(id, simulators)
            state = simulators[id].get_current_state()
            self.assertEqual(state['intersection_id'], id)


class TestRouteRerouting(unittest.TestCase):
    """Integration test: Verify rerouting behavior when signals change."""
    
    def setUp(self):
        """Set up routing scenario."""
        self.storage = {}
        
        for intersection_id in INTERSECTIONS:
            self.storage[intersection_id] = deque(maxlen=10)
            self.storage[intersection_id].append({
                'timestamp': datetime.now(),
                'intersection_id': intersection_id,
                'phase': 'green',
                'remaining_time': 25,
                'event_type': 'SPaT_update'
            })
    
    def test_route_changes_with_red_light(self):
        """Test that routes may change when a key intersection goes red."""
        # Get initial route when all green
        path_all_green = a_star('ahmedabad_1', 'ahmedabad_3', 
                                storage=self.storage, use_dynamic_weights=True)
        
        # Now set a key intersection on the route to red with long wait
        if len(path_all_green) > 1:
            middle_intersection = path_all_green[len(path_all_green) // 2]
            self.storage[middle_intersection][-1]['phase'] = 'red'
            self.storage[middle_intersection][-1]['remaining_time'] = 60  # Long wait
        
        # Get new route
        path_with_red = a_star('ahmedabad_1', 'ahmedabad_3',
                               storage=self.storage, use_dynamic_weights=True)
        
        # Routes should both be valid
        self.assertIsNotNone(path_all_green)
        self.assertIsNotNone(path_with_red)
        
        # Start and end should be same
        self.assertEqual(path_all_green[0], path_with_red[0])
        self.assertEqual(path_all_green[-1], path_with_red[-1])


class TestIntegration(unittest.TestCase):
    """Integration tests combining multiple components."""
    
    def test_full_routing_flow(self):
        """Test complete routing flow from coordinates to ETAs."""
        storage = {}
        
        # Set up signal data
        for intersection_id in INTERSECTIONS:
            storage[intersection_id] = deque(maxlen=10)
            storage[intersection_id].append({
                'timestamp': datetime.now(),
                'intersection_id': intersection_id,
                'phase': 'green',
                'remaining_time': 20,
                'event_type': 'SPaT_update'
            })
        
        # Step 1: Find nearest intersections
        start = find_nearest_intersection(23.025, 72.600)
        end = find_nearest_intersection(23.060, 72.580)
        
        self.assertIsNotNone(start)
        self.assertIsNotNone(end)
        
        # Step 2: Compute route
        path = a_star(start, end, storage=storage, use_dynamic_weights=True)
        
        self.assertIsNotNone(path)
        self.assertTrue(len(path) >= 1)
        
        # Step 3: Compute ETAs
        etas = compute_route_etas(path, storage)
        
        self.assertEqual(len(etas), len(path))
        
        # Step 4: Get corridor status
        corridor_status = get_all_corridor_statuses(storage)
        
        self.assertIsNotNone(corridor_status)
        
        # Step 5: Verify predictions available
        for intersection_id in path:
            prediction = composite_predict(intersection_id, storage)
            self.assertIn('residual_time', prediction)


if __name__ == '__main__':
    unittest.main()
