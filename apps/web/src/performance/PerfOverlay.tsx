import { usePerfStore } from './perfStore';
import { allRigs } from '../characters/rigRegistry';
import { gameEvents } from '../stores/events';
import type { AnimationName } from '../animation/clipNames';
import type { Seat } from '@jade/shared';

const PREVIEW: AnimationName[] = ['idle', 'thinking', 'draw', 'discard', 'pong', 'kong', 'win', 'lose'];

function preview(clip: AnimationName): void {
  for (const seat of [1, 2, 3] as Seat[]) gameEvents.emit({ type: 'animate', seat, clip });
}

const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

export function PerfOverlay() {
  const s = usePerfStore();
  const rigs = [...allRigs().values()];
  const charTris = rigs.reduce((n, r) => n + (r.stats?.triangles ?? 0), 0);
  return (
    <div className="perf" aria-label="Performance metrics (development)">
      <div className={s.fps < 30 ? 'bad' : s.fps < 55 ? 'warn' : ''}>
        <b>{s.fps.toFixed(0)}</b> fps · {s.frameMs.toFixed(1)} ms <span className="dim">(worst {s.worstFrameMs.toFixed(0)})</span>
      </div>
      <div>draw calls {s.drawCalls}</div>
      <div>triangles {fmt(s.triangles)}</div>
      <div>geometries {s.geometries} · textures {s.textures}</div>
      <div>programs {s.programs} · dpr {s.dpr.toFixed(2)}</div>
      <div className="dim">characters {fmt(charTris)} tris · {rigs.filter((r) => r.placeholder).length}/4 placeholder</div>
      <div className="anim-preview" aria-label="Preview opponent animations">
        {PREVIEW.map((c) => (
          <button key={c} onClick={() => preview(c)}>
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}
