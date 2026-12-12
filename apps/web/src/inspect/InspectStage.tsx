/**
 * Asset review stage (?inspect=standing): one character standing in the parlour in its bind
 * pose, framed by a fixed camera. Rendered by the game's own renderer, tone mapping and room
 * lights, so captures show the asset as the game shows it. No animation, no gameplay state.
 */
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS, characterById, type CharacterDefinition } from '../characters/definitions';
import { buildPlaceholderCharacter } from '../characters/placeholderBuilder';
import { INSPECT, glbAllowed, type InspectShot } from './inspectParams';

/**
 * 0.9 m from the room centre, facing the pendant: lit from the front and above as a seated
 * player is (straight under the lamp the brow shadows the eyes). The table, chairs and seated
 * cast are not drawn in this mode. Facing +X: the long axis of the room leaves room for the
 * camera in front and behind.
 */
const SPOT = new THREE.Vector3(-0.9, 0, 0.2);
const YAW = Math.PI / 2;

const AZIMUTH: Record<InspectShot, number> = { front: 0, threequarter: 35, side: 90, rear: 180, face: 15 };

let ktx2: KTX2Loader | null = null;

function GlbBody({ def, url }: { def: CharacterDefinition; url: string }) {
  const gl = useThree((s) => s.gl);
  const gltf = useGLTF(url, false, true, (loader) => {
    ktx2 ??= new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(gl);
    (loader as unknown as GLTFLoader).setKTX2Loader(ktx2);
  });
  const root = useMemo(() => {
    const r = cloneSkinned(gltf.scene);
    r.name = `${def.id}-inspect`;
    r.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    return r;
  }, [gltf, def.id]);
  return <primitive object={root} />;
}

function PlaceholderBody({ def }: { def: CharacterDefinition }) {
  const c = useMemo(() => buildPlaceholderCharacter(def), [def]);
  useEffect(() => () => c.dispose(), [c]);
  return <primitive object={c.root} />;
}

/** Lineup (?who=all): the cast side by side along the room's long axis, 0.75 m apart. */
const LINEUP_GAP = 0.75;

function InspectCamera({ shot, lineup }: { shot: InspectShot; lineup: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => {
    const face = shot === 'face' && !lineup;
    const target = new THREE.Vector3(SPOT.x, face ? 1.58 : 0.85, SPOT.z);
    const az = YAW + (AZIMUTH[shot] * Math.PI) / 180;
    const dist = face ? 0.75 : lineup ? 4.1 : 2.6;
    camera.fov = face ? 28 : 43;
    camera.position.set(target.x + Math.sin(az) * dist, target.y + (face ? 0.02 : 0.15), target.z + Math.cos(az) * dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  });
  return null;
}

function Body({ def }: { def: CharacterDefinition }) {
  return def.glbUrl && glbAllowed(def.id) ? <GlbBody def={def} url={def.glbUrl} /> : <PlaceholderBody def={def} />;
}

export function InspectStage() {
  if (INSPECT.who === 'all') {
    // Seat order (Ah Kit, Uncle Wah, Madam Lin, Mr. Cheung), left to right as the camera sees them.
    return (
      <>
        {CHARACTERS.map((def, i) => (
          <group key={def.id} position={[SPOT.x, 0, SPOT.z + (i - 1.5) * LINEUP_GAP]} rotation={[0, YAW, 0]}>
            <Body def={def} />
          </group>
        ))}
        <InspectCamera shot={INSPECT.shot} lineup />
      </>
    );
  }
  const def = characterById(INSPECT.who);
  if (!def) return null;
  return (
    <>
      <group position={SPOT} rotation={[0, YAW, 0]}>
        <Body def={def} />
      </group>
      <InspectCamera shot={INSPECT.shot} lineup={false} />
    </>
  );
}
