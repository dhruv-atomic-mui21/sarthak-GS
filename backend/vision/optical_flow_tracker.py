"""
Optical Flow Tracker for Traffic Light Stabilization.

Uses Lucas-Kanade optical flow to track detected traffic lights across frames,
reducing jitter and false negatives from camera shake or vehicle movement.

Reference: OpenCV's calcOpticalFlowPyrLK implementation
"""

import numpy as np
from typing import Optional, Tuple, List
from dataclasses import dataclass
from enum import Enum

# Check if OpenCV is available
try:
    import cv2
    OPENCV_AVAILABLE = True
except ImportError:
    OPENCV_AVAILABLE = False
    cv2 = None


class TrackingStatus(Enum):
    """Status of the optical flow tracker."""
    UNINITIALIZED = 0
    TRACKING = 1
    LOST = 2


@dataclass
class TrackedPoint:
    """A point being tracked via optical flow."""
    x: float
    y: float
    confidence: float = 1.0
    frames_tracked: int = 0


class OpticalFlowTracker:
    """
    Track detected traffic light positions across frames using Lucas-Kanade optical flow.
    
    This solves the problem of raw frame-by-frame detection being jittery.
    Once a light is identified, we "lock on" and track it continuously
    rather than re-detecting from scratch 30 times per second.
    """
    
    def __init__(self, max_points: int = 5, min_confidence: float = 0.3):
        """
        Initialize the optical flow tracker.
        
        Args:
            max_points: Maximum number of points to track simultaneously
            min_confidence: Minimum confidence to continue tracking
        """
        if not OPENCV_AVAILABLE:
            raise ImportError("OpenCV is required for optical flow tracking. Install with: pip install opencv-python")
        
        self.max_points = max_points
        self.min_confidence = min_confidence
        
        # Previous frame (grayscale)
        self.prev_gray: Optional[np.ndarray] = None
        
        # Currently tracked points
        self.tracked_points: List[TrackedPoint] = []
        self.tracked_array: Optional[np.ndarray] = None
        
        # Lucas-Kanade parameters
        self.lk_params = dict(
            winSize=(21, 21),      # Search window size
            maxLevel=3,            # Pyramid levels
            criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01)
        )
        
        self.status = TrackingStatus.UNINITIALIZED
    
    def initialize_tracking(self, frame: np.ndarray, 
                           bbox: Tuple[int, int, int, int]) -> TrackedPoint:
        """
        Start tracking from a detected bounding box center.
        
        Args:
            frame: BGR image frame
            bbox: Bounding box (x, y, width, height)
        
        Returns:
            TrackedPoint at the center of the bounding box
        """
        self.prev_gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        
        x, y, w, h = bbox
        center_x = x + w / 2
        center_y = y + h / 2
        
        point = TrackedPoint(x=center_x, y=center_y, confidence=1.0, frames_tracked=0)
        self.tracked_points = [point]
        
        # Convert to numpy array for OpenCV
        self.tracked_array = np.array([[[center_x, center_y]]], dtype=np.float32)
        
        self.status = TrackingStatus.TRACKING
        return point
    
    def initialize_from_point(self, frame: np.ndarray, 
                              x: float, y: float) -> TrackedPoint:
        """
        Start tracking from a specific point.
        
        Args:
            frame: BGR image frame
            x, y: Point coordinates
        
        Returns:
            TrackedPoint at the specified location
        """
        self.prev_gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        
        point = TrackedPoint(x=x, y=y, confidence=1.0, frames_tracked=0)
        self.tracked_points = [point]
        self.tracked_array = np.array([[[x, y]]], dtype=np.float32)
        
        self.status = TrackingStatus.TRACKING
        return point
    
    def update(self, frame: np.ndarray) -> Optional[Tuple[float, float]]:
        """
        Track points to new frame using optical flow.
        
        Args:
            frame: New BGR image frame
        
        Returns:
            Updated (x, y) position if tracking successful, None if lost
        """
        if self.prev_gray is None or self.tracked_array is None:
            return None
        
        if self.status != TrackingStatus.TRACKING:
            return None
        
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        
        # Calculate optical flow
        new_points, status, error = cv2.calcOpticalFlowPyrLK(
            self.prev_gray, gray, self.tracked_array, None, **self.lk_params
        )
        
        self.prev_gray = gray
        
        if new_points is not None and status[0][0] == 1:
            # Tracking successful
            x, y = new_points[0][0]
            self.tracked_array = new_points
            
            # Update tracked point
            if self.tracked_points:
                self.tracked_points[0].x = x
                self.tracked_points[0].y = y
                self.tracked_points[0].frames_tracked += 1
                
                # Decay confidence slightly over time
                self.tracked_points[0].confidence *= 0.99
                
                if self.tracked_points[0].confidence < self.min_confidence:
                    self.status = TrackingStatus.LOST
                    return None
            
            return (float(x), float(y))
        
        # Tracking lost
        self.status = TrackingStatus.LOST
        return None
    
    def get_status(self) -> TrackingStatus:
        """Get current tracking status."""
        return self.status
    
    def get_confidence(self) -> float:
        """Get current tracking confidence."""
        if self.tracked_points:
            return self.tracked_points[0].confidence
        return 0.0
    
    def get_frames_tracked(self) -> int:
        """Get number of frames the current point has been tracked."""
        if self.tracked_points:
            return self.tracked_points[0].frames_tracked
        return 0
    
    def reset(self) -> None:
        """Reset the tracker to uninitialized state."""
        self.prev_gray = None
        self.tracked_points = []
        self.tracked_array = None
        self.status = TrackingStatus.UNINITIALIZED


