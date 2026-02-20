from datetime import datetime
import statistics
from typing import Dict, Any, Optional

# Historical average cycle times by hour (simulated data)
# In production, this would come from a database
HISTORICAL_PATTERNS: Dict[str, Dict[int, float]] = {
    # Default pattern: longer cycles during peak hours
    'default': {
        0: 45, 1: 45, 2: 45, 3: 45, 4: 45, 5: 50,
        6: 60, 7: 75, 8: 90, 9: 75, 10: 60, 11: 60,
        12: 65, 13: 60, 14: 60, 15: 65, 16: 75, 17: 90,
        18: 85, 19: 70, 20: 55, 21: 50, 22: 45, 23: 45
    }
}


def predict(intersection_id: str, storage: dict, N: int = 5) -> Dict[str, Any]:
    """
    Predict residual time to next green phase and confidence based on rolling average of last N light cycles.

    Args:
        intersection_id (str): The intersection to predict for.
        storage (dict): The in-memory storage of events.
        N (int): Number of last cycles to use for rolling average.

    Returns:
        dict: {'residual_time': float or None, 'confidence': float, 'explanation': str}
    """
    if intersection_id not in storage or len(storage[intersection_id]) < 2:
        return {'residual_time': None, 'confidence': 0.0, 'explanation': 'Insufficient data for prediction'}

    events = list(storage[intersection_id])

    # Extract timestamps of green phases
    green_times = [e['timestamp'] for e in events if e['phase'] == 'green']

    if len(green_times) < 2:
        return {'residual_time': None, 'confidence': 0.0, 'explanation': 'Insufficient green phase data'}

    # Compute cycle lengths (time between consecutive greens), take last N cycles
    cycle_lengths = [(green_times[i] - green_times[i-1]).total_seconds() for i in range(1, len(green_times))]
    last_cycles = cycle_lengths[-N:] if len(cycle_lengths) >= N else cycle_lengths

    if not last_cycles:
        return {'residual_time': None, 'confidence': 0.0, 'explanation': 'No cycle data available'}

    avg_cycle = statistics.mean(last_cycles)

    # Confidence based on coefficient of variation (std_dev / mean)
    if len(last_cycles) > 1:
        std_dev = statistics.stdev(last_cycles)
        confidence = 1 / (1 + std_dev / avg_cycle) if avg_cycle > 0 else 0.0
    else:
        confidence = 0.5  # Low confidence with single cycle

    # Find last green timestamp
    last_green_ts = max(green_times)
    current_time = datetime.now()
    time_since_last_green = (current_time - last_green_ts).total_seconds()

    # Residual time to next green
    residual = avg_cycle - (time_since_last_green % avg_cycle)

    # If current phase is green, use the remaining_time from the latest event
    current_event = events[-1]
    if current_event['phase'] == 'green':
        residual = current_event['remaining_time']

    explanation = f"Rolling average of last {len(last_cycles)} cycles: {avg_cycle:.1f}s"

    return {'residual_time': residual, 'confidence': confidence, 'explanation': explanation}


def composite_predict(intersection_id: str, storage: dict, 
                      historical_data: Dict[str, Dict[int, float]] = None,
                      alpha: float = 0.3) -> Dict[str, Any]:
    """
    Composite Prediction: Mix historical time-of-day patterns with real-time SPaT data.
    
    This implements the methodology described by Google engineers for ETA calculation:
    weighted_residual = α * historical_avg + (1-α) * real_time_spat
    
    Args:
        intersection_id: The intersection to predict for
        storage: In-memory storage of events
        historical_data: Historical patterns by intersection and hour (optional)
        alpha: Weight for historical data (0.0 = pure real-time, 1.0 = pure historical)
    
    Returns:
        dict: {'residual_time': float, 'confidence': float, 'explanation': str, 'source': str}
    """
    # Get real-time prediction
    real_time = predict(intersection_id, storage)
    
    # Get historical pattern
    if historical_data is None:
        historical_data = HISTORICAL_PATTERNS
    
    hour = datetime.now().hour
    
    # Try intersection-specific pattern, fall back to default
    if intersection_id in historical_data:
        historical_residual = historical_data[intersection_id].get(hour, 30.0)
    else:
        historical_residual = historical_data.get('default', {}).get(hour, 30.0)
    
    # Blend predictions
    if real_time['residual_time'] is not None:
        blended = alpha * historical_residual + (1 - alpha) * real_time['residual_time']
        # Boost confidence when we have both sources
        confidence = min(1.0, real_time['confidence'] + 0.15)
        source = 'composite'
        explanation = (
            f"Composite: {alpha*100:.0f}% historical ({historical_residual:.1f}s) + "
            f"{(1-alpha)*100:.0f}% real-time ({real_time['residual_time']:.1f}s)"
        )
    else:
        # Fall back to historical only
        blended = historical_residual
        confidence = 0.3  # Lower confidence for historical-only
        source = 'historical'
        explanation = f"Historical only (hour {hour}): {historical_residual:.1f}s avg cycle"
    
    return {
        'residual_time': blended,
        'confidence': confidence,
        'explanation': explanation,
        'source': source,
        'historical_component': historical_residual,
        'realtime_component': real_time.get('residual_time')
    }


