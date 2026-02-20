import grpc
from concurrent import futures
import time
from collections import deque
from datetime import datetime, timedelta
import logging
from flask import Flask, jsonify, request
import threading
import json

# Import generated protobuf files
from proto import spat_pb2, spat_pb2_grpc

# Import predictor (both original and composite)
from predictor import predict, composite_predict, get_current_phase, predict_arrival_state

# Import graph utilities (now with dynamic weights)
from graph import (
    a_star, find_nearest_intersection, compute_route_etas,
    dynamic_edge_weight, get_all_corridor_statuses, INTERSECTIONS, GRAPH
)

from flask_cors import CORS
from flask import send_from_directory

# Set up logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# In-memory storage: {intersection_id: deque of last N events}
STORAGE = {}
N = 10  # Last N events per intersection
DEDUPE_WINDOW = timedelta(seconds=3)

flask_app = Flask(__name__)
CORS(flask_app)

class IngestionServicer(spat_pb2_grpc.IngestionServiceServicer):
    def IngestObservation(self, request, context):
        try:
            timestamp = request.timestamp.ToDatetime()
            intersection_id = request.intersection_id
            phase = request.phase
            remaining_time = request.remaining_time
            event_type = request.event_type

            # Validate inputs
            if not intersection_id:
                return spat_pb2.Ack(success=False, message="Invalid intersection_id")
            if phase not in ['green', 'yellow', 'red']:
                return spat_pb2.Ack(success=False, message="Invalid phase")
            if remaining_time < 0:
                return spat_pb2.Ack(success=False, message="Invalid remaining_time")

            # Get or create storage for intersection
            if intersection_id not in STORAGE:
                STORAGE[intersection_id] = deque(maxlen=N)

            events = STORAGE[intersection_id]

            # Deduplication: Check if last event is within 3s and matches phase/remaining_time
            if events:
                last_event = events[-1]
                last_ts = last_event['timestamp']
                if (timestamp - last_ts) < DEDUPE_WINDOW and \
                   last_event['phase'] == phase and \
                   last_event['remaining_time'] == remaining_time:
                    logger.info(f"Deduplicated event for {intersection_id}")
                    return spat_pb2.Ack(success=True, message="Event deduplicated")

            # Store the event
            event = {
                'timestamp': timestamp,
                'intersection_id': intersection_id,
                'phase': phase,
                'remaining_time': remaining_time,
                'event_type': event_type
            }
            events.append(event)
            logger.info(f"Stored event for {intersection_id}: {event}")

            return spat_pb2.Ack(success=True, message="Event ingested successfully")
        except Exception as e:
            logger.error(f"Error ingesting observation: {e}")
            return spat_pb2.Ack(success=False, message=f"Internal error: {str(e)}")

@flask_app.route('/status', methods=['GET'])
def status():
    try:
        return jsonify({
            'storage': {k: list(v) for k, v in STORAGE.items()},
            'total_intersections': len(STORAGE)
        })
    except Exception as e:
        logger.error(f"Error getting status: {e}")
        return jsonify({'error': str(e)}), 500

@flask_app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@flask_app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('.', filename)

