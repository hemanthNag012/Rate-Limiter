import express from 'express';
import { createRateLimiter } from '../index';
import autocannon from 'autocannon';

const app = express();

// High limits for raw throughput benchmarking
const limiter = createRateLimiter({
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

  const result = await autocannon({
    url: 'http://localhost:4000',
    connections: 100,
    duration: 10
  });

  console.log(`Throughput: ${result.requests.average} req/sec`);
  console.log(`Avg Latency: ${result.latency.average} ms`);

  server.close();
  process.exit(0);
});