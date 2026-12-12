#!/usr/bin/env node
/**
 * Character review package under neutral studio light (character quality pass).
 *
 *   npm run build -w @jade/web
 *   node tools/review/capture_characters.mjs <set> [outRoot=docs/review/characters_v2]
 *
 * <set> is a label such as "before" or "after"; images go to <outRoot>/<set>/. Every image is a
 * screenshot of the production build running in Google Chrome (three.js renderer, the game's
 * own character runtime and animation baking). Review-only switches (?studio, ?solo,
 * ?inspect, ?pose, ?cam) are documented in apps/web/src/inspect/inspectParams.ts; none of
 * them touches gameplay state. The studio light rig (environment/StudioLighting.tsx) is
 * identical for every character and every view.
 *
 * Per character:
 *   standing_{portrait,face,facethreequarter,front,threequarter,side,rear}.png
 *   hands_{relaxed,reach,pinch,hold,place,release}_{back,palm}.png   (after set only: hand poses)
 *   seated_{front,threequarter,profile,rear}.png
 *   discard_tNN.png, draw_tNN.png   frames through the tile clips (intermediate frames included)
 * Group: lineup_front.png, lineup_threequarter.png, seated_table.png
 * Video: <set>/video/animation_review.webm (seated cast, every clip played in turn)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const set = process.argv[2];
if (!set) throw new Error('usage: capture_characters.mjs <set> [outRoot]');
const outDir = resolve(ROOT, process.argv[3] ?? 'docs/review/characters_v2', set);
const PORT = 4186;
const BASE = `http://127.0.0.1:${PORT}`;
const ONLY = process.env.ONLY?.split(',') ?? null;
const CAST = [
  { id: 'youngster', dir: 'ah_kit', seat: 0 },
  { id: 'uncle', dir: 'uncle_wah', seat: 1 },
  { id: 'lady', dir: 'madam_lin', seat: 2 },
  { id: 'boss', dir: 'mr_cheung', seat: 3 },
].filter((c) => !ONLY || ONLY.includes(c.dir));
for (const d of [...CAST.map((c) => c.dir), 'group', 'video']) mkdirSync(join(outDir, d), { recursive: true });

// Seated cameras (yaw, pitch, distance, target x y z, fov). The player's chair (visual seat 0)
// is at world (-0.08, 0, 0.68) facing -Z; ?view=k seats character k there, ?solo hides the rest.
const SEATED = {
  front: '3.1416,0.18,1.55,-0.08,0.95,0.68,36',
  threequarter: '2.45,0.2,1.6,-0.08,0.9,0.68,36',
  profile: '1.5708,0.08,1.9,-0.08,0.72,0.68,38',
  rear: '0,0.42,1.8,-0.08,0.8,0.68,38',
};
// From the character's right front, above the table: hands, forearms, face and the tiles in one view.
const TILE_CAM = '2.1,0.6,1.0,-0.02,0.82,0.36,36';
const FRAMES = { discard: [0.1, 0.23, 0.3, 0.38, 0.5, 0.6, 0.7, 0.85], draw: [0.15, 0.3, 0.42, 0.5, 0.6, 0.72, 0.85] };
const HAND_POSES = ['relaxed', 'reach', 'pinch', 'hold', 'place', 'release'];

// WEB_DIR: another checkout's apps/web (e.g. a worktree of an earlier commit, for "before" sets).
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: process.env.WEB_DIR ?? join(ROOT, 'apps/web'),
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((ok, fail) => {
  const t = setTimeout(() => fail(new Error('vite preview did not start')), 30_000);
  server.stdout.on('data', (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(t);
      ok();
    }
  });
  server.on('exit', (c) => fail(new Error(`vite preview exited ${c}`)));
});

const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/socket\.io|WebSocket/i.test(m.text())) errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));

async function waitForCast(p, ids) {
  await p
    .waitForFunction((want) => want.every((id) => performance.getEntriesByName(`asset:${id}:ready`).length > 0), ids, { timeout: 30_000 })
    .catch(() => console.warn('[capture] cast not ready within 30 s:', ids));
}
const shots = [];
async function shot(rel, query, { settle = 2500, cast = [] } = {}) {
  await page.goto(`${BASE}/?${query}`);
  await page.waitForSelector('canvas');
  await page.waitForLoadState('networkidle');
  if (cast.length) await waitForCast(page, cast);
  await page.waitForTimeout(settle);
  await page.screenshot({ path: join(outDir, `${rel}.png`) });
  shots.push(`${rel}.png`);
  console.log('[capture]', rel);
}
const pct = (t) => String(Math.round(t * 100)).padStart(2, '0');

for (const c of CAST) {
  const S = `clean&studio`;
  for (const s of ['portrait', 'face', 'facethreequarter', 'front', 'threequarter', 'side', 'rear']) {
    await shot(`${c.dir}/standing_${s}`, `inspect=standing&who=${c.id}&shot=${s}&${S}`);
  }
  if (set !== 'before') {
    for (const h of HAND_POSES) {
      await shot(`${c.dir}/hands_${h}_back`, `inspect=standing&who=${c.id}&shot=hand&hand=${h}&${S}`, { settle: 1500 });
      await shot(`${c.dir}/hands_${h}_palm`, `inspect=standing&who=${c.id}&shot=handpalm&hand=${h}&${S}`, { settle: 1500 });
    }
  }
  const seated = `${S}&solo&view=${c.seat}`;
  for (const [name, cam] of Object.entries(SEATED)) await shot(`${c.dir}/seated_${name}`, `${seated}&cam=${cam}`, { cast: [c.id] });
  for (const [clip, ts] of Object.entries(FRAMES)) {
    for (const t of ts) await shot(`${c.dir}/${clip}_t${pct(t)}`, `${seated}&pose=${clip}&at=${t}&cam=${TILE_CAM}`, { cast: [c.id], settle: 1500 });
  }
}

if (!ONLY) {
  await shot('group/lineup_front', 'inspect=standing&who=all&shot=front&clean&studio', { settle: 4000 });
  await shot('group/lineup_threequarter', 'inspect=standing&who=all&shot=threequarter&clean&studio', { settle: 4000 });
  await shot('group/seated_table', 'clean&studio&cam=0.62,0.62,3.0,0,0.7,0,42', { cast: CAST.map((c) => c.id), settle: 3000 });

  // Animation review video: the seated cast, each clip triggered on every seat in turn.
  const vctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: join(outDir, 'video'), size: { width: 1280, height: 720 } } });
  const vp = await vctx.newPage();
  for (const [label, cam] of [
    ['table', '0.62,0.55,2.4,0,0.8,0,44'],
    ['player_hands', TILE_CAM],
  ]) {
    await vp.goto(`${BASE}/?clean&studio&debug&cam=${cam}`);
    await waitForCast(vp, CAST.map((c) => c.id));
    await vp.waitForTimeout(2000);
    for (const clip of ['draw', 'discard', 'pong', 'kong', 'thinking', 'win', 'lose', 'idle']) {
      await vp.evaluate((cl) => [0, 1, 2, 3].forEach((seat) => window.__jade.events.emit({ type: 'animate', seat, clip: cl })), clip);
      await vp.waitForTimeout(clip === 'thinking' || clip === 'lose' ? 3000 : 2200);
    }
    console.log('[video]', label);
  }
  await vctx.close();
  const vids = readdirSync(join(outDir, 'video')).filter((f) => f.endsWith('.webm') && f !== 'animation_review.webm');
  if (vids[0]) renameSync(join(outDir, 'video', vids[0]), join(outDir, 'video', 'animation_review.webm'));
}

const renderer = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
writeFileSync(join(outDir, 'capture_report.json'), JSON.stringify({ set, capturedAt: new Date().toISOString(), renderer, viewport: '1280x800', shots, consoleErrors: errors }, null, 2));
console.log(JSON.stringify({ set, renderer, shots: shots.length, errors: errors.length }));
await browser.close();
server.kill();
