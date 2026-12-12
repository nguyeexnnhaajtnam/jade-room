/**
 * Production entry: one Node process serving the built web client, a health endpoint
 * and the Socket.IO game server. Configuration via environment variables:
 *   PORT (8080) · HOST (0.0.0.0) · DATABASE_URL (PostgreSQL; in-memory if unset)
 *   STATIC_DIR (apps/web/dist) · CORS_ORIGIN (unset = same origin only)
 *   JADE_TEST_DEALS=rotating-win — end-to-end tests only (deterministic deals)
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createPgRepo, MemoryRepo, type Repo } from './persistence';
import { createGameServer } from './server';
import { serveStatic } from './staticFiles';
import { rotatingWinWall } from './testDeals';

const log = (msg: string, extra?: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

async function main() {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';
  const staticDir = resolve(process.env.STATIC_DIR ?? 'apps/web/dist');
  let repo: Repo;
  if (process.env.DATABASE_URL) {
    repo = await createPgRepo(process.env.DATABASE_URL);
    log('persistence: postgres');
  } else {
    repo = new MemoryRepo();
    log('persistence: in-memory (state is lost on restart; set DATABASE_URL for durability)');
  }

  const http = createServer((req, res) => {
    try {
      serveStatic(staticDir, req, res);
    } catch (e) {
      // A bad request must never take the game server down.
      log('http error', { url: req.url, err: String(e) });
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  const cors = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : undefined;
  const testDeals = process.env.JADE_TEST_DEALS === 'rotating-win';
  if (testDeals) log('WARNING: JADE_TEST_DEALS=rotating-win — deterministic deals for end-to-end tests. Never enable in production.');
  const game = await createGameServer(http, {
    repo,
    log,
    corsOrigin: cors,
    testDeal: testDeals ? { initialDealer: 0, wall: rotatingWinWall } : undefined,
  });
  http.listen(port, host, () => log('listening', { port, host, staticDir }));

  const shutdown = async (sig: string) => {
    log('shutdown', { sig });
    await game.close();
    await repo.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
