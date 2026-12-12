/**
 * Runtime material adjustments shared by the game view and the review stage, so review captures
 * show exactly what the game renders.
 *
 * Cut-out cards (hair, brows, lashes) are exported as glTF alphaMode MASK: a hard 0.5 alpha test
 * that gives hair a stair-stepped, solid "helmet" edge. With alpha-to-coverage the same test is
 * resolved per MSAA sample, so strand edges fade over a pixel instead of cutting off. Without
 * MSAA (Low quality) it behaves exactly like the plain alpha test. Still opaque-pass rendering:
 * no sorting, no extra cost beyond the MSAA the preset already pays for.
 */
import type * as THREE from 'three';

export function prepareCharacterMaterial(m: THREE.Material): void {
  if (m.alphaTest > 0 && !m.transparent) {
    m.alphaToCoverage = true;
    m.needsUpdate = true;
  }
}
