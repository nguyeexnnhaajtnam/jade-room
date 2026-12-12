#!/usr/bin/env node
/**
 * Raw Blender export -> runtime GLB.
 *
 *   node tools/asset-pipeline/optimize.mjs <character_id>
 *
 * Input:  tools/asset-pipeline/build/<id>/<id>_raw.glb   (blender/build.py)
 * Output: apps/web/public/assets/characters/<id>.glb
 *         tools/asset-pipeline/build/<id>/asset_report.json
 *
 * 1. Validates the raw export (validate.mjs): contract bones, identity rest, skin weights.
 *    Nothing is "repaired" silently: a contract violation stops the build.
 * 2. Applies what the Blender exporter cannot express: MASK alpha on cut-out materials
 *    (from build_report.json), drops vertex colours used only for baking.
 * 3. dedup + prune.
 * 4. Textures to KTX2 with KTX-Software (must be on PATH or in its default install folder):
 *    ETC1S for base colour, UASTC + Zstandard for normal and ORM maps (data, not colour).
 * 5. Geometry: meshopt reorder + quantization + EXT_meshopt_compression.
 * 6. Validates the output again and writes the measured statistics.
 */
import { execFileSync } from 'node:child_process';
import { loadRecipe } from './recipe.mjs';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { validateDocument } from './validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const id = process.argv[2];
if (!id) {
  console.error('usage: node tools/asset-pipeline/optimize.mjs <character_id>');
  process.exit(2);
}
const buildDir = join(HERE, 'build', id);
const raw = join(buildDir, `${id}_raw.glb`);
const stage = join(buildDir, `${id}_stage.glb`);
const tex1 = join(buildDir, `${id}_tex1.glb`);
const tex2 = join(buildDir, `${id}_tex2.glb`);
const outDir = join(ROOT, 'apps/web/public/assets/characters');
const out = join(outDir, `${id}.glb`);
const recipe = loadRecipe(id);
const boneMap = JSON.parse(readFileSync(join(HERE, 'config', `bone_map.${recipe.rig}.json`), 'utf8'));
const buildReport = JSON.parse(readFileSync(join(buildDir, 'build_report.json'), 'utf8'));

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function log(msg, data) {
  console.log(`[optimize] ${msg}`, data ? JSON.stringify(data) : '');
}

function fail(errors) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error('[optimize] contract validation failed: fix the Blender pipeline, not the output');
  process.exit(1);
}

// ---------------------------------------------------------------- 1. validate raw
const doc = await io.read(raw);
const pre = validateDocument(doc, boneMap);
if (pre.errors.length) fail(pre.errors);
log('raw export valid', { joints: pre.stats.joints, triangles: pre.stats.triangles });

// ---------------------------------------------------------------- 2. fixes the exporter cannot express
const alphaGroups = new Set(Object.entries(buildReport.materials ?? {}).filter(([, g]) => g.alpha).map(([name]) => `${id}_${name}`));
for (const mat of doc.getRoot().listMaterials()) {
  if (alphaGroups.has(mat.getName())) {
    mat.setAlphaMode('MASK').setAlphaCutoff(0.5);
    log('alpha cut-out', { material: mat.getName() });
  }
}
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) {
      if (sem.startsWith('COLOR_')) {
        prim.setAttribute(sem, null);
        log('dropped bake-only attribute', { mesh: mesh.getName(), sem });
      }
    }
  }
}
// Give the runtime meshes stable names (Blender exports the source mesh data names).
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (mesh) mesh.setName(node.getName());
}

// ---------------------------------------------------------------- 3. dedup + prune
await doc.transform(dedup(), prune());
await io.write(stage, doc);

// ---------------------------------------------------------------- 4. KTX2 textures
const ktxBin = ['C:/Program Files/KTX-Software/bin', '/usr/local/bin', '/opt/homebrew/bin'].find((d) => existsSync(join(d, process.platform === 'win32' ? 'ktx.exe' : 'ktx')));
const env = { ...process.env };
if (ktxBin) env.PATH = `${ktxBin}${process.platform === 'win32' ? ';' : ':'}${env.PATH ?? ''}`;
const cli = join(ROOT, 'node_modules/@gltf-transform/cli/bin/cli.js');
function run(args) {
  execFileSync(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'inherit'], env });
}
run(['etc1s', stage, tex1, '--slots', 'baseColorTexture', '--quality', '200', '--compression', '2']);
run(['uastc', tex1, tex2, '--slots', '{normalTexture,metallicRoughnessTexture}', '--level', '2', '--zstd', '18']);
log('textures compressed to KTX2');

// ---------------------------------------------------------------- 5. meshopt
mkdirSync(outDir, { recursive: true });
run(['meshopt', tex2, out, '--level', 'medium']);

// ---------------------------------------------------------------- 6. validate output + report
const final = await io.read(out);
const post = validateDocument(final, boneMap);
if (post.errors.length) fail(post.errors);
const report = {
  character: id,
  output: out.replace(ROOT + '\\', '').replace(ROOT + '/', '').replaceAll('\\', '/'),
  rawBytes: statSync(raw).size,
  glbBytes: statSync(out).size,
  ...post.stats,
  textureFormats: final.getRoot().listTextures().map((t) => ({ name: t.getName(), mime: t.getMimeType(), size: t.getSize(), bytes: t.getImage()?.byteLength ?? 0 })),
  extensionsUsed: final.getRoot().listExtensionsUsed().map((e) => e.extensionName),
  budgets: recipe.budgets ?? null,
};
writeFileSync(join(buildDir, 'asset_report.json'), JSON.stringify(report, null, 2));
log('wrote', { out: report.output, glbBytes: report.glbBytes, triangles: report.triangles, joints: report.joints, materials: report.materials });
