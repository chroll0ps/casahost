package com.casahost.backend.common.security;

import com.casahost.backend.common.exception.CustomException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Small bounded server-side guard for unauthenticated authentication routes.
 * The durable/session architecture and distributed limiter remain M8-R2 work;
 * this prevents an individual node from becoming an unthrottled oracle now.
 */
@Component
public class AuthRateLimiter {
    private static final int MAX_BUCKETS = 10_000;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    public void check(String key, int limit, Duration window) {
        long now = System.currentTimeMillis();
        Bucket bucket = buckets.computeIfAbsent(key, ignored -> new Bucket(now));
        if (now - bucket.startedAt.get() >= window.toMillis()) {
            bucket.startedAt.set(now);
            bucket.count.set(0);
        }
        int current = bucket.count.incrementAndGet();
        if (buckets.size() > MAX_BUCKETS) {
            buckets.entrySet().removeIf(entry -> now - entry.getValue().startedAt.get() > window.toMillis());
        }
        if (current > limit) {
            throw new CustomException("Too many authentication attempts. Try again shortly.", HttpStatus.TOO_MANY_REQUESTS, "AUTH_RATE_LIMITED");
        }
    }

    private static final class Bucket {
        private final AtomicLong startedAt;
        private final AtomicInteger count = new AtomicInteger();

        private Bucket(long startedAt) {
            this.startedAt = new AtomicLong(startedAt);
        }
    }
}
