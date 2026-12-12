/**
 * Procedural, hand-painted-style canvas textures for the parlour.
 * Lighting cues (corner darkening, grime, light falloff) are BAKED into the
 * albedo so the room reads well with only a few cheap real-time lights.
 * All art is original/generated; no third-party textures are used.
 */
import * as THREE from 'three';
import { createRng } from '../util/rng';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, repeat: [number, number] = [1, 1], color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 4;
  return t;
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, rng: () => number, colors: string[], size: [number, number]): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)]!;
    const s = size[0] + rng() * (size[1] - size[0]);
    ctx.globalAlpha = 0.25 + rng() * 0.6;
    ctx.fillRect(rng() * w, rng() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Classic HK small-format mosaic floor (cream / jade check) with grout and wear. */
export function floorTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  const rng = createRng(11);
  const n = 16;
  const s = 1024 / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const alt = (x + y) % 2 === 0;
      const base = alt ? [196, 186, 160] : [78, 104, 90];
      const v = 0.88 + rng() * 0.18;
      ctx.fillStyle = `rgb(${base[0]! * v},${base[1]! * v},${base[2]! * v})`;
      ctx.fillRect(x * s, y * s, s, s);
    }
  }
  ctx.strokeStyle = 'rgba(40,36,30,0.75)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, 1024);
    ctx.moveTo(0, i * s);
    ctx.lineTo(1024, i * s);
    ctx.stroke();
  }
  speckle(ctx, 1024, 1024, 4000, rng, ['#2b261f', '#d9cfb5', '#3d4a40'], [1, 3]);
  // Scuffs / grime patches
  for (let i = 0; i < 26; i++) {
    const g = ctx.createRadialGradient(rng() * 1024, rng() * 1024, 0, rng() * 1024, rng() * 1024, 80 + rng() * 160);
    g.addColorStop(0, 'rgba(30,24,16,0.22)');
    g.addColorStop(1, 'rgba(30,24,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
  }
  return toTexture(c, [7, 7]);
}

/** Upper wall: aged mint-green paint with baked ceiling/floor occlusion and water stains. */
export function wallTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 512);
  const rng = createRng(23);
  ctx.fillStyle = '#7f9a86';
  ctx.fillRect(0, 0, 1024, 512);
  speckle(ctx, 1024, 512, 9000, rng, ['#6d8774', '#8eaa94', '#75907c', '#9cb39f'], [2, 6]);
  for (let i = 0; i < 9; i++) {
    const x = rng() * 1024;
    const g = ctx.createLinearGradient(x, 0, x, 200 + rng() * 260);
    g.addColorStop(0, 'rgba(90,72,40,0.35)');
    g.addColorStop(1, 'rgba(90,72,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 20 - rng() * 30, 0, 40 + rng() * 60, 512);
  }
  // Baked occlusion: darker toward ceiling.
  const v = ctx.createLinearGradient(0, 0, 0, 512);
  v.addColorStop(0, 'rgba(10,8,6,0.55)');
  v.addColorStop(0.35, 'rgba(10,8,6,0.1)');
  v.addColorStop(1, 'rgba(10,8,6,0.05)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 1024, 512);
  return toTexture(c, [3, 1]);
}

/** Dark lacquered wood with grain. */
export function woodTexture(seed = 5, tone: [number, number, number] = [74, 42, 24]): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const rng = createRng(seed);
  ctx.fillStyle = `rgb(${tone[0]},${tone[1]},${tone[2]})`;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 220; i++) {
    const y = rng() * 512;
    const amp = 2 + rng() * 6;
    const k = 0.6 + rng() * 0.5;
    ctx.strokeStyle = `rgba(${tone[0] * k * 0.5},${tone[1] * k * 0.5},${tone[2] * k * 0.4},${0.15 + rng() * 0.35})`;
    ctx.lineWidth = 0.6 + rng() * 2;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * amp);
    ctx.stroke();
  }
  return toTexture(c);
}

/** Wainscot panels: dark wood boards with vertical seams and baked floor occlusion. */
export function wainscotTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 512);
  const wood = woodTexture(8, [62, 34, 20]).image as HTMLCanvasElement;
  for (let x = 0; x < 1024; x += 512) ctx.drawImage(wood, x, 0, 512, 512);
  ctx.strokeStyle = 'rgba(15,8,4,0.8)';
  ctx.lineWidth = 4;
  for (let x = 0; x <= 1024; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(20,10,5,0.7)';
  ctx.fillRect(0, 0, 1024, 26);
  const g = ctx.createLinearGradient(0, 300, 0, 512);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);
  return toTexture(c, [3, 1]);
}