def get_current_phase(intersection_id: str, storage: dict) -> Dict[str, Any]:
    """
    Get the current signal phase for an intersection.
    
    Returns:
        dict: {'phase': str, 'remaining_time': float, 'confidence': float}
    """
    if intersection_id not in storage or not storage[intersection_id]:
        return {'phase': 'unknown', 'remaining_time': 0, 'confidence': 0.0}
    
    events = list(storage[intersection_id])
    if not events:
        return {'phase': 'unknown', 'remaining_time': 0, 'confidence': 0.0}
    
    latest = events[-1]
    return {
        'phase': latest.get('phase', 'unknown'),
        'remaining_time': latest.get('remaining_time', 0),
        'confidence': 0.9 if latest.get('phase') != 'unknown' else 0.0,
        'timestamp': latest.get('timestamp')
    }


def predict_arrival_state(intersection_id: str, storage: dict, 
                          arrival_seconds: float) -> Dict[str, Any]:
    """
    Predict what signal state will be at a future time when vehicle arrives.
    
    Args:
        intersection_id: Target intersection
        storage: Signal state storage
        arrival_seconds: Time until arrival in seconds
    
    Returns:
        dict with predicted phase, confidence, and recommendation
    """
    current = get_current_phase(intersection_id, storage)
    prediction = predict(intersection_id, storage)
    
    if current['phase'] == 'unknown' or prediction['residual_time'] is None:
        return {
            'predicted_phase': 'unknown',
            'confidence': 0.0,
            'recommendation': 'maintain_speed',
            'explanation': 'Insufficient data'
        }
    
    residual = prediction['residual_time']
    
    # Determine what phase we'll hit
    if current['phase'] == 'green':
        remaining_green = current['remaining_time']
        if arrival_seconds <= remaining_green:
            # We'll make it on green
            return {
                'predicted_phase': 'green',
                'confidence': prediction['confidence'],
                'recommendation': 'maintain_speed',
                'explanation': f'Will arrive during green (remaining: {remaining_green:.1f}s)'
            }
        else:
            # We'll hit red/yellow
            return {
                'predicted_phase': 'red',
                'confidence': prediction['confidence'] * 0.8,
                'recommendation': 'slow_down',
                'explanation': f'Green expires in {remaining_green:.1f}s, arrival in {arrival_seconds:.1f}s'
            }
    
    elif current['phase'] == 'red':
        if arrival_seconds >= residual:
            # Light should be green by arrival
            return {
                'predicted_phase': 'green',
                'confidence': prediction['confidence'],
                'recommendation': 'maintain_speed',
                'explanation': f'Light turns green in {residual:.1f}s, arrival in {arrival_seconds:.1f}s'
            }
        else:
            # Will still be red
            return {
                'predicted_phase': 'red',
                'confidence': prediction['confidence'],
                'recommendation': 'slow_down',
                'explanation': f'Light still red on arrival (green in {residual:.1f}s)'
            }
    
    else:  # Yellow
        if arrival_seconds < 5:
            return {
                'predicted_phase': 'red',
                'confidence': 0.7,
                'recommendation': 'slow_down',
                'explanation': 'Approaching yellow, prepare to stop'
            }
        else:
            return {
                'predicted_phase': 'green',
                'confidence': prediction['confidence'] * 0.7,
                'recommendation': 'maintain_speed',
                'explanation': f'Yellow now, next green in ~{residual:.1f}s'
            }