class SimulatedOpticalFlowTracker:
    """
    Simulated optical flow tracker for testing without OpenCV.
    
    Uses simple position prediction based on velocity estimation.
    """
    
    def __init__(self):
        self.current_pos: Optional[Tuple[float, float]] = None
        self.velocity: Tuple[float, float] = (0.0, 0.0)
        self.status = TrackingStatus.UNINITIALIZED
        self.frames_tracked = 0
        self.confidence = 0.0
    
    def initialize_tracking(self, frame: np.ndarray, 
                           bbox: Tuple[int, int, int, int]) -> TrackedPoint:
        """Initialize simulated tracking from bounding box."""
        x, y, w, h = bbox
        self.current_pos = (x + w / 2, y + h / 2)
        self.velocity = (0.0, 0.0)
        self.status = TrackingStatus.TRACKING
        self.frames_tracked = 0
        self.confidence = 1.0
        return TrackedPoint(x=self.current_pos[0], y=self.current_pos[1])
    
    def initialize_from_point(self, frame: np.ndarray, 
                              x: float, y: float) -> TrackedPoint:
        """Initialize simulated tracking from point."""
        self.current_pos = (x, y)
        self.velocity = (0.0, 0.0)
        self.status = TrackingStatus.TRACKING
        self.frames_tracked = 0
        self.confidence = 1.0
        return TrackedPoint(x=x, y=y)
    
    def update(self, frame: np.ndarray, 
               simulated_offset: Tuple[float, float] = (0.0, 0.0)) -> Optional[Tuple[float, float]]:
        """
        Simulate tracking update.
        
        Args:
            frame: Image frame (ignored in simulation)
            simulated_offset: Simulated camera movement offset
        
        Returns:
            Simulated tracked position
        """
        if self.current_pos is None:
            return None
        
        # Apply simulated camera shake/movement
        new_x = self.current_pos[0] + simulated_offset[0]
        new_y = self.current_pos[1] + simulated_offset[1]
        
        # Add some noise
        import random
        new_x += random.uniform(-1, 1)
        new_y += random.uniform(-1, 1)
        
        self.current_pos = (new_x, new_y)
        self.frames_tracked += 1
        self.confidence *= 0.995
        
        if self.confidence < 0.3:
            self.status = TrackingStatus.LOST
            return None
        
        return self.current_pos
    
    def get_status(self) -> TrackingStatus:
        return self.status
    
    def get_confidence(self) -> float:
        return self.confidence
    
    def get_frames_tracked(self) -> int:
        return self.frames_tracked
    
    def reset(self) -> None:
        self.current_pos = None
        self.velocity = (0.0, 0.0)
        self.status = TrackingStatus.UNINITIALIZED
        self.frames_tracked = 0
        self.confidence = 0.0


def create_tracker(use_simulation: bool = False) -> 'OpticalFlowTracker':
    """
    Factory function to create appropriate tracker.
    
    Args:
        use_simulation: If True or OpenCV unavailable, use simulated tracker
    
    Returns:
        Tracker instance
    """
    if use_simulation or not OPENCV_AVAILABLE:
        return SimulatedOpticalFlowTracker()
    return OpticalFlowTracker()
