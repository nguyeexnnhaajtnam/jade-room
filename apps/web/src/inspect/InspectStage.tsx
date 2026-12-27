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
import { withQuaternius } from '../characters/quaterniusCast';
import { buildPlaceholderCharacter } from '../characters/placeholderBuilder';
import { prepareCharacterMaterial } from '../characters/materialSetup';
import { HAND_POSES, handRotations, type HandPose, type HandPoseName } from '../animation/handPoses';
import { studioFocus } from '../environment/StudioLighting';
import { INSPECT, glbAllowed, type InspectShot } from './inspectParams';

/**
 * 0.9 m from the room centre, facing the pendant: lit from the front and above as a seated
 * player is (straight under the lamp the brow shadows the eyes). The table, chairs and seated
 * cast are not drawn in this mode. Facing +X: the long axis of the room leaves room for the
 * camera in front and behind.
 */
const SPOT = new THREE.Vector3(-0.9, 0, 0.2);
const YAW = Math.PI / 2;

const AZIMUTH: Record<InspectShot, number> = { front: 0, threequarter: 35, side: 90, rear: 180, face: 0, portrait: 0, facethreequarter: 35, hand: -60, handpalm: 15 };
/** Which hand the hand close-ups show (?side=L|R, default the right, the tile hand). */
const HAND_SIDE: 'L' | 'R' = typeof location !== 'undefined' && new URLSearchParams(location.search).get('side') === 'L' ? 'L' : 'R';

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
        const mesh = o as THREE.Mesh;
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(prepareCharacterMaterial);
      }
    });
    // Hand close-ups: apply a named hand pose to both hands (rest rotations are identity).
    // ?hand=<name>, or a JSON hand pose for tuning (missing digits default to straight).
    let pose: HandPose | null = INSPECT.hand && INSPECT.hand in HAND_POSES ? HAND_POSES[INSPECT.hand as HandPoseName] : null;
    if (!pose && INSPECT.hand?.startsWith('{')) {
      const z = { flex: [0, 0, 0] as const };
      pose = { thumb: z, index: z, middle: z, ring: z, pinky: z, ...(JSON.parse(INSPECT.hand) as Partial<HandPose>) };
    }
    if (pose) {
      const rot = { ...handRotations('L', pose), ...handRotations('R', pose) };
      r.traverse((o) => {
        const e = rot[o.name];
        if (e) o.quaternion.setFromEuler(new THREE.Euler((e[0] * Math.PI) / 180, (e[1] * Math.PI) / 180, (e[2] * Math.PI) / 180, 'XYZ'));
      });
    }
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

/**
 * Review framing measured from the loaded model, not from fixed heights: the bounding box of
 * the posed meshes (hair included) frames full-body shots and the top of the head; the Head
 * bone places face and portrait shots; the hand bone places hand close-ups. A tall updo or a
 * short character therefore stays fully in frame.
 */
const _box = new THREE.Box3();
const _v = new THREE.Vector3();
function measure(root: THREE.Object3D): { box: THREE.Box3; head: THREE.Vector3 | null; hand: THREE.Vector3 | null } | null {
  root.updateMatrixWorld(true);
  _box.makeEmpty();
  let any = false;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh || !m.visible) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    // Skinned vertices in their current pose (bind pose here), sampled for speed.
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) {
      _v.fromBufferAttribute(pos, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, _v);
      _box.expandByPoint(_v.applyMatrix4(m.matrixWorld));
      any = true;
    }
  });
  if (!any) return null;
  const head = root.getObjectByName('Head')?.getWorldPosition(new THREE.Vector3()) ?? null;
  const handBone = root.getObjectByName(`Hand_${HAND_SIDE}`);
  const tip = root.getObjectByName(`Middle2_${HAND_SIDE}`);
  const hand = handBone && tip ? handBone.getWorldPosition(new THREE.Vector3()).lerp(tip.getWorldPosition(new THREE.Vector3()), 0.6) : null;
  return { box: _box.clone(), head, hand };
}

