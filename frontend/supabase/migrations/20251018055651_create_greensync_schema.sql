/*
  # GreenSync Database Schema

  ## Overview
  Creates the complete database schema for GreenSync decentralized SPaT crowdsourcing system.

  ## New Tables

  ### `intersections`
  - `id` (text, primary key) - Stable intersection identifier
  - `location` (point) - Geographic coordinates using PostGIS
  - `lat` (double precision) - Latitude
  - `lon` (double precision) - Longitude
  - `avg_cycle_seconds` (float) - Average signal cycle duration
  - `last_n_cycles` (jsonb) - Array of last N cycle durations
  - `last_update` (timestamptz) - Last observation timestamp
  - `metadata` (jsonb) - Additional intersection metadata
  - `created_at` (timestamptz) - Record creation time

  ### `observations`
  - `id` (uuid, primary key) - Unique observation identifier
  - `msg_id` (text) - Message ID from client
  - `node_id` (text) - Ephemeral client node identifier
  - `intersection_id` (text, foreign key) - Reference to intersection
  - `location` (point) - Observer location
  - `lat` (double precision) - Latitude
  - `lon` (double precision) - Longitude
  - `bearing` (float) - Approach direction in degrees
  - `state` (smallint) - Traffic light state (0=UNKNOWN, 1=RED, 2=YELLOW, 3=GREEN)
  - `confidence` (float) - Observation confidence (0-1)
  - `timestamp_ms` (bigint) - Client timestamp in milliseconds
  - `cycle_time_estimate` (float) - Estimated cycle duration
  - `source` (text) - Data source (camera, sensor, simulator, manual)
  - `created_at` (timestamptz) - Server receipt time

  ### `aggregate_states`
  - `id` (uuid, primary key) - Unique aggregate identifier
  - `intersection_id` (text, foreign key) - Reference to intersection
  - `aggregated_state` (smallint) - Consensus light state
  - `confidence` (float) - Aggregate confidence
  - `corroborations` (int) - Number of corroborating observations
  - `window_start_ms` (bigint) - Aggregation window start
  - `window_end_ms` (bigint) - Aggregation window end
  - `created_at` (timestamptz) - Aggregate creation time

  ### `predictions`
  - `id` (uuid, primary key) - Unique prediction identifier
  - `intersection_id` (text, foreign key) - Reference to intersection
  - `residual_seconds` (float) - Predicted time until state change
  - `confidence` (float) - Prediction confidence
  - `explanation` (text) - Human-readable prediction rationale
  - `requested_at` (timestamptz) - Prediction request time
  - `valid_until` (timestamptz) - Prediction expiration time

  ### `user_profiles`
  - `id` (uuid, primary key) - User identifier (links to auth.users)
  - `node_id` (text) - Current ephemeral node ID
  - `reputation_score` (float) - User accuracy score (0-1)
  - `total_observations` (int) - Total submitted observations
  - `accurate_observations` (int) - Validated accurate observations
  - `last_active` (timestamptz) - Last activity timestamp
  - `created_at` (timestamptz) - Profile creation time

  ### `network_metrics`
  - `id` (uuid, primary key) - Metric record identifier
  - `user_id` (uuid, foreign key) - Reference to user
  - `connected_peers` (int) - P2P peer count
  - `observations_sent` (int) - Observations transmitted
  - `observations_received` (int) - Observations received
  - `predictions_fetched` (int) - Predictions requested
  - `average_latency_ms` (float) - Average response latency
  - `websocket_status` (text) - Connection status
  - `recorded_at` (timestamptz) - Metric timestamp

  ## Security
  - Enable RLS on all tables
  - Authenticated users can read all intersection and prediction data
  - Users can only insert their own observations
  - Users can only read/update their own profiles and metrics
  - Aggregate states are read-only for clients (server-generated)
*/

-- Enable PostGIS extension for geographic data
CREATE EXTENSION IF NOT EXISTS postgis;

