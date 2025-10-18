from datetime import datetime
import statistics

def predict(intersection_id, storage):
    """
    Predict residual time to next green phase and confidence based on rolling average of last N light cycles.

    Args:
        intersection_id (str): The intersection to predict for.
        storage (dict): The in-memory storage of events.

    Returns:
        dict: {'residual_time': float or None, 'confidence': float}
    """
    if intersection_id not in storage or len(storage[intersection_id]) < 2:
        return {'residual_time': None, 'confidence': 0.0}

    events = list(storage[intersection_id])

    # Extract timestamps of green phases
    green_times = [e['timestamp'] for e in events if e['phase'] == 'green']

    if len(green_times) < 2:
        return {'residual_time': None, 'confidence': 0.0}

    # Compute cycle lengths (time between consecutive greens)
    cycle_lengths = [(green_times[i] - green_times[i-1]).total_seconds() for i in range(1, len(green_times))]

    avg_cycle = statistics.mean(cycle_lengths)

    # Confidence based on coefficient of variation (std_dev / mean)
    if len(cycle_lengths) > 1:
        std_dev = statistics.stdev(cycle_lengths)
        confidence = 1 / (1 + std_dev / avg_cycle) if avg_cycle > 0 else 0.0
    else:
        confidence = 1.0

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

    return {'residual_time': residual, 'confidence': confidence}