export function feltTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  const rng = createRng(31);
  ctx.fillStyle = '#1f5a3f';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 14000, rng, ['#1a4e37', '#236446', '#2a6b4c', '#184631'], [1, 2]);
  // Slight wear toward the centre where tiles are shuffled.
  const g = ctx.createRadialGradient(256, 256, 20, 256, 256, 300);
  g.addColorStop(0, 'rgba(120,150,110,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  return toTexture(c, [1, 1]);
}

const CJK = '"Noto Serif TC", "PMingLiU", "MingLiU", "Songti TC", "SimSun", serif';

/** Daily tear-off Chinese calendar (generic, generated). */
export function tearCalendarTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 384);
  ctx.fillStyle = '#efe7d2';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#a8201a';
  ctx.fillRect(0, 0, 256, 70);
  ctx.fillStyle = '#f4d9a0';
  ctx.font = `bold 34px ${CJK}`;
  ctx.textAlign = 'center';
  ctx.fillText('一九九四年', 128, 48);
  ctx.fillStyle = '#a8201a';
  ctx.font = `bold 150px Georgia, serif`;
  ctx.fillText('18', 128, 230);
  ctx.fillStyle = '#2a2a2a';
  ctx.font = `bold 30px ${CJK}`;
  ctx.fillText('十一月 星期五', 128, 285);
  ctx.font = `24px ${CJK}`;
  ctx.fillStyle = '#555';
  ctx.fillText('農曆十月十六', 128, 325);
  ctx.fillStyle = '#a8201a';
  ctx.fillText('宜 會友 · 忌 遠行', 128, 360);
  return toTexture(c, [1, 1]);
}

/** Red-and-gold New Year poster calendar. */
export function posterCalendarTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#8f1712');
  g.addColorStop(1, '#5e0d0a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = '#d3a84f';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 232, 488);
  ctx.fillStyle = '#e8c36a';
  ctx.textAlign = 'center';
  ctx.font = `bold 60px ${CJK}`;
  ['恭', '喜', '發', '財'].forEach((ch, i) => ctx.fillText(ch, 128, 90 + i * 72));
  ctx.fillStyle = '#efe7d2';
  ctx.fillRect(30, 380, 196, 100);
  ctx.fillStyle = '#5e0d0a';
  ctx.font = `14px Georgia, serif`;
  for (let r = 0; r < 5; r++) for (let d = 0; d < 7; d++) ctx.fillText(String(r * 7 + d + 1 > 31 ? '' : r * 7 + d + 1), 46 + d * 27, 400 + r * 18);
  return toTexture(c, [1, 1]);
}

/** Calligraphy scroll. */
export function scrollTexture(text: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(192, 512);
  ctx.fillStyle = '#e9dfc4';
  ctx.fillRect(0, 0, 192, 512);
  ctx.fillStyle = 'rgba(120,90,40,0.15)';
  for (let i = 0; i < 40; i++) ctx.fillRect(Math.random() * 192, Math.random() * 512, 30, 2);
  ctx.fillStyle = '#1a1512';
  ctx.textAlign = 'center';
  ctx.font = `bold 96px ${CJK}`;
  [...text].forEach((ch, i) => ctx.fillText(ch, 96, 130 + i * 110));
  ctx.fillStyle = '#a8201a';
  ctx.fillRect(130, 440, 28, 28);
  return toTexture(c, [1, 1]);
}

/** Glowing neon sign lettering on transparent background. */
export function neonTexture(text: string, color: string, vertical = true): THREE.CanvasTexture {
  const chars = [...text];
  const w = vertical ? 256 : 256 * chars.length;
  const h = vertical ? 256 * chars.length : 256;
  const [c, ctx] = canvas(w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 190px ${CJK}`;
  chars.forEach((ch, i) => {
    const x = vertical ? 128 : 128 + i * 256;
    const y = vertical ? 128 + i * 256 : 128;
    ctx.shadowColor = color;
    for (const [blur, alpha] of [
      [40, 0.6],
      [18, 0.8],
      [4, 1],
    ] as const) {
      ctx.shadowBlur = blur;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillText(ch, x, y);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff4ee';
    ctx.font = `bold 182px ${CJK}`;
    ctx.globalAlpha = 0.55;
    ctx.fillText(ch, x, y);
    ctx.globalAlpha = 1;
    ctx.font = `bold 190px ${CJK}`;
  });
  const t = toTexture(c, [1, 1]);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Clock face. */
export function clockTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#efe7d2';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b1b1b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 26px Georgia, serif';
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(String(i), 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
  }
  ctx.fillStyle = '#a8201a';
  ctx.font = `bold 22px ${CJK}`;
  ctx.fillText('雙喜', 128, 170);
  return toTexture(c, [1, 1]);
}
