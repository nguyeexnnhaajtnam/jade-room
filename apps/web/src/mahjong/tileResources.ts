/**
 * Shared GPU resources for every tile on the table:
 *  - ONE merged BufferGeometry (ivory front layer + jade back layer + face quad)
 *  - ONE MeshStandardMaterial using a single texture atlas
 * Per-instance face selection happens in the vertex shader through an
 * `instanceUvOffset` attribute, so all tiles of a group render in a single draw call.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE_D, TILE_H, TILE_W } from './layout';
import { ATLAS_COLS, ATLAS_ROWS, IVORY_CELL, JADE_CELL, createAtlasCanvas } from './tileArt';

export interface TileResources {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly atlas: THREE.Texture;
  /** Registers a derived geometry (sharing base buffers) for disposal together with the base. */
  track(geometry: THREE.BufferGeometry): void;
  dispose(): void;
}

function cellCenterUv(cell: number): [number, number] {
  const col = cell % ATLAS_COLS;
  const row = Math.floor(cell / ATLAS_COLS);
  return [(col + 0.5) / ATLAS_COLS, 1 - (row + 0.5) / ATLAS_ROWS];
}

/** UV offset that moves the face quad from cell 0 to the cell of `kind`. */
export function kindUvOffset(kind: number): [number, number] {
  const col = kind % ATLAS_COLS;
  const row = Math.floor(kind / ATLAS_COLS);
  return [col / ATLAS_COLS, -row / ATLAS_ROWS];
}

function prepare(geo: THREE.BufferGeometry, uv: [number, number] | null, faceMask: number): THREE.BufferGeometry {
  const g = geo;
  const count = g.attributes.position!.count;
  if (uv) {
    const arr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      arr[i * 2] = uv[0];
      arr[i * 2 + 1] = uv[1];
    }
    g.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  }
  g.setAttribute('aFaceMask', new THREE.BufferAttribute(new Float32Array(count).fill(faceMask), 1));
  return g;
}

export function createTileGeometry(): THREE.BufferGeometry {
  const radius = 0.0034;
  const frontDepth = TILE_D * 0.64;
  const backDepth = TILE_D - frontDepth + 0.0004;

  const front = new RoundedBoxGeometry(TILE_W, TILE_H, frontDepth, 2, radius);
  front.translate(0, 0, TILE_D / 2 - frontDepth / 2);
  prepare(front, cellCenterUv(IVORY_CELL), 0);

  const back = new RoundedBoxGeometry(TILE_W, TILE_H, backDepth, 2, radius);
  back.translate(0, 0, -TILE_D / 2 + backDepth / 2);
  prepare(back, cellCenterUv(JADE_CELL), 0);

  const face = new THREE.PlaneGeometry(TILE_W * 0.88, TILE_H * 0.9);
  face.translate(0, 0, TILE_D / 2 + 0.00025);
  // Map plane UV [0,1] into atlas cell 0, inset slightly to avoid mip bleeding.
  const uv = face.attributes.uv as THREE.BufferAttribute;
  const inset = 0.015;
  for (let i = 0; i < uv.count; i++) {
    const u = inset + uv.getX(i) * (1 - 2 * inset);
    const v = inset + uv.getY(i) * (1 - 2 * inset);
    uv.setXY(i, u / ATLAS_COLS, 1 - (1 - v) / ATLAS_ROWS);
  }
  prepare(face, null, 1);

  // RoundedBoxGeometry is non-indexed; normalise every part before merging.
  const parts = [front, back, face].map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('Failed to merge tile geometry');
  front.dispose();
  back.dispose();
  face.dispose();
  merged.computeBoundingSphere();
  merged.name = 'mahjong-tile';
  return merged;
}

export function createTileMaterial(atlas: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: atlas,
    roughness: 0.38,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aFaceMask;
#ifdef USE_INSTANCING
attribute vec2 instanceUvOffset;
#endif`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
#if defined( USE_MAP ) && defined( USE_INSTANCING )
vMapUv += aFaceMask * instanceUvOffset;
#endif`,
      );
  };
  material.customProgramCacheKey = () => 'jade-tile-v1';
  material.name = 'mahjong-tile';
  return material;
}

export function createTileResources(maxAnisotropy: number): TileResources {
  const atlas = new THREE.CanvasTexture(createAtlasCanvas());
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = Math.min(8, maxAnisotropy);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.name = 'tile-atlas';
  const geometry = createTileGeometry();
  const material = createTileMaterial(atlas);
  const derived = new Set<THREE.BufferGeometry>();
  return {
    geometry,
    material,
    atlas,
    track(g) {
      derived.add(g);
    },
    dispose() {
      // Derived geometries share buffers with the base; dispose them all together.
      for (const g of derived) g.dispose();
      derived.clear();
      geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
  };
}

/**
 * Creates a per-InstancedMesh geometry that SHARES the base attribute buffers
 * (uploaded to the GPU once) and adds its own per-instance UV offset attribute.
 */
export function createInstancedTileGeometry(base: THREE.BufferGeometry, capacity: number): {
  geometry: THREE.BufferGeometry;
  uvOffsets: THREE.InstancedBufferAttribute;
} {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(base.index);
  for (const [name, attr] of Object.entries(base.attributes)) geometry.setAttribute(name, attr);
  const uvOffsets = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  uvOffsets.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('instanceUvOffset', uvOffsets);
  geometry.boundingSphere = base.boundingSphere?.clone() ?? null;
  return { geometry, uvOffsets };
}
