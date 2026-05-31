import Redis from 'ioredis';

export class DistributedTokenBucket {
  private redis: Redis;
  private capacity: number;
  private refillRate: number; // tokens per second

  constructor(redisClient: Redis, capacity: number, refillRate: number) {
    this.redis = redisClient;
    this.capacity = capacity;
    this.refillRate = refillRate;
  }

  async allowRequest(key: string): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }> {
    const redisKey = `ratelimit:tb:${key}`;
    const now = Date.now() / 1000; // Unix timestamp in seconds

    const luaScript = `
      local key = KEYS[1]
      local capacity = tonumber(ARGV[1])
      local refill_rate = tonumber(ARGV[2])
      local now = tonumber(ARGV[3])

      local data = redis.call('HMGET', key, 'tokens', 'last_refill')
      local tokens = tonumber(data[1])
      local last_refill = tonumber(data[2])

      if not tokens then
        tokens = capacity
        last_refill = now
      else
        local elapsed = now - last_refill
        tokens = math.min(capacity, tokens + (elapsed * refill_rate))
        last_refill = now
      end

      if tokens >= 1 then
        tokens = tokens - 1
        redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
        redis.call('EXPIRE', key, 3600)
        -- return allowed=1, remaining tokens (floored), retryAfter=0
        return { 1, math.floor(tokens), 0 }
      else
        redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
        -- ms until next token is available
        local wait_ms = math.ceil((1 - tokens) / refill_rate * 1000)
        return { 0, 0, wait_ms }
      end
    `;

    const result = await this.redis.eval(
      luaScript, 1,
      redisKey,
      this.capacity, this.refillRate, now
    ) as [number, number, number];

    return {
      allowed: result[0] === 1,
      remaining: result[1],
      retryAfterMs: result[2],
    };
  }
}