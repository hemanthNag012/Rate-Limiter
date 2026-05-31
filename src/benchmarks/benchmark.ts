import express, { Request, Response } from 'express';
import { createRateLimiter } from '../index';
import autocannon, { Result } from 'autocannon';
import { createServer, Server } from 'http';

// ─── helpers ────────────────────────────────────────────────────────────────

function startServer(app: express.Express, port: number): Promise<Server> {
  return new Promise((resolve) => {
    const s = createServer(app);
    s.listen(port, () => resolve(s));
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function run(
  label: string,
  url: string,
  connections = 100,
  duration = 10
): Promise<Result> {
  console.log(`\n▶  ${label}`);
  const result = await autocannon({ url, connections, duration });
  const rps     = result.requests.average.toLocaleString();
  const avg     = result.latency.average;
  const p99     = result.latency.p99;
  const errors  = result.errors + result['4xx'] + result['5xx'];
  console.log(`   Requests/sec : ${rps}`);
  console.log(`   Avg latency  : ${avg} ms`);
  console.log(`   P99 latency  : ${p99} ms`);
  console.log(`   Errors/429s  : ${errors}`);
  return result;
}

// ─── scenarios ──────────────────────────────────────────────────────────────

const REDIS_URL = 'redis://127.0.0.1:6379';

async function benchmarkBaseline() {
  const app = express();
  app.get('/', (_req: Request, res: Response) => res.send('OK'));
  const server = await startServer(app, 4001);
  const result = await run('Baseline (no rate limiter)', 'http://localhost:4001');
  await closeServer(server);
  return result;
}

async function benchmarkTokenBucket() {
  const app = express();
  app.use(createRateLimiter({
    redis: REDIS_URL,
    algorithm: 'token-bucket',
    capacity: 1_000_000,   // effectively unlimited so we measure middleware overhead
    refillRate: 100_000,
  }));
  app.get('/', (_req: Request, res: Response) => res.send('OK'));
  const server = await startServer(app, 4002);
  const result = await run('Token Bucket (unlimited — overhead only)', 'http://localhost:4002');
  await closeServer(server);
  return result;
}

async function benchmarkSlidingWindow() {
  const app = express();
  app.use(createRateLimiter({
    redis: REDIS_URL,
    algorithm: 'sliding-window',
    maxRequests: 1_000_000,
    windowSizeMs: 60_000,
  }));
  app.get('/', (_req: Request, res: Response) => res.send('OK'));
  const server = await startServer(app, 4003);
  const result = await run('Sliding Window (unlimited — overhead only)', 'http://localhost:4003');
  await closeServer(server);
  return result;
}

async function benchmarkRejectionPath() {
  // Very tight limit — almost every request will be rejected (429 path)
  const app = express();
  app.use(createRateLimiter({
    redis: REDIS_URL,
    algorithm: 'token-bucket',
    capacity: 1,
    refillRate: 0.1,
  }));
  app.get('/', (_req: Request, res: Response) => res.send('OK'));
  const server = await startServer(app, 4004);
  const result = await run('Token Bucket (tight limit — rejection path)', 'http://localhost:4004');
  await closeServer(server);
  return result;
}

async function main() {
  console.log('='.repeat(60));
  console.log('  Rate Limiter Benchmark');
  console.log('  Connections: 100 | Duration: 10s per scenario');
  console.log('='.repeat(60));

  const baseline   = await benchmarkBaseline();
  const tokenBucket  = await benchmarkTokenBucket();
  const slidingWin   = await benchmarkSlidingWindow();
  await benchmarkRejectionPath();

  // Overhead summary
  const tbOverhead = (
    ((baseline.requests.average - tokenBucket.requests.average) / baseline.requests.average) * 100
  ).toFixed(1);
  const swOverhead = (
    ((baseline.requests.average - slidingWin.requests.average) / baseline.requests.average) * 100
  ).toFixed(1);

  console.log('\n' + '='.repeat(60));
  console.log('  Overhead vs baseline');
  console.log(`  Token Bucket   : ${tbOverhead}% throughput reduction`);
  console.log(`  Sliding Window : ${swOverhead}% throughput reduction`);
  console.log('='.repeat(60) + '\n');

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});