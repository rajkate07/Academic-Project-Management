import threading
import time
import math


class SlidingWindowRateLimiter:
    def __init__(self):
        self._lock = threading.Lock()
        self._buckets = {}

    def check_and_record(self, key: str, max_attempts: int, window_seconds: int):
        now = time.time()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets.get(key, [])
            bucket = [ts for ts in bucket if ts > cutoff]
            if len(bucket) >= max_attempts:
                retry_after = max(1, math.ceil(bucket[0] + window_seconds - now))
                self._buckets[key] = bucket
                return False, retry_after
            bucket.append(now)
            self._buckets[key] = bucket
            return True, 0

    def reset(self, key: str):
        with self._lock:
            self._buckets.pop(key, None)

    def clear_all(self):
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()
