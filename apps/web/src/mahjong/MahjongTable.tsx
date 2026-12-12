/** Square mahjong table: green felt, dark lacquered wood rim, apron and legs. */
import * as THREE from 'three';
import { useDisposable } from '../performance/useDisposable';
import { feltTexture, woodTexture } from '../environment/textures';
import { TABLE_HALF, TABLE_TOP_Y } from './layout';

export function MahjongTable() {
  const res = useDisposable(() => {
    const feltMap = feltTexture();
    const woodMap = woodTexture(17, [58, 30, 18]);
    const felt = new THREE.MeshStandardMaterial({ map: feltMap, roughness: 0.96, metalness: 0 });
    const wood = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.42, color: '#a08070' });
    return {
      felt,
      wood,
      dispose() {
        feltMap.dispose();
        woodMap.dispose();
        felt.dispose();
        wood.dispose();
      },
    };
  });
  const H = TABLE_HALF;
  const rim = 0.045;
  const rimH = 0.022;
  const topT = 0.035;
  const legs: [number, number][] = [
    [H - 0.06, H - 0.06],
    [-H + 0.06, H - 0.06],
    [H - 0.06, -H + 0.06],
    [-H + 0.06, -H + 0.06],
  ];
  return (
    <group>
      {/* Felt surface: top at TABLE_TOP_Y */}
      <mesh position={[0, TABLE_TOP_Y - 0.005, 0]} material={res.felt} receiveShadow>
        <boxGeometry args={[2 * (H - rim) + 0.002, 0.01, 2 * (H - rim) + 0.002]} />
      </mesh>
      <mesh position={[0, TABLE_TOP_Y - 0.01 - topT / 2, 0]} material={res.wood} castShadow receiveShadow>
        <boxGeometry args={[2 * H, topT, 2 * H]} />
      </mesh>
      {/* Raised rim */}
      {[0, 1, 2, 3].map((i) => {
        const along = i % 2 === 0;
        const sign = i < 2 ? 1 : -1;
        const pos: [number, number, number] = along ? [0, TABLE_TOP_Y + rimH / 2 - 0.008, sign * (H - rim / 2)] : [sign * (H - rim / 2), TABLE_TOP_Y + rimH / 2 - 0.008, 0];
        const size: [number, number, number] = along ? [2 * H, rimH, rim] : [rim, rimH, 2 * H - 2 * rim];
        return (
          <mesh key={i} position={pos} material={res.wood} castShadow receiveShadow>
            <boxGeometry args={size} />
          </mesh>
        );
      })}
      {/* Apron */}
      {[0, 1, 2, 3].map((i) => {
        const along = i % 2 === 0;
        const sign = i < 2 ? 1 : -1;
        const y = TABLE_TOP_Y - 0.08;
        const pos: [number, number, number] = along ? [0, y, sign * (H - 0.03)] : [sign * (H - 0.03), y, 0];
        const size: [number, number, number] = along ? [2 * H - 0.1, 0.07, 0.02] : [0.02, 0.07, 2 * H - 0.1];
        return (
          <mesh key={`a${i}`} position={pos} material={res.wood}>
            <boxGeometry args={size} />
          </mesh>
        );
      })}
      {legs.map(([x, z], i) => (
        <mesh key={`l${i}`} position={[x, (TABLE_TOP_Y - 0.04) / 2, z]} material={res.wood} castShadow>
          <boxGeometry args={[0.06, TABLE_TOP_Y - 0.04, 0.06]} />
        </mesh>
      ))}
    </group>
  );
}
