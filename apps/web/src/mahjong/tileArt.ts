/**
 * Procedural tile-face artwork drawn with Canvas 2D.
 * PLACEHOLDER ART: hand-coded vector symbols, not a licensed tile illustration set.
 * Symbols follow standard Hong Kong tile conventions so they are readable.
 */
import { bonusNumber, isFlower, isSeason, type Kind as TileKind } from '@jade/rules-hkos';
import { faceInfo, numeralGlyph } from './tileFaces';
import { TILE_SKINS, type TileSkin } from './tileSkins';

export const ATLAS_COLS = 12;
export const ATLAS_ROWS = 4;
export const CELL_W = 192;
export const CELL_H = 256;
/** Cells 0–41 are tile kinds (rules-hkos encoding); then the blank ivory face and the jade back. */
export const IVORY_CELL = 42;
export const JADE_CELL = 43;

export const IVORY = '#efe6cf';
export const JADE = '#1f6b4e';

const INK_BLUE = '#1d3f73';
const INK_GREEN = '#1c7a43';
const INK_RED = '#b3241d';
const INK_BLACK = '#1b1b1f';

const SERIF_CJK = '"Noto Serif TC", "Noto Serif CJK TC", "PMingLiU", "MingLiU", "Songti TC", "STSong", "SimSun", serif';

type Ctx = CanvasRenderingContext2D;

export function cellOrigin(cell: number): { x: number; y: number } {
  return { x: (cell % ATLAS_COLS) * CELL_W, y: Math.floor(cell / ATLAS_COLS) * CELL_H };
}

