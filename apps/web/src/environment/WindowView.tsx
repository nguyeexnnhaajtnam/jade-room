/**
 * Rainy night city seen through the parlour windows: a single shader quad
 * (buildings, lit windows, neon haze, animated rain) plus a few neon signboards.
 */
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { useDisposable } from '../performance/useDisposable';
import { neonTexture } from './textures';

const vert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
uniform float uTime;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float building(vec2 uv, float scale, float seed, float base, out float lit) {
  float col = floor(uv.x * scale);
  float h = base + hash(vec2(col, seed)) * 0.42;
  float inside = step(uv.y, h);
  vec2 cell = vec2(uv.x * scale * 6.0, uv.y * 60.0);
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.75);
  float on = step(0.62, hash(id + seed));
  lit = inside * win * on;
  return inside;
}

void main() {
  vec2 uv = vUv;
  // Sky: dark, with a sodium-orange city glow near the horizon.
  vec3 col = mix(vec3(0.09, 0.06, 0.07), vec3(0.015, 0.02, 0.04), smoothstep(0.1, 0.9, uv.y));
  col += vec3(0.25, 0.08, 0.06) * exp(-uv.y * 5.0) * 0.6;

  float lit;
  float far = building(uv, 9.0, 3.0, 0.35, lit);
  col = mix(col, vec3(0.03, 0.035, 0.05), far * 0.9);
  col += lit * vec3(0.55, 0.45, 0.3) * 0.35 * (0.7 + 0.3 * hash(floor(uv * 80.0)));

  float lit2;
  float near = building(uv + vec2(0.03, 0.0), 5.0, 9.0, 0.15, lit2);
  col = mix(col, vec3(0.012, 0.014, 0.02), near);
  col += lit2 * vec3(0.8, 0.65, 0.45) * 0.45;

  // Neon haze blobs (red and green) bleeding through the rain.
  float flick = 0.85 + 0.15 * sin(uTime * 13.0) * step(0.7, fract(uTime * 0.37));
  col += vec3(0.9, 0.08, 0.1) * 0.55 * exp(-pow(length((uv - vec2(0.22, 0.55)) * vec2(3.0, 1.6)), 2.0)) * flick;
  col += vec3(0.05, 0.75, 0.35) * 0.45 * exp(-pow(length((uv - vec2(0.78, 0.5)) * vec2(3.2, 1.8)), 2.0));
  col += vec3(0.9, 0.3, 0.6) * 0.18 * exp(-pow(length((uv - vec2(0.5, 0.25)) * vec2(2.5, 3.0)), 2.0));

  // Rain streaks, two layers.
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float scale = 140.0 + fi * 90.0;
    vec2 r = vec2(uv.x * scale + uv.y * 3.0, uv.y * (6.0 + fi * 3.0) + uTime * (2.2 + fi * 1.3));
    float lane = floor(r.x);
    float rnd = hash(vec2(lane, fi));
    float y = fract(r.y + rnd * 10.0);
    float streak = smoothstep(0.0, 0.06, y) * (1.0 - smoothstep(0.06, 0.18, y));
    streak *= step(0.55, rnd) * (1.0 - abs(fract(r.x) - 0.5) * 2.0);
    col += vec3(0.5, 0.55, 0.65) * streak * (0.16 - fi * 0.05);
  }

  // Wet-glass softening + slight vignette.
  col *= 0.85 + 0.15 * smoothstep(0.0, 0.3, uv.y);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

interface Props {
  animate: boolean;
}

function NeonSign({ text, color, position, scale, flicker = false }: { text: string; color: string; position: [number, number, number]; scale: [number, number]; flicker?: boolean }) {
  const res = useDisposable(() => {
    const map = neonTexture(text, color);
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) });
    return { map, material };
  }, [text, color]);
  const t = useRef(0);
  useFrame((_, dt) => {
    if (!flicker) return;
    t.current += dt;
    const on = Math.sin(t.current * 21) > -0.6 || Math.sin(t.current * 0.9) < 0.8;
    res.material.opacity = on ? 1 : 0.35;
  });
  return (
    <mesh position={position} material={res.material}>
      <planeGeometry args={scale} />
    </mesh>
  );
}

export function WindowView({ animate }: Props) {
  const material = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: { uTime: { value: 3.0 } },
        depthWrite: true,
        toneMapped: false,
      }),
    [],
  );
  useFrame((_, dt) => {
    if (animate) material.uniforms.uTime!.value += dt;
  });

  return (
    <group>
      <mesh position={[0, 1.8, -7]} material={material}>
        <planeGeometry args={[14, 6]} />
      </mesh>
      {/* Hong Kong-style vertical signboards on the building across the street */}
      <NeonSign text="麻雀" color="#ff2a3a" position={[-1.75, 2.1, -4.2]} scale={[0.42, 0.84]} flicker />
      <NeonSign text="押" color="#ff3b2e" position={[-0.75, 1.55, -5.2]} scale={[0.6, 0.6]} />
      <NeonSign text="酒家" color="#2dff9a" position={[1.25, 2.05, -4.4]} scale={[0.42, 0.84]} />
      <NeonSign text="藥房" color="#47ffb0" position={[2.05, 1.45, -5.4]} scale={[0.36, 0.72]} />
    </group>
  );
}
