import json
import logging
import time
import threading
import random
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional
from flask import Flask, jsonify, request
from flask_socketio import SocketIO
import pandas as pd
import argparse
import sys
import os
import xml.etree.ElementTree as ET
try:
    import traci
    import sumolib
    SUMO_AVAILABLE = True
except ImportError:
    SUMO_AVAILABLE = False
    logging.warning("SUMO libraries not available. TraCI and sumolib features disabled.")

# Set up logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = Flask(__name__)
app.config['SECRET_KEY'] = 'greensync_secret'
socketio = SocketIO(app, cors_allowed_origins="*")

class DataReplayer:
    def __init__(self, csv_file: str, speed: float = 1.0, sumo_config: Optional[str] = None, data_type: str = 'spat'):
        self.csv_file: str = csv_file
        self.speed: float = speed
        self.data: List[Dict[str, Any]] = []
        self.is_playing: bool = False
        self.current_index: int = 0
        self.data_type: str = data_type  # 'spat' or 'ngsim'
        self.sumo_config: Optional[str] = sumo_config
        self.traci_connected: bool = False
        self.intervals: List[float] = []  # Precomputed intervals
        self.noise_level: float = 0.0  # Variability
        self.dummy_users: int = 1  # Number of simulated users
        self.load_data()
        if self.sumo_config and SUMO_AVAILABLE:
            self.connect_traci()

    def load_data(self):
        """Load SPaT or NGSIM data from CSV file."""
        try:
            if not os.path.exists(self.csv_file):
                raise FileNotFoundError(f"CSV file '{self.csv_file}' not found.")

            df = pd.read_csv(self.csv_file)
            if self.data_type == 'spat':
                # Assume CSV has columns: timestamp, intersection_id, phase, remaining_time, event_type
                self.data = df.to_dict('records')
                # Parse timestamps and precompute intervals
                for i in range(len(self.data)):
                    self.data[i]['timestamp'] = pd.to_datetime(self.data[i]['timestamp'])
                self.intervals = [0.0]  # First event no delay
                for i in range(1, len(self.data)):
                    interval = (self.data[i]['timestamp'] - self.data[i-1]['timestamp']).total_seconds()
                    self.intervals.append(interval)
            elif self.data_type == 'ngsim':
                # Assume NGSIM columns: vehicle_id, timestamp, x, y, speed, lane, etc.
                self.data = df.to_dict('records')
                # Parse timestamps
                for i in range(len(self.data)):
                    self.data[i]['timestamp'] = pd.to_datetime(self.data[i]['timestamp'])
                # Precompute intervals
                self.intervals = [0.0]
                for i in range(1, len(self.data)):
                    interval = (self.data[i]['timestamp'] - self.data[i-1]['timestamp']).total_seconds()
                    self.intervals.append(interval)
            logger.info(f"Loaded {len(self.data)} events from {self.csv_file}")
        except Exception as e:
            logger.error(f"Error loading CSV: {e}")
            sys.exit(1)

    def connect_traci(self):
        """Connect to SUMO via TraCI."""
        if not SUMO_AVAILABLE:
            logger.warning("SUMO not available, skipping TraCI connection.")
            return
        try:
            traci.start([sumolib.checkBinary('sumo'), '-c', self.sumo_config])
            self.traci_connected = True
            logger.info("Connected to SUMO via TraCI.")
        except Exception as e:
            logger.error(f"Failed to connect to SUMO: {e}")
            self.traci_connected = False

    def generate_synthetic_spat(self, num_events: int, intersection_id: str = 'synth_int'):
        """Generate synthetic SPaT data."""
        self.data = []
        base_time = datetime.now()
        for i in range(num_events):
            phase = random.choice(['green', 'yellow', 'red'])
            remaining_time = random.randint(5, 60)
            event = {
                'timestamp': base_time + timedelta(seconds=i * 10),
                'intersection_id': intersection_id,
                'phase': phase,
                'remaining_time': remaining_time,
                'event_type': 'SPaT_update'
            }
            self.data.append(event)
        # Precompute intervals
        self.intervals = [10.0] * num_events  # 10s intervals
        logger.info(f"Generated {num_events} synthetic SPaT events.")

    def export_to_sumo_xml(self, output_file: str):
        """Export SPaT data to SUMO-compatible XML."""
        if not self.data:
            logger.error("No data to export.")
            return
        # Simple XML for signal programs
        root = ET.Element("additional")
        tl_logic = ET.SubElement(root, "tlLogic", id="synth_tl", type="static", programID="0", offset="0")
        for i, event in enumerate(self.data):
            phase = ET.SubElement(tl_logic, "phase", duration=str(event['remaining_time']), state=event['phase'][0].upper())  # G, Y, R
        tree = ET.ElementTree(root)
        tree.write(output_file)
        logger.info(f"Exported SUMO XML to {output_file}.")

    def convert_ngsim_to_routes(self, output_file: str):
        """Convert NGSIM data to SUMO route files."""
        if self.data_type != 'ngsim':
            logger.error("Data type is not NGSIM.")
            return
        # Group by vehicle_id
        vehicles = {}
        for event in self.data:
            vid = event['vehicle_id']
            if vid not in vehicles:
                vehicles[vid] = []
            vehicles[vid].append(event)
        # Create routes XML
        root = ET.Element("routes")
        for vid, traj in vehicles.items():
            route = ET.SubElement(root, "vehicle", id=str(vid), depart=str(traj[0]['timestamp']))
            # Simple route, assume lane
            ET.SubElement(route, "route", edges="edge1 edge2")  # Placeholder
        tree = ET.ElementTree(root)
        tree.write(output_file)
        logger.info(f"Exported NGSIM routes to {output_file}.")

    def simulate_dummy_users(self):
        """Simulate multiple dummy users reporting SPaT."""
        for i in range(self.dummy_users):
            # Simulate reporting
            logger.info(f"Dummy user {i} reporting SPaT.")
            # Could emit or send to app

    def replay_event(self):
        """Replay the next event as JSON and integrate with SUMO if connected."""
        if self.current_index >= len(self.data):
            logger.info("Replay completed.")
            self.is_playing = False
            return

        event = self.data[self.current_index]
        event_json = json.dumps({
            'timestamp': event.get('timestamp', datetime.now().isoformat()),
            'intersection_id': event.get('intersection_id', 'unknown'),
            'phase': event.get('phase', 'unknown'),
            'remaining_time': event.get('remaining_time', 0),
            'event_type': 'SPaT_update'
        })

        # Integrate with SUMO via TraCI
        if self.traci_connected and SUMO_AVAILABLE:
            try:
                intersection_id = event.get('intersection_id', 'unknown')
                phase = event.get('phase', 'green')
                # Map phase to SUMO phase index (assume 0=green, 1=yellow, 2=red)
                phase_map = {'green': 0, 'yellow': 1, 'red': 2}
                phase_index = phase_map.get(phase, 0)
                traci.trafficlight.setPhase(intersection_id, phase_index)
                logger.info(f"Set SUMO traffic light {intersection_id} to phase {phase}")
            except Exception as e:
                logger.error(f"Error setting SUMO phase: {e}")

        # Emit via WebSocket
        socketio.emit('spat_event', {'data': event_json})

        # Also expose via HTTP endpoint for polling
        logger.info(f"Replayed event {self.current_index + 1}: {event_json}")

        self.current_index += 1

    def start_replay(self):
        """Start replaying events at specified speed."""
        if not self.data:
            logger.error("No data loaded. Cannot start replay.")
            return

        self.is_playing = True
        logger.info(f"Starting replay at {self.speed}x speed.")

        def replay_loop():
            while self.is_playing and self.current_index < len(self.data):
                self.replay_event()
                # Use precomputed interval with speed and noise
                if self.current_index < len(self.intervals):
                    interval = self.intervals[self.current_index] / self.speed
                    if self.noise_level > 0:
                        interval += random.uniform(-self.noise_level, self.noise_level)
                    time.sleep(max(0, interval))
                else:
                    time.sleep(1 / self.speed)  # Fallback delay

            self.is_playing = False
            logger.info("Replay finished.")

        replay_thread = threading.Thread(target=replay_loop)
        replay_thread.daemon = True
        replay_thread.start()

    def stop_replay(self):
        """Stop the replay."""
        self.is_playing = False
        logger.info("Replay stopped.")

