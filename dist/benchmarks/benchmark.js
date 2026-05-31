"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const index_1 = require("../index");
const autocannon_1 = __importDefault(require("autocannon"));
const app = (0, express_1.default)();
// High limits for raw throughput benchmarking
const limiter = (0, index_1.createRateLimiter)({
    redisUrl: 'redis://127.0.0.1:6379',
    algorithm: 'token-bucket',
    capacity: 10000,
    refillRateOrWindow: 1000
});
app.use(limiter);
app.get('/', (req, res) => {
    res.send('OK');
});
const server = app.listen(4000, async () => {
    console.log('Benchmark server running on port 4000. Spinning up autocannon...');
    const result = await (0, autocannon_1.default)({
        url: 'http://localhost:4000',
        connections: 100,
        duration: 10
    });
    console.log(`Throughput: ${result.requests.average} req/sec`);
    console.log(`Avg Latency: ${result.latency.average} ms`);
    server.close();
    process.exit(0);
});
