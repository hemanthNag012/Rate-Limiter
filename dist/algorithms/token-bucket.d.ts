import Redis from 'ioredis';
export declare class DistributedTokenBucket {
    private redis;
    private capacity;
    private refillRate;
    constructor(redisClient: Redis, capacity: number, refillRate: number);
    allowRequest(key: string): Promise<boolean>;
}