@flask_app.route('/predict/<intersection_id>', methods=['GET'])
def get_prediction(intersection_id):
    """Get prediction using rolling average (original method)."""
    try:
        prediction = predict(intersection_id, STORAGE)
        return jsonify({
            'residual_seconds': prediction['residual_time'],
            'confidence': prediction['confidence'],
            'explanation': prediction['explanation']
        })
    except Exception as e:
        logger.error(f"Error getting prediction for {intersection_id}: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/predict/composite/<intersection_id>', methods=['GET'])
def get_composite_prediction(intersection_id):
    """
    Get composite prediction blending historical patterns with real-time data.
    Query params:
        alpha (float): Historical weight (0.0-1.0), default 0.3
    """
    try:
        alpha = request.args.get('alpha', 0.3, type=float)
        prediction = composite_predict(intersection_id, STORAGE, alpha=alpha)
        return jsonify({
            'residual_seconds': prediction['residual_time'],
            'confidence': prediction['confidence'],
            'explanation': prediction['explanation'],
            'source': prediction['source'],
            'historical_component': prediction['historical_component'],
            'realtime_component': prediction['realtime_component']
        })
    except Exception as e:
        logger.error(f"Error getting composite prediction for {intersection_id}: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/predict/arrival/<intersection_id>', methods=['GET'])
def get_arrival_prediction(intersection_id):
    """
    Predict signal state at arrival time.
    Query params:
        arrival_seconds (float): Time until arrival in seconds
    """
    try:
        arrival_seconds = request.args.get('arrival_seconds', 30.0, type=float)
        prediction = predict_arrival_state(intersection_id, STORAGE, arrival_seconds)
        return jsonify(prediction)
    except Exception as e:
        logger.error(f"Error getting arrival prediction for {intersection_id}: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/phase/<intersection_id>', methods=['GET'])
def get_phase(intersection_id):
    """Get current signal phase for an intersection."""
    try:
        phase_info = get_current_phase(intersection_id, STORAGE)
        return jsonify(phase_info)
    except Exception as e:
        logger.error(f"Error getting phase for {intersection_id}: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/ingest', methods=['POST'])
def ingest_http():
    try:
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No JSON data provided'}), 400

        timestamp_str = data.get('timestamp', datetime.now().isoformat())
        try:
            timestamp = datetime.fromisoformat(timestamp_str)
        except ValueError:
            return jsonify({'success': False, 'message': 'Invalid timestamp format'}), 400

        intersection_id = data.get('intersection_id')
        phase = data.get('phase')
        remaining_time = data.get('remaining_time')
        event_type = data.get('event_type', 'SPaT_update')

        if not intersection_id or phase not in ['green', 'yellow', 'red'] or remaining_time < 0:
            return jsonify({'success': False, 'message': 'Invalid data'}), 400

        if intersection_id not in STORAGE:
            STORAGE[intersection_id] = deque(maxlen=N)

        events = STORAGE[intersection_id]

        if events:
            last_event = events[-1]
            last_ts = last_event['timestamp']
            if (timestamp - last_ts) < DEDUPE_WINDOW and \
               last_event['phase'] == phase and \
               last_event['remaining_time'] == remaining_time:
                return jsonify({'success': True, 'message': 'Event deduplicated'})

        event = {
            'timestamp': timestamp,
            'intersection_id': intersection_id,
            'phase': phase,
            'remaining_time': remaining_time,
            'event_type': event_type
        }
        events.append(event)
        logger.info(f"Stored HTTP event for {intersection_id}: {event}")

        return jsonify({'success': True, 'message': 'Event ingested successfully'})
    except Exception as e:
        logger.error(f"Error in HTTP ingest: {e}")
        return jsonify({'success': False, 'message': str(e)}), 500


@flask_app.route('/route', methods=['POST'])
def compute_route():
    """
    Compute route using A* with dynamic signal-based edge weights.
    
    Request body:
        start: {lat: float, lon: float}
        end: {lat: float, lon: float}
        use_dynamic_weights: bool (optional, default true)
    
    Response:
        intersections: list of intersection IDs
        etas: dict mapping intersection_id to ETA info
        total_time_seconds: total route time including wait penalties
        corridor_statuses: current green wave status of corridors
    """
    try:
        data = request.get_json()
        if not data or 'start' not in data or 'end' not in data:
            return jsonify({'error': 'Missing start or end coordinates'}), 400

        start_lat = data['start']['lat']
        start_lon = data['start']['lon']
        end_lat = data['end']['lat']
        end_lon = data['end']['lon']
        use_dynamic = data.get('use_dynamic_weights', True)

        # Find nearest intersections
        start_intersection = find_nearest_intersection(start_lat, start_lon)
        end_intersection = find_nearest_intersection(end_lat, end_lon)

        if not start_intersection or not end_intersection:
            return jsonify({'error': 'No nearby intersections found'}), 400

        # Compute A* path with optional dynamic weighting
        path = a_star(start_intersection, end_intersection, 
                      storage=STORAGE if use_dynamic else None,
                      use_dynamic_weights=use_dynamic)
        
        if not path:
            return jsonify({'error': 'No route found'}), 400

        # Compute ETAs for each intersection
        etas = compute_route_etas(path, STORAGE)
        
        # Calculate total route time
        total_time = 0.0
        for i in range(len(path) - 1):
            total_time += dynamic_edge_weight(path[i], path[i + 1], STORAGE)
        
        # Get corridor statuses
        corridor_statuses = get_all_corridor_statuses(STORAGE)
        
        # Build polyline coordinates for map display
        polyline = [
            {'lat': INTERSECTIONS[node]['lat'], 'lon': INTERSECTIONS[node]['lon']}
            for node in path
        ]

        return jsonify({
            'intersections': path,
            'polyline': polyline,
            'etas': etas,
            'total_time_seconds': total_time,
            'corridor_statuses': corridor_statuses,
            'start_intersection': start_intersection,
            'end_intersection': end_intersection
        })
    except Exception as e:
        logger.error(f"Error computing route: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/corridors', methods=['GET'])
def get_corridors():
    """
    Get current status of all corridors (green wave detection).
    
    A corridor with velocity > 0.8 indicates synchronized green lights.
    """
    try:
        corridor_statuses = get_all_corridor_statuses(STORAGE)
        return jsonify({
            'corridors': corridor_statuses,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        logger.error(f"Error getting corridor statuses: {e}")
        return jsonify({'error': str(e)}), 500


@flask_app.route('/intersections', methods=['GET'])
def get_intersections():
    """Get all known intersections with their current states."""
    try:
        result = {}
        for intersection_id, data in INTERSECTIONS.items():
            phase_info = get_current_phase(intersection_id, STORAGE)
            result[intersection_id] = {
                **data,
                'current_phase': phase_info['phase'],
                'remaining_time': phase_info['remaining_time'],
                'has_data': intersection_id in STORAGE
            }
        return jsonify({'intersections': result})
    except Exception as e:
        logger.error(f"Error getting intersections: {e}")
        return jsonify({'error': str(e)}), 500


def serve_grpc():
    try:
        server = grpc.server(futures.ThreadPoolExecutor(max_workers=10))
        spat_pb2_grpc.add_IngestionServiceServicer_to_server(IngestionServicer(), server)
        server.add_insecure_port('[::]:50051')
        server.start()
        logger.info("gRPC server started on port 50051")
        server.wait_for_termination()
    except Exception as e:
        logger.error(f"Error starting gRPC server: {e}")

def serve_flask():
    try:
        flask_app.run(host='0.0.0.0', port=5000, debug=False)
    except Exception as e:
        logger.error(f"Error starting Flask server: {e}")

if __name__ == '__main__':
    try:
        # Start gRPC and Flask in threads
        grpc_thread = threading.Thread(target=serve_grpc)
        flask_thread = threading.Thread(target=serve_flask)
        grpc_thread.daemon = True
        flask_thread.daemon = True
        grpc_thread.start()
        flask_thread.start()
        grpc_thread.join()
    except Exception as e:
        logger.error(f"Error starting servers: {e}")
