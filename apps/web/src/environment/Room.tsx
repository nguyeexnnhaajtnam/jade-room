/**
 * 1990s Hong Kong mahjong parlour: wood wainscot, mint plaster walls, mosaic
 * floor, windows onto a rainy neon street, shrine, calendars, cabinet with a CRT,
 * ceiling fan and the green enamel pendant lamp over the table.
 */
import { useFrame } from '@react-three/fiber';
import { useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { SEATS } from '@jade/shared';
import { characterForSeat } from '../characters/definitions';
import { SEAT_Z, seatToWorld, seatYaw } from '../mahjong/layout';
import { useDisposable } from '../performance/useDisposable';
import { clockTexture, floorTexture, posterCalendarTexture, scrollTexture, tearCalendarTexture, wainscotTexture, wallTexture, woodTexture } from './textures';
import { WindowView } from './WindowView';

const ROOM = {
  minX: -3.6,
  maxX: 3.6,
  minZ: -3.0,
  maxZ: 3.4,
  height: 3.0,
  wainscot: 1.0,
};
const WINDOWS = [
  { x: -1.35, w: 1.3 },
  { x: 1.45, w: 1.3 },
];
const SILL = 1.0;
const HEAD = 2.3;

type V3 = [number, number, number];

function useRoomMaterials() {
  return useDisposable(() => {
    const floorMap = floorTexture();
    const wallMap = wallTexture();
    const wainMap = wainscotTexture();
    const woodMap = woodTexture(5, [70, 38, 22]);
    const lightWood = woodTexture(9, [104, 62, 34]);
    const tear = tearCalendarTexture();
    const poster = posterCalendarTexture();
    const scroll = scrollTexture('福壽');
    const clock = clockTexture();
    return {
      floorMap,
      wallMap,
      wainMap,
      woodMap,
      lightWood,
      tear,
      poster,
      scroll,
      clock,
      floor: new THREE.MeshStandardMaterial({
        map: floorMap,
        roughness: 0.55,
        metalness: 0,
      }),
      wall: new THREE.MeshStandardMaterial({ map: wallMap, roughness: 0.92 }),
      wainscot: new THREE.MeshStandardMaterial({
        map: wainMap,
        roughness: 0.55,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: woodMap,
        roughness: 0.5,
        color: '#b09080',
      }),
      woodLight: new THREE.MeshStandardMaterial({
        map: lightWood,
        roughness: 0.6,
      }),
      ceiling: new THREE.MeshStandardMaterial({
        color: '#2a2622',
        roughness: 1,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: '#5d7480',
        transparent: true,
        opacity: 0.14,
        roughness: 0.05,
        depthWrite: false,
      }),
      tearMat: new THREE.MeshStandardMaterial({ map: tear, roughness: 0.9 }),
      posterMat: new THREE.MeshStandardMaterial({
        map: poster,
        roughness: 0.8,
      }),
      scrollMat: new THREE.MeshStandardMaterial({
        map: scroll,
        roughness: 0.9,
      }),
      clockMat: new THREE.MeshStandardMaterial({ map: clock, roughness: 0.4 }),
      red: new THREE.MeshStandardMaterial({
        color: '#7d1410',
        roughness: 0.45,
      }),
      gold: new THREE.MeshStandardMaterial({
        color: '#b38b3e',
        roughness: 0.35,
        metalness: 0.7,
      }),
      redGlow: new THREE.MeshStandardMaterial({
        color: '#400000',
        emissive: '#ff2a1a',
        emissiveIntensity: 2.2,
      }),
      vinyl: new THREE.MeshStandardMaterial({
        color: '#6a1d18',
        roughness: 0.35,
      }),
      metal: new THREE.MeshStandardMaterial({
        color: '#3b3d3c',
        roughness: 0.4,
        metalness: 0.8,
      }),
      enamel: new THREE.MeshStandardMaterial({
        color: '#1f4d3a',
        roughness: 0.3,
        side: THREE.DoubleSide,
      }),
      shadeInner: new THREE.MeshStandardMaterial({
        color: '#f3e6c8',
        emissive: '#ffcf8a',
        emissiveIntensity: 0.6,
        side: THREE.BackSide,
      }),
      bulb: new THREE.MeshStandardMaterial({
        color: '#fff2d6',
        emissive: '#ffcf8a',
        emissiveIntensity: 6,
        toneMapped: false,
      }),
      crtScreen: new THREE.MeshStandardMaterial({
        color: '#0b1418',
        emissive: '#4f86a8',
        emissiveIntensity: 0.6,
        roughness: 0.15,
      }),
      frosted: new THREE.MeshStandardMaterial({
        color: '#d9c7a0',
        emissive: '#e0b070',
        emissiveIntensity: 0.55,
        roughness: 0.9,
      }),
      porcelain: new THREE.MeshStandardMaterial({
        color: '#e9e5da',
        roughness: 0.25,
      }),
      thermos: new THREE.MeshStandardMaterial({
        color: '#a23a2c',
        roughness: 0.3,
        metalness: 0.2,
      }),
      plastic: new THREE.MeshStandardMaterial({
        color: '#2a2a28',
        roughness: 0.5,
      }),
      dispose() {
        for (const v of Object.values(this)) {
          if (v instanceof THREE.Material || v instanceof THREE.Texture) v.dispose();
        }
      },
    };
  });
}

function Box({ p, s, m, r, cast = false, receive = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; cast?: boolean; receive?: boolean }) {
  return (
    <mesh position={p} rotation={r} material={m} castShadow={cast} receiveShadow={receive}>
      <boxGeometry args={s} />
    </mesh>
  );
}

function Plane({ p, s, m, r }: { p: V3; s: [number, number]; m: THREE.Material; r?: V3 }) {
  return (
    <mesh position={p} rotation={r} material={m} receiveShadow>
      <planeGeometry args={s} />
    </mesh>
  );
}

function NorthWall({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  const z = ROOM.minZ;
  const W = ROOM.maxX - ROOM.minX;
  const upperH = ROOM.height - ROOM.wainscot;
  const parts: ReactNode[] = [];
  // Wainscot full width, upper strip above windows, and piers between windows.
  parts.push(<Plane key="wain" p={[0, ROOM.wainscot / 2, z]} s={[W, ROOM.wainscot]} m={mats.wainscot} />);
  parts.push(<Plane key="top" p={[0, (HEAD + ROOM.height) / 2, z]} s={[W, ROOM.height - HEAD]} m={mats.wall} />);
  const edges = [ROOM.minX, ...WINDOWS.flatMap((w) => [w.x - w.w / 2, w.x + w.w / 2]), ROOM.maxX];
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i]!;
    const b = edges[i + 1]!;
    parts.push(<Plane key={`pier${i}`} p={[(a + b) / 2, (SILL + HEAD) / 2, z]} s={[b - a, HEAD - SILL]} m={mats.wall} />);
  }
  void upperH;
  for (const w of WINDOWS) {
    const cx = w.x;
    const cy = (SILL + HEAD) / 2;
    const h = HEAD - SILL;
    parts.push(
      <group key={`win${w.x}`}>
        <Box p={[cx, SILL - 0.02, z + 0.08]} s={[w.w + 0.16, 0.05, 0.2]} m={mats.wood} />
        <Box p={[cx, HEAD + 0.03, z + 0.03]} s={[w.w + 0.12, 0.07, 0.1]} m={mats.wood} />
        <Box p={[cx - w.w / 2 - 0.03, cy, z + 0.03]} s={[0.07, h + 0.1, 0.1]} m={mats.wood} />
        <Box p={[cx + w.w / 2 + 0.03, cy, z + 0.03]} s={[0.07, h + 0.1, 0.1]} m={mats.wood} />
        <Box p={[cx, cy, z + 0.02]} s={[0.04, h, 0.05]} m={mats.wood} />
        <Box p={[cx, cy + 0.25, z + 0.02]} s={[w.w, 0.035, 0.05]} m={mats.wood} />
        {/* Window security grille, very HK */}
        {[-0.45, -0.15, 0.15, 0.45].map((k) => (
          <Box key={k} p={[cx + k * w.w * 0.95, cy, z - 0.06]} s={[0.012, h, 0.012]} m={mats.metal} receive={false} />
        ))}
        <Plane p={[cx, cy, z - 0.01]} s={[w.w, h]} m={mats.glass} />
      </group>,
    );
  }
  // Chair rail
  parts.push(<Box key="rail" p={[0, ROOM.wainscot, z + 0.015]} s={[W, 0.04, 0.03]} m={mats.wood} />);
  return <group>{parts}</group>;
}

