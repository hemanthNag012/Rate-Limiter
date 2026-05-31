"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DistributedSlidingWindow = void 0;
class DistributedSlidingWindow {
    redis;
    windowSizeMs;
    maxRequests;
    constructor(redisClient, windowSizeMs, maxRequests) {
        this.redis = redisClient;
        this.windowSizeMs = windowSizeMs;
        this.maxRequests = maxRequests;
    }
    async allowRequest(key) {
        const redisKey = `ratelimit:sw:${key}`;
        const now = Date.now();
        const clearBefore = now - this.windowSizeMs;
        const luaScript = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local clear_before = tonumber(ARGV[2])
      local max_requests = tonumber(ARGV[3])

      -- Remove timestamps outside the current window
      redis.call('ZREMRANGEBYSCORE', key, 0, clear_before)

      -- Count remaining requests inside this window
      local current_requests = redis.call('ZCARD', key)

      if current_requests < max_requests then
        -- Add unique member using timestamp + random fraction to allow identical microsecond requests
        redis.call('ZADD', key, now, now .. '_' .. math.random())
        redis.call('EXPIRE', key, math.ceil(max_requests / 1000) + 1)
        return 1
      else
        return 0
      end
    `;
        const result = await this.redis.eval(luaScript, 1, redisKey, now, clearBefore, this.maxRequests);
        return result === 1;
    }
}
exports.DistributedSlidingWindow = DistributedSlidingWindow;
