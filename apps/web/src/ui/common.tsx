/** Shared HUD pieces: top bar, deadline timer, rules reference, connection overlays, toasts. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HKOS_V1, PATTERNS, type PatternCategory, type PatternId } from '@jade/rules-hkos';
import { TILE_SKINS, isTileSkinId } from '../mahjong/tileSkins';
import { remainingMs, useNetStore } from '../net/netStore';
import { gameEvents } from '../stores/events';
import { useSettingsStore, type QualityLevel } from '../stores/settingsStore';
import { useUiStore } from './uiStore';
import { TileGlyph } from './TileGlyph';
import { InternationalRules, RuleTileExample, type InternationalRulesId } from './InternationalRules';
import { PATTERN_VI } from './ruleTermsVi';

export function click(): void {
  gameEvents.emit({ type: 'uiClick' });
}

const ICONS = {
  rules: 'M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2V5ZM4 20a2 2 0 0 0 2 2h13v-4M8 7h7M8 11h5',
  credits: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 7.6v.4',
  firstPerson: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  tactical: 'M4 4h16v16H4ZM4 12h16M12 4v16',
  shoulder: 'M8 18v-3a3 3 0 0 1 3-3h8M9 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM15 15h6M18 12v6',
  reset: 'M4 4v5h5M4.6 9A8 8 0 1 1 4 13',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM16 9.5l5 5M21 9.5l-5 5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

const QUALITIES: QualityLevel[] = ['low', 'medium', 'high'];

function ControlPopover({ label, icon, testId, children }: {
  label: string;
  icon: keyof typeof ICONS;
  testId?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    // Capture phase: the 3D canvas may stop these events from bubbling.
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  return (
    <div className="settings" ref={root}>
      <button
        ref={trigger}
        className={open ? 'on' : ''}
        onClick={() => {
          click();
          setOpen(!open);
        }}
        title={label}
        aria-label={label}
        aria-expanded={open}
        data-testid={testId}
      >
        <Icon name={icon} />
        <span className="control-jade-mark" aria-hidden>{icon !== 'settings' ? '視' : '設'}</span>
        <span className="text">{label}</span>
      </button>
      {open && (
        <div className="settings-pop" role="group" aria-label={label}>
          {children(() => {
            setOpen(false);
            trigger.current?.focus();
          })}
        </div>
      )}
    </div>
  );
}

function SettingsMenu() {
  const s = useSettingsStore();
  const openRules = useUiStore((u) => u.setRulesOpen);
  const openCredits = useUiStore((u) => u.setCreditsOpen);
  return (
    <ControlPopover label="Cài đặt" icon="settings" testId="open-settings">
      {(close) => (
        <>
          <label className="set-row">
            <span>Âm lượng</span>
            <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => s.setVolume(Number(e.target.value))} aria-label="Âm lượng" />
          </label>
          <div className="set-row" role="group" aria-label="Chất lượng đồ họa">
            <span>Đồ họa</span>
            <div className="segments">
              {QUALITIES.map((q) => (
                <button
                  key={q}
                  className={s.quality === q ? 'on' : ''}
                  aria-pressed={s.quality === q}
                  onClick={() => {
                    click();
                    s.setQuality(q);
                  }}
                >
                  {{ low: 'Thấp', medium: 'Vừa', high: 'Cao' }[q]}
                </button>
              ))}
            </div>
          </div>
          <div className="set-row">
            <span>Thông số hiệu năng</span>
            <div className="segments">
              <button className={s.showPerf ? 'on' : ''} onClick={() => s.togglePerf()} aria-pressed={s.showPerf} aria-label="Thông số hiệu năng" title="Bảng hiệu năng (F2)">
                {s.showPerf ? 'Bật' : 'Tắt'}
              </button>
            </div>
          </div>
          <div className="set-row tile-skin-row">
            <label htmlFor="tile-skin">Mẫu quân bài</label>
            <select id="tile-skin" value={s.tileSkin} onChange={(event) => {
              const skin = event.target.value;
              if (isTileSkinId(skin)) s.setTileSkin(skin);
            }}>
              {Object.entries(TILE_SKINS).map(([id, skin]) => <option key={id} value={id}>{skin.label}</option>)}
            </select>
            <TileGlyph kind={4} width={17} />
          </div>
          <div className="control-options">
            <button aria-haspopup="dialog" onClick={() => { click(); close(); openRules(true); }}>
              <Icon name="rules" /> Luật chơi
            </button>
            <button aria-haspopup="dialog" data-testid="open-credits" onClick={() => { click(); close(); openCredits(true); }}>
              <Icon name="credits" /> Nguồn tài nguyên
            </button>
          </div>
        </>
      )}
    </ControlPopover>
  );
}

function CameraMenu() {
  const s = useSettingsStore();
  const views = [
    ['shoulder', 'Sau vai', 'Sau vai', 'shoulder'],
    ['firstPerson', 'Góc nhìn thứ nhất', 'Thứ nhất', 'firstPerson'],
    ['tactical', 'Toàn bàn', 'Toàn bàn', 'tactical'],
  ] as const;
  return (
    <ControlPopover label="Góc nhìn" icon={s.cameraMode === 'tactical' ? 'tactical' : 'firstPerson'}>
      {(close) => (
        <div className="control-options camera-options">
          {views.map(([mode, label, short, icon]) => (
            <button key={mode} aria-label={label} aria-pressed={mode === s.cameraMode} className={mode === s.cameraMode ? 'on' : ''} onClick={() => {
              click();
              s.setCameraMode(mode);
              close();
            }}>
              <Icon name={icon} />
              {short}
            </button>
          ))}
          <button onClick={() => { click(); s.resetCamera(); close(); }} title="Đặt lại góc nhìn (R)">
            <Icon name="reset" /> Đặt lại
          </button>
        </div>
      )}
    </ControlPopover>
  );
}

export function TopBar({ subtitle }: { subtitle?: string }) {
  const s = useSettingsStore();
  const room = useNetStore((n) => n.room);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="zh">翡翠廳</span>
        <div className="brand-text">
          <span className="en">Jade Room</span>
          <span className="round">{subtitle ?? 'Hong Kong Old Style'}</span>
        </div>
        {room && (
          <span className="room-code" title="Mã phòng">
            <span>Phòng</span> <b data-testid="room-code">{room.code}</b>
          </span>
        )}
      </div>
      <nav className="controls" aria-label="Điều khiển">
        <CameraMenu />
        <button className={s.muted ? 'sound-muted' : ''} onClick={() => s.toggleMute()} aria-pressed={!s.muted} aria-label="Âm thanh" title={s.muted ? 'Bật tiếng' : 'Tắt tiếng'}>
          <Icon name={s.muted ? 'muted' : 'sound'} />
          <span className="control-jade-mark" aria-hidden>{s.muted ? '靜' : '音'}</span>
          <span className="text">Âm thanh</span>
        </button>
        <SettingsMenu />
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
  hand: 'Mẫu bài ù',
  honor: 'Bộ bài chữ',
  bonus: 'Hoa và Mùa',
  win: 'Cách ù và tình huống đặc biệt',
  limit: 'Bài giới hạn',
};

export function RulesReference() {
  const open = useUiStore((u) => u.rulesOpen);
  const setOpen = useUiStore((u) => u.setRulesOpen);
  const [guide, setGuide] = useState<'hkos' | InternationalRulesId>('hkos');
  if (!open) return null;
  const byCat = new Map<PatternCategory, (typeof PATTERNS)[keyof typeof PATTERNS][]>();
  for (const p of Object.values(PATTERNS)) byCat.set(p.category, [...(byCat.get(p.category) ?? []), p]);
  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal rules" role="dialog" aria-label="Hướng dẫn mạt chược" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Hướng dẫn mạt chược</h2>
          <button onClick={() => setOpen(false)} aria-label="Đóng">
            ×
          </button>
        </header>
        <nav className="rule-guides" aria-label="Bộ luật">
          {([['hkos', 'Hồng Kông'], ['mcr', 'Quốc Tiêu'], ['riichi', 'Riichi'], ['sbr', 'Tứ Xuyên']] as const).map(([id, name]) => (
            <button key={id} aria-pressed={guide === id} onClick={() => setGuide(id)}>{name}</button>
          ))}
        </nav>
        {guide !== 'hkos' ? <InternationalRules id={guide} /> : <div className="rules-body">
          <section>
            <h3>Hong Kong Old Style <span className="dim">· {HKOS_V1.id} v{HKOS_V1.version} · Đang dùng để chơi</span></h3>
            <h3>Cách chơi một ván</h3>
            <ul>
              <li>Bộ 144 quân gồm Characters (Vạn 萬), Dots (Đồng 筒, còn gọi là Tròn), Bamboo (Sách 索, còn gọi là Tre), Winds (Phong 風), Dragons (Tam Nguyên 三元), Hoa và Mùa.</li>
              <li>Mỗi người nhận 13 quân. Nhà cái có 14 quân và đánh trước. Lượt đi ngược chiều kim đồng hồ. Đến lượt, bốc một quân rồi đánh một quân, hoặc khai Kong hay ù nếu đủ điều kiện.</li>
              <li>Hoa và Mùa được lật riêng, rồi bốc quân bù ở cuối tường.</li>
              <li>
                Bạn có thể lấy quân vừa đánh để Chow (ăn, 上), Pong (phỗng, 碰), Kong (cang, 槓) hoặc ù (Win, 糊).
                Chỉ được Chow từ người liền trước. Thứ tự ưu tiên là ù, rồi Pong/Kong, rồi Chow.
                Nếu nhiều người cùng có thể ù một quân, người gần người đánh nhất theo chiều lượt được ù.
              </li>
              <li>Khi người khác thêm một quân vào Pong để tạo Kong, bạn có thể ù bằng quân đó. Đây là Robbing a Kong (Thương Cang, 搶槓).</li>
              <li>
                Ván hòa khi tường chỉ còn {HKOS_V1.deadWallSize} quân dự trữ. Nhà cái giữ cái nếu thắng hoặc hòa ván; nếu người khác thắng thì chuyển cái sang ghế tiếp theo.
                Trận kết thúc khi đi hết số vòng Gió đã chọn lúc tạo phòng.
              </li>
            </ul>
            <RuleTileExample groups={[[12, 13, 14], [32, 32, 32]]} caption="4–5–6 Dots (Đồng) là bộ Chow. Ba quân Green Dragon (Phát 發) là bộ Pong." />
            <h3>Tính và trả điểm</h3>
            <ul>
              <li>
                Bài ù cần ít nhất <b>{HKOS_V1.minFaan} faan (phiên, 番)</b>, chưa tính Hoa và Mùa. Tổng faan tối đa là <b>{HKOS_V1.maxFaan}</b>.
              </li>
              <li>Ù bằng quân đánh thì người đánh trả toàn bộ điểm cơ bản. Tự bốc ù (Self-draw, Tự Mô 自摸) thì ba người còn lại mỗi người trả một nửa.</li>
              <li>Jade Room chỉ tính điểm trong game.</li>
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
                      <td>{p.name}<br /><span className="dim">{PATTERN_VI[p.id as PatternId][0]}</span></td>
                      <td className="faan">{p.category === 'limit' ? 'Giới hạn' : `${p.faan} faan`}</td>
                      <td className="dim">{PATTERN_VI[p.id as PatternId][1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="dim">Đặc tả HKOS_V1 và nguồn đối chiếu nằm trong docs/ruleset.md.</p>
        </div>}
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
        <div>Ghế này đang mở ở tab hoặc thiết bị khác.</div>
        <button onClick={() => location.reload()}>Dùng tab này</button>
      </div>
    );
  }
  if ((status === 'offline' || status === 'connecting') && room) {
    return (
      <div className="overlay-msg" role="alert" data-testid="reconnecting">
        <div className="zh">重新連線</div>
        <div>Mất kết nối, đang kết nối lại. Ghế của bạn vẫn được giữ.</div>
      </div>
    );
  }
  return null;
}

export function Toasts() {
  const error = useNetStore((s) => s.error);
  const room = useNetStore((s) => s.room);
  const notice = useNetStore((s) => s.notice);
  const clear = useNetStore((s) => s.clearError);
  const toastError = !room && error?.code === 'ROOM_NOT_FOUND' ? null : error;
  useEffect(() => {
    if (!toastError) return;
    const t = window.setTimeout(clear, 4000);
    return () => window.clearTimeout(t);
  }, [toastError, clear]);
  return (
    <div className="toasts" aria-live="polite">
      {notice && <div className="toast notice">{notice}</div>}
      {toastError && (
        <div className="toast error" data-testid="error-toast">
          {toastError.message}
        </div>
      )}
    </div>
  );
}
