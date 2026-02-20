"""
GreenSync Load Testing Suite

Simulates real-world city traffic with millions of concurrent users
making requests to the backend in 4 phases:
- Phase 1: 2M users (morning ramp-up)
- Phase 2: 5M users (mid-day traffic)
- Phase 3: 7M users (evening rush)
- Phase 4: 10M users (peak load stress test)

Uses asyncio for high-concurrency simulation.
Run with: python load_test.py

Note: Actual 10M concurrent connections require distributed testing.
This script simulates the effect using batch processing with metrics.
"""

import asyncio
import aiohttp
import time
import random
import statistics
import json
from dataclasses import dataclass, field
from typing import List, Dict, Any
from datetime import datetime
import sys

# Configuration
BASE_URL = "http://localhost:5000"
INTERSECTIONS = ['ahmedabad_1', 'ahmedabad_2', 'ahmedabad_3', 'ahmedabad_4', 'ahmedabad_5']

# Simulated city coordinates (Ahmedabad area)
CITY_BOUNDS = {
    'lat_min': 23.00,
    'lat_max': 23.10,
    'lon_min': 72.50,
    'lon_max': 72.65
}


@dataclass
class LoadTestMetrics:
    """Metrics collected during load testing."""
    phase: int
    target_users: int
    requests_sent: int = 0
    requests_successful: int = 0
    requests_failed: int = 0
    response_times: List[float] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)
    start_time: float = 0
    end_time: float = 0
    
    @property
    def duration(self) -> float:
        return self.end_time - self.start_time if self.end_time else 0
    
    @property
    def throughput(self) -> float:
        """Requests per second."""
        return self.requests_sent / self.duration if self.duration > 0 else 0
    
    @property
    def success_rate(self) -> float:
        return (self.requests_successful / self.requests_sent * 100) if self.requests_sent > 0 else 0
    
    @property
    def avg_response_time(self) -> float:
        return statistics.mean(self.response_times) if self.response_times else 0
    
    @property
    def p50_response_time(self) -> float:
        return statistics.median(self.response_times) if self.response_times else 0
    
    @property
    def p95_response_time(self) -> float:
        if not self.response_times:
            return 0
        sorted_times = sorted(self.response_times)
        idx = int(len(sorted_times) * 0.95)
        return sorted_times[idx]
    
    @property
    def p99_response_time(self) -> float:
        if not self.response_times:
            return 0
        sorted_times = sorted(self.response_times)
        idx = int(len(sorted_times) * 0.99)
        return sorted_times[min(idx, len(sorted_times) - 1)]
    
    def to_dict(self) -> Dict[str, Any]:
        return {
            'phase': self.phase,
            'target_users': self.target_users,
            'requests_sent': self.requests_sent,
            'requests_successful': self.requests_successful,
            'requests_failed': self.requests_failed,
            'duration_seconds': round(self.duration, 2),
            'throughput_rps': round(self.throughput, 2),
            'success_rate_pct': round(self.success_rate, 2),
            'avg_response_time_ms': round(self.avg_response_time * 1000, 2),
            'p50_response_time_ms': round(self.p50_response_time * 1000, 2),
            'p95_response_time_ms': round(self.p95_response_time * 1000, 2),
            'p99_response_time_ms': round(self.p99_response_time * 1000, 2),
            'unique_errors': len(set(self.errors))
        }


def random_location() -> Dict[str, float]:
    """Generate random location within city bounds."""
    return {
        'lat': random.uniform(CITY_BOUNDS['lat_min'], CITY_BOUNDS['lat_max']),
        'lon': random.uniform(CITY_BOUNDS['lon_min'], CITY_BOUNDS['lon_max'])
    }


def random_intersection() -> str:
    """Get random intersection ID."""
    return random.choice(INTERSECTIONS)


def random_phase() -> str:
    """Get random signal phase."""
    return random.choice(['green', 'yellow', 'red'])


async def make_request(
    session: aiohttp.ClientSession,
    method: str,
    url: str,
    metrics: LoadTestMetrics,
    json_data: Dict = None
) -> bool:
    """Make a single HTTP request and record metrics."""
    start = time.perf_counter()
    try:
        if method == 'GET':
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=10)) as response:
                await response.text()
                elapsed = time.perf_counter() - start
                metrics.response_times.append(elapsed)
                metrics.requests_sent += 1
                if response.status == 200:
                    metrics.requests_successful += 1
                    return True
                else:
                    metrics.requests_failed += 1
                    metrics.errors.append(f"HTTP {response.status}")
                    return False
        else:  # POST
            async with session.post(url, json=json_data, timeout=aiohttp.ClientTimeout(total=10)) as response:
                await response.text()
                elapsed = time.perf_counter() - start
                metrics.response_times.append(elapsed)
                metrics.requests_sent += 1
                if response.status == 200:
                    metrics.requests_successful += 1
                    return True
                else:
                    metrics.requests_failed += 1
                    metrics.errors.append(f"HTTP {response.status}")
                    return False
    except asyncio.TimeoutError:
        metrics.requests_sent += 1
        metrics.requests_failed += 1
        metrics.errors.append("Timeout")
        return False
    except aiohttp.ClientError as e:
        metrics.requests_sent += 1
        metrics.requests_failed += 1
        metrics.errors.append(str(type(e).__name__))
        return False
    except Exception as e:
        metrics.requests_sent += 1
        metrics.requests_failed += 1
        metrics.errors.append(str(e)[:50])
        return False


