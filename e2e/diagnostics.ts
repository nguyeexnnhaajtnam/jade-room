/**
 * E2E diagnostics for the four-browser match: what each client believed about the match, the
 * connection and its own last action, sampled over time. Read-only: nothing here clicks, retries
 * or waits, so it cannot change the outcome of the test it observes.
 */
import type { Page, TestInfo } from '@playwright/test';

/** Last `game:action` a page sent and the server's acknowledgement, parsed from Socket.IO frames. */
export interface ActionTrace {
  sent: { ackId: number; type: string; expectedVersion: number; at: number } | null;
  ack: { ackId: number; ok: boolean; code: string | null; version: number | null; at: number } | null;
  /** Every failed acknowledgement (any event), newest last, at most 20. */
  errors: { ackId: number; code: string | null; at: number }[];
}

const SENT = /^42(\d+)\["game:action",(.*)\]$/s;
const ACK = /^43(\d+)\[(.*)\]$/s;

/** Watches a page's Socket.IO frames. Frames are text like `42<ackId>[event,payload]` and `43<ackId>[result]`. */
export function traceActions(page: Page): ActionTrace {
  const t: ActionTrace = { sent: null, ack: null, errors: [] };
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      const m = typeof f.payload === 'string' ? SENT.exec(f.payload) : null;
      if (!m) return;
      try {
        const p = JSON.parse(m[2]!) as { actionType: string; expectedStateVersion: number };
        t.sent = { ackId: Number(m[1]), type: p.actionType, expectedVersion: p.expectedStateVersion, at: Date.now() };
      } catch {
        /* not a game action payload */
      }
    });
    ws.on('framereceived', (f) => {
      const m = typeof f.payload === 'string' ? ACK.exec(f.payload) : null;
      if (!m) return;
      try {
        const a = JSON.parse(m[2]!) as { ok: boolean; data?: { version?: number }; error?: { code?: string } };
        const ackId = Number(m[1]);
        if (!a.ok) {
          t.errors.push({ ackId, code: a.error?.code ?? null, at: Date.now() });
          if (t.errors.length > 20) t.errors.shift();
        }
        if (t.sent && ackId === t.sent.ackId) {
          t.ack = { ackId, ok: a.ok, code: a.ok ? null : (a.error?.code ?? null), version: a.data?.version ?? null, at: Date.now() };
        }
      } catch {
        /* not JSON */
      }
    });
  });
  return t;
}

/** The client's own view of the match, read from the `?debug` hooks. */
export interface ClientSnapshot {
  hooks: boolean;
  connection?: string;
  busy?: boolean;
  error?: string | null;
  notice?: string | null;
  roomStatus?: string | null;
  version?: number | null;
  hand?: number | null;
  viewer?: number | null;
  phase?: Record<string, unknown> | null;
  legal?: string[];
  deadline?: { kind: string; seat: number | null; remainingMs: number } | null;
  handTilesOnScreen?: number;
  animation?: { seat: number; id: string; clip: string; placeholder: boolean }[];
  fps?: number | null;
}

export async function snapshot(page: Page): Promise<ClientSnapshot> {
  return page
    .evaluate(() => {
      type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const j = (window as unknown as { __jade?: Any }).__jade;
      if (!j) return { hooks: false };
      const s = j.net.getState() as Any;
      const u = s.update as Any | null;
      const v = u?.view as Any | undefined;
      const ph = v?.phase as Any | undefined;
      const perf = j.perf?.getState?.() as Any | undefined;
      return {
        hooks: true,
        connection: s.status,
        busy: s.busy,
        error: s.error?.code ?? null,
        notice: s.notice ?? null,
        roomStatus: s.room?.status ?? null,
        version: v?.version ?? null,
        hand: v?.handNumber ?? null,
        viewer: v?.viewer ?? null,
        phase: ph ? { type: ph.type, seat: ph.seat, from: ph.from, youMayClaim: ph.youMayClaim, youResponded: ph.youResponded } : null,
        legal: (v?.legal ?? []).map((l: Any) => l.type),
        deadline: u?.deadline
          ? { kind: u.deadline.kind, seat: u.deadline.seat, remainingMs: Math.round(u.deadline.at - (Date.now() + (s.clockOffset ?? 0))) }
          : null,
        handTilesOnScreen: (j.handScreen ?? []).length,
        animation: j.animation?.() ?? [],
        fps: typeof perf?.fps === 'number' ? Math.round(perf.fps) : null,
      };
    })
    .catch((e: Error) => ({ hooks: false, error: `evaluate failed: ${e.message}` }));
}

