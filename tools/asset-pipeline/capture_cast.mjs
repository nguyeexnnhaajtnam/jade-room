#!/usr/bin/env node
/**
 * In-engine review package for the whole character cast (Phase 03B approval gate).
 * Every image is a screenshot of the running production build: the game's three.js renderer,
 * tone mapping and parlour lights, on the machine's GPU. None is a Blender render.
 *
 *   npm run build -w @jade/web
 *   node tools/asset-pipeline/capture_cast.mjs [outDir=docs/review/characters]
 *
 * Serves apps/web/dist with `vite preview` (no game server: the main menu seats the default cast
 * at the table) and drives Google Chrome with Playwright. Review-only URL switches are documented
 * in apps/web/src/inspect/inspectParams.ts; none of them touches gameplay state.
 *
 * Writes <outDir>/{ah_kit,uncle_wah,madam_lin,mr_cheung,group,gameplay,comparison}/*.png and
 * <outDir>/capture_report.json (renderer, per-configuration frame timing, load timing).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const outDir = resolve(ROOT, process.argv[2] ?? 'docs/review/characters');
const PORT = 4184;
const BASE = `http://127.0.0.1:${PORT}`;
const CAST = [
  { id: 'youngster', dir: 'ah_kit', file: 'ah_kit.glb', seat: 0 },
  { id: 'uncle', dir: 'uncle_wah', file: 'uncle_wah.glb', seat: 1 },
  { id: 'lady', dir: 'madam_lin', file: 'madam_lin.glb', seat: 2 },
  { id: 'boss', dir: 'mr_cheung', file: 'mr_cheung.glb', seat: 3 },
];
for (const d of [...CAST.map((c) => c.dir), 'group', 'gameplay', 'comparison']) mkdirSync(join(outDir, d), { recursive: true });

// Cameras (yaw, pitch, distance, target x y z, fov). The player's chair (visual seat 0) is at
// world (-0.08, 0, 0.68) facing -Z; ?view=k seats character k there.
const CAM = {
  seatedFront: '3.1416,0.2,1.35,-0.08,1.0,0.68,40',
  seatedProfile: '1.5708,0.12,1.75,-0.08,0.72,0.68,40',
  tile: '2.55,0.42,0.95,-0.08,0.86,0.42,38',
  hands: '2.75,0.62,0.62,-0.06,0.8,0.38,36',
  room: '3.74,0.42,2.6,0,0.8,0.2,50',
  overview: '0.62,0.78,3.1,0,0.62,0,46',
};
// Tile-interaction still: the discard clip as the hand places the tile on the table.
const TILE_POSE = 'pose=discard&at=0.42';

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: join(ROOT, 'apps/web'),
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
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/socket\.io|WebSocket/i.test(m.text())) consoleErrors.push(m.text());
});

/** Waits until every character that may load a GLB has mounted it (or 20 s). */
async function waitForCast(p, ids) {
  await p
    .waitForFunction((want) => want.every((id) => performance.getEntriesByName(`asset:${id}:ready`).length > 0), ids, { timeout: 20_000 })
    .catch(() => console.warn('[capture] cast not ready within 20 s:', ids));
}

async function open(query, { settle = 1500, glbIds = [] } = {}) {
  await page.goto(`${BASE}/?${query}`);
  await page.waitForSelector('canvas');
  await page.waitForLoadState('networkidle');
  if (glbIds.length) await waitForCast(page, glbIds);
  await page.waitForTimeout(settle);
}

const report = { capturedAt: new Date().toISOString(), viewport: '1280x800', shots: [], perf: {}, load: {}, assets: {} };
async function shot(rel, query, opts) {
  await open(query, opts);
  const file = join(outDir, `${rel}.png`);
  await page.screenshot({ path: file });
  report.shots.push(`${rel}.png`);
  console.log('[capture]', rel);
}

await open('clean&debug', { settle: 300 });
report.renderer = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});

const ALL = CAST.map((c) => c.id);

// ---------------------------------------------------------------- per character
for (const c of CAST) {
  for (const s of ['front', 'threequarter', 'side', 'rear', 'face']) {
    await shot(`${c.dir}/standing_${s}`, `inspect=standing&who=${c.id}&shot=${s}&clean`, { glbIds: [] , settle: 2500 });
  }
  await shot(`${c.dir}/seated_idle_front`, `clean&view=${c.seat}&cam=${CAM.seatedFront}`, { glbIds: ALL });
  await shot(`${c.dir}/seated_idle_profile`, `clean&view=${c.seat}&cam=${CAM.seatedProfile}`, { glbIds: ALL });
  await shot(`${c.dir}/tile_interaction`, `clean&view=${c.seat}&${TILE_POSE}&cam=${CAM.tile}`, { glbIds: ALL });
}

// ---------------------------------------------------------------- lineup and table
await shot('group/lineup_front', 'inspect=standing&who=all&shot=front&clean', { settle: 4000 });
await shot('group/lineup_threequarter', 'inspect=standing&who=all&shot=threequarter&clean', { settle: 3000 });
await shot('group/seated_table_room', `clean&cam=${CAM.room}`, { glbIds: ALL });
await shot('group/seated_table_overview', `clean&cam=${CAM.overview}`, { glbIds: ALL });

