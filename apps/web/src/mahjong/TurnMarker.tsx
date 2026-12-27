/** Wind compass at the table centre; the jade arc shows the active turn's time left. */
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { remainingMs, useNetStore } from '../net/netStore';
import { useDisposable } from '../performance/useDisposable';
import { useGameStore } from '../stores/gameStore';
import { TABLE_TOP_Y, seatYaw } from './layout';

const CJK = '"Noto Serif TC", "PMingLiU", "MingLiU", "Songti TC", "SimSun", serif';
const ARC_SEGMENTS = 96;

/** Seat winds by visual seat; the local player (+Z) is at the bottom once laid flat. */
function compassTexture(winds: readonly number[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a1a10';
  ctx.beginPath();
  ctx.arc(128, 128, 126, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#b89a5a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#d8c48e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 54px ${CJK}`;
  winds.forEach((w, seat) => {
    const ch = ['東', '南', '西', '北'][w]!;
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(-seat * (Math.PI / 2));
    ctx.fillText(ch, 0, 78);
    ctx.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function TurnMarker() {
  const windKey = useGameStore((s) => s.table.seatWinds.join(','));
  const res = useDisposable(() => {
    const map = compassTexture(windKey.split(',').map(Number));
    const disc = new THREE.MeshStandardMaterial({ map, roughness: 0.5 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3fd19a').multiplyScalar(1.6), transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false });
    return {
      disc,
      glow,
      dispose() {
        map.dispose();
        disc.dispose();
        glow.dispose();
      },
    };
  }, [windKey]);
  const seat = useGameStore((s) => s.table.activeSeat);
  const arc = useRef<THREE.Group>(null);
  const ring = useRef<THREE.RingGeometry>(null);
  useFrame((_, dt) => {
    if (!arc.current || !ring.current) return;
    const target = seat === null ? arc.current.rotation.y : seatYaw(seat);
    let d = target - arc.current.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    arc.current.rotation.y += d * (1 - Math.exp(-8 * dt));
    const { room, update, clockOffset } = useNetStore.getState();
    const deadline = update?.deadline;
    const total = room?.settings.turnTimeoutMs;
    const fraction = seat !== null && deadline?.kind === 'turn' && total
      ? Math.min(1, remainingMs(deadline.at, clockOffset) / total)
      : 0;
    // Each angular segment is two indexed triangles. Trim the existing mesh in place.
    ring.current.setDrawRange(0, Math.ceil(fraction * ARC_SEGMENTS) * 6);
  });
  return (
    <group position={[0, TABLE_TOP_Y + 0.004, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={res.disc} receiveShadow>
        <circleGeometry args={[0.047, 40]} />
      </mesh>
      <group ref={arc}>
        <mesh rotation={[-Math.PI / 2, 0, -Math.PI / 2 - 0.5]} position={[0, 0.001, 0]} material={res.glow}>
          <ringGeometry ref={ring} args={[0.049, 0.056, ARC_SEGMENTS, 1, 0, 1.0]} />
        </mesh>
      </group>
    </group>
  );
}
