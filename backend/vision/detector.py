"""
Stabilized Traffic Light Detector.

Combines HSV-based color detection with optical flow tracking
for stable, continuous traffic light state detection.

When using simulated mode, generates realistic signal state sequences.
"""

import numpy as np
from typing import Optional, Tuple, Dict, Any, List
from dataclasses import dataclass
from enum import Enum
from datetime import datetime
import random

from .optical_flow_tracker import (
    OpticalFlowTracker, 
    SimulatedOpticalFlowTracker,
    TrackingStatus,
    OPENCV_AVAILABLE,
    create_tracker
)

if OPENCV_AVAILABLE:
    import cv2


class LightState(Enum):
    """Traffic light states."""
    UNKNOWN = 0
    RED = 1
    YELLOW = 2
    GREEN = 3


@dataclass
class DetectionResult:
    """Result of a single frame detection."""
    state: LightState
    position: Optional[Tuple[int, int]]
    confidence: float
    is_tracked: bool  # True if using tracking, False if fresh detection
    frames_stable: int  # Number of frames with same state


class StabilizedDetector:
    """
    Combine detection + optical flow for stable traffic light tracking.
    
    This solves the jitter problem: instead of detecting fresh every frame,
    we detect periodically and track between detections.
    """
    
    def __init__(self, detection_interval: int = 30, use_simulation: bool = False):
        """
        Initialize the stabilized detector.
        
        Args:
            detection_interval: Frames between fresh detections
            use_simulation: Use simulated detection (no OpenCV required)
        """
        self.detection_interval = detection_interval
        self.use_simulation = use_simulation or not OPENCV_AVAILABLE
        
        self.tracker = create_tracker(use_simulation=self.use_simulation)
        self.frame_count = 0
        self.current_state = LightState.UNKNOWN
        self.state_stable_count = 0
        self.last_position: Optional[Tuple[int, int]] = None
        
        # State history for stability analysis
        self.state_history: List[LightState] = []
        self.max_history = 10
    
    def process_frame(self, frame: np.ndarray) -> DetectionResult:
        """
        Process a video frame for traffic light detection.
        
        Args:
            frame: BGR image frame (or None for simulation)
        
        Returns:
            DetectionResult with state, position, and confidence
        """
        self.frame_count += 1
        
        # Try tracking first (if we have a lock)
        if self.tracker.get_status() == TrackingStatus.TRACKING:
            tracked_pos = self.tracker.update(frame)
            
            if tracked_pos:
                # Classify color at tracked position
                new_state = self._classify_color_at_point(frame, tracked_pos)
                self._update_state(new_state)
                
                return DetectionResult(
                    state=self.current_state,
                    position=(int(tracked_pos[0]), int(tracked_pos[1])),
                    confidence=self.tracker.get_confidence(),
                    is_tracked=True,
                    frames_stable=self.state_stable_count
                )
        
        # Re-detect if: tracking lost, never tracked, or periodic refresh
        should_redetect = (
            self.tracker.get_status() != TrackingStatus.TRACKING or
            self.frame_count % self.detection_interval == 0
        )
        
        if should_redetect:
            bbox = self._detect_traffic_light(frame)
            
            if bbox:
                self.tracker.initialize_tracking(frame, bbox)
                x, y, w, h = bbox
                center = (x + w // 2, y + h // 2)
                self.last_position = center
                
                new_state = self._classify_color_at_point(frame, center)
                self._update_state(new_state)
                
                return DetectionResult(
                    state=self.current_state,
                    position=center,
                    confidence=0.9,  # Fresh detection has high confidence
                    is_tracked=False,
                    frames_stable=self.state_stable_count
                )
        
        # No detection, no tracking
        return DetectionResult(
            state=LightState.UNKNOWN,
            position=self.last_position,
            confidence=0.0,
            is_tracked=False,
            frames_stable=0
        )
    
    def _update_state(self, new_state: LightState) -> None:
        """Update state tracking with stability count."""
        if new_state == self.current_state:
            self.state_stable_count += 1
        else:
            self.current_state = new_state
            self.state_stable_count = 1
        
        # Maintain history
        self.state_history.append(new_state)
        if len(self.state_history) > self.max_history:
            self.state_history.pop(0)
    
    def _detect_traffic_light(self, frame: np.ndarray) -> Optional[Tuple[int, int, int, int]]:
        """
        Detect traffic light using HSV color segmentation.
        
        Returns bounding box (x, y, w, h) or None if not found.
        """
        if self.use_simulation:
            # Return simulated bounding box
            return self._simulated_detection()
        
        if not OPENCV_AVAILABLE:
            return None
        
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        
        # Red detection (HSV red wraps around 0/180)
        mask_red1 = cv2.inRange(hsv, (0, 100, 100), (10, 255, 255))
        mask_red2 = cv2.inRange(hsv, (160, 100, 100), (180, 255, 255))
        mask_red = mask_red1 | mask_red2
        
        # Green detection
        mask_green = cv2.inRange(hsv, (40, 100, 100), (80, 255, 255))
        
        # Yellow detection
        mask_yellow = cv2.inRange(hsv, (20, 100, 100), (35, 255, 255))
        
        # Combine masks
        combined = mask_red | mask_green | mask_yellow
        
        # Morphological operations to clean up
        kernel = np.ones((5, 5), np.uint8)
        combined = cv2.morphologyEx(combined, cv2.MORPH_OPEN, kernel)
        combined = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel)
        
        # Find contours
        contours, _ = cv2.findContours(combined, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        if contours:
            # Find the largest contour that looks like a light
            valid_contours = []
            for cnt in contours:
                area = cv2.contourArea(cnt)
                if area > 100:  # Minimum size threshold
                    x, y, w, h = cv2.boundingRect(cnt)
                    aspect_ratio = h / w if w > 0 else 0
                    # Traffic lights are roughly circular or slightly tall
                    if 0.5 < aspect_ratio < 3.0:
                        valid_contours.append((cnt, area))
            
            if valid_contours:
                largest = max(valid_contours, key=lambda x: x[1])
                return cv2.boundingRect(largest[0])
        
        return None
    
    def _simulated_detection(self) -> Tuple[int, int, int, int]:
        """Return a simulated bounding box for testing."""
        # Simulate a traffic light at a fixed position with minor jitter
        base_x = 320 + random.randint(-5, 5)
        base_y = 120 + random.randint(-3, 3)
        w = 30 + random.randint(-2, 2)
        h = 80 + random.randint(-3, 3)
        return (base_x, base_y, w, h)
    
    def _classify_color_at_point(self, frame: np.ndarray, 
                                  point: Tuple[float, float]) -> LightState:
        """
        Classify traffic light color at a given point.
        
        Args:
            frame: BGR image
            point: (x, y) position
        
        Returns:
            Detected LightState
        """
        if self.use_simulation:
            return self._simulated_classification()
        
        if not OPENCV_AVAILABLE:
            return LightState.UNKNOWN
        
        x, y = int(point[0]), int(point[1])
        roi_size = 20
        
        # Extract region of interest
        y1 = max(0, y - roi_size)
        y2 = min(frame.shape[0], y + roi_size)
        x1 = max(0, x - roi_size)
        x2 = min(frame.shape[1], x + roi_size)
        
        roi = frame[y1:y2, x1:x2]
        
        if roi.size == 0:
            return LightState.UNKNOWN
        
        hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
        
        # Count pixels in each color range
        red_count = (cv2.inRange(hsv, (0, 100, 100), (10, 255, 255)) > 0).sum()
        red_count += (cv2.inRange(hsv, (160, 100, 100), (180, 255, 255)) > 0).sum()
        green_count = (cv2.inRange(hsv, (40, 100, 100), (80, 255, 255)) > 0).sum()
        yellow_count = (cv2.inRange(hsv, (20, 100, 100), (35, 255, 255)) > 0).sum()
        
        # Determine dominant color
        max_count = max(red_count, green_count, yellow_count)
        
        if max_count < 10:  # Not enough colored pixels
            return LightState.UNKNOWN
        
        if red_count == max_count:
            return LightState.RED
        elif green_count == max_count:
            return LightState.GREEN
        elif yellow_count == max_count:
            return LightState.YELLOW
        
        return LightState.UNKNOWN
    
    def _simulated_classification(self) -> LightState:
        """
        Return simulated light state based on realistic cycle timing.
        Uses deterministic timing for reproducibility.
        """
        # Simulate a typical 60-second cycle:
        # Green: 25s, Yellow: 5s, Red: 30s
        cycle_time = 60
        current_second = int(datetime.now().timestamp()) % cycle_time
        
        if current_second < 25:
            return LightState.GREEN
        elif current_second < 30:
            return LightState.YELLOW
        else:
            return LightState.RED
    
    def get_stable_state(self, min_stable_frames: int = 3) -> LightState:
        """
        Get the current state only if it's been stable for minimum frames.
        
        Args:
            min_stable_frames: Minimum consecutive frames with same state
        
        Returns:
            Current state if stable, UNKNOWN otherwise
        """
        if self.state_stable_count >= min_stable_frames:
            return self.current_state
        return LightState.UNKNOWN
    
    def get_state_confidence(self) -> float:
        """
        Get confidence in current state based on stability and tracking.
        
        Returns:
            Confidence score 0.0 to 1.0
        """
        if self.current_state == LightState.UNKNOWN:
            return 0.0
        
        # Base confidence from tracker
        tracker_conf = self.tracker.get_confidence() if hasattr(self.tracker, 'get_confidence') else 0.5
        
        # Boost confidence based on stability
        stability_boost = min(0.3, self.state_stable_count * 0.05)
        
        return min(1.0, tracker_conf + stability_boost)
    
    def reset(self) -> None:
        """Reset detector state."""
        self.tracker.reset()
        self.frame_count = 0
        self.current_state = LightState.UNKNOWN
        self.state_stable_count = 0
        self.last_position = None
        self.state_history = []


class SimulatedSignalGenerator:
    """
    Generate realistic simulated traffic signal states for testing.
    
    Simulates different intersection timing patterns.
    """
    
    def __init__(self, intersection_id: str, cycle_seconds: int = 60):
        """
        Initialize signal generator.
        
        Args:
            intersection_id: Identifier for this intersection
            cycle_seconds: Total cycle time
        """
        self.intersection_id = intersection_id
        self.cycle_seconds = cycle_seconds
        
        # Default timing split
        self.green_duration = int(cycle_seconds * 0.42)  # ~25s for 60s cycle
        self.yellow_duration = 5
        self.red_duration = cycle_seconds - self.green_duration - self.yellow_duration
        
        # Random offset to simulate different intersection phases
        self.phase_offset = hash(intersection_id) % cycle_seconds
    
    def get_current_state(self) -> Dict[str, Any]:
        """
        Get current signal state.
        
        Returns:
            Dict with phase, remaining_time, and confidence
        """
        now = datetime.now()
        cycle_position = (int(now.timestamp()) + self.phase_offset) % self.cycle_seconds
        
        if cycle_position < self.green_duration:
            phase = 'green'
            remaining = self.green_duration - cycle_position
        elif cycle_position < self.green_duration + self.yellow_duration:
            phase = 'yellow'
            remaining = self.green_duration + self.yellow_duration - cycle_position
        else:
            phase = 'red'
            remaining = self.cycle_seconds - cycle_position
        
        return {
            'intersection_id': self.intersection_id,
            'phase': phase,
            'remaining_time': remaining,
            'timestamp': now.isoformat(),
            'confidence': 0.95
        }
    
    def get_next_green(self) -> int:
        """Get seconds until next green phase."""
        state = self.get_current_state()
        if state['phase'] == 'green':
            return 0
        elif state['phase'] == 'yellow':
            return state['remaining_time'] + self.red_duration
        else:  # red
            return state['remaining_time']


def create_intersection_simulators(intersection_ids: List[str]) -> Dict[str, SimulatedSignalGenerator]:
    """
    Factory function to create simulators for multiple intersections.
    
    Assigns varied cycle times for realistic diversity.
    """
    cycle_times = [45, 60, 75, 90]  # Common cycle times in seconds
    
    simulators = {}
    for i, intersection_id in enumerate(intersection_ids):
        cycle = cycle_times[i % len(cycle_times)]
        simulators[intersection_id] = SimulatedSignalGenerator(intersection_id, cycle)
    
    return simulators
