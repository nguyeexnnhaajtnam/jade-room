/** The HTTP side of the production server must survive hostile URLs (one bad request must not end every room). */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveStatic } from '../src/staticFiles';

let server: Server;
let base = '';
let root = '';

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jade-static-'));
  root = join(dir, 'web');
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>jade</title>');
  writeFileSync(join(root, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dir, 'secret.txt'), 'secret');
  server = createServer((req, res) => serveStatic(root, req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Sends the path byte-for-byte (fetch would normalise `..`). */
function raw(path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    import('node:http').then(({ request }) => {
      const req = request(base + '/', { path }, (res) => {
        let body = '';
        res.on('data', (c: Buffer) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on('error', reject);
      req.end();
    }, reject);
  });
}

describe('static file server', () => {
  it('serves health, assets and the SPA fallback for invite links', async () => {
    expect(await raw('/healthz')).toEqual({ status: 200, body: '{"ok":true}' });
    expect((await raw('/assets/app.js')).body).toBe('console.log(1)');
    expect((await raw('/?room=ABCDEF')).body).toContain('<title>jade</title>');
  });

  it('gzips text assets only for clients that accept it', async () => {
    const get = (encoding: string) => fetch(`${base}/assets/app.js`, { headers: { 'accept-encoding': encoding } });
    const zipped = await get('br, gzip');
    expect(zipped.headers.get('content-encoding')).toBe('gzip');
    expect(zipped.headers.get('vary')).toBe('accept-encoding');
    expect(await zipped.text()).toBe('console.log(1)');
    for (const encoding of ['identity', 'gzip;q=0']) {
      const plain = await get(encoding);
      expect(plain.headers.get('content-encoding'), encoding).toBeNull();
      expect(await plain.text(), encoding).toBe('console.log(1)');
    }
  });

  it('never serves files outside the web root', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/assets/../../secret.txt']) {
      expect((await raw(p)).body, p).not.toContain('secret');
    }
  });

  it('answers malformed escapes with 400 and keeps running', async () => {
    for (const p of ['/%E0%A4%A', '/%', '/a%ZZ']) expect((await raw(p)).status, p).toBe(400);
    expect((await raw('/healthz')).status).toBe(200);
  });
});