function SideWall({ mats, x, facing }: { mats: ReturnType<typeof useRoomMaterials>; x: number; facing: 1 | -1 }) {
  const D = ROOM.maxZ - ROOM.minZ;
  const cz = (ROOM.maxZ + ROOM.minZ) / 2;
  const r: V3 = [0, (facing * Math.PI) / 2, 0];
  return (
    <group>
      <Plane p={[x, ROOM.wainscot / 2, cz]} s={[D, ROOM.wainscot]} m={mats.wainscot} r={r} />
      <Plane p={[x, (ROOM.wainscot + ROOM.height) / 2, cz]} s={[D, ROOM.height - ROOM.wainscot]} m={mats.wall} r={r} />
      <Box p={[x + facing * 0.015, ROOM.wainscot, cz]} s={[0.03, 0.04, D]} m={mats.wood} />
    </group>
  );
}

function SouthWall({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  const W = ROOM.maxX - ROOM.minX;
  return (
    <group>
      <Plane p={[0, ROOM.wainscot / 2, ROOM.maxZ]} s={[W, ROOM.wainscot]} m={mats.wainscot} r={[0, Math.PI, 0]} />
      <Plane p={[0, (ROOM.wainscot + ROOM.height) / 2, ROOM.maxZ]} s={[W, ROOM.height - ROOM.wainscot]} m={mats.wall} r={[0, Math.PI, 0]} />
    </group>
  );
}

function CeilingFan({ mats, animate }: { mats: ReturnType<typeof useRoomMaterials>; animate: boolean }) {
  const blades = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (animate && blades.current) blades.current.rotation.y += Math.min(dt, 0.1) * 2.6;
  });
  return (
    <group position={[0.9, ROOM.height, 0.6]}>
      <Box p={[0, -0.2, 0]} s={[0.025, 0.4, 0.025]} m={mats.metal} receive={false} />
      <mesh position={[0, -0.44, 0]} material={mats.metal}>
        <cylinderGeometry args={[0.09, 0.11, 0.12, 16]} />
      </mesh>
      <group ref={blades} position={[0, -0.47, 0]}>
        {[0, 1, 2, 3].map((i) => (
          <group key={i} rotation={[0, (i * Math.PI) / 2, 0]}>
            <Box p={[0.42, 0, 0]} s={[0.66, 0.012, 0.13]} r={[0.12, 0, 0]} m={mats.woodLight} receive={false} />
          </group>
        ))}
      </group>
    </group>
  );
}