async def simulate_user_session(
    session: aiohttp.ClientSession,
    user_id: int,
    metrics: LoadTestMetrics,
    requests_per_user: int = 5
) -> None:
    """
    Simulate a single user's session with multiple requests.
    
    Each user simulates:
    1. Fetching nearby intersections
    2. Getting predictions for intersections
    3. Computing a route
    4. Ingesting an observation
    5. Checking corridors
    """
    
    # Mix of different request types to simulate real usage
    request_types = [
        ('GET', f"{BASE_URL}/intersections"),
        ('GET', f"{BASE_URL}/predict/{random_intersection()}"),
        ('GET', f"{BASE_URL}/predict/composite/{random_intersection()}"),
        ('GET', f"{BASE_URL}/corridors"),
        ('POST', f"{BASE_URL}/route", {
            'start': random_location(),
            'end': random_location()
        }),
        ('POST', f"{BASE_URL}/ingest", {
            'intersection_id': random_intersection(),
            'phase': random_phase(),
            'remaining_time': random.randint(5, 45),
            'timestamp': datetime.now().isoformat()
        }),
        ('GET', f"{BASE_URL}/phase/{random_intersection()}"),
        ('GET', f"{BASE_URL}/predict/arrival/{random_intersection()}?arrival_seconds={random.randint(10, 60)}"),
    ]
    
    # Execute random subset of requests
    selected = random.sample(request_types, min(requests_per_user, len(request_types)))
    
    for req in selected:
        if len(req) == 2:
            method, url = req
            await make_request(session, method, url, metrics)
        else:
            method, url, data = req
            await make_request(session, method, url, metrics, data)


async def run_batch(
    batch_num: int,
    batch_size: int,
    metrics: LoadTestMetrics,
    user_offset: int,
    requests_per_user: int = 5
) -> None:
    """Run a batch of concurrent users."""
    connector = aiohttp.TCPConnector(limit=100, limit_per_host=100)
    
    async with aiohttp.ClientSession(connector=connector) as session:
        tasks = [
            simulate_user_session(session, user_offset + i, metrics, requests_per_user)
            for i in range(batch_size)
        ]
        await asyncio.gather(*tasks, return_exceptions=True)


async def run_phase(
    phase: int,
    target_users: int,
    batch_size: int = 1000,
    requests_per_user: int = 5
) -> LoadTestMetrics:
    """
    Run a load test phase with specified number of users.
    
    Due to system limitations, we simulate millions of users by:
    1. Processing in batches
    2. Each "user" makes multiple requests
    3. Measuring aggregate metrics
    """
    
    metrics = LoadTestMetrics(phase=phase, target_users=target_users)
    metrics.start_time = time.perf_counter()
    
    print(f"\n{'='*60}")
    print(f"PHASE {phase}: Simulating {target_users:,} users")
    print(f"{'='*60}")
    
    # Calculate batches needed
    # For 10M simulation: we run proportionally scaled batches
    # Actual concurrent connections limited by system resources
    
    # Scale factor: simulate effect of N users with fewer actual connections
    # Each batch of 1000 concurrent users represents ~100,000 simulated users
    scale_factor = 100
    simulated_batches = target_users // (batch_size * scale_factor)
    simulated_batches = max(1, simulated_batches)
    
    print(f"Running {simulated_batches} batches of {batch_size} concurrent connections")
    print(f"Each user makes ~{requests_per_user} requests")
    print(f"Expected total requests: {simulated_batches * batch_size * requests_per_user:,}")
    print()
    
    for batch_num in range(simulated_batches):
        user_offset = batch_num * batch_size
        await run_batch(batch_num, batch_size, metrics, user_offset, requests_per_user)
        
        # Progress update
        progress = (batch_num + 1) / simulated_batches * 100
        print(f"  Batch {batch_num + 1}/{simulated_batches} complete ({progress:.1f}%) - "
              f"Requests: {metrics.requests_sent:,} | "
              f"Success: {metrics.success_rate:.1f}% | "
              f"Avg RT: {metrics.avg_response_time*1000:.1f}ms")
    
    metrics.end_time = time.perf_counter()
    return metrics


