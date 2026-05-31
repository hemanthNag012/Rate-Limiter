import Redis from 'ioredis';
export declare class DistributedSlidingWindow {
    private redis;
    private windowSizeMs;
    private maxRequests;
    constructor(redisClient: Redis, windowSizeMs: number, maxRequests: number);
    allowRequest(key: string): Promise<boolean>;
}
