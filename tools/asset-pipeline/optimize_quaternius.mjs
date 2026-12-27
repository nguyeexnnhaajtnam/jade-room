#!/usr/bin/env node
/**
 * Raw Quaternius cast export -> runtime GLB (contract check, KTX2 textures, meshopt geometry).
 *
 *   node tools/asset-pipeline/optimize_quaternius.mjs <raw.glb> <character_id>
 *
 * Output: apps/web/public/assets/characters/quaternius_<character_id>.glb
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { validateDocument } from './validate.mjs';

const HERE = import.meta.dirname;
const ROOT = resolve(HERE, '../..');
const [raw, id] = process.argv.slice(2);
if (!raw || !id) {
  console.error('usage: node tools/asset-pipeline/optimize_quaternius.mjs <raw.glb> <character_id>');
  process.exit(2);
}
const out = join(ROOT, `apps/web/public/assets/characters/quaternius_${id}.glb`);
const boneMap = JSON.parse(readFileSync(join(HERE, 'config/bone_map.game_engine.json'), 'utf8'));
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function check(doc, what) {
  const { errors, stats } = validateDocument(doc, boneMap);
  if (errors.length) {
    for (const e of errors) console.error(`  ✗ ${e}`);
    throw new Error(`${what}: skeleton contract violated`);
  }
  return stats;
}

const doc = await io.read(raw);
check(doc, 'raw export');
await doc.transform(dedup(), prune());

const ktxBin = ['C:/Program Files/KTX-Software/bin', '/usr/local/bin', '/opt/homebrew/bin'].find((d) => existsSync(join(d, process.platform === 'win32' ? 'ktx.exe' : 'ktx')));
const env = { ...process.env };
if (ktxBin) env.PATH = `${ktxBin}${process.platform === 'win32' ? ';' : ':'}${env.PATH ?? ''}`;
const run = (args) => execFileSync(process.execPath, [join(ROOT, 'node_modules/@gltf-transform/cli/bin/cli.js'), ...args], { stdio: ['ignore', 'pipe', 'inherit'], env });

const tmp = mkdtempSync(join(tmpdir(), 'jade-quaternius-'));
try {
  const step = (n) => join(tmp, `${n}.glb`);
  await io.write(step(0), doc);
  run(['etc1s', step(0), step(1), '--slots', 'baseColorTexture', '--quality', '200', '--compression', '2']);
  run(['uastc', step(1), step(2), '--slots', '{normalTexture,metallicRoughnessTexture}', '--level', '2', '--zstd', '18']);
  run(['meshopt', step(2), out, '--level', 'medium']);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const stats = check(await io.read(out), 'optimized file');
console.log(`[optimize] ${id}: ${(statSync(out).size / 1024).toFixed(0)} kB, ${stats.triangles} triangles, ${stats.materials} materials`);