function InspectCamera({ shot, lineup }: { shot: InspectShot; lineup: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    const subject = lineup ? scene.getObjectByName('inspect-lineup') : scene.getObjectByName('inspect-subject');
    const m = subject ? measure(subject) : null;
    const box = m?.box ?? new THREE.Box3(new THREE.Vector3(SPOT.x - 0.3, 0, SPOT.z - 0.3), new THREE.Vector3(SPOT.x + 0.3, 1.75, SPOT.z + 0.3));
    const top = box.max.y;
    const centre = box.getCenter(new THREE.Vector3());
    const az = YAW + (AZIMUTH[shot] * Math.PI) / 180;
    let target: THREE.Vector3;
    let dist: number;
    let fov = 30;
    let lift = 0;
    const fit = (height: number, f: number) => (height / 2 / Math.tan(((f / 2) * Math.PI) / 180)) * 1.08;
    if (!lineup && (shot === 'face' || shot === 'facethreequarter') && m?.head) {
      // Top of the hair to below the chin, eyes about 40% from the top of the frame.
      const chin = m.head.y - 0.1;
      target = new THREE.Vector3(m.head.x, (top + chin) / 2 - 0.01, m.head.z);
      fov = 24;
      dist = fit(top - chin + 0.06, fov) * 1.25;
    } else if (!lineup && shot === 'portrait' && m?.head) {
      const chest = m.head.y - 0.42;
      target = new THREE.Vector3(m.head.x, (top + chest) / 2, m.head.z);
      fov = 26;
      dist = fit(top - chest + 0.04, fov) * 1.15;
    } else if (!lineup && (shot === 'hand' || shot === 'handpalm') && m?.hand) {
      target = m.hand;
      fov = 26;
      dist = 0.62;
    } else {
      target = new THREE.Vector3(centre.x, top / 2, centre.z);
      fov = lineup ? 34 : 30;
      const width = lineup ? box.max.z - box.min.z + 0.3 : 0;
      dist = Math.max(fit(top + 0.12, fov), lineup ? fit(width / (1280 / 800), fov) : 0);
      lift = 0.1;
    }
    camera.fov = fov;
    camera.position.set(target.x + Math.sin(az) * dist, target.y + lift, target.z + Math.cos(az) * dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    studioFocus.copy(target);
  });
  return null;
}

function Body({ def: base }: { def: CharacterDefinition }) {
  const def = withQuaternius(base, false);
  return def.glbUrl && glbAllowed(def.id) ? <GlbBody def={def} url={def.glbUrl} /> : <PlaceholderBody def={def} />;
}

export function InspectStage() {
  if (INSPECT.who === 'all') {
    // Seat order (Ah Kit, Uncle Wah, Madam Lin, Mr. Cheung), left to right as the camera sees them.
    return (
      <>
        <group name="inspect-lineup">
          {CHARACTERS.map((def, i) => (
            <group key={def.id} position={[SPOT.x, 0, SPOT.z + (1.5 - i) * LINEUP_GAP]} rotation={[0, YAW, 0]}>
              <Body def={def} />
            </group>
          ))}
        </group>
        <InspectCamera shot={INSPECT.shot} lineup />
      </>
    );
  }
  const isQuaternius = INSPECT.who === 'quaternius';
  const def = isQuaternius ? characterById('youngster') : characterById(INSPECT.who);
  if (!def) return null;
  return (
    <>
      <group name="inspect-subject" position={SPOT} rotation={[0, YAW, 0]}>
        {isQuaternius
          ? <GlbBody def={def} url={`${import.meta.env.BASE_URL}assets/characters/quaternius-preview.glb`} />
          : <Body def={def} />}
      </group>
      <InspectCamera shot={INSPECT.shot} lineup={false} />
    </>
  );
}
