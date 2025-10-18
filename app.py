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

# Import predictor
from predictor import predict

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
    try:
        prediction = predict(intersection_id, STORAGE)
        return jsonify(prediction)
    except Exception as e:
        logger.error(f"Error getting prediction for {intersection_id}: {e}")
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
