import { beforeEach, describe, expect, it } from 'vitest';
import { applyClick, applySync, useInteractionStore } from '../stores/interactionStore';
import { DISCARD_LAND_MS, OWN_DISCARD_MS, dropHeight, ownDiscardProgress } from '../stores/visualStore';
import { gameEvents } from '../stores/events';

describe('interaction transitions', () => {
  beforeEach(() => useInteractionStore.setState({ hoveredTileId: null, selectedTileId: null }));

  it('first click selects, second click on same tile requests a discard', () => {
    const s0 = { hoveredTileId: null, selectedTileId: null };
    const a = applyClick(s0, 5);
    expect(a.result).toBe('selected');
    expect(a.state.selectedTileId).toBe(5);
    const b = applyClick(a.state, 5);
    expect(b.result).toBe('discard');
    const c = applyClick(a.state, 6);
    expect(c.result).toBe('selected');
    expect(c.state.selectedTileId).toBe(6);
  });

  it('drops selection/hover for tiles that left the hand', () => {
    const s = applySync({ hoveredTileId: 1, selectedTileId: 2 }, [1, 3]);
    expect(s).toEqual({ hoveredTileId: 1, selectedTileId: null });
  });

  it('store mirrors pure transitions', () => {
    const st = useInteractionStore.getState();
    expect(st.click(9)).toBe('selected');
    expect(useInteractionStore.getState().selectedTileId).toBe(9);
    expect(useInteractionStore.getState().click(9)).toBe('discard');
    useInteractionStore.getState().clearSelection();
    expect(useInteractionStore.getState().selectedTileId).toBeNull();
  });
});

describe('tile placement', () => {
  it('shows a tile only when it is set down, then only lowers it', () => {
    expect(dropHeight(-400, DISCARD_LAND_MS)).toBeNull();
    expect(dropHeight(DISCARD_LAND_MS - 1, DISCARD_LAND_MS)).toBeNull();
    const heights = [0, 60, 120, 180].map((t) => dropHeight(DISCARD_LAND_MS + t, DISCARD_LAND_MS)!);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(heights.at(-1)).toBe(0);
  });

  it('slides the own discard straight to its slot', () => {
    expect(ownDiscardProgress(0)).toBe(0);
    expect(ownDiscardProgress(OWN_DISCARD_MS)).toBe(1);
  });
});

describe('event bus', () => {
  it('delivers events and unsubscribes', () => {
    const got: string[] = [];
    const off = gameEvents.on((e) => got.push(e.type));
    gameEvents.emit({ type: 'uiClick' });
    off();
    gameEvents.emit({ type: 'uiClick' });
    expect(got).toEqual(['uiClick']);
  });
});

import { encodeWav, synthesize, SAMPLE_RATE } from '../audio/synth';

describe('procedural audio', () => {
  it('synthesises finite samples and a valid WAV header', () => {
    for (const id of ['clack', 'draw', 'select', 'ui', 'rain', 'room'] as const) {
      const s = synthesize(id);
      expect(s.length).toBeGreaterThan(0);
      expect(s.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    }
    const wav = encodeWav(synthesize('ui'));
    const text = String.fromCharCode(...wav.subarray(0, 4)) + String.fromCharCode(...wav.subarray(8, 12));
    expect(text).toBe('RIFFWAVE');
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(SAMPLE_RATE);
  });
});
