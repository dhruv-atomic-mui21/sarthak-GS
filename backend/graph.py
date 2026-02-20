import math
from typing import Dict, List, Tuple, Optional, Any
import heapq

# Define intersections for Ahmedabad MVP
INTERSECTIONS = {
    'ahmedabad_1': {'lat': 23.0258, 'lon': 72.6000, 'name': 'Near Ahmedabad Railway Station'},
    'ahmedabad_2': {'lat': 23.0380, 'lon': 72.5660, 'name': 'Near Sardar Patel Stadium'},
    'ahmedabad_3': {'lat': 23.0600, 'lon': 72.5800, 'name': 'Near Sabarmati Riverfront'},
    'ahmedabad_4': {'lat': 23.0225, 'lon': 72.5714, 'name': 'Near Law Garden'},
    'ahmedabad_5': {'lat': 23.0300, 'lon': 72.5800, 'name': 'Near Ellis Bridge'},
}

# Define corridors (groups of synchronized intersections)
CORRIDORS = {
    'main_corridor': ['ahmedabad_1', 'ahmedabad_5', 'ahmedabad_3'],
    'stadium_route': ['ahmedabad_2', 'ahmedabad_4', 'ahmedabad_5'],
}

# Build graph: undirected graph with edges if distance < 5km
GRAPH: Dict[str, Dict[str, float]] = {}