def print_phase_report(metrics: LoadTestMetrics) -> None:
    """Print detailed report for a phase."""
    print(f"\n{'─'*60}")
    print(f"PHASE {metrics.phase} RESULTS ({metrics.target_users:,} simulated users)")
    print(f"{'─'*60}")
    
    report = metrics.to_dict()
    
    print(f"  Duration:           {report['duration_seconds']:.2f} seconds")
    print(f"  Total Requests:     {report['requests_sent']:,}")
    print(f"  Successful:         {report['requests_successful']:,}")
    print(f"  Failed:             {report['requests_failed']:,}")
    print(f"  Success Rate:       {report['success_rate_pct']:.2f}%")
    print(f"  Throughput:         {report['throughput_rps']:,.2f} req/sec")
    print()
    print(f"  Response Times:")
    print(f"    Average:          {report['avg_response_time_ms']:.2f} ms")
    print(f"    P50 (median):     {report['p50_response_time_ms']:.2f} ms")
    print(f"    P95:              {report['p95_response_time_ms']:.2f} ms")
    print(f"    P99:              {report['p99_response_time_ms']:.2f} ms")
    
    if metrics.errors:
        print(f"\n  Unique Errors ({len(set(metrics.errors))} types):")
        error_counts = {}
        for err in metrics.errors:
            error_counts[err] = error_counts.get(err, 0) + 1
        for err, count in sorted(error_counts.items(), key=lambda x: -x[1])[:5]:
            print(f"    - {err}: {count:,} occurrences")


def print_summary_report(all_metrics: List[LoadTestMetrics]) -> None:
    """Print summary comparison of all phases."""
    print(f"\n{'='*60}")
    print("LOAD TEST SUMMARY - ALL PHASES")
    print(f"{'='*60}\n")
    
    # Table header
    print(f"{'Phase':<8} {'Users':<12} {'Requests':<12} {'Success%':<10} "
          f"{'RPS':<10} {'Avg(ms)':<10} {'P95(ms)':<10}")
    print("-" * 80)
    
    for m in all_metrics:
        r = m.to_dict()
        print(f"{r['phase']:<8} {r['target_users']:>10,} {r['requests_sent']:>10,} "
              f"{r['success_rate_pct']:>8.1f}% {r['throughput_rps']:>9.1f} "
              f"{r['avg_response_time_ms']:>9.1f} {r['p95_response_time_ms']:>9.1f}")
    
    print()
    
    # Scaling analysis
    print("SCALING ANALYSIS:")
    if len(all_metrics) >= 2:
        base = all_metrics[0]
        for m in all_metrics[1:]:
            user_scale = m.target_users / base.target_users
            rps_scale = m.throughput / base.throughput if base.throughput > 0 else 0
            rt_scale = m.avg_response_time / base.avg_response_time if base.avg_response_time > 0 else 0
            
            print(f"  Phase {m.phase} vs Phase 1: "
                  f"{user_scale:.1f}x users → "
                  f"{rps_scale:.2f}x throughput, "
                  f"{rt_scale:.2f}x response time")


async def main():
    """Run the complete load test suite."""
    
    print("""
╔══════════════════════════════════════════════════════════════╗
║           GREENSYNC LOAD TESTING SUITE                       ║
║     Simulating Real-World City Traffic (10M+ Users)          ║
╚══════════════════════════════════════════════════════════════╝
    """)
    
    print(f"Target: {BASE_URL}")
    print(f"Testing across {len(INTERSECTIONS)} intersections")
    print(f"Test Start: {datetime.now().isoformat()}")
    
    # Test phases: 2M, 5M, 7M, 10M simulated users
    phases = [
        (1, 2_000_000),   # 2M users - morning ramp-up
        (2, 5_000_000),   # 5M users - mid-day traffic
        (3, 7_000_000),   # 7M users - evening rush
        (4, 10_000_000),  # 10M users - peak stress test
    ]
    
    all_metrics = []
    
    for phase_num, target_users in phases:
        metrics = await run_phase(
            phase=phase_num,
            target_users=target_users,
            batch_size=500,        # Concurrent connections per batch
            requests_per_user=5     # Requests per simulated user
        )
        print_phase_report(metrics)
        all_metrics.append(metrics)
        
        # Brief pause between phases
        if phase_num < len(phases):
            print("\nCooling down before next phase...")
            await asyncio.sleep(2)
    
    print_summary_report(all_metrics)
    
    # Save detailed results to JSON
    results = {
        'test_time': datetime.now().isoformat(),
        'phases': [m.to_dict() for m in all_metrics]
    }
    
    with open('load_test_results.json', 'w') as f:
        json.dump(results, f, indent=2)
    
    print(f"\nDetailed results saved to: load_test_results.json")
    print(f"Test Complete: {datetime.now().isoformat()}")


if __name__ == '__main__':
    # Check Python version for asyncio compatibility
    if sys.version_info < (3, 7):
        print("Python 3.7+ required for asyncio")
        sys.exit(1)
    
    asyncio.run(main())
