"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createRateLimiter = createRateLimiter;
const token_bucket_1 = require("../algorithms/token-bucket");
const ioredis_1 = __importDefault(require("ioredis"));
const sliding_window_1 = require("../algorithms/sliding-window");
function createRateLimiter(options) {
    const redis = new ioredis_1.default(options.redisUrl);
    let engine;
    if (options.algorithm === 'token-bucket') {
        engine = new token_bucket_1.DistributedTokenBucket(redis, options.capacity, options.refillRateOrWindow);
    }
    else {
        engine = new sliding_window_1.DistributedSlidingWindow(redis, options.refillRateOrWindow, options.capacity);
    }
    return async (req, res, next) => {
        const identifier = req.ip || 'global';
        try {
            const allowed = await engine.allowRequest(identifier);
            if (allowed) {
                next();
            }
            else {
                res.status(429).json({
                    error: 'Too Many Requests',
                    retryAfter: options.algorithm === 'token-bucket' ? 1 : options.refillRateOrWindow / 1000
                });
            }
        }
        catch (err) {
            // Fallback gracefully so a Redis failure doesn't crash your core API
            console.error('Rate Limiter Error:', err);
            next();
        }
    };
}