export function drawFaceBackground(ctx: Ctx, x: number, y: number, w: number, h: number, face: string = IVORY): void {
  ctx.fillStyle = face;
  ctx.fillRect(x, y, w, h);
  // Subtle painted aging: warm vignette toward edges.
  const g = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.2, x + w / 2, y + h / 2, w * 0.85);
  g.addColorStop(0, 'rgba(255,252,240,0.35)');
  g.addColorStop(1, 'rgba(150,120,70,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** Draws a complete tile face (background + symbol) into the given rect. */
export function drawTileFace(ctx: Ctx, kind: TileKind, x: number, y: number, w: number, h: number, skin: TileSkin = TILE_SKINS.jade): void {
  ctx.save();
  drawFaceBackground(ctx, x, y, w, h, skin.face);
  ctx.translate(x, y);
  // Normalise to a 192×256 design space.
  ctx.scale(w / CELL_W, h / CELL_H);
  if (isFlower(kind) || isSeason(kind)) {
    drawBonus(ctx, kind);
    ctx.restore();
    return;
  }
  const { suit, rank, glyph } = faceInfo(kind);
  switch (suit) {
    case 'dots':
      drawDots(ctx, rank);
      break;
    case 'bamboo':
      drawBamboo(ctx, rank);
      break;
    case 'characters':
      drawCharacters(ctx, rank);
      break;
    case 'winds':
      drawGlyph(ctx, glyph, INK_BLACK, 150, 128, 136);
      break;
    case 'dragons':
      if (rank === 1) drawGlyph(ctx, glyph, INK_RED, 158, 128, 138);
      else if (rank === 2) drawGlyph(ctx, glyph, INK_GREEN, 150, 128, 138);
      else drawWhiteDragon(ctx);
      break;
  }
  ctx.restore();
}

function drawGlyph(ctx: Ctx, glyph: string, color: string, size: number, cy: number, maxW: number): void {
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${size}px ${SERIF_CJK}`;
  const m = ctx.measureText(glyph);
  const scale = m.width > maxW ? maxW / m.width : 1;
  ctx.save();
  ctx.translate(96, cy);
  ctx.scale(scale, 1);
  // Slight ink spread for a carved/painted feel.
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 2;
  ctx.fillText(glyph, 0, 4);
  ctx.restore();
}

const FLOWER_GLYPHS = ['梅', '蘭', '菊', '竹'];
const SEASON_GLYPHS = ['春', '夏', '秋', '冬'];

/** Flowers (red) and seasons (green): the plant/season character plus the seat number 1–4. */
function drawBonus(ctx: Ctx, kind: TileKind): void {
  const n = bonusNumber(kind);
  const flower = isFlower(kind);
  const color = flower ? INK_RED : INK_GREEN;
  drawGlyph(ctx, (flower ? FLOWER_GLYPHS : SEASON_GLYPHS)[n - 1]!, color, 118, 150, 150);
  ctx.fillStyle = INK_BLUE;
  ctx.font = 'bold 46px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(String(n), 18, 12);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 168, 232);
}

function drawCharacters(ctx: Ctx, rank: number): void {
  drawGlyph(ctx, numeralGlyph(rank), INK_BLUE, 92, 70, 150);
  drawGlyph(ctx, '萬', INK_RED, 110, 178, 150);
}

function drawWhiteDragon(ctx: Ctx): void {
  ctx.strokeStyle = INK_BLUE;
  ctx.lineWidth = 9;
  ctx.strokeRect(34, 36, 124, 184);
  ctx.lineWidth = 4;
  ctx.strokeRect(50, 52, 92, 152);
}

// ---------- Dots ----------

function dot(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
  ctx.fillStyle = IVORY;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawDots(ctx: Ctx, rank: number): void {
  const B = INK_BLUE;
  const G = INK_GREEN;
  const R = INK_RED;
  type D = [number, number, number, string];
  const layouts: Record<number, D[]> = {
    1: [[96, 128, 68, G]],
    2: [
      [96, 72, 38, G],
      [96, 184, 38, B],
    ],
    3: [
      [50, 58, 30, B],
      [96, 128, 30, R],
      [142, 198, 30, G],
    ],
    4: [
      [56, 74, 32, B],
      [136, 74, 32, G],
      [56, 182, 32, G],
      [136, 182, 32, B],
    ],
    5: [
      [52, 64, 28, B],
      [140, 64, 28, G],
      [96, 128, 28, R],
      [52, 192, 28, G],
      [140, 192, 28, B],
    ],
    6: [
      [60, 56, 26, G],
      [132, 56, 26, G],
      [60, 140, 26, R],
      [132, 140, 26, R],
      [60, 204, 26, R],
      [132, 204, 26, R],
    ],
    7: [
      [44, 42, 21, G],
      [96, 70, 21, G],
      [148, 98, 21, G],
      [60, 158, 23, R],
      [132, 158, 23, R],
      [60, 214, 23, R],
      [132, 214, 23, R],
    ],
    8: [0, 1, 2, 3].flatMap((r): D[] => [
      [62, 42 + r * 57, 23, B],
      [130, 42 + r * 57, 23, B],
    ]),
    9: [0, 1, 2].flatMap((r): D[] =>
      [0, 1, 2].map((c): D => [42 + c * 54, 52 + r * 76, 23, r === 0 ? B : r === 1 ? R : G]),
    ),
  };
  for (const [x, y, r, color] of layouts[rank] ?? []) dot(ctx, x, y, r, color);
  if (rank === 1) {
    // Ornamental petals around the single dot.
    ctx.strokeStyle = R;
    ctx.lineWidth = 5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(96 + Math.cos(a) * 78, 128 + Math.sin(a) * 78, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ---------- Bamboo ----------

function stick(ctx: Ctx, cx: number, cy: number, len: number, color: string, angle = 0): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const w = 15;
  ctx.fillStyle = color;
  roundRect(ctx, -w / 2, -len / 2, w, len, 6);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-w / 2 + 3, -len / 2 + 5, 3, len - 10);
  ctx.strokeStyle = IVORY;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(w / 2, 0);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2 - 2, -2, w + 4, 4);
  ctx.restore();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawBird(ctx: Ctx): void {
  // One Bamboo is traditionally a bird; stylised sparrow/peacock silhouette.
  ctx.save();
  ctx.translate(96, 132);
  // Tail feathers
  const tailColors = [INK_GREEN, INK_BLUE, INK_RED, INK_GREEN, INK_BLUE];
  tailColors.forEach((c, i) => {
    ctx.save();
    ctx.rotate(-0.55 + i * 0.27);
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(0, 62, 11, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
  // Body
  ctx.fillStyle = INK_GREEN;
  ctx.beginPath();
  ctx.ellipse(0, -10, 34, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK_RED;
  ctx.beginPath();
  ctx.ellipse(-6, -2, 16, 28, -0.2, 0, Math.PI * 2);
  ctx.fill();
  // Head
  ctx.fillStyle = INK_BLUE;
  ctx.beginPath();
  ctx.arc(10, -66, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = IVORY;
  ctx.beginPath();
  ctx.arc(15, -70, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK_RED;
  ctx.beginPath();
  ctx.moveTo(28, -66);
  ctx.lineTo(48, -60);
  ctx.lineTo(28, -56);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBamboo(ctx: Ctx, rank: number): void {
  const G = INK_GREEN;
  const R = INK_RED;
  const B = INK_BLUE;
  if (rank === 1) {
    drawBird(ctx);
    return;
  }
  type S = [number, number, number, string, number?];
  const L = 70;
  const layouts: Record<number, S[]> = {
    2: [
      [96, 76, L, B],
      [96, 180, L, G],
    ],
    3: [
      [96, 76, L, B],
      [62, 180, L, G],
      [130, 180, L, G],
    ],
    4: [
      [62, 76, L, B],
      [130, 76, L, G],
      [62, 180, L, G],
      [130, 180, L, B],
    ],
    5: [
      [52, 76, L, G],
      [140, 76, L, B],
      [96, 128, L, R],
      [52, 180, L, B],
      [140, 180, L, G],
    ],
    6: [0, 1, 2].flatMap((c): S[] => [
      [46 + c * 50, 76, L, G],
      [46 + c * 50, 180, L, B],
    ]),
    7: [
      [96, 48, 58, R],
      ...[0, 1, 2].flatMap((c): S[] => [
        [46 + c * 50, 128, 58, G],
        [46 + c * 50, 208, 58, G],
      ]),
    ],
    8: [
      [40, 76, L, G],
      [152, 76, L, G],
      [76, 76, L, G, 0.45],
      [116, 76, L, G, -0.45],
      [40, 180, L, B],
      [152, 180, L, B],
      [76, 180, L, B, -0.45],
      [116, 180, L, B, 0.45],
    ],
    9: [0, 1, 2].flatMap((r): S[] =>
      [0, 1, 2].map((c): S => [46 + c * 50, 46 + r * 82, 64, c === 1 ? R : r === 1 ? B : G]),
    ),
  };
  for (const [x, y, len, color, angle] of layouts[rank] ?? []) stick(ctx, x, y, len, color, angle ?? 0);
}

/** Builds the full atlas canvas (42 faces + ivory + jade swatches). Browser only. */
export function createAtlasCanvas(skin: TileSkin = TILE_SKINS.jade): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * CELL_W;
  canvas.height = ATLAS_ROWS * CELL_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  for (let kind = 0; kind < 42; kind++) {
    const { x, y } = cellOrigin(kind);
    drawTileFace(ctx, kind, x, y, CELL_W, CELL_H, skin);
  }
  const iv = cellOrigin(IVORY_CELL);
  ctx.fillStyle = skin.face;
  ctx.fillRect(iv.x, iv.y, CELL_W, CELL_H);
  const jd = cellOrigin(JADE_CELL);
  ctx.fillStyle = skin.back;
  ctx.fillRect(jd.x, jd.y, CELL_W, CELL_H);
  return canvas;
}
