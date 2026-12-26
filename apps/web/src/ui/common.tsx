/** Shared HUD pieces: top bar, deadline timer, rules reference, connection overlays, toasts. */
import { useEffect, useState } from 'react';
import { HKOS_V1, PATTERNS, type PatternCategory } from '@jade/rules-hkos';
import { remainingMs, useNetStore } from '../net/netStore';
import { gameEvents } from '../stores/events';
import { useSettingsStore, type QualityLevel } from '../stores/settingsStore';
import { useUiStore } from './uiStore';

export function click(): void {
  gameEvents.emit({ type: 'uiClick' });
}

export function TopBar({ subtitle }: { subtitle?: string }) {
  const s = useSettingsStore();
  const room = useNetStore((n) => n.room);
  const openRules = useUiStore((u) => u.setRulesOpen);
  const openCredits = useUiStore((u) => u.setCreditsOpen);
  const qualities: QualityLevel[] = ['low', 'medium', 'high'];
  return (
    <header className="topbar">
      <div className="brand">
        <span className="zh">翡翠廳</span>
        <span className="en">Jade Room</span>
        <span className="round">{subtitle ?? 'Hong Kong Old Style'}</span>
        {room && (
          <span className="room-code" title="Room code">
            Room <b data-testid="room-code">{room.code}</b>
          </span>
        )}
      </div>
      <nav className="controls" aria-label="Settings">
        <div className="group">
          <button
            onClick={() => {
              click();
              openRules(true);
            }}
            title="Rules and scoring reference"
          >
            Rules
          </button>
          <button
            onClick={() => {
              click();
              openCredits(true);
            }}
            title="Credits and licences"
            aria-haspopup="dialog"
            data-testid="open-credits"
          >
            Credits
          </button>
        </div>
        <div className="group" role="group" aria-label="Camera">
          <span className="label">Camera</span>
          <button
            className={s.cameraMode === 'firstPerson' ? 'on' : ''}
            aria-pressed={s.cameraMode === 'firstPerson'}
            onClick={() => {
              click();
              s.setCameraMode(s.cameraMode === 'firstPerson' ? 'shoulder' : 'firstPerson');
            }}
            title="Toggle first-person camera (V)"
          >
            First person
          </button>
          <button
            className={s.cameraMode === 'tactical' ? 'on' : ''}
            onClick={() => {
              click();
              s.setCameraMode(s.cameraMode === 'tactical' ? 'shoulder' : 'tactical');
            }}
            title="Toggle elevated tactical camera (T)"
          >
            Tactical
          </button>
          <button
            onClick={() => {
              click();
              s.resetCamera();
            }}
            title="Reset camera (R)"
          >
            Reset
          </button>
        </div>
        <div className="group" role="group" aria-label="Sound">
          <span className="label">Sound</span>
          <button className={s.muted ? '' : 'on'} onClick={() => s.toggleMute()} aria-pressed={!s.muted} title="Mute / unmute">
            {s.muted ? 'Off' : 'On'}
          </button>
          <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => s.setVolume(Number(e.target.value))} aria-label="Volume" />
        </div>
        <div className="group" role="group" aria-label="Graphics quality">
          <span className="label">Graphics</span>
          {qualities.map((q) => (
            <button
              key={q}
              className={s.quality === q ? 'on' : ''}
              onClick={() => {
                click();
                s.setQuality(q);
              }}
            >
              {q[0]!.toUpperCase() + q.slice(1)}
            </button>
          ))}
        </div>
        <div className="group">
          <button className={s.showPerf ? 'on' : ''} onClick={() => s.togglePerf()} title="Performance overlay (F2)">
            Stats
          </button>
        </div>
      </nav>
    </header>
  );
}