def haversine_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate the great circle distance between two points in km."""
    R = 6371  # Earth radius in km
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon/2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    return R * c

def build_graph():
    """Build the graph with edges based on proximity."""
    global GRAPH
    GRAPH = {node: {} for node in INTERSECTIONS}
    for node1, data1 in INTERSECTIONS.items():
        for node2, data2 in INTERSECTIONS.items():
            if node1 != node2:
                dist = haversine_distance(data1['lat'], data1['lon'], data2['lat'], data2['lon'])
                if dist < 5.0:  # Connect if within 5km
                    GRAPH[node1][node2] = dist
                    GRAPH[node2][node1] = dist  # Undirected

build_graph()


def get_signal_wait_penalty(intersection_id: str, storage: dict) -> float:
    """
    Get predicted wait time at intersection based on current signal state.
    Returns wait penalty in seconds.
    """
    if not storage or intersection_id not in storage:
        return 0.0
    
    events = storage.get(intersection_id, [])
    if not events:
        return 0.0
    
    # Get latest event
    latest = events[-1] if events else None
    if not latest:
        return 0.0
    
    phase = latest.get('phase', 'unknown')
    remaining_time = latest.get('remaining_time', 0)
    
    # If green, no wait penalty
    if phase == 'green':
        return 0.0
    # If yellow, small penalty (transitioning)
    elif phase == 'yellow':
        return remaining_time + 5  # Yellow + some buffer for red
    # If red, full wait penalty
    elif phase == 'red':
        return remaining_time
    
    return 15.0  # Default penalty for unknown state


def dynamic_edge_weight(from_node: str, to_node: str, storage: dict, 
                        avg_speed_kmh: float = 30.0) -> float:
    """
    Calculate dynamic edge weight: f(x) = travel_time + wait_penalty
    
    This is the core of the enhanced routing - edges become more expensive
    when the destination intersection has a red light.
    
    Args:
        from_node: Starting intersection ID
        to_node: Destination intersection ID
        storage: In-memory signal state storage
        avg_speed_kmh: Average travel speed
    
    Returns:
        Total cost in seconds (travel time + signal wait)
    """
    if from_node not in GRAPH or to_node not in GRAPH[from_node]:
        return float('inf')
    
    base_distance = GRAPH[from_node][to_node]  # km
    travel_time = (base_distance / avg_speed_kmh) * 3600  # seconds
    
    # Get signal wait prediction at destination
    wait_penalty = get_signal_wait_penalty(to_node, storage)
    
    return travel_time + wait_penalty


def a_star(start: str, goal: str, storage: dict = None, use_dynamic_weights: bool = True) -> Optional[List[str]]:
    """
    A* pathfinding algorithm with optional dynamic signal-based weighting.
    
    Args:
        start: Starting intersection ID
        goal: Destination intersection ID
        storage: Signal state storage for dynamic weighting (optional)
        use_dynamic_weights: If True, use signal-based costs; if False, use static distances
    
    Returns:
        List of intersection IDs representing the path, or None if no path found
    """
    if start not in GRAPH or goal not in GRAPH:
        return None

    # Priority queue: (f_score, node)
    open_set = []
    heapq.heappush(open_set, (0, start))

    came_from: Dict[str, Optional[str]] = {start: None}
    g_score: Dict[str, float] = {node: float('inf') for node in GRAPH}
    g_score[start] = 0
    f_score: Dict[str, float] = {node: float('inf') for node in GRAPH}
    f_score[start] = heuristic(start, goal)
    
    # Track nodes in open set for efficient lookup
    open_set_hash = {start}

    while open_set:
        _, current = heapq.heappop(open_set)
        open_set_hash.discard(current)

        if current == goal:
            return reconstruct_path(came_from, current)

        for neighbor in GRAPH[current]:
            # Use dynamic or static weight
            if use_dynamic_weights and storage is not None:
                weight = dynamic_edge_weight(current, neighbor, storage)
            else:
                # Static weight: just distance converted to approximate time
                weight = (GRAPH[current][neighbor] / 30.0) * 3600  # seconds at 30 km/h
            
            tentative_g_score = g_score[current] + weight
            
            if tentative_g_score < g_score[neighbor]:
                came_from[neighbor] = current
                g_score[neighbor] = tentative_g_score
                f_score[neighbor] = tentative_g_score + heuristic(neighbor, goal)
                
                if neighbor not in open_set_hash:
                    heapq.heappush(open_set, (f_score[neighbor], neighbor))
                    open_set_hash.add(neighbor)

    return None  # No path found


def heuristic(node: str, goal: str) -> float:
    """
    Euclidean heuristic for A*.
    Returns estimated time in seconds based on straight-line distance.
    """
    lat1, lon1 = INTERSECTIONS[node]['lat'], INTERSECTIONS[node]['lon']
    lat2, lon2 = INTERSECTIONS[goal]['lat'], INTERSECTIONS[goal]['lon']
    distance_km = haversine_distance(lat1, lon1, lat2, lon2)
    # Convert to time estimate at average speed (30 km/h)
    return (distance_km / 30.0) * 3600


def reconstruct_path(came_from: Dict[str, Optional[str]], current: str) -> List[str]:
    """Reconstruct path from A*."""
    path = [current]
    while came_from[current] is not None:
        current = came_from[current]
        path.append(current)
    path.reverse()
    return path


def find_nearest_intersection(lat: float, lon: float) -> str:
    """Find the nearest intersection to given coordinates."""
    min_dist = float('inf')
    nearest = None
    for node, data in INTERSECTIONS.items():
        dist = haversine_distance(lat, lon, data['lat'], data['lon'])
        if dist < min_dist:
            min_dist = dist
            nearest = node
    return nearest


def compute_route_etas(path: List[str], storage: dict, avg_speed_kmh: float = 30.0) -> Dict[str, Dict[str, Any]]:
    """
    Compute ETAs for each intersection in the route path using dynamic weights.
    
    Returns dict mapping intersection_id to ETA info including:
    - eta_seconds: Cumulative time to reach this intersection
    - wait_penalty: Predicted wait time at this intersection
    - confidence: Prediction confidence
    - position_in_route: 1-indexed position
    """
    from predictor import predict  # Import here to avoid circular import

    etas = {}
    current_time = 0.0  # Cumulative time in seconds

    for i, intersection_id in enumerate(path):
        # Get prediction for this intersection
        prediction = predict(intersection_id, storage)
        residual_time = prediction.get('residual_time', 0) or 0
        confidence = prediction.get('confidence', 0)
        
        # Get wait penalty
        wait_penalty = get_signal_wait_penalty(intersection_id, storage)

        etas[intersection_id] = {
            'eta_seconds': current_time,
            'wait_penalty': wait_penalty,
            'residual_time': residual_time,
            'confidence': confidence,
            'position_in_route': i + 1,
            'total_route_intersections': len(path)
        }

        # Add travel time to next intersection (if not last)
        if i < len(path) - 1:
            next_id = path[i + 1]
            edge_cost = dynamic_edge_weight(intersection_id, next_id, storage, avg_speed_kmh)
            current_time += edge_cost
        else:
            current_time += wait_penalty

    return etas


def calculate_corridor_velocity(corridor_name: str, storage: dict) -> dict:
    """
    Calculate the "velocity" of a corridor based on how many lights are green.
    
    A synchronized green wave has velocity near 1.0, meaning traffic flows freely.
    A corridor with many red lights has velocity near 0.0.
    
    Args:
        corridor_name: Name of corridor from CORRIDORS dict
        storage: Signal state storage
    
    Returns:
        Dict with velocity (0-1), is_synchronized flag, and counts
    """
    if corridor_name not in CORRIDORS:
        return {'velocity': 0.5, 'is_synchronized': False, 'green_count': 0, 'total': 0}
    
    corridor_intersections = CORRIDORS[corridor_name]
    green_count = 0
    
    for intersection_id in corridor_intersections:
        events = storage.get(intersection_id, [])
        if events and events[-1].get('phase') == 'green':
            green_count += 1
    
    total = len(corridor_intersections)
    sync_ratio = green_count / total if total > 0 else 0
    
    return {
        'velocity': sync_ratio,
        'is_synchronized': sync_ratio > 0.8,  # >80% green = synchronized
        'green_count': green_count,
        'total': total
    }


def get_all_corridor_statuses(storage: dict) -> Dict[str, dict]:
    """Get velocity status for all defined corridors."""
    return {
        name: calculate_corridor_velocity(name, storage)
        for name in CORRIDORS
    }
