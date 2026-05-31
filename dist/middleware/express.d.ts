import { Request, Response, NextFunction } from 'express';
interface MiddlewareOptions {
    redisUrl: string;
    algorithm: 'token-bucket' | 'sliding-window';
    capacity: number;
    refillRateOrWindow: number;
}
export declare function createRateLimiter(options: MiddlewareOptions): (req: Request, res: Response, next: NextFunction) => Promise<void>;
export {};
