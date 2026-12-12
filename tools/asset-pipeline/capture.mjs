#!/usr/bin/env node
/**
 * In-engine review captures and measurements for a character (Phase 03B approval gate).
 * Every image is a screenshot of the running game build (three.js renderer, game tone mapping,
 * the parlour's own lights), never a Blender render.
 *
 *   npm run build -w @jade/web
 *   node tools/asset-pipeline/capture.mjs [characterId=youngster] [outDir=docs/review/ah_kit]
 *
 * Serves apps/web/dist with `vite preview` (no game server: the main menu seats the default cast
 * at the table) and drives Chromium with Playwright. Writes <outDir>/*.png and capture_report.json.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../..');
const who = process.argv[2] ?? 'youngster';
const outDir = resolve(ROOT, process.argv[3] ?? 'docs/review/ah_kit');
const PORT = 4183;
const BASE = `http://127.0.0.1:${PORT}`;
mkdirSync(outDir, { recursive: true });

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

const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--enable-unsafe-webgpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});

async function open(query, settleMs = 2500) {
  await page.goto(`${BASE}/?${query}`);
  await page.waitForSelector('canvas');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(settleMs);
}

async function shot(name, query, settleMs) {
  await open(query, settleMs);
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('[capture]', name);
  return file;
}

const report = { character: who, capturedAt: new Date().toISOString(), viewport: '1280x800', shots: {}, perf: {}, load: {} };

// GPU actually used (headless Chromium may fall back to a software rasteriser).
await open('clean&debug', 500);
report.renderer = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});

for (const asset of ['glb', 'placeholder']) {
  const a = asset === 'placeholder' ? '&asset=placeholder' : '';
  const tag = asset === 'glb' ? 'after' : 'before';
  for (const s of ['front', 'threequarter', 'side', 'rear', 'face']) {
    report.shots[`${tag}_standing_${s}`] = await shot(`${tag}_standing_${s}`, `inspect=standing&who=${who}&shot=${s}&clean${a}`);
  }
  // Seated at the table (visual seat 0 is at world (-0.08, 0, 0.68), facing -Z).
  report.shots[`${tag}_seated_profile`] = await shot(`${tag}_seated_profile`, `clean${a}&cam=1.5708,0.12,1.75,-0.08,0.72,0.68,40`, 4000);
  report.shots[`${tag}_seated_front`] = await shot(`${tag}_seated_front`, `clean${a}&cam=3.1416,0.2,1.35,-0.08,1.0,0.68,40`, 4000);
  // Default third-person gameplay camera (over the right shoulder of seat 0).
  report.shots[`${tag}_gameplay`] = await shot(`${tag}_gameplay`, `clean${a}`, 4000);
  // Wide room view from across the table: the parlour's pendant, window neon and fill on the whole
  // table with Ah Kit facing the camera (a line of sight through seat 0 would trigger the game's
  // local-player occlusion fade).
  report.shots[`${tag}_room`] = await shot(`${tag}_room`, `clean${a}&cam=3.74,0.42,2.6,0,0.8,0.2,50`, 4000);

  // Performance in the gameplay view: 6 s of samples from the in-game probe.
  await open(`clean&debug${a}`, 3000);
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(500);
    samples.push(await page.evaluate(() => window.__jade.perf.getState()));
  }
  const avg = (k) => +(samples.reduce((s, x) => s + x[k], 0) / samples.length).toFixed(2);
  report.perf[asset] = {
    fps: avg('fps'),
    frameMs: avg('frameMs'),
    worstFrameMs: +Math.max(...samples.map((x) => x.worstFrameMs)).toFixed(1),
    drawCalls: Math.round(avg('drawCalls')),
    triangles: Math.round(avg('triangles')),
    textures: samples.at(-1).textures,
    geometries: samples.at(-1).geometries,
  };
  if (asset === 'glb') {
    report.load = await page.evaluate((id) => {
      const res = performance.getEntriesByType('resource').find((e) => e.name.includes('/assets/characters/'));
      const mark = performance.getEntriesByName(`asset:${id}:ready`)[0];
      return {
        url: res?.name ?? null,
        transferBytes: res?.transferSize ?? null,
        fetchMs: res ? +(res.responseEnd - res.startTime).toFixed(1) : null,
        // From request start to the character mounted with its clips baked.
        readyMs: res && mark ? +(mark.startTime - res.startTime).toFixed(1) : null,
        navigationToReadyMs: mark ? +mark.startTime.toFixed(1) : null,
      };
    }, who);
  }
}

report.consoleErrors = consoleErrors;
writeFileSync(join(outDir, 'capture_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ renderer: report.renderer, perf: report.perf, load: report.load, errors: consoleErrors.length }, null, 2));
await browser.close();
server.kill();