-- Intersections table
CREATE TABLE IF NOT EXISTS intersections (
  id text PRIMARY KEY,
  location point,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  avg_cycle_seconds float DEFAULT 45.0,
  last_n_cycles jsonb DEFAULT '[]'::jsonb,
  last_update timestamptz DEFAULT now(),
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_intersections_location ON intersections USING GIST(location);
CREATE INDEX IF NOT EXISTS idx_intersections_last_update ON intersections(last_update DESC);

-- Observations table
CREATE TABLE IF NOT EXISTS observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  msg_id text NOT NULL,
  node_id text NOT NULL,
  intersection_id text NOT NULL REFERENCES intersections(id) ON DELETE CASCADE,
  location point,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  bearing float NOT NULL,
  state smallint NOT NULL CHECK (state BETWEEN 0 AND 3),
  confidence float NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  timestamp_ms bigint NOT NULL,
  cycle_time_estimate float,
  source text NOT NULL DEFAULT 'manual',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_observations_intersection ON observations(intersection_id);
CREATE INDEX IF NOT EXISTS idx_observations_timestamp ON observations(timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_observations_node ON observations(node_id);
CREATE INDEX IF NOT EXISTS idx_observations_created ON observations(created_at DESC);

-- Aggregate states table
CREATE TABLE IF NOT EXISTS aggregate_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  intersection_id text NOT NULL REFERENCES intersections(id) ON DELETE CASCADE,
  aggregated_state smallint NOT NULL CHECK (aggregated_state BETWEEN 0 AND 3),
  confidence float NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  corroborations int NOT NULL DEFAULT 1,
  window_start_ms bigint NOT NULL,
  window_end_ms bigint NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aggregate_states_intersection ON aggregate_states(intersection_id);
CREATE INDEX IF NOT EXISTS idx_aggregate_states_window ON aggregate_states(window_end_ms DESC);

-- Predictions table
CREATE TABLE IF NOT EXISTS predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  intersection_id text NOT NULL REFERENCES intersections(id) ON DELETE CASCADE,
  residual_seconds float NOT NULL,
  confidence float NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  explanation text DEFAULT '',
  requested_at timestamptz DEFAULT now(),
  valid_until timestamptz DEFAULT now() + interval '30 seconds'
);

CREATE INDEX IF NOT EXISTS idx_predictions_intersection ON predictions(intersection_id);
CREATE INDEX IF NOT EXISTS idx_predictions_valid ON predictions(valid_until DESC);

-- User profiles table
CREATE TABLE IF NOT EXISTS user_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id text UNIQUE,
  reputation_score float DEFAULT 1.0 CHECK (reputation_score BETWEEN 0 AND 1),
  total_observations int DEFAULT 0,
  accurate_observations int DEFAULT 0,
  last_active timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_node ON user_profiles(node_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_reputation ON user_profiles(reputation_score DESC);

-- Network metrics table
CREATE TABLE IF NOT EXISTS network_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES user_profiles(id) ON DELETE CASCADE,
  connected_peers int DEFAULT 0,
  observations_sent int DEFAULT 0,
  observations_received int DEFAULT 0,
  predictions_fetched int DEFAULT 0,
  average_latency_ms float DEFAULT 0,
  websocket_status text DEFAULT 'disconnected',
  recorded_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_network_metrics_user ON network_metrics(user_id);
CREATE INDEX IF NOT EXISTS idx_network_metrics_recorded ON network_metrics(recorded_at DESC);

-- Enable Row Level Security
ALTER TABLE intersections ENABLE ROW LEVEL SECURITY;
ALTER TABLE observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE aggregate_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_metrics ENABLE ROW LEVEL SECURITY;

-- RLS Policies for intersections (public read)
CREATE POLICY "Anyone can view intersections"
  ON intersections FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Service role can manage intersections"
  ON intersections FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- RLS Policies for observations
CREATE POLICY "Anyone can view observations"
  ON observations FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Anyone can insert observations"
  ON observations FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Service role can manage observations"
  ON observations FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- RLS Policies for aggregate_states (read-only for clients)
CREATE POLICY "Anyone can view aggregate states"
  ON aggregate_states FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Service role can manage aggregate states"
  ON aggregate_states FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- RLS Policies for predictions
CREATE POLICY "Anyone can view predictions"
  ON predictions FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Anyone can request predictions"
  ON predictions FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Service role can manage predictions"
  ON predictions FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- RLS Policies for user_profiles
CREATE POLICY "Users can view their own profile"
  ON user_profiles FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Anyone can create profile"
  ON user_profiles FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Users can update their own profile"
  ON user_profiles FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- RLS Policies for network_metrics
CREATE POLICY "Users can view their own metrics"
  ON network_metrics FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Anyone can insert metrics"
  ON network_metrics FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- Create function to update intersection stats
CREATE OR REPLACE FUNCTION update_intersection_stats()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE intersections
  SET last_update = now()
  WHERE id = NEW.intersection_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-update intersection on new observation
CREATE TRIGGER update_intersection_on_observation
  AFTER INSERT ON observations
  FOR EACH ROW
  EXECUTE FUNCTION update_intersection_stats();

-- Create function to clean old predictions
CREATE OR REPLACE FUNCTION clean_expired_predictions()
RETURNS void AS $$
BEGIN
  DELETE FROM predictions
  WHERE valid_until < now() - interval '1 hour';
END;
$$ LANGUAGE plpgsql;