/** Why one automation step did or did not act; counted per player. */
export type StepOutcome =
  | 'claimWin'
  | 'pass'
  | 'discard'
  | 'continue'
  | 'idle'
  | 'noDebugHooks'
  | 'discard:noHandTilesOnScreen'
  | 'discard:buttonNotEnabled'
  | 'discard:clickFailed'
  | 'click:failed';

export class MatchDiagnostics {
  private readonly started = Date.now();
  private readonly timeline: { t: number; player: string; snap: ClientSnapshot }[] = [];
  private readonly counts = new Map<string, Map<StepOutcome, number>>();
  private readonly hands: { hand: number; firstSeenAt: number }[] = [];
  private readonly notes: string[] = [];
  private lastSample = 0;

  constructor(private readonly players: { name: string; page: Page; trace: ActionTrace; errors: string[] }[]) {}

  count(player: string, o: StepOutcome) {
    const m = this.counts.get(player) ?? new Map<StepOutcome, number>();
    m.set(o, (m.get(o) ?? 0) + 1);
    this.counts.set(player, m);
  }

  note(s: string) {
    this.notes.push(`${this.elapsed()}s ${s}`);
  }

  private elapsed() {
    return ((Date.now() - this.started) / 1000).toFixed(1);
  }

  /** Samples every client at most every `everyMs`, and prints one compact line per client. */
  async sample(everyMs = 10_000) {
    if (Date.now() - this.lastSample < everyMs) return;
    this.lastSample = Date.now();
    for (const p of this.players) {
      const snap = await snapshot(p.page);
      this.timeline.push({ t: Date.now() - this.started, player: p.name, snap });
      if (snap.hand != null && !this.hands.some((h) => h.hand === snap.hand)) this.hands.push({ hand: snap.hand, firstSeenAt: Date.now() - this.started });
      const ph = snap.phase ? `${snap.phase.type}${snap.phase.seat !== undefined ? `@${snap.phase.seat}` : ''}` : '-';
      const dl = snap.deadline ? `${snap.deadline.kind}@${snap.deadline.seat}:${snap.deadline.remainingMs}ms` : '-';
      const last = p.trace.sent ? `${p.trace.sent.type}/v${p.trace.sent.expectedVersion}→${p.trace.ack ? (p.trace.ack.ok ? 'ok' : p.trace.ack.code) : 'pending'}` : '-';
      console.log(
        `[diag ${this.elapsed()}s] ${p.name} conn=${snap.connection} v=${snap.version} hand=${snap.hand} seat=${snap.viewer} phase=${ph} legal=[${(snap.legal ?? []).join(',')}] deadline=${dl} last=${last} tiles=${snap.handTilesOnScreen} fps=${snap.fps}`,
      );
    }
  }

  /** Full report: attached to the test and summarised on stdout. */
  async report(info: TestInfo, reason: string) {
    const final = [];
    for (const p of this.players) final.push({ player: p.name, snapshot: await snapshot(p.page), lastAction: p.trace, pageErrors: p.errors });
    const counts = Object.fromEntries([...this.counts].map(([k, m]) => [k, Object.fromEntries(m)]));
    const body = { reason, elapsedS: Number(this.elapsed()), hands: this.hands, stepOutcomes: counts, notes: this.notes, final, timeline: this.timeline };
    await info.attach('match-diagnostics.json', { body: JSON.stringify(body, null, 2), contentType: 'application/json' });
    console.log(`[diag] ${reason} after ${this.elapsed()}s; hands first seen: ${JSON.stringify(this.hands)}`);
    console.log(`[diag] step outcomes: ${JSON.stringify(counts)}`);
    for (const f of final) console.log(`[diag] final ${f.player}: ${JSON.stringify(f.snapshot)} last=${JSON.stringify(f.lastAction)} errors=${JSON.stringify(f.pageErrors)}`);
    return body;
  }
}
