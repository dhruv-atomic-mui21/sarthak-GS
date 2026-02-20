"""
Standalone Flask server for load testing.
Runs without gRPC dependencies to avoid protobuf issues.
"""

from collections import deque
from datetime import datetime, timedelta
import logging
from flask import Flask, jsonify, request
from flask_cors import CORS

# Import predictor and graph (no protobuf dependency)
from predictor import predict, composite_predict, get_current_phase, predict_arrival_state
from graph import (
    a_star, find_nearest_intersection, compute_route_etas,
    dynamic_edge_weight, get_all_corridor_statuses, INTERSECTIONS, GRAPH
)

# Set up logging
logging.basicConfig(level=logging.WARNING)  # Reduce log noise for load testing
logger = logging.getLogger(__name__)

# In-memory storage
STORAGE = {}
N = 10
DEDUPE_WINDOW = timedelta(seconds=3)

app = Flask(__name__)
CORS(app)


@app.route('/status', methods=['GET'])
def status():
    return jsonify({
        'storage': {k: len(v) for k, v in STORAGE.items()},
        'total_intersections': len(STORAGE)
    })


@app.route('/predict/<intersection_id>', methods=['GET'])
def get_prediction(intersection_id):
    prediction = predict(intersection_id, STORAGE)
    return jsonify({
        'residual_seconds': prediction['residual_time'],
        'confidence': prediction['confidence'],
        'explanation': prediction['explanation']
    })


@app.route('/predict/composite/<intersection_id>', methods=['GET'])
def get_composite_prediction(intersection_id):
    alpha = request.args.get('alpha', 0.3, type=float)
    prediction = composite_predict(intersection_id, STORAGE, alpha=alpha)
    return jsonify({
        'residual_seconds': prediction['residual_time'],
        'confidence': prediction['confidence'],
        'explanation': prediction['explanation'],
        'source': prediction['source']
    })


@app.route('/predict/arrival/<intersection_id>', methods=['GET'])
def get_arrival_prediction(intersection_id):
    arrival_seconds = request.args.get('arrival_seconds', 30.0, type=float)
    prediction = predict_arrival_state(intersection_id, STORAGE, arrival_seconds)
    return jsonify(prediction)


@app.route('/phase/<intersection_id>', methods=['GET'])
def get_phase(intersection_id):
    phase_info = get_current_phase(intersection_id, STORAGE)
    return jsonify(phase_info)


@app.route('/ingest', methods=['POST'])
def ingest_http():
    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No JSON data provided'}), 400

    timestamp_str = data.get('timestamp', datetime.now().isoformat())
    try:
        timestamp = datetime.fromisoformat(timestamp_str.replace('Z', '+00:00'))
    except ValueError:
        timestamp = datetime.now()

    intersection_id = data.get('intersection_id')
    phase = data.get('phase')
    remaining_time = data.get('remaining_time', 30)

    if not intersection_id or phase not in ['green', 'yellow', 'red']:
        return jsonify({'success': False, 'message': 'Invalid data'}), 400

    if intersection_id not in STORAGE:
        STORAGE[intersection_id] = deque(maxlen=N)

    event = {
        'timestamp': timestamp,
        'intersection_id': intersection_id,
        'phase': phase,
        'remaining_time': remaining_time,
        'event_type': 'SPaT_update'
    }
    STORAGE[intersection_id].append(event)

    return jsonify({'success': True, 'message': 'Event ingested successfully'})


@app.route('/route', methods=['POST'])
def compute_route():
    data = request.get_json()
    if not data or 'start' not in data or 'end' not in data:
        return jsonify({'error': 'Missing start or end coordinates'}), 400

    start_lat = data['start']['lat']
    start_lon = data['start']['lon']
    end_lat = data['end']['lat']
    end_lon = data['end']['lon']

    start_intersection = find_nearest_intersection(start_lat, start_lon)
    end_intersection = find_nearest_intersection(end_lat, end_lon)

    if not start_intersection or not end_intersection:
        return jsonify({'error': 'No nearby intersections found'}), 400

    path = a_star(start_intersection, end_intersection, 
                  storage=STORAGE, use_dynamic_weights=True)
    
    if not path:
        return jsonify({'error': 'No route found'}), 400

    etas = compute_route_etas(path, STORAGE)
    
    total_time = 0.0
    for i in range(len(path) - 1):
        total_time += dynamic_edge_weight(path[i], path[i + 1], STORAGE)
    
    polyline = [
        {'lat': INTERSECTIONS[node]['lat'], 'lon': INTERSECTIONS[node]['lon']}
        for node in path
    ]

    return jsonify({
        'intersections': path,
        'polyline': polyline,
        'etas': etas,
        'total_time_seconds': total_time
    })


@app.route('/corridors', methods=['GET'])
def get_corridors():
    corridor_statuses = get_all_corridor_statuses(STORAGE)
    return jsonify({
        'corridors': corridor_statuses,
        'timestamp': datetime.now().isoformat()
    })


@app.route('/intersections', methods=['GET'])
def get_intersections():
    result = {}
    for intersection_id, data in INTERSECTIONS.items():
        phase_info = get_current_phase(intersection_id, STORAGE)
        result[intersection_id] = {
            **data,
            'current_phase': phase_info['phase'],
            'remaining_time': phase_info['remaining_time']
        }
    return jsonify({'intersections': result})


# Seed initial data for testing
def seed_data():
    """Pre-populate storage with sample signal data."""
    import random
    
    for intersection_id in INTERSECTIONS:
        STORAGE[intersection_id] = deque(maxlen=N)
        
        # Add 5 historical green cycles
        base_time = datetime.now() - timedelta(minutes=5)
        for i in range(5):
            STORAGE[intersection_id].append({
                'timestamp': base_time + timedelta(seconds=i * 60),
                'intersection_id': intersection_id,
                'phase': 'green',
                'remaining_time': random.randint(15, 35),
                'event_type': 'SPaT_update'
            })
        
        # Add current state
        STORAGE[intersection_id].append({
            'timestamp': datetime.now(),
            'intersection_id': intersection_id,
            'phase': random.choice(['green', 'red']),
            'remaining_time': random.randint(10, 40),
            'event_type': 'SPaT_update'
        })


if __name__ == '__main__':
    print("="*60)
    print("GreenSync Load Testing Server")
    print("="*60)
    seed_data()
    print(f"Seeded {len(INTERSECTIONS)} intersections with sample data")
    print("Starting server on http://localhost:5000")
    print("="*60)
    
    # Use threaded=True for better concurrent handling
    app.run(host='0.0.0.0', port=5000, debug=False, threaded=True)
