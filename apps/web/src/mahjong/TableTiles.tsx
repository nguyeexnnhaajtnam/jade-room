/**
 * Non-interactive tile groups, each a single InstancedMesh draw call:
 *  - the wall (144 slots, face down, two high; head and tail draws removed)
 *  - opponents' concealed hands (backs toward the camera; faces are never known)
 *  - all discards (face up), with visual flight animation for new discards
 *  - exposed melds and flowers/seasons (face up; concealed-kong ends face down)
 * Everything is read from the server-driven table model in visual seats (0 = you).
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Seat } from '@jade/shared';
import { useGameStore } from '../stores/gameStore';
import { flightProgress, visualState } from '../stores/visualStore';
import { hideInstance, placementQuaternion, setInstance, setInstanceTRS, setKind } from './instancing';
import { WALL_TILES, bonusSlot, discardSlot, faceDown, handSlot, meldSlot, wallSlot } from './layout';
import { createInstancedTileGeometry } from './tileResources';
import { useTileResources } from './TileResourcesContext';
import { IVORY_CELL } from './tileArt';
import { drawTilePose, tileGrip } from './tileGrip';

const PLAYER_SEAT: Seat = 0;

export function useInstancedTiles(capacity: number, blankFaces = false) {
  const res = useTileResources();
  return useMemo(() => {
    const { geometry, uvOffsets } = createInstancedTileGeometry(res.geometry, capacity);
    res.track(geometry);
    const mesh = new THREE.InstancedMesh(geometry, res.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    for (let i = 0; i < capacity; i++) {
      hideInstance(mesh, i);
      // Concealed tiles get a blank ivory face so their identity never leaks.
      if (blankFaces) setKind(uvOffsets, i, IVORY_CELL);
    }
    return { mesh, uvOffsets };
  }, [res, capacity, blankFaces]);
}

export function WallTiles() {
  const { mesh } = useInstancedTiles(WALL_TILES, true);
  const head = useGameStore((s) => s.table.wallHeadTaken);
  const tail = useGameStore((s) => s.table.wallTailTaken);
  const offset = useGameStore((s) => s.table.wallBreak);
  useLayoutEffect(() => {
    for (let i = 0; i < WALL_TILES; i++) {
      if (i < head || i >= WALL_TILES - tail) hideInstance(mesh, i);
      else setInstance(mesh, i, wallSlot(i, offset));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, head, tail, offset]);
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
}

export function OpponentHands() {
  const { mesh, uvOffsets } = useInstancedTiles(3 * 15, true);
  const hands = useGameStore((s) => s.table.hands);
  const drawnSeat = useGameStore((s) => s.table.drawnSeat);
  useLayoutEffect(() => {
    let i = 0;
    for (const seat of [1, 2, 3] as Seat[]) {
      const hand = hands[seat]!;
      hand.forEach((t, k) => {
        // Faces are only known once a win reveals the hand.
        setKind(uvOffsets, i, t.kind ?? IVORY_CELL);
        setInstance(mesh, i++, handSlot(seat, k, hand.length, drawnSeat === seat));
      });
    }
    for (; i < mesh.count; i++) hideInstance(mesh, i);
    uvOffsets.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, uvOffsets, hands, drawnSeat]);
  useFrame(() => {
    if (drawnSeat === null || drawnSeat === PLAYER_SEAT || !visualState.draws.has(drawnSeat)) return;
    const hand = hands[drawnSeat]!;
    if (hand.length === 0) return;
    let index = hand.length - 1;
    for (let seat = 1; seat < drawnSeat; seat++) index += hands[seat]!.length;
    const slot = handSlot(drawnSeat, hand.length - 1, hand.length, true);
    _pos.set(...slot.position);
    placementQuaternion(slot, _qa);
    drawTilePose(drawnSeat, performance.now(), _pos, _qa);
    setInstanceTRS(mesh, index, _pos, _qa);
    mesh.instanceMatrix.needsUpdate = true;
  });
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
}

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _grip = new THREE.Vector3();
const _gripQuat = new THREE.Quaternion();

export function DiscardTiles() {
  const { mesh, uvOffsets } = useInstancedTiles(WALL_TILES);
  const discards = useGameStore((s) => s.table.discards);
  const flying = useRef(new Set<number>());

  const entries = useMemo(() => {
    const list: { tileId: number; kind: number; seat: Seat; index: number }[] = [];
    for (const seat of [0, 1, 2, 3] as Seat[]) discards[seat]!.forEach((t, index) => list.push({ tileId: t.id, kind: t.kind ?? IVORY_CELL, seat, index }));
    return list;
  }, [discards]);

  useLayoutEffect(() => {
    entries.forEach((e, i) => {
      setKind(uvOffsets, i, e.kind);
      if (visualState.getFlight(e.tileId)) flying.current.add(e.tileId);
      else setInstance(mesh, i, discardSlot(e.seat, e.index));
    });
    for (let i = entries.length; i < mesh.count; i++) hideInstance(mesh, i);
    uvOffsets.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, uvOffsets, entries]);

  useFrame(() => {
    if (flying.current.size === 0) return;
    const now = performance.now();
    entries.forEach((e, i) => {
      if (!flying.current.has(e.tileId)) return;
      const f = visualState.getFlight(e.tileId);
      const slot = discardSlot(e.seat, e.index);
      if (!f) {
        setInstance(mesh, i, slot);
        flying.current.delete(e.tileId);
        return;
      }
      const k = flightProgress(f, now);
      _from.set(...f.from);
      _to.set(...slot.position);
      _pos.lerpVectors(_from, _to, k);
      _pos.y += Math.sin(Math.PI * k) * (e.seat === PLAYER_SEAT ? 0.07 : 0.05);
      _qa.set(...f.fromQuat);
      placementQuaternion(slot, _qb);
      _qa.slerp(_qb, Math.min(1, k * 1.25));
      if (tileGrip(e.seat, 'discard', _grip, _gripQuat)) {
        const elapsed = now - f.startMs;
        if (elapsed < 700) {
          const pickup = THREE.MathUtils.smoothstep(elapsed, 160, 300);
          _pos.set(...f.from).lerp(_grip, pickup);
          _qa.set(...f.fromQuat).slerp(_gripQuat, pickup);
        } else {
          const release = THREE.MathUtils.smoothstep(elapsed, 700, f.durationMs);
          _pos.lerpVectors(_grip, _to, release);
          _qa.copy(_gripQuat).slerp(_qb, release);
        }
      }
      setInstanceTRS(mesh, i, _pos, _qa);
      if (k >= 1) {
        visualState.endFlight(e.tileId);
        flying.current.delete(e.tileId);
        setInstance(mesh, i, slot);
      }
    });
    // Tiles that left the discard pile mid-flight (claimed) stop flying.
    for (const id of [...flying.current]) if (!entries.some((e) => e.tileId === id)) flying.current.delete(id);
    mesh.instanceMatrix.needsUpdate = true;
  });

  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
}

/** Exposed melds and flowers/seasons for all four seats. */
export function ExposedTiles() {
  const { mesh, uvOffsets } = useInstancedTiles(4 * 26);
  const melds = useGameStore((s) => s.table.melds);
  const bonus = useGameStore((s) => s.table.bonus);
  useLayoutEffect(() => {
    let i = 0;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      let k = 0;
      melds[seat]!.forEach((m, mi) => {
        for (const t of m.tiles) {
          const slot = meldSlot(seat, mi, k++);
          setKind(uvOffsets, i, t.kind ?? IVORY_CELL);
          setInstance(mesh, i++, t.kind === null ? faceDown(slot) : slot);
        }
      });
      bonus[seat]!.forEach((t, bi) => {
        setKind(uvOffsets, i, t.kind ?? IVORY_CELL);
        setInstance(mesh, i++, bonusSlot(seat, bi));
      });
    }
    for (; i < mesh.count; i++) hideInstance(mesh, i);
    uvOffsets.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, uvOffsets, melds, bonus]);
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
}
