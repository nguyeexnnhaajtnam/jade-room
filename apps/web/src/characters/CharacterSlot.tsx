/**
 * Character-loading interface. Seats a character at its chair and chooses the
 * asset source: lightweight procedural mesh by default, or a detailed GLB when requested.
 * A production asset that fails to load (missing file, bad data) falls back to the
 * placeholder instead of taking the whole scene down.
 */
import { Component, Suspense, type ReactNode } from 'react';
import { SEAT_Z, seatToWorld, seatYaw } from '../mahjong/layout';
import { glbAllowed } from '../inspect/inspectParams';
import { useSettingsStore } from '../stores/settingsStore';
import type { CharacterDefinition } from './definitions';
import { GltfCharacterView } from './GltfCharacterView';
import { PlaceholderCharacterView } from './PlaceholderCharacterView';

interface BoundaryProps {
  readonly id: string;
  readonly fallback: ReactNode;
  readonly children: ReactNode;
}

export class AssetErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error(`[assets] ${this.props.id}: production asset failed to load, using placeholder`, error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function CharacterSlot({ def, detailed }: { def: CharacterDefinition; detailed: boolean }) {
  const visible = useSettingsStore((s) => def.seat !== 0 || s.cameraMode !== 'firstPerson');
  const position = seatToWorld(def.seat, [def.seatOffsetX ?? 0, 0, SEAT_Z]) as [number, number, number];
  const placeholder = <PlaceholderCharacterView def={def} />;
  return (
    <group visible={visible} position={position} rotation={[0, seatYaw(def.seat) + Math.PI, 0]}>
      {detailed && def.glbUrl && glbAllowed(def.id) ? (
        <AssetErrorBoundary id={def.id} fallback={placeholder}>
          <Suspense fallback={null}>
            <GltfCharacterView def={def} url={def.glbUrl} />
          </Suspense>
        </AssetErrorBoundary>
      ) : (
        placeholder
      )}
    </group>
  );
}