// ---------------------------------------------------------------- gameplay views
for (const c of CAST) await shot(`gameplay/seat${c.seat}_${c.dir}_third_person`, `clean&view=${c.seat}`, { glbIds: ALL, settle: 2500 });
await open('clean&debug', { glbIds: ALL });
await page.evaluate(() => window.__jade.settings.getState().setCameraMode('tactical'));
await page.waitForTimeout(2500);
await page.screenshot({ path: join(outDir, 'gameplay/tactical_camera.png') });
report.shots.push('gameplay/tactical_camera.png');
for (const c of CAST) await shot(`gameplay/hands_tiles_${c.dir}`, `clean&view=${c.seat}&${TILE_POSE}&cam=${CAM.hands}`, { glbIds: ALL });

// ---------------------------------------------------------------- before / after
for (const [tag, q] of [
  ['before_placeholder', '&asset=placeholder'],
  ['after_production', ''],
]) {
  await shot(`comparison/${tag}_lineup`, `inspect=standing&who=all&shot=front&clean${q}`, { settle: 4000 });
  await shot(`comparison/${tag}_room`, `clean${q}&cam=${CAM.room}`, { glbIds: q ? [] : ALL });
  await shot(`comparison/${tag}_gameplay`, `clean${q}`, { glbIds: q ? [] : ALL, settle: 2500 });
}
await shot('comparison/ah_kit_only_previous_milestone_gameplay', 'clean&glb=youngster', { glbIds: ['youngster'], settle: 2500 });

// ---------------------------------------------------------------- performance
/**
 * Gameplay view, 10 s: frame intervals from requestAnimationFrame in the page (the interval the
 * game actually renders at), draw calls and triangles from WebGLRenderer.info, and the CPU time
 * of every character's animation update per frame (window.__jade.anim).
 */
async function measure(label, query, glbIds) {
  await open(`clean&debug${query}`, { glbIds, settle: 3000 });
  const r = await page.evaluate(async () => {
    const a0 = { ...window.__jade.anim };
    const deltas = [];
    let last = performance.now();
    const end = last + 10_000;
    await new Promise((done) => {
      const tick = (t) => {
        deltas.push(t - last);
        last = t;
        if (t < end) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    const a1 = window.__jade.anim;
    const s = window.__jade.perf.getState();
    return { deltas: deltas.slice(1), animMs: a1.ms - a0.ms, animCalls: a1.calls - a0.calls, drawCalls: s.drawCalls, triangles: s.triangles, textures: s.textures, geometries: s.geometries };
  });
  const d = [...r.deltas].sort((x, y) => x - y);
  const pct = (p) => +d[Math.min(d.length - 1, Math.floor((p / 100) * d.length))].toFixed(2);
  const mean = d.reduce((x, y) => x + y, 0) / d.length;
  report.perf[label] = {
    frames: d.length,
    avgFps: +(1000 / mean).toFixed(1),
    avgFrameMs: +mean.toFixed(2),
    p95FrameMs: pct(95),
    p99FrameMs: pct(99),
    worstFrameMs: +d.at(-1).toFixed(1),
    drawCalls: r.drawCalls,
    triangles: r.triangles,
    textures: r.textures,
    geometries: r.geometries,
    animCpuMsPerFrame: +(r.animMs / d.length).toFixed(3),
    animUpdatesPerFrame: +(r.animCalls / d.length).toFixed(2),
  };
  console.log('[perf]', label, JSON.stringify(report.perf[label]));
}
await measure('placeholders_only', '&asset=placeholder', []);
await measure('ah_kit_only_previous_milestone', '&glb=youngster', ['youngster']);
await measure('full_cast', '', ALL);

// ---------------------------------------------------------------- load timing (fresh context)
const cold = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const cp = await cold.newPage();
await cp.goto(`${BASE}/?clean&debug`);
await waitForCast(cp, ALL);
report.load = await cp.evaluate((cast) => {
  const out = {};
  for (const c of cast) {
    const res = performance.getEntriesByType('resource').find((e) => e.name.endsWith(`/assets/characters/${c.file}`));
    const ready = performance.getEntriesByName(`asset:${c.id}:ready`)[0];
    const bake = performance.getEntriesByName(`asset:${c.id}:bake`);
    out[c.id] = {
      transferBytes: res?.transferSize ?? null,
      fetchMs: res ? +(res.responseEnd - res.startTime).toFixed(1) : null,
      bakeMs: bake.length ? +bake.reduce((s, e) => s + e.duration, 0).toFixed(1) : null,
      readyFromNavigationMs: ready ? +ready.startTime.toFixed(1) : null,
    };
  }
  out.allReadyFromNavigationMs = Math.max(...cast.map((c) => out[c.id].readyFromNavigationMs ?? 0));
  return out;
}, CAST);
await cold.close();
for (const c of CAST) report.assets[c.id] = { file: c.file, bytes: statSync(join(ROOT, 'apps/web/public/assets/characters', c.file)).size };
report.assets.totalBytes = CAST.reduce((s, c) => s + report.assets[c.id].bytes, 0);

report.consoleErrors = consoleErrors;
writeFileSync(join(outDir, 'capture_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ renderer: report.renderer, perf: report.perf, load: report.load, errors: consoleErrors.length }, null, 2));
await browser.close();
server.kill();
