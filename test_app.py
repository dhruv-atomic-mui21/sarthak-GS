import unittest
import grpc
from concurrent import futures
import time
from datetime import datetime, timedelta
from collections import deque
import logging
from flask import Flask, jsonify, request
import threading
import json
import requests
from unittest.mock import patch, MagicMock
from google.protobuf import timestamp_pb2

# Import generated protobuf files
from proto import spat_pb2, spat_pb2_grpc

# Set up logging for tests
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# In-memory storage for tests
STORAGE = {}
N = 10
DEDUPE_WINDOW = timedelta(seconds=3)

flask_app = Flask(__name__)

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

            if intersection_id not in STORAGE:
                STORAGE[intersection_id] = deque(maxlen=N)

            events = STORAGE[intersection_id]

            if events:
                last_event = events[-1]
                last_ts = last_event['timestamp']
                if (timestamp - last_ts) < DEDUPE_WINDOW and \
                   last_event['phase'] == phase and \
                   last_event['remaining_time'] == remaining_time:
                    logger.info(f"Deduplicated event for {intersection_id}")
                    return spat_pb2.Ack(success=True, message="Event deduplicated")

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
        server.add_insecure_port('[::]:0')  # Dynamic port for tests
        server.start()
        return server
    except Exception as e:
        logger.error(f"Error starting gRPC server: {e}")

def serve_flask():
    flask_app.config['TESTING'] = True
    return flask_app.test_client()

class TestIngestionServicer(unittest.TestCase):
    def setUp(self):
        global STORAGE
        STORAGE.clear()

    def test_ingest_observation(self):
        servicer = IngestionServicer()
        timestamp = datetime.now()
        request = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp.timestamp()), nanos=timestamp.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        response = servicer.IngestObservation(request, None)
        self.assertTrue(response.success)
        self.assertEqual(len(STORAGE["test_intersection"]), 1)
        event = STORAGE["test_intersection"][0]
        self.assertEqual(event['intersection_id'], "test_intersection")
        self.assertEqual(event['phase'], "green")

    def test_deduplication(self):
        servicer = IngestionServicer()
        timestamp1 = datetime.now()
        request1 = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp1.timestamp()), nanos=timestamp1.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        servicer.IngestObservation(request1, None)

        timestamp2 = timestamp1 + timedelta(seconds=1)
        request2 = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp2.timestamp()), nanos=timestamp2.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        response = servicer.IngestObservation(request2, None)
        self.assertTrue(response.success)
        self.assertEqual(response.message, "Event deduplicated")
        self.assertEqual(len(STORAGE["test_intersection"]), 1)

    def test_deduplication_outside_window(self):
        servicer = IngestionServicer()
        timestamp1 = datetime.now()
        request1 = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp1.timestamp()), nanos=timestamp1.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        servicer.IngestObservation(request1, None)

        timestamp2 = timestamp1 + timedelta(seconds=5)  # Outside 3s window
        request2 = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp2.timestamp()), nanos=timestamp2.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        response = servicer.IngestObservation(request2, None)
        self.assertTrue(response.success)
        self.assertEqual(response.message, "Event ingested successfully")
        self.assertEqual(len(STORAGE["test_intersection"]), 2)

    def test_invalid_phase(self):
        servicer = IngestionServicer()
        timestamp = datetime.now()
        request = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp.timestamp()), nanos=timestamp.microsecond * 1000),
            intersection_id="test_intersection",
            phase="blue",  # Invalid phase
            remaining_time=30,
            event_type="SPaT_update"
        )
        response = servicer.IngestObservation(request, None)
        self.assertFalse(response.success)
        self.assertEqual(response.message, "Invalid phase")

    def test_invalid_remaining_time(self):
        servicer = IngestionServicer()
        timestamp = datetime.now()
        request = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp.timestamp()), nanos=timestamp.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=-5,  # Invalid
            event_type="SPaT_update"
        )
        response = servicer.IngestObservation(request, None)
        self.assertFalse(response.success)
        self.assertIn("Invalid remaining_time", response.message)

    def test_storage_limit(self):
        servicer = IngestionServicer()
        for i in range(12):
            timestamp = datetime.now() + timedelta(seconds=i)
            request = spat_pb2.Observation(
                timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp.timestamp()), nanos=timestamp.microsecond * 1000),
                intersection_id="test_intersection",
                phase="green",
                remaining_time=30 + i,
                event_type="SPaT_update"
            )
            servicer.IngestObservation(request, None)
        self.assertEqual(len(STORAGE["test_intersection"]), N)

class TestFlaskEndpoints(unittest.TestCase):
    def setUp(self):
        global STORAGE
        STORAGE.clear()

    def test_ingest_http(self):
        client = serve_flask()
        response = client.post('/ingest', json={
            'intersection_id': 'test_intersection',
            'phase': 'green',
            'remaining_time': 30,
            'timestamp': datetime.now().isoformat()
        })
        self.assertEqual(response.status_code, 200)
        self.assertIn('success', response.json)

    def test_status(self):
        # First ingest an event via servicer to populate storage
        servicer = IngestionServicer()
        timestamp = datetime.now()
        request = spat_pb2.Observation(
            timestamp=timestamp_pb2.Timestamp(seconds=int(timestamp.timestamp()), nanos=timestamp.microsecond * 1000),
            intersection_id="test_intersection",
            phase="green",
            remaining_time=30,
            event_type="SPaT_update"
        )
        servicer.IngestObservation(request, None)

        client = serve_flask()
        response = client.get('/status')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json['total_intersections'], 1)

    def test_ingest_http_invalid_data(self):
        client = serve_flask()
        response = client.post('/ingest', json={
            'intersection_id': '',  # Invalid
            'phase': 'green',
            'remaining_time': 30
        })
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.json['success'])

    def test_ingest_http_deduplication(self):
        client = serve_flask()
        ts1 = datetime.now().isoformat()
        response1 = client.post('/ingest', json={
            'intersection_id': 'test_intersection',
            'phase': 'green',
            'remaining_time': 30,
            'timestamp': ts1
        })
        self.assertEqual(response1.status_code, 200)

        ts2 = (datetime.fromisoformat(ts1) + timedelta(seconds=1)).isoformat()
        response2 = client.post('/ingest', json={
            'intersection_id': 'test_intersection',
            'phase': 'green',
            'remaining_time': 30,
            'timestamp': ts2
        })
        self.assertEqual(response2.status_code, 200)
        self.assertIn('deduplicated', response2.json['message'])

if __name__ == '__main__':
    unittest.main()
