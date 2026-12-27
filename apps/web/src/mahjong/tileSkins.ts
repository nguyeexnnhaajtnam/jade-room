export const TILE_SKINS = {
  jade: { label: 'Jade', face: '#efe6cf', back: '#1f6b4e', roughness: 0.38 },
  porcelain: { label: 'Porcelain', face: '#f2f4ef', back: '#254c79', roughness: 0.24 },
  lacquer: { label: 'Red lacquer', face: '#f5e4cb', back: '#89372c', roughness: 0.32 },
  bone: { label: 'Antique bone', face: '#dbc7a1', back: '#614632', roughness: 0.62 },
} as const;

export type TileSkinId = keyof typeof TILE_SKINS;
export type TileSkin = (typeof TILE_SKINS)[TileSkinId];

export function isTileSkinId(value: string | null): value is TileSkinId {
  return value !== null && Object.hasOwn(TILE_SKINS, value);
}