export const LAMP_Y = 2.05;

function PendantLamp({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  const y = LAMP_Y;
  return (
    <group position={[0, y, 0]}>
      <Box p={[0, (ROOM.height - y) / 2, 0]} s={[0.008, ROOM.height - y, 0.008]} m={mats.plastic} receive={false} />
      <mesh material={mats.enamel} position={[0, 0.0, 0]}>
        <coneGeometry args={[0.3, 0.2, 24, 1, true]} />
      </mesh>
      <mesh material={mats.shadeInner} position={[0, -0.001, 0]}>
        <coneGeometry args={[0.298, 0.198, 24, 1, true]} />
      </mesh>
      <mesh material={mats.bulb} position={[0, -0.06, 0]}>
        <sphereGeometry args={[0.045, 12, 10]} />
      </mesh>
    </group>
  );
}

function Shrine({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  const z = ROOM.minZ + 0.14;
  return (
    <group position={[0.05, 2.35, z]}>
      <Box p={[0, 0, 0]} s={[0.56, 0.04, 0.26]} m={mats.red} />
      <Box p={[0, 0.2, -0.11]} s={[0.56, 0.4, 0.03]} m={mats.red} />
      <Box p={[0, 0.42, 0]} s={[0.62, 0.05, 0.28]} m={mats.red} />
      <Box p={[-0.26, 0.2, 0]} s={[0.03, 0.4, 0.26]} m={mats.gold} />
      <Box p={[0.26, 0.2, 0]} s={[0.03, 0.4, 0.26]} m={mats.gold} />
      {[-0.17, 0.17].map((x) => (
        <mesh key={x} position={[x, 0.08, 0.04]} material={mats.redGlow}>
          <cylinderGeometry args={[0.025, 0.03, 0.12, 10]} />
        </mesh>
      ))}
      <mesh position={[0, 0.06, 0.05]} material={mats.gold}>
        <cylinderGeometry args={[0.05, 0.04, 0.08, 12]} />
      </mesh>
    </group>
  );
}

function Cabinet({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  // Against the west wall.
  const x = ROOM.minX + 0.25;
  return (
    <group position={[x, 0, -0.6]} rotation={[0, Math.PI / 2, 0]}>
      <Box p={[0, 0.45, 0]} s={[1.5, 0.9, 0.45]} m={mats.wood} cast />
      <Box p={[-0.375, 0.42, 0.226]} s={[0.7, 0.72, 0.01]} m={mats.woodLight} />
      <Box p={[0.375, 0.42, 0.226]} s={[0.7, 0.72, 0.01]} m={mats.woodLight} />
      {/* CRT television */}
      <Box p={[-0.3, 1.13, 0]} s={[0.56, 0.46, 0.42]} m={mats.plastic} cast />
      <Plane p={[-0.33, 1.14, 0.212]} s={[0.42, 0.32]} m={mats.crtScreen} />
      {/* Thermos and teapot */}
      <mesh position={[0.32, 1.06, 0.05]} material={mats.thermos} castShadow>
        <cylinderGeometry args={[0.06, 0.06, 0.32, 14]} />
      </mesh>
      <mesh position={[0.52, 0.97, 0.02]} material={mats.porcelain} castShadow>
        <sphereGeometry args={[0.08, 14, 10]} />
      </mesh>
      {[0.12, 0.2].map((dx) => (
        <mesh key={dx} position={[dx, 0.93, 0.12]} material={mats.porcelain}>
          <cylinderGeometry args={[0.03, 0.024, 0.05, 12]} />
        </mesh>
      ))}
    </group>
  );
}

function WallDecor({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  return (
    <group>
      {/* North wall: tear-off calendar and clock */}
      <Plane p={[-2.7, 1.75, ROOM.minZ + 0.012]} s={[0.26, 0.39]} m={mats.tearMat} />
      <Plane p={[2.75, 1.65, ROOM.minZ + 0.012]} s={[0.32, 0.64]} m={mats.posterMat} />
      <mesh position={[0.05, 1.85, ROOM.minZ + 0.03]} rotation={[Math.PI / 2, 0, 0]} material={mats.wood}>
        <cylinderGeometry args={[0.2, 0.2, 0.05, 28]} />
      </mesh>
      <Plane p={[0.05, 1.85, ROOM.minZ + 0.057]} s={[0.34, 0.34]} m={mats.clockMat} />
      {/* West wall: calligraphy scroll above cabinet */}
      <Plane p={[ROOM.minX + 0.012, 1.85, -0.6]} s={[0.4, 1.05]} m={mats.scrollMat} r={[0, Math.PI / 2, 0]} />
      {/* East wall: door with frosted, back-lit glass + poster calendar */}
      <group position={[ROOM.maxX - 0.02, 0, -0.9]} rotation={[0, -Math.PI / 2, 0]}>
        <Box p={[0, 1.05, 0]} s={[0.95, 2.1, 0.05]} m={mats.wood} />
        <Plane p={[0, 1.45, 0.03]} s={[0.6, 0.8]} m={mats.frosted} />
        <mesh position={[0.36, 1.0, 0.06]} material={mats.gold}>
          <sphereGeometry args={[0.03, 10, 8]} />
        </mesh>
      </group>
      <Plane p={[ROOM.maxX - 0.012, 1.7, 0.9]} s={[0.32, 0.64]} m={mats.posterMat} r={[0, -Math.PI / 2, 0]} />
      <Plane p={[ROOM.maxX - 0.012, 1.75, 1.5]} s={[0.26, 0.39]} m={mats.tearMat} r={[0, -Math.PI / 2, 0]} />
    </group>
  );
}

function Chair({ mats }: { mats: ReturnType<typeof useRoomMaterials> }) {
  const legs: V3[] = [
    [0.19, 0.215, 0.17],
    [-0.19, 0.215, 0.17],
    [0.19, 0.215, -0.19],
    [-0.19, 0.215, -0.19],
  ];
  return (
    <group>
      <Box p={[0, 0.42, 0]} s={[0.44, 0.035, 0.42]} m={mats.wood} cast />
      <Box p={[0, 0.447, 0.0]} s={[0.4, 0.025, 0.38]} m={mats.vinyl} cast />
      {legs.map((l, i) => (
        <Box key={i} p={l} s={[0.035, 0.43, 0.035]} m={mats.wood} cast />
      ))}
      <Box p={[0.19, 0.68, -0.19]} s={[0.035, 0.5, 0.035]} m={mats.wood} cast />
      <Box p={[-0.19, 0.68, -0.19]} s={[0.035, 0.5, 0.035]} m={mats.wood} cast />
      <Box p={[0, 0.86, -0.2]} s={[0.42, 0.1, 0.025]} r={[-0.08, 0, 0]} m={mats.wood} cast />
      <Box p={[0, 0.66, -0.2]} s={[0.38, 0.05, 0.02]} m={mats.wood} />
    </group>
  );
}

/**
 * `studio`: neutral character-review mode (?studio): the parlour's walls, props and patterned
 * floor are left out and only the chairs remain (the floor comes from StudioFloor).
 */
export function Room({ animate, chairs = true, studio = false }: { animate: boolean; chairs?: boolean; studio?: boolean }) {
  const mats = useRoomMaterials();

  const W = ROOM.maxX - ROOM.minX;
  const D = ROOM.maxZ - ROOM.minZ;
  const cz = (ROOM.maxZ + ROOM.minZ) / 2;
  const chairGroup =
    chairs &&
    SEATS.map((seat) => {
      const p = seatToWorld(seat, [characterForSeat(seat).seatOffsetX ?? 0, 0, SEAT_Z + 0.02]);
      return (
        <group key={seat} position={p as V3} rotation={[0, seatYaw(seat) + Math.PI, 0]}>
          <Chair mats={mats} />
        </group>
      );
    });
  if (studio) return <group>{chairGroup}</group>;
  return (
    <group>
      <Plane p={[0, 0, cz]} s={[W, D]} m={mats.floor} r={[-Math.PI / 2, 0, 0]} />
      <Plane p={[0, ROOM.height, cz]} s={[W, D]} m={mats.ceiling} r={[Math.PI / 2, 0, 0]} />
      <NorthWall mats={mats} />
      <SideWall mats={mats} x={ROOM.minX} facing={1} />
      <SideWall mats={mats} x={ROOM.maxX} facing={-1} />
      <SouthWall mats={mats} />
      <WindowView animate={animate} />
      <Shrine mats={mats} />
      <Cabinet mats={mats} />
      <WallDecor mats={mats} />
      <CeilingFan mats={mats} animate={animate} />
      <PendantLamp mats={mats} />
      {chairGroup}
    </group>
  );
}
