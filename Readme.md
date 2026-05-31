# @heman/rate-limiter-core

A distributed rate limiter for Express, backed by Redis Lua scripts for atomic, race-condition-free enforcement across multiple server instances.

## Features

- **Two algorithms**: Token Bucket (burst-friendly) and Sliding Window (strict)
- **Atomic via Lua**: all state changes run inside Redis as a single atomic script — no race conditions under concurrent load
- **Standard HTTP headers**: `Retry-After`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` on every response
- **Proxy-aware**: reads `X-Forwarded-For` correctly so rate limiting works behind load balancers
- **Fail-open**: if Redis is unavailable, requests pass through — your API stays up
- **Fully typed**: discriminated union options prevent misconfiguration at compile time

## Installation

```bash
npm install @heman/rate-limiter-core ioredis
```

## Quick Start

### Token Bucket

Best when you want to allow short bursts but maintain a long-run average rate.

```typescript
import express from 'express';
import { createRateLimiter } from '@heman/rate-limiter-core';

const app = express();

app.use(createRateLimiter({
  redis: 'redis://localhost:6379',  // or pass an existing ioredis client
  algorithm: 'token-bucket',
  capacity: 100,       // bucket holds up to 100 tokens (burst limit)
  refillRate: 10,      // refill 10 tokens per second
}));

app.get('/', (req, res) => res.send('Hello!'));
app.listen(3000);
```

### Sliding Window

Best when you need strict "no more than N requests in last T seconds" enforcement.

```typescript
app.use(createRateLimiter({
  redis: 'redis://localhost:6379',
  algorithm: 'sliding-window',
  maxRequests: 100,       // max 100 requests...
  windowSizeMs: 60_000,  // ...per 60-second rolling window
}));
```

### Reusing an existing Redis client

```typescript
import Redis from 'ioredis';

const redis = new Redis('redis://localhost:6379');

app.use(createRateLimiter({
  redis,               // pass the client directly — no extra connection created
  algorithm: 'token-bucket',
  capacity: 50,
  refillRate: 5,
}));
```

### Per-user or per-route limiting

```typescript
// Key by authenticated user ID instead of IP
app.use(createRateLimiter({
  redis: 'redis://localhost:6379',
  algorithm: 'sliding-window',
  maxRequests: 1000,
  windowSizeMs: 60_000,
  keyExtractor: (req) => req.user?.id ?? req.ip ?? 'anonymous',
}));

// Apply different limits to different routes
const strictLimiter = createRateLimiter({ algorithm: 'sliding-window', maxRequests: 5,   windowSizeMs: 60_000, redis: '...' });
const looseLimiter  = createRateLimiter({ algorithm: 'token-bucket',   capacity: 500, refillRate: 50, redis: '...' });

app.post('/api/login', strictLimiter, loginHandler);
app.get('/api/data',   looseLimiter,  dataHandler);
```

### Custom rejection handler

```typescript
app.use(createRateLimiter({
  redis: 'redis://localhost:6379',
  algorithm: 'token-bucket',
  capacity: 100,
  refillRate: 10,
  onLimitReached: (req, res) => {
    res.status(429).json({
      error: 'Slow down!',
      retryAfter: res.getHeader('Retry-After'),
    });
  },
}));
```

## Response Headers

Every response includes standard rate-limit headers:

| Header | Description |
|---|---|
| `X-RateLimit-Remaining` | Requests remaining in the current window / tokens left in bucket |
| `Retry-After` | Seconds until the client may retry (only on 429) |
| `X-RateLimit-Reset` | Seconds until limit resets (only on 429) |

## Algorithm Comparison

| | Token Bucket | Sliding Window |
|---|---|---|
| **Burst handling** | ✅ Allows up to `capacity` burst | ❌ Strict at all times |
| **Memory (Redis)** | O(1) per key | O(n) — stores each request timestamp |
| **Accuracy** | High | Very high |
| **Best for** | APIs, user-facing endpoints | Auth endpoints, payment flows |

## Running Benchmarks

```bash
# Requires a local Redis instance
npm run benchmark
```

## License

ISC