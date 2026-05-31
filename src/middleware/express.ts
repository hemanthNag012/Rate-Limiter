import { Request, Response, NextFunction } from 'express';
import { DistributedTokenBucket } from '../algorithms/token-bucket';
import Redis from 'ioredis';
import { DistributedSlidingWindow } from '../algorithms/sliding-window';

interface MiddlewareOptions {
  redisUrl: string;
  algorithm: 'token-bucket' | 'sliding-window';
  capacity: number;     // max requests allowed
  refillRateOrWindow: number; // tokens/sec for bucket OR window size in MS for sliding window
}

export function createRateLimiter(options: MiddlewareOptions) {
  const redis = new Redis(options.redisUrl);
  
  let engine: DistributedTokenBucket | DistributedSlidingWindow;

  if (options.algorithm === 'token-bucket') {
    engine = new DistributedTokenBucket(redis, options.capacity, options.refillRateOrWindow);
  } else {
    engine = new DistributedSlidingWindow(redis, options.refillRateOrWindow, options.capacity);
  }

  return async (req: Request, res: Response, next: NextFunction) => {
    const identifier = req.ip || 'global';

    try {
      const allowed = await engine.allowRequest(identifier);
      if (allowed) {
        next();
      } else {
        res.status(429).json({
          error: 'Too Many Requests',
          retryAfter: options.algorithm === 'token-bucket' ? 1 : options.refillRateOrWindow / 1000
        });
      }
    } catch (err) {
      // Fallback gracefully so a Redis failure doesn't crash your core API
      console.error('Rate Limiter Error:', err);
      next();
    }
  };
}