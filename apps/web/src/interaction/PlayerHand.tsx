/**
 * The local player's concealed hand: one InstancedMesh with hover highlight,
 * click-to-select (tile rises), click-again-to-discard, and smooth re-layout.
 * Visual positions are interpolated here; the engine only knows tile order.
 */
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { hideInstance, setInstanceTRS, setKind, placementQuaternion } from '../mahjong/instancing';
import { HAND_Z, TABLE_TOP_Y, handSlot } from '../mahjong/layout';
import { useInstancedTiles } from '../mahjong/TableTiles';
import { IVORY_CELL } from '../mahjong/tileArt';
import { gameEvents } from '../stores/events';
import { useGameStore } from '../stores/gameStore';
import { useInteractionStore } from '../stores/interactionStore';
import { visualState } from '../stores/visualStore';
import { drawTilePose } from '../mahjong/drawTilePose';
import { damp } from '../camera/cameraMath';
import { discardSelected } from './actions';
import { debugHandle } from '../app/debugHooks';

const PLAYER_SEAT = 0 as const;
const CAPACITY = 15;
const WHITE = new THREE.Color(1, 1, 1);
const HOVER = new THREE.Color(1.16, 1.12, 0.98);
const SELECTED = new THREE.Color(1.1, 1.3, 1.12);
const CHOW_PREVIEW = new THREE.Color(1.45, 1.17, 0.58);
/** The freshly drawn tile keeps a warm tint until the turn ends. */
const DRAWN = new THREE.Color(1.22, 1.1, 0.74);

interface Anim {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

const _target = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();

export function PlayerHand() {
  const { mesh, uvOffsets } = useInstancedTiles(CAPACITY);
  const hand = useGameStore((s) => s.table.hands[PLAYER_SEAT]!);
  const drawnTileId = useGameStore((s) => s.table.drawnTileId);
  const anims = useRef(new Map<number, Anim>());
  const order = useMemo(() => hand.map((t) => t.id), [hand]);

  useMemo(() => {
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, TABLE_TOP_Y, HAND_Z), 0.6);
    for (let i = 0; i < CAPACITY; i++) mesh.setColorAt(i, WHITE);
    mesh.name = 'player-hand';
  }, [mesh]);

  useLayoutEffect(() => {
    hand.forEach((t, i) => setKind(uvOffsets, i, t.kind ?? IVORY_CELL));
    uvOffsets.needsUpdate = true;
    mesh.count = hand.length;
    useInteractionStore.getState().syncWithHand(order);
    // Forget animation state of tiles that left the hand.
    for (const id of [...anims.current.keys()]) if (!order.includes(id)) anims.current.delete(id);
    for (const id of [...visualState.handTransforms.keys()]) if (!order.includes(id)) visualState.handTransforms.delete(id);
  }, [hand, order, mesh, uvOffsets]);

  useFrame(({ camera, size }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const dbg = debugHandle();
    if (dbg) dbg.handScreen = [];
    const { hoveredTileId, selectedTileId, chowPreviewIds } = useInteractionStore.getState();
    const separate = drawnTileId !== null && hand[hand.length - 1]?.id === drawnTileId;
    const now = performance.now();
    hand.forEach((tile, i) => {
      const slot = handSlot(PLAYER_SEAT, i, hand.length, separate);
      const selected = tile.id === selectedTileId;
      const hovered = tile.id === hoveredTileId;
      const chow = chowPreviewIds.includes(tile.id);
      _target.set(...slot.position);
      _target.y += chow ? 0.032 : selected ? 0.026 : hovered ? 0.006 : 0;
      _target.z += selected ? 0.006 : 0;
      placementQuaternion(slot, _q);
      if (selected) _q.multiply(_tilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.12));
      let a = anims.current.get(tile.id);
      if (!a) {
        // New tile (dealt or drawn) is set down in place.
        a = { pos: _target.clone().add(new THREE.Vector3(0, 0.02, 0)), quat: _q.clone() };
        anims.current.set(tile.id, a);
      }
      a.pos.set(damp(a.pos.x, _target.x, 14, dt), damp(a.pos.y, _target.y, 16, dt), damp(a.pos.z, _target.z, 14, dt));
      a.quat.slerp(_q, 1 - Math.exp(-14 * dt));
      _target.copy(a.pos);
      _q.copy(a.quat);
      const visible = tile.id !== drawnTileId || drawTilePose(PLAYER_SEAT, now, _target, _q);
      if (!visible) hideInstance(mesh, i);
      else setInstanceTRS(mesh, i, _target, _q);
      mesh.setColorAt(i, chow ? CHOW_PREVIEW : selected ? SELECTED : hovered ? HOVER : tile.id === drawnTileId ? DRAWN : WHITE);
      visualState.handTransforms.set(tile.id, { pos: [_target.x, _target.y, _target.z], quat: [_q.x, _q.y, _q.z, _q.w] });
      if (dbg) {
        const p = _target.clone().project(camera);
        dbg.handScreen.push({ id: tile.id, x: ((p.x + 1) / 2) * size.width, y: ((1 - p.y) / 2) * size.height });
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  useEffect(
    () => () => {
      document.body.style.cursor = '';
      mesh.dispose();
    },
    [mesh],
  );

  const idAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.instanceId !== undefined ? order[e.instanceId] : undefined);

  return (
    <primitive
      object={mesh}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        const id = idAt(e);
        useInteractionStore.getState().hover(id ?? null);
        document.body.style.cursor = id !== undefined ? 'pointer' : '';
      }}
      onPointerOut={() => {
        useInteractionStore.getState().hover(null);
        document.body.style.cursor = '';
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta > 6) return; // was a camera drag
        const id = idAt(e);
        if (id === undefined) return;
        const result = useInteractionStore.getState().click(id);
        if (result === 'discard') discardSelected();
        else gameEvents.emit({ type: 'tileSelected' });
      }}
    />
  );
}