/** Re-renders every `ms` (for countdowns). */
export function useTicker(ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** Countdown to the current server deadline. The server enforces it; this only displays it. */
export function DeadlineTimer({ highlight }: { highlight: boolean }) {
  const deadline = useNetStore((s) => s.update?.deadline ?? null);
  const offset = useNetStore((s) => s.clockOffset);
  const settings = useNetStore((s) => s.room?.settings);
  const now = useTicker();
  if (!deadline || !settings) return null;
  const left = remainingMs(deadline.at, offset, now);
  const total = deadline.kind === 'claim' ? settings.claimTimeoutMs : deadline.kind === 'turn' ? settings.turnTimeoutMs : settings.nextHandDelayMs;
  const frac = Math.max(0, Math.min(1, left / total));
  return (
    <div className={`timer ${highlight ? 'mine' : ''} ${left < 5000 ? 'urgent' : ''}`} data-testid="deadline" aria-label={`${Math.ceil(left / 1000)} seconds left`}>
      <div className="bar" style={{ transform: `scaleX(${frac})` }} />
      <span>{Math.ceil(left / 1000)}s</span>
    </div>
  );
}

const CATEGORY_LABEL: Record<PatternCategory, string> = {
  hand: 'Hand patterns',
  honor: 'Honor sets',
  bonus: 'Flowers & seasons',
  win: 'Winning conditions',
  limit: 'Limit hands',
};

export function RulesReference() {
  const open = useUiStore((u) => u.rulesOpen);
  const setOpen = useUiStore((u) => u.setRulesOpen);
  if (!open) return null;
  const byCat = new Map<PatternCategory, (typeof PATTERNS)[keyof typeof PATTERNS][]>();
  for (const p of Object.values(PATTERNS)) byCat.set(p.category, [...(byCat.get(p.category) ?? []), p]);
  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal rules" role="dialog" aria-label="Rules reference" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>
            Hong Kong Old Style <span className="dim">· {HKOS_V1.id} v{HKOS_V1.version}</span>
          </h2>
          <button onClick={() => setOpen(false)} aria-label="Close">
            ×
          </button>
        </header>
        <div className="rules-body">
          <section>
            <h3>How a hand works</h3>
            <ul>
              <li>144 tiles with flowers and seasons. Each player holds 13 tiles; the dealer starts with 14 and discards first.</li>
              <li>Play passes counter-clockwise (to your right). On your turn draw, then discard — or declare a kong or a win.</li>
              <li>Flowers and seasons are set aside face up and replaced from the back of the wall.</li>
              <li>
                Claim a discard to <b>chow</b> (only from the player on your left), <b>pong</b> or <b>kong</b> it, or to <b>win</b>. Priority: win &gt; pong/kong &gt;
                chow. If several players win on one discard, the first after the discarder takes it.
              </li>
              <li>An added kong can be robbed by a player who wins on that tile.</li>
              <li>
                The hand ends in a draw when only the {HKOS_V1.deadWallSize}-tile dead wall remains. The dealer keeps the deal after a win or a draw; otherwise it passes
                to the right. A {HKOS_V1.rounds}-wind match ends when the deal has gone round for every prevailing wind.
              </li>
            </ul>
            <h3>Scoring</h3>
            <ul>
              <li>
                A winning hand needs at least <b>{HKOS_V1.minFaan} faan</b> (bonus-tile faan do not count toward the minimum). Faan are capped at <b>{HKOS_V1.maxFaan}</b>;
                limit hands score the cap.
              </li>
              <li>Win on a discard: the discarder pays the full base points. Self-drawn win: each opponent pays half.</li>
              <li>Points are game points only. There is no real-money play in Jade Room.</li>
            </ul>
          </section>
          {[...byCat.entries()].map(([cat, list]) => (
            <section key={cat}>
              <h3>{CATEGORY_LABEL[cat]}</h3>
              <table>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id}>
                      <td className="zh">{p.chinese}</td>
                      <td>{p.name}</td>
                      <td className="faan">{p.category === 'limit' ? 'Limit' : `${p.faan} faan`}</td>
                      <td className="dim">{p.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="dim">Full specification with sources: docs/ruleset.md.</p>
        </div>
      </div>
    </div>
  );
}

export function ConnectionOverlay() {
  const status = useNetStore((s) => s.status);
  const room = useNetStore((s) => s.room);
  if (status === 'replaced') {
    return (
      <div className="overlay-msg" role="alertdialog">
        <div className="zh">已轉移</div>
        <div>This seat is now open in another tab or device.</div>
        <button onClick={() => location.reload()}>Use this tab instead</button>
      </div>
    );
  }
  if ((status === 'offline' || status === 'connecting') && room) {
    return (
      <div className="overlay-msg" role="alert" data-testid="reconnecting">
        <div className="zh">重新連線</div>
        <div>Connection lost — reconnecting. Your seat is held for you.</div>
      </div>
    );
  }
  return null;
}

export function Toasts() {
  const error = useNetStore((s) => s.error);
  const notice = useNetStore((s) => s.notice);
  const clear = useNetStore((s) => s.clearError);
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(clear, 4000);
    return () => window.clearTimeout(t);
  }, [error, clear]);
  return (
    <div className="toasts" aria-live="polite">
      {notice && <div className="toast notice">{notice}</div>}
      {error && (
        <div className="toast error" data-testid="error-toast">
          {error.message}
        </div>
      )}
    </div>
  );
}
