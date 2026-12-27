/**
 * In-match HUD. Every button corresponds to an action the server listed as legal for
 * this player right now (view.legal); the client never invents options.
 */
import type { LegalAction, PlayerView } from '@jade/game-engine';
import { useEffect, useState } from 'react';
import type { PlayerActionType, RoomView } from '@jade/game-protocol';
import { kindOf } from '@jade/rules-hkos';
import { characterById } from '../characters/definitions';
import { canDiscard, discardSelected } from '../interaction/actions';
import { faceInfo, WIND_GLYPHS, WIND_LABELS, WIND_NAMES } from '../mahjong/tileFaces';
import { useNetStore } from '../net/netStore';
import { finalRanking } from '../net/ranking';
import { useInteractionStore } from '../stores/interactionStore';
import { click, DeadlineTimer } from './common';
import { TileGlyph } from './TileGlyph';

const nameOf = (room: RoomView | null, seat: number) => room?.seats[seat]?.name ?? `Seat ${seat + 1}`;

function Tiles({ ids, width = 26 }: { ids: readonly number[]; width?: number }) {
  return (
    <span className="tiles-row">
      {ids.map((t) => (
        <TileGlyph key={t} kind={kindOf(t)} width={width} />
      ))}
    </span>
  );
}

export function Scoreboard({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const [expanded, setExpanded] = useState(false);
  const order = [0, 1, 2, 3].map((i) => (view.viewer! + i) % 4);
  const turn = view.phase.type === 'selfAction' || view.phase.type === 'awaitingDraw' ? view.phase.seat : null;
  return (
    <aside className={`scoreboard${expanded ? ' expanded' : ''}`} data-testid="scoreboard">
      <button className="score-toggle" aria-expanded={expanded} aria-controls="score-rows" onClick={() => setExpanded(!expanded)}>
        Bảng điểm <span aria-hidden>{expanded ? '−' : '+'}</span>
      </button>
      <div className="score-rows" id="score-rows">
      <div className="sb-head">
        {view.phase.type === 'matchOver' ? (
          <>Kết thúc · {view.handNumber} ván</>
        ) : (
          <>
            <span className="zh">{WIND_GLYPHS[view.prevailingWind]}風</span> <span>Vòng {WIND_NAMES[view.prevailingWind]} · Ván {view.handNumber}</span>
          </>
        )}
      </div>
      {order.map((seat) => {
        const s = view.seats[seat]!;
        const info = room?.seats[seat];
        return (
          <div key={seat} className={`sb-row ${seat === view.viewer ? 'you' : ''} ${seat === turn ? 'turn-now' : ''}`}>
            <span className="wind">{WIND_GLYPHS[s.seatWind]}</span>
            <span className="sb-name">
              <span className="who">{nameOf(room, seat)}</span>
              {seat === view.dealer && (
                <span className="dealer" title="Nhà cái">
                  莊
                </span>
              )}
              {info && !info.connected && <span className="off">mất kết nối</span>}
            </span>
            <span className={`sb-score ${view.scores[seat]! > 0 ? 'pos' : view.scores[seat]! < 0 ? 'neg' : ''}`}>{view.scores[seat]}</span>
          </div>
        );
      })}
      </div>
    </aside>
  );
}

function label(a: LegalAction): { text: string; zh: string } {
  switch (a.type) {
    case 'CLAIM_WIN':
      return { text: `${a.selfDraw ? 'Tự bốc ù' : 'Ù'} · ${a.faan} faan`, zh: a.selfDraw ? '自摸' : '食糊' };
    case 'DECLARE_KONG':
      return { text: `${a.mode === 'concealed' ? 'Kong kín' : a.mode === 'added' ? 'Thêm Kong' : 'Kong'} ${faceInfo(a.kind).name}`, zh: '槓' };
    case 'CLAIM_PONG':
      return { text: 'Pong', zh: '碰' };
    case 'CLAIM_CHOW':
      return { text: 'Chow', zh: '上' };
    case 'PASS':
      return { text: 'Bỏ qua', zh: '過' };
    case 'DISCARD_TILE':
      return { text: 'Đánh bài', zh: '打' };
  }
}

function payloadOf(a: LegalAction): Record<string, unknown> {
  if (a.type === 'DECLARE_KONG') return { mode: a.mode, kind: a.kind };
  if (a.type === 'CLAIM_CHOW') return { tiles: [...a.tiles] };
  return {};
}

function ActionButtons({ view }: { view: PlayerView }) {
  const busy = useNetStore((s) => s.busy);
  const act = useNetStore((s) => s.act);
  const actions = view.legal.filter((a) => a.type !== 'DISCARD_TILE');
  const defaultChow = view.legal.find((a) => a.type === 'CLAIM_CHOW')?.tiles;
  const multipleChows = actions.filter((a) => a.type === 'CLAIM_CHOW').length > 1;
  const [touchChoice, setTouchChoice] = useState<{ claim: number; tiles: string } | null>(null);
  const previewChow = useInteractionStore((s) => s.previewChow);
  const previewIds = useInteractionStore((s) => s.chowPreviewIds);
  useEffect(() => {
    previewChow(defaultChow ?? []);
    return () => previewChow([]);
  }, [defaultChow, previewChow]);
  const offeredTile = view.phase.type === 'claimWindow' ? view.phase.tile : null;
  useEffect(() => setTouchChoice(null), [offeredTile, view.handNumber, view.matchId]);
  const pendingChow = touchChoice?.claim === offeredTile
    ? actions.find((a) => a.type === 'CLAIM_CHOW' && a.tiles.join(',') === touchChoice.tiles)
    : undefined;
  if (!actions.length) return null;
  return (
    <div className="actions" role="group" aria-label="Lựa chọn">
      {actions.map((a, i) => {
        const l = label(a);
        const chowTiles = a.type === 'CLAIM_CHOW' && offeredTile !== null
          ? [...a.tiles, offeredTile].sort((first, second) => kindOf(first) - kindOf(second))
          : null;
        return (
          <button
            key={`${a.type}-${i}`}
            className={`act ${a.type === 'CLAIM_WIN' ? 'win' : a.type === 'PASS' ? 'pass' : a.type === 'CLAIM_CHOW' && previewIds === a.tiles ? 'chow-preview' : ''}`}
            data-testid={`act-${a.type}`}
            disabled={busy}
            aria-label={chowTiles ? `Chow ${chowTiles.map((id) => faceInfo(kindOf(id)).name).join(', ')}` : undefined}
            onPointerEnter={a.type === 'CLAIM_CHOW' ? () => previewChow(a.tiles) : undefined}
            onFocus={a.type === 'CLAIM_CHOW' ? () => previewChow(a.tiles) : undefined}
            onClick={(event) => {
              click();
              if (a.type === 'CLAIM_CHOW' && multipleChows && offeredTile !== null &&
                  'pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch') {
                previewChow(a.tiles);
                setTouchChoice({ claim: offeredTile, tiles: a.tiles.join(',') });
                return;
              }
              void act(a.type as PlayerActionType, payloadOf(a));
            }}
          >
            <span className="zh">{l.zh}</span> {l.text}
            {chowTiles && (
              <span className="chow-tiles">
                {chowTiles.map((id) => (
                  <span key={id} className={id === offeredTile ? 'chow-offered' : ''} title={id === offeredTile ? 'Quân vừa đánh' : 'Quân trong tay bạn'}>
                    <TileGlyph kind={kindOf(id)} width={21} />
                  </span>
                ))}
              </span>
            )}
          </button>
        );
      })}
      {pendingChow && (
        <button className="act chow-preview" disabled={busy} onClick={() => {
          click();
          void act('CLAIM_CHOW', payloadOf(pendingChow));
        }}>
          Xác nhận Chow
        </button>
      )}
    </div>
  );
}

function StatusText({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const p = view.phase;
  const me = view.viewer;
  switch (p.type) {
    case 'selfAction':
      return p.seat === me ? <span className="you">Lượt bạn</span> : <>{nameOf(room, p.seat)} đang chọn quân…</>;
    case 'awaitingDraw':
      return <>{nameOf(room, p.seat)} đang bốc bài</>;
    case 'claimWindow':
      if (p.youMayClaim && !p.youResponded) return <span className="you">Bạn có thể tranh quân</span>;
      if (p.youResponded) return <>Đang đợi người chơi khác…</>;
      return <>{p.reason === 'robKong' ? 'Đang chờ cướp Kong…' : 'Đang chờ tranh quân…'}</>;
    case 'handEnded':
    case 'handSettled':
      return <>Hết ván</>;
    case 'matchOver':
      return <>Kết thúc trận</>;
    default:
      return <>…</>;
  }
}

export function BottomBar({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const selectedId = useInteractionStore((s) => s.selectedTileId);
  const me = view.viewer!;
  const mine = view.seats[me]!;
  const p = view.phase;
  const claiming = p.type === 'claimWindow' && p.youMayClaim && !p.youResponded;
  const myTurn = p.type === 'selfAction' && p.seat === me;
  const myDecision = myTurn || claiming;
  const character = room?.seats[me]?.character ? characterById(room.seats[me]!.character!) : undefined;
  const selectable = selectedId !== null && canDiscard(selectedId);
  return (
    <footer className="bottombar">
      <div className={`player ${myDecision ? 'active' : ''}`}>
        <span className="wind">{WIND_GLYPHS[mine.seatWind]}</span>
        <div>
          <div className="nm">
            {character && <span className="zh">{character.chineseName}</span>} {nameOf(room, me)} <span className="dim">· Bạn · {WIND_LABELS[mine.seatWind]}</span>
          </div>
          {!myTurn && <div className="turn" data-testid="status">
            <StatusText view={view} />
          </div>}
          {!myDecision && <DeadlineTimer highlight={false} />}
        </div>
      </div>
      <div className={`selection${claiming ? ' claiming' : myTurn ? ' taking-turn' : ''}`}>
        {claiming && <ClaimBanner view={view} />}
        <ActionButtons view={view} />
        {myTurn && (
          <div className="turn-discard">
            <span className={`turn-tile${selectedId === null ? ' empty' : ''}`}>
              {selectedId !== null && <TileGlyph kind={kindOf(selectedId)} width={30} />}
            </span>
            <div className="turn-decision">
              <strong data-testid="status">Lượt bạn</strong>
              <span className="turn-choice">{selectedId !== null ? faceInfo(kindOf(selectedId)).name : 'Chọn một quân'}</span>
            </div>
            <DeadlineTimer highlight />
            <button className="discard" data-testid="discard" disabled={!selectable} onClick={() => discardSelected()} title={selectable ? 'Đánh quân đã chọn (Space)' : 'Chọn một quân trong tay'}>
              Đánh bài
            </button>
          </div>
        )}
      </div>
      <div className="wall">
        <span className="count">{view.liveWall}</span>
        <span className="label">quân còn lại</span>
      </div>
    </footer>
  );
}

/** The discard being decided on, shown big enough to read at a glance. */
export function ClaimBanner({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const p = view.phase;
  if (p.type !== 'claimWindow' || !p.youMayClaim || p.youResponded) return null;
  return (
    <div className="claim-banner" data-testid="claim-banner">
      <TileGlyph kind={kindOf(p.tile)} width={30} />
      <div>
        <div className="dim">{p.reason === 'robKong' ? `${nameOf(room, p.from)} đang thêm quân vào Kong` : `${nameOf(room, p.from)} vừa đánh`}</div>
        <div className="sel-name">{faceInfo(kindOf(p.tile)).name}</div>
      </div>
      <DeadlineTimer highlight />
    </div>
  );
}

const METHOD: Record<string, string> = { discard: 'ù quân người khác đánh', selfDraw: 'tự bốc ù', robKong: 'ù nhờ cướp Kong' };

export function HandResult({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const cont = useNetStore((s) => s.continueNext);
  const st = view.lastSettlement;
  if (!st || (view.phase.type !== 'handSettled' && view.phase.type !== 'matchOver')) return null;
  const o = st.outcome;
  const me = view.viewer!;
  return (
    <div className="result-panel" role="dialog" aria-label="Kết quả ván" data-testid="hand-result">
      {o.type === 'exhaustive' ? (
        <>
          <div className="zh big">流局</div>
          <div>Hết quân để bốc: ván hòa, không ai trả điểm. Nhà cái giữ cái.</div>
        </>
      ) : (
        <>
          <div className="zh big">{o.winner === me ? '食糊!' : '糊'}</div>
          <div className="headline">
            <b>{o.winner === me ? 'Bạn' : nameOf(room, o.winner)}</b> {METHOD[o.method] ?? 'ù'}
            {o.payer !== null && o.method !== 'selfDraw' && <> · người trả: {o.payer === me ? 'bạn' : nameOf(room, o.payer)}</>}
          </div>
          <WinningHand view={view} winner={o.winner} />
          <table className="faan">
            <tbody>
              {o.score.patterns.map((p) => (
                <tr key={p.id}>
                  <td className="zh">{p.chinese}</td>
                  <td>
                    {p.name}
                    {p.count > 1 ? ` ×${p.count}` : ''}
                  </td>
                  <td className="n">{p.category === 'limit' ? 'Giới hạn' : `${p.faan} faan`}</td>
                </tr>
              ))}
              {o.score.exclusions.map((x) => (
                <tr key={`x-${x.id}`} className="excluded">
                  <td />
                  <td colSpan={2}>
                    <s>{x.id}</s> — {x.reason}
                  </td>
                </tr>
              ))}
              <tr className="total">
                <td />
                <td>
                  Tổng{o.score.capApplied ? ` (giới hạn từ ${o.score.rawFaan})` : ''}
                  {o.score.limit ? ' · bài giới hạn' : ''}
                </td>
                <td className="n">{o.score.totalFaan} faan</td>
              </tr>
            </tbody>
          </table>
          <div className="transfers">
            Điểm gốc {st.basePoints} ·{' '}
            {st.transfers.map((t, i) => (
              <span key={i}>
                {nameOf(room, t.from)} → {nameOf(room, t.to)} <b>{t.amount}</b>
                {i < st.transfers.length - 1 ? ', ' : ''}
              </span>
            ))}
          </div>
        </>
      )}
      <div className="deltas">
        {st.deltas.map((d, seat) => (
          <span key={seat} className={d > 0 ? 'pos' : d < 0 ? 'neg' : ''}>
            {nameOf(room, seat)} {d > 0 ? `+${d}` : d}
          </span>
        ))}
      </div>
      {view.phase.type === 'handSettled' && (
        <div className="result-actions">
          <span className="dim">{st.dealerStays ? 'Nhà cái giữ cái.' : 'Chuyển cái sang người bên phải.'} Ván sau tự bắt đầu.</span>
          <DeadlineTimer highlight={false} />
          <button
            className="primary"
            data-testid="continue"
            onClick={() => {
              click();
              void cont();
            }}
          >
            Ván tiếp theo
          </button>
        </div>
      )}
    </div>
  );
}

function WinningHand({ view, winner }: { view: PlayerView; winner: number }) {
  const s = view.seats[winner]!;
  return (
    <div className="winning-hand">
      {s.hand && <Tiles ids={s.hand.slice().sort((a, b) => kindOf(a) - kindOf(b) || a - b)} />}
      {s.melds.map((m, i) => m.tiles && <Tiles key={i} ids={m.tiles} width={22} />)}
      {s.bonus.length > 0 && <Tiles ids={s.bonus} width={20} />}
    </div>
  );
}

export function MatchResult({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const leave = useNetStore((s) => s.leaveRoom);
  if (view.phase.type !== 'matchOver') return null;
  const ranking = finalRanking(view.scores, view.initialDealer);
  return (
    <div className="match-panel" role="dialog" aria-label="Kết quả trận" data-testid="match-result">
      <div className="zh big">終局</div>
      <div className="headline">Kết thúc trận · {view.handNumber} ván</div>
      <ol>
        {ranking.map((seat) => (
          <li key={seat} className={seat === view.viewer ? 'you' : ''}>
            <span>{nameOf(room, seat)}</span>
            <b className={view.scores[seat]! > 0 ? 'pos' : view.scores[seat]! < 0 ? 'neg' : ''}>{view.scores[seat]}</b>
          </li>
        ))}
      </ol>
      <button
        className="primary"
        onClick={() => {
          click();
          void leave();
        }}
      >
        Về màn hình chính
      </button>
    </div>
  );
}

export function GameHud() {
  const update = useNetStore((s) => s.update);
  if (!update || update.view.viewer === null) return null;
  const view = update.view;
  return (
    <>
      <Scoreboard view={view} />
      <BottomBar view={view} />
      <HandResult view={view} />
      <MatchResult view={view} />
    </>
  );
}

export { canDiscard };
