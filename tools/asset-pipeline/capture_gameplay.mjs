#!/usr/bin/env node
/**
 * Gameplay footage for the character review: four real browsers play through the real game
 * server (production build, normal random deals), each player as a different character. The
 * host's third-person view is recorded as video, and each player's own third-person view is
 * saved as a still mid-hand, so every seat is shown with its character in the player's chair
 * and real tiles in hand.
 *
 *   npm run build -w @jade/web && npm run build -w @jade/server
 *   node tools/asset-pipeline/capture_gameplay.mjs [outDir=docs/review/characters/gameplay] [seconds=60]
 *
 * The players act like the end-to-end test's bots: they claim wins, pass on other claims and
 * discard their right-most tile. Nothing here changes the game; it only drives the UI.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const outDir = resolve(ROOT, process.argv[2] ?? 'docs/review/characters/gameplay');
const seconds = Number(process.argv[3] ?? 60);
const PORT = 8191;
const BASE = `http://127.0.0.1:${PORT}`;
mkdirSync(outDir, { recursive: true });

const PLAYERS = [
  { name: 'Ann', character: 'Ah Kit', dir: 'ah_kit' },
  { name: 'Bo', character: 'Uncle Wah', dir: 'uncle_wah' },
  { name: 'Cy', character: 'Madam Lin', dir: 'madam_lin' },
  { name: 'Di', character: 'Mr. Cheung', dir: 'mr_cheung' },
];

const server = spawn(process.execPath, ['apps/server/dist/main.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((ok, fail) => {
  const t = setTimeout(() => fail(new Error('game server did not start')), 30_000);
  server.stdout.on('data', (d) => {
    if (String(d).includes('listening')) {
      clearTimeout(t);
      ok();
    }
  });
  server.on('exit', (c) => fail(new Error(`game server exited ${c}`)));
});

const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const videoDir = join(outDir, '_video_tmp');

async function openPlayer(p, path, record) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...(record ? { recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } } } : {}),
  });
  await context.addInitScript((n) => localStorage.setItem('jade.name.v1', n), p.name);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  return { ...p, context, page };
}

const visible = (page, id) =>
  page
    .getByTestId(id)
    .isVisible()
    .catch(() => false);
const tryClick = (page, id) =>
  page
    .getByTestId(id)
    .click({ timeout: 2000 })
    .then(
      () => true,
      () => false,
    );

async function discardFromScene(page) {
  const pts = await page.evaluate(() => window.__jade?.handScreen ?? []);
  if (!pts.length) return false;
  const t = pts[pts.length - 1];
  await page.mouse.click(t.x, t.y);
  await page.waitForTimeout(400); // let the selection lift read on camera
  return tryClick(page, 'discard');
}

async function step(p) {
  const page = p.page;
  if (await visible(page, 'act-CLAIM_WIN')) return tryClick(page, 'act-CLAIM_WIN');
  if (await visible(page, 'act-PASS')) return tryClick(page, 'act-PASS');
  if (await visible(page, 'discard')) return discardFromScene(page);
  if (await visible(page, 'continue')) return tryClick(page, 'continue');
  return false;
}

// Host records; the HUD stays on so the footage shows the real game screen.
const host = await openPlayer(PLAYERS[0], '/?debug', true);
await host.page.getByTestId('create-room').click();
const code = (await host.page.getByTestId('room-code').textContent()).trim();
const players = [host];
for (const p of PLAYERS.slice(1)) players.push(await openPlayer(p, `/?room=${code}&debug`, false));
for (const p of players) await p.page.getByTestId('lobby').waitFor();
for (const p of players) {
  await p.page.locator('button.character', { hasText: p.character }).click();
  await p.page.waitForTimeout(300);
}
for (const p of players) await p.page.getByTestId('ready').click();
for (const p of players) await p.page.getByTestId('scoreboard').waitFor();
// Let every character finish loading before the footage that matters.
for (const p of players) {
  await p.page
    .waitForFunction(() => ['youngster', 'uncle', 'lady', 'boss'].every((id) => performance.getEntriesByName(`asset:${id}:ready`).length > 0), null, { timeout: 30_000 })
    .catch(() => console.warn('[gameplay] cast not ready for', p.name));
}

const stillsAt = new Set([Math.round(seconds * 0.45)]);
const start = Date.now();
let shotTaken = false;
while ((Date.now() - start) / 1000 < seconds) {
  let acted = false;
  for (const p of players) acted = (await step(p)) || acted;
  const elapsed = Math.round((Date.now() - start) / 1000);
  if (!shotTaken && [...stillsAt].some((s) => elapsed >= s)) {
    shotTaken = true;
    for (const [i, p] of players.entries()) {
      await p.page.screenshot({ path: join(outDir, `live_seat${i}_${p.dir}.png`) });
      console.log('[gameplay] still', p.dir);
    }
  }
  if (!acted) await host.page.waitForTimeout(200);
}

const video = host.page.video();
await host.context.close();
for (const p of players.slice(1)) await p.context.close();
const src = await video.path();
renameSync(src, join(outDir, 'gameplay_ah_kit_seat.webm'));
for (const f of readdirSync(videoDir)) rmSync(join(videoDir, f));
rmSync(videoDir, { recursive: true, force: true });
console.log('[gameplay] video', join(outDir, 'gameplay_ah_kit_seat.webm'));
await browser.close();
server.kill();
