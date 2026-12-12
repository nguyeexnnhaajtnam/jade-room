#!/usr/bin/env node
/**
 * Character GLB contract checks, shared by optimize.mjs (before and after compression) and
 * usable on its own:
 *
 *   node tools/asset-pipeline/validate.mjs <file.glb> [bone_map.json]
 *
 * Checks (errors stop the pipeline):
 *   - every mesh skinned; all skins share one joint set (meshopt quantization gives each mesh
 *     its own skin so its dequantization can be folded into the inverse bind matrices)
 *   - joints: all 34 contract bones present (bone map "required" values); no joint outside
 *     required + optional; no duplicate names
 *   - rest pose: every joint rotation identity and scale 1 (the runtime pose baker and the
 *     finger followers apply rotations in bone-local frames that assume identity rest)
 *   - inverse bind matrices agree with the joint rest transforms (raw export only; meshopt
 *     quantization folds the dequantization transform into them)
 *   - skin weights: one JOINTS_0/WEIGHTS_0 set (<= 4 influences), each vertex sums to 1
 *
 * The full skeleton hierarchy and animation compatibility are checked against the TypeScript
 * contract in apps/web/src/tests/characterAsset.test.ts.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EPS_ROT = 1e-4;

function mat4Mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function worldMatrix(node) {
  let m = node.getMatrix();
  for (let p = node.getParentNode(); p; p = p.getParentNode()) m = mat4Mul(p.getMatrix(), m);
  return m;
}

export function validateDocument(doc, boneMap, { checkBind } = {}) {
  const errors = [];
  const warnings = [];
  const root = doc.getRoot();
  const skins = root.listSkins();
  if (skins.length < 1) errors.push('no skin');
  const skin = skins[0];
  for (const other of skins.slice(1)) {
    const a = skin.listJoints();
    const b = other.listJoints();
    if (a.length !== b.length || a.some((j, i) => j !== b[i])) errors.push(`skin ${other.getName()} does not share the character's joints`);
  }
  const joints = skin ? skin.listJoints() : [];
  const names = joints.map((j) => j.getName());
  const required = Object.values(boneMap.required);
  const optional = Object.values(boneMap.optional ?? {});
  const allowed = new Set([...required, ...optional]);
  for (const r of required) if (!names.includes(r)) errors.push(`missing contract bone ${r}`);
  for (const n of names) if (!allowed.has(n)) errors.push(`joint ${n} is not in the bone map`);
  if (new Set(names).size !== names.length) errors.push('duplicate joint names');

  for (const j of joints) {
    const [x, y, z, w] = j.getRotation();
    if (Math.abs(x) > EPS_ROT || Math.abs(y) > EPS_ROT || Math.abs(z) > EPS_ROT || Math.abs(Math.abs(w) - 1) > EPS_ROT) {
      errors.push(`joint ${j.getName()} rest rotation is not identity: [${[x, y, z, w].map((v) => v.toFixed(5))}]`);
    }
    if (j.getScale().some((s) => Math.abs(s - 1) > 1e-4)) errors.push(`joint ${j.getName()} has non-unit scale`);
  }

  const doCheckBind = checkBind ?? !root.listExtensionsUsed().some((e) => e.extensionName === 'KHR_mesh_quantization');
  for (const sk of doCheckBind ? skins : []) {
    const ibm = sk.getInverseBindMatrices();
    let worst = 0;
    sk.listJoints().forEach((j, i) => {
      const inv = ibm.getElement(i, new Array(16));
      const prod = mat4Mul(worldMatrix(j), inv);
      for (let k = 0; k < 16; k++) worst = Math.max(worst, Math.abs(prod[k] - (k % 5 === 0 ? 1 : 0)));
    });
    if (worst > 1e-3) errors.push(`inverse bind matrices disagree with the rest pose (max error ${worst.toExponential(2)})`);
  }

  let triangles = 0;
  let vertices = 0;
  const meshes = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (!skins.includes(node.getSkin())) errors.push(`mesh ${node.getName()} is not skinned`);
    let mt = 0;
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const t = (idx ? idx.getCount() : pos.getCount()) / 3;
      mt += t;
      vertices += pos.getCount();
      if (prim.getAttribute('JOINTS_1') || prim.getAttribute('WEIGHTS_1')) errors.push(`mesh ${node.getName()} has more than 4 influences per vertex`);
      const jw = prim.getAttribute('WEIGHTS_0');
      const jj = prim.getAttribute('JOINTS_0');
      if (!jw || !jj) {
        errors.push(`mesh ${node.getName()} has no skin weights`);
        continue;
      }
      const w = [0, 0, 0, 0];
      let bad = 0;
      let unweighted = 0;
      for (let i = 0; i < jw.getCount(); i++) {
        jw.getElement(i, w);
        const s = w[0] + w[1] + w[2] + w[3];
        if (s < 1e-6) unweighted++;
        else if (Math.abs(s - 1) > 0.02) bad++;
      }
      if (unweighted) errors.push(`mesh ${node.getName()}: ${unweighted} vertices without skin weights`);
      if (bad) errors.push(`mesh ${node.getName()}: ${bad} vertices whose weights do not sum to 1`);
    }
    triangles += mt;
    meshes.push({ name: node.getName(), triangles: mt, material: mesh.listPrimitives()[0]?.getMaterial()?.getName() ?? null });
  }

  const textures = root.listTextures().map((t) => ({ name: t.getName(), mime: t.getMimeType(), size: t.getSize() }));
  for (const t of textures) {
    if (t.size && Math.max(...t.size) > 2048) warnings.push(`texture ${t.name} is larger than 2048 px`);
  }
  return {
    errors,
    warnings,
    stats: {
      joints: joints.length,
      contractJoints: required.length,
      optionalJoints: names.filter((n) => optional.includes(n)).length,
      triangles,
      vertices,
      meshes,
      materials: root.listMaterials().length,
      textures,
    },
  };
}

// CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { MeshoptDecoder } = await import('meshoptimizer');
  await MeshoptDecoder.ready;
  const file = process.argv[2];
  const mapPath = process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), 'config/bone_map.game_engine.json');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(file);
  const res = validateDocument(doc, JSON.parse(readFileSync(mapPath, 'utf8')));
  console.log(JSON.stringify(res.stats, null, 2));
  for (const w of res.warnings) console.warn(`  ! ${w}`);
  for (const e of res.errors) console.error(`  ✗ ${e}`);
  process.exit(res.errors.length ? 1 : 0);
}