# Global replayer instance
replayer = None

@app.route('/start_replay', methods=['POST'])
def start_replay():
    global replayer
    data = request.json or {}
    speed = data.get('speed', 1.0)
    csv_file = data.get('csv_file', 'spat_data.csv')  # Default CSV

    try:
        replayer = DataReplayer(csv_file, speed)
        replayer.start_replay()
        return jsonify({'status': 'started', 'speed': speed, 'events': len(replayer.data)})
    except Exception as e:
        logger.error(f"Error starting replay: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/stop_replay', methods=['POST'])
def stop_replay():
    global replayer
    if replayer:
        replayer.stop_replay()
    return jsonify({'status': 'stopped'})

@app.route('/status', methods=['GET'])
def status():
    global replayer
    status = {
        'playing': replayer.is_playing if replayer else False,
        'current_index': replayer.current_index if replayer else 0,
        'total_events': len(replayer.data) if replayer else 0
    }
    return jsonify(status)

@app.route('/generate_synthetic', methods=['POST'])
def generate_synthetic():
    global replayer
    data = request.json or {}
    num_events = data.get('num_events', 10)
    intersection_id = data.get('intersection_id', 'synth_int')
    try:
        if not replayer:
            replayer = DataReplayer('dummy.csv', 1.0)  # Dummy init
        replayer.generate_synthetic_spat(num_events, intersection_id)
        return jsonify({'status': 'generated', 'events': num_events})
    except Exception as e:
        logger.error(f"Error generating synthetic data: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/export_sumo_xml', methods=['POST'])
def export_sumo_xml():
    global replayer
    data = request.json or {}
    output_file = data.get('output_file', 'sumo_output.xml')
    try:
        if replayer:
            replayer.export_to_sumo_xml(output_file)
            return jsonify({'status': 'exported', 'file': output_file})
        else:
            return jsonify({'error': 'No replayer instance'}), 400
    except Exception as e:
        logger.error(f"Error exporting SUMO XML: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/convert_ngsim', methods=['POST'])
def convert_ngsim():
    global replayer
    data = request.json or {}
    output_file = data.get('output_file', 'ngsim_routes.xml')
    try:
        if replayer and replayer.data_type == 'ngsim':
            replayer.convert_ngsim_to_routes(output_file)
            return jsonify({'status': 'converted', 'file': output_file})
        else:
            return jsonify({'error': 'No NGSIM replayer instance'}), 400
    except Exception as e:
        logger.error(f"Error converting NGSIM: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/simulate_users', methods=['POST'])
def simulate_users():
    global replayer
    try:
        if replayer:
            replayer.simulate_dummy_users()
            return jsonify({'status': 'simulated', 'users': replayer.dummy_users})
        else:
            return jsonify({'error': 'No replayer instance'}), 400
    except Exception as e:
        logger.error(f"Error simulating users: {e}")
        return jsonify({'error': str(e)}), 500

@socketio.on('connect')
def handle_connect():
    logger.info('Client connected')

@socketio.on('disconnect')
def handle_disconnect():
    logger.info('Client disconnected')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='SPaT Data Replayer')
    parser.add_argument('--csv', default='spat_data.csv', help='Path to SPaT CSV file')
    parser.add_argument('--speed', type=float, default=1.0, help='Replay speed multiplier')
    parser.add_argument('--port', type=int, default=5000, help='Port to run on')
    parser.add_argument('--sumo-config', help='Path to SUMO configuration file for TraCI integration')
    parser.add_argument('--data-type', choices=['spat', 'ngsim'], default='spat', help='Type of data to load (spat or ngsim)')
    parser.add_argument('--noise-level', type=float, default=0.0, help='Noise level for variability in replay intervals')
    parser.add_argument('--dummy-users', type=int, default=1, help='Number of dummy users to simulate')
    args = parser.parse_args()

    # Initialize and start replay if running as script
    replayer = DataReplayer(args.csv, args.speed, args.sumo_config, args.data_type)
    replayer.noise_level = args.noise_level
    replayer.dummy_users = args.dummy_users
    replayer.start_replay()

    logger.info(f"Starting server on port {args.port}")
    socketio.run(app, port=args.port, debug=True)
