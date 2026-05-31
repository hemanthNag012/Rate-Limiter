import Redis from 'ioredis';

export class DistributedSlidingWindow {
  private redis: Redis;
  private windowSizeMs: number;
  private maxRequests: number;

  constructor(redisClient: Redis, windowSizeMs: number, maxRequests: number) {
    this.redis = redisClient;
    this.windowSizeMs = windowSizeMs;
    this.maxRequests = maxRequests;
  }

  async allowRequest(key: string): Promise<{ allowed: boolean; remaining: number; resetAfterMs: number }> {
    const redisKey = `ratelimit:sw:${key}`;
    const now = Date.now();
    const clearBefore = now - this.windowSizeMs;

    const luaScript = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local clear_before = tonumber(ARGV[2])
      local max_requests = tonumber(ARGV[3])
      local window_ms = tonumber(ARGV[4])

      -- Remove timestamps outside the current window
      redis.call('ZREMRANGEBYSCORE', key, 0, clear_before)

      -- Count remaining requests inside this window
      local current_requests = redis.call('ZCARD', key)

      if current_requests < max_requests then
        -- Use now + INCR-based unique suffix to eliminate collision risk from math.random()
        local unique_id = redis.call('INCR', key .. ':seq')
        redis.call('ZADD', key, now, now .. ':' .. unique_id)

        -- FIX: TTL must be based on windowSize (ms→sec), not maxRequests
        local ttl_seconds = math.ceil(window_ms / 1000) + 1
        redis.call('EXPIRE', key, ttl_seconds)
        redis.call('EXPIRE', key .. ':seq', ttl_seconds)

        return { 1, max_requests - current_requests - 1 }
      else
        return { 0, 0 }
      end
    `;

    const result = await this.redis.eval(
      luaScript, 1,
      redisKey,
      now, clearBefore, this.maxRequests, this.windowSizeMs
    ) as [number, number];

    return {
      allowed: result[0] === 1,
      remaining: result[1],
      resetAfterMs: this.windowSizeMs,
    };
  }
}