import { Request, Response, NextFunction } from 'express';
import { DistributedTokenBucket } from '../algorithms/token-bucket';
import { DistributedSlidingWindow } from '../algorithms/sliding-window';
import Redis from 'ioredis';

// -------------------------------------------------------------------
// Discriminated union: no more ambiguous refillRateOrWindow param
// -------------------------------------------------------------------
interface BaseOptions {
  /**
   * Pass an existing ioredis client OR a Redis connection URL string.
   * Prefer passing an existing client to avoid creating extra connections.
   */
  redis: Redis | string;

  /**
   * Custom key extractor. Defaults to X-Forwarded-For → req.ip → 'global'.
   * Override to key by user ID, API key, route, etc.
   */
  keyExtractor?: (req: Request) => string;

  /**
   * Called when a request is rejected. Defaults to 429 JSON response.
   */
  onLimitReached?: (req: Request, res: Response) => void;
}

interface TokenBucketOptions extends BaseOptions {
  algorithm: 'token-bucket';
  /** Maximum tokens the bucket can hold (= burst capacity) */
  capacity: number;
  /** Tokens added per second */
  refillRate: number;
}

interface SlidingWindowOptions extends BaseOptions {
  algorithm: 'sliding-window';
  /** Maximum requests allowed within the window */
  maxRequests: number;
  /** Window duration in milliseconds */
  windowSizeMs: number;
}

export type RateLimiterOptions = TokenBucketOptions | SlidingWindowOptions;

// -------------------------------------------------------------------
// Default key extractor: handles proxied IPs correctly
// -------------------------------------------------------------------
function defaultKeyExtractor(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    // x-forwarded-for can be "client, proxy1, proxy2" — take the first
    const clientIp = Array.isArray(forwarded) ? forwarded[0] : forwarded.split(',')[0].trim();
    return clientIp;
  }
  return req.ip ?? 'global';
}

// -------------------------------------------------------------------
// Factory
// -------------------------------------------------------------------
export function createRateLimiter(options: RateLimiterOptions) {
  const redisClient: Redis =
    typeof options.redis === 'string' ? new Redis(options.redis) : options.redis;

  // Surface Redis connection errors so they don't silently swallow
  if (typeof options.redis === 'string') {
    redisClient.on('error', (err) => {
      console.error('[rate-limiter] Redis connection error:', err.message);
    });
  }

  const keyExtractor = options.keyExtractor ?? defaultKeyExtractor;

  let engine: DistributedTokenBucket | DistributedSlidingWindow;

  if (options.algorithm === 'token-bucket') {
    engine = new DistributedTokenBucket(redisClient, options.capacity, options.refillRate);
  } else {
    engine = new DistributedSlidingWindow(redisClient, options.windowSizeMs, options.maxRequests);
  }

  const defaultOnLimitReached = (_req: Request, res: Response) => {
    res.status(429).json({ error: 'Too Many Requests' });
  };
  const onLimitReached = options.onLimitReached ?? defaultOnLimitReached;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const identifier = keyExtractor(req);

    try {
      const result = await engine.allowRequest(identifier);

      // Standard rate limit headers (RFC 6585 + draft-ietf-httpapi-ratelimit-headers)
      res.setHeader('X-RateLimit-Remaining', result.remaining);

      if (!result.allowed) {
        const retryAfterMs =
          'retryAfterMs' in result ? result.retryAfterMs : result.resetAfterMs;
        const retryAfterSec = Math.ceil(retryAfterMs / 1000);

        // Retry-After header: RFC 6585 requires this on 429
        res.setHeader('Retry-After', retryAfterSec);
        res.setHeader('X-RateLimit-Reset', retryAfterSec);

        onLimitReached(req, res);
        return;
      }

      next();
    } catch (err) {
      // Fail open: Redis being down should not kill your API
      console.error('[rate-limiter] Error checking rate limit:', err);
      next();
    }
  };
}