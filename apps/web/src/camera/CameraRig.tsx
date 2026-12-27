/**
 * Gameplay camera. Deliberately NOT OrbitControls: a constrained, damped orbit
 * around a fixed table-side target with per-mode yaw/pitch/zoom limits.
 *
 * Input: drag (mouse / one finger) to look, wheel / pinch to zoom,
 * arrow keys to look, +/- to zoom, R to reset, T to toggle tactical view.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useSettingsStore } from '../stores/settingsStore';
import { CAMERA_MODES, clampOrbit, damp, orbitPosition, type OrbitState, type V3 } from './cameraMath';

/** Debug override: ?cam=yaw,pitch,distance,tx,ty,tz,fov replaces the shoulder home pose. */
function applyUrlOverride(): void {
  if (typeof location === 'undefined') return;
  const raw = new URLSearchParams(location.search).get('cam');
  if (!raw) return;
  const v = raw.split(',').map(Number);
  if (v.length < 3 || v.some((n) => !Number.isFinite(n))) return;
  const m = CAMERA_MODES.shoulder as { -readonly [K in keyof typeof CAMERA_MODES.shoulder]: (typeof CAMERA_MODES.shoulder)[K] };
  m.home = { yaw: v[0]!, pitch: v[1]!, distance: v[2]! };
  if (v.length >= 6) m.target = [v[3]!, v[4]!, v[5]!];
  if (v.length >= 7) m.fov = v[6]!;
  m.yaw = [Math.min(m.yaw[0], v[0]!), Math.max(m.yaw[1], v[0]!)];
  m.pitch = [Math.min(m.pitch[0], v[1]!), Math.max(m.pitch[1], v[1]!)];
  m.distance = [Math.min(m.distance[0], v[2]!), Math.max(m.distance[1], v[2]!)];
}
applyUrlOverride();

export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const mode = useSettingsStore((s) => s.cameraMode);
  const resetToken = useSettingsStore((s) => s.cameraResetToken);

  const goal = useRef<OrbitState>({ ...CAMERA_MODES.shoulder.home });
  const cur = useRef<OrbitState>({ ...CAMERA_MODES.shoulder.home, distance: CAMERA_MODES.shoulder.home.distance + 0.35 });
  const target = useRef(new THREE.Vector3(...CAMERA_MODES.shoulder.target));
  const fov = useRef(CAMERA_MODES.shoulder.fov);
  const previousMode = useRef(mode);

  useEffect(() => {
    goal.current = { ...CAMERA_MODES[mode].home };
  }, [mode, resetToken]);

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const limits = () => CAMERA_MODES[useSettingsStore.getState().cameraMode];
    const nudge = (dy: number, dp: number, dd: number) => {
      goal.current = clampOrbit({ yaw: goal.current.yaw + dy, pitch: goal.current.pitch + dp, distance: goal.current.distance + dd }, limits());
    };
    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        nudge(0, 0, (pinch - d) * 0.004);
        pinch = d;
        return;
      }
      if (e.buttons === 0 && e.pointerType === 'mouse') return;
      nudge(-dx * 0.0035, dy * 0.0028, 0);
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      nudge(0, 0, Math.sign(e.deltaY) * Math.min(0.12, Math.abs(e.deltaY) * 0.0012));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && (e.target.closest('input, textarea, select') || e.target.isContentEditable)) return;
      const s = useSettingsStore.getState();
      switch (e.key) {
        case 'ArrowLeft':
          nudge(0.06, 0, 0);
          break;
        case 'ArrowRight':
          nudge(-0.06, 0, 0);
          break;
        case 'ArrowUp':
          nudge(0, 0.05, 0);
          break;
        case 'ArrowDown':
          nudge(0, -0.05, 0);
          break;
        case '+':
        case '=':
          nudge(0, 0, -0.1);
          break;
        case '-':
          nudge(0, 0, 0.1);
          break;
        case 'r':
        case 'R':
          s.resetCamera();
          break;
        case 't':
        case 'T':
          s.setCameraMode(s.cameraMode === 'tactical' ? 'shoulder' : 'tactical');
          break;
        case 'v':
        case 'V':
          if (!e.repeat) s.setCameraMode(s.cameraMode === 'firstPerson' ? 'shoulder' : 'firstPerson');
          break;
        default:
          return;
      }
    };
    const noMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', noMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, [gl]);

  useFrame(({ size }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const activeMode = useSettingsStore.getState().cameraMode;
    const l = CAMERA_MODES[activeMode];
    if (activeMode !== previousMode.current) {
      if (activeMode === 'firstPerson' || previousMode.current === 'firstPerson') {
        cur.current = { ...l.home };
        target.current.set(...l.target);
        fov.current = l.fov;
      }
      previousMode.current = activeMode;
    }
    // Narrow (portrait) screens: widen the vertical FOV so all opponents stay in frame.
    const aspect = size.width / Math.max(1, size.height);
    const portraitBoost = aspect < 1.4 ? Math.min(28, (1.4 - aspect) * 40) : 0;
    const c = cur.current;
    const g = goal.current;
    c.yaw = damp(c.yaw, g.yaw, 6, dt);
    c.pitch = damp(c.pitch, g.pitch, 6, dt);
    c.distance = damp(c.distance, g.distance, 5, dt);
    target.current.x = damp(target.current.x, l.target[0], 4, dt);
    target.current.y = damp(target.current.y, l.target[1], 4, dt);
    target.current.z = damp(target.current.z, l.target[2], 4, dt);
    const targetFov = activeMode === 'firstPerson'
      ? Math.min(l.fov + portraitBoost, THREE.MathUtils.radToDeg(2 * Math.atan(1 / Math.max(aspect, 0.01)))) * c.distance
      : l.fov + portraitBoost;
    fov.current = damp(fov.current, targetFov, 4, dt);
    const t: V3 = [target.current.x, target.current.y, target.current.z];
    if (activeMode === 'firstPerson') {
      // Tilt toward the near row as the lens narrows so the tiles stay in view.
      const pitch = Math.min(l.pitch[1], c.pitch + (1 - c.distance) * 0.65);
      const p = orbitPosition(t, { yaw: c.yaw, pitch, distance: 1 });
      camera.position.set(...t);
      camera.lookAt(2 * t[0] - p[0], 2 * t[1] - p[1], 2 * t[2] - p[2]);
    } else {
      const p = orbitPosition(t, c);
      camera.position.set(...p);
      camera.lookAt(target.current);
    }
    if (Math.abs(camera.fov - fov.current) > 1e-3) {
      camera.fov = fov.current;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}
