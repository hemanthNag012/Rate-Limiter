"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DistributedTokenBucket = void 0;
class DistributedTokenBucket {
    redis;
    capacity;
    refillRate; // tokens per second
    constructor(redisClient, capacity, refillRate) {
        this.redis = redisClient;
        this.capacity = capacity;
        this.refillRate = refillRate;
    }
    async allowRequest(key) {
        const redisKey = `ratelimit:tb:${key}`;
        const now = Date.now() / 1000; // Unix timestamp in seconds
        // Lua script executes atomically inside Redis
        const luaScript = `
      local key = KEYS[1]
      local capacity = tonumber(ARGV[1])
      local refill_rate = tonumber(ARGV[2])
      local now = tonumber(ARGV[3])

      -- Get current state
      local data = redis.call('HMGET', key, 'tokens', 'last_refill')
      local tokens = tonumber(data[1])
      local last_refill = tonumber(data[2])

      if not tokens then
        tokens = capacity
        last_refill = now
      else
        -- Compute refilled tokens
        local elapsed = now - last_refill
        tokens = math.min(capacity, tokens + (elapsed * refill_rate))
        last_refill = now
      end

      -- Check if we have enough tokens
      if tokens >= 1 then
        tokens = tokens - 1
        redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
        redis.call('EXPIRE', key, 3600) -- Auto-cleanup idle keys
        return 1
      else
        redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
        return 0
      end
    `;
        const result = await this.redis.eval(luaScript, 1, redisKey, this.capacity, this.refillRate, now);
        return result === 1;
    }
}
exports.DistributedTokenBucket = DistributedTokenBucket;
