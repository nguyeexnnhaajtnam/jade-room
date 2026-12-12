import { HKOS_V1, parseKinds, scoreHand, type Meld, type RulesetConfig, type WinContext, type Kind } from '../src';

export interface HandSpec {
  /** Concealed tiles including the winning tile. */
  concealed: string;
  /** Declared melds, e.g. ['pong Rd', 'chow 123m', 'kong 5p', 'ckong E']. */
  melds?: string[];
  win: string;
  method?: WinContext['method'];
  seat?: number;
  prevailing?: number;
  bonus?: string;
  lastTile?: boolean;
  kongChain?: number;
  heavenly?: boolean;
  earthly?: boolean;
}

export function meld(spec: string): Meld {
  const [type, tiles] = spec.split(' ') as [string, string];
  const k = parseKinds(tiles)[0]!;
  if (type === 'ckong') return { type: 'kong', kind: k, concealed: true };
  return { type: type as Meld['type'], kind: k, concealed: false };
}

export function ctx(h: HandSpec): WinContext {
  return {
    concealed: parseKinds(h.concealed),
    melds: (h.melds ?? []).map(meld),
    winningKind: parseKinds(h.win)[0] as Kind,
    method: h.method ?? 'discard',
    seatWind: h.seat ?? 1,
    prevailingWind: h.prevailing ?? 0,
    bonus: h.bonus ? parseKinds(h.bonus) : [],
    lastTile: h.lastTile ?? false,
    kongChain: h.kongChain ?? 0,
    heavenly: h.heavenly ?? false,
    earthly: h.earthly ?? false,
  };
}

export function score(h: HandSpec, config: RulesetConfig = HKOS_V1) {
  return scoreHand(ctx(h), config);
}

export const ids = (h: HandSpec, config?: RulesetConfig) => score(h, config)?.patterns.map((p) => p.id) ?? null;
