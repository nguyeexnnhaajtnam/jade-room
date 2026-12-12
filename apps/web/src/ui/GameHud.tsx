/**
 * In-match HUD. Every button corresponds to an action the server listed as legal for
 * this player right now (view.legal); the client never invents options.
 */
import type { LegalAction, PlayerView } from '@jade/game-engine';
import type { PlayerActionType, RoomView } from '@jade/game-protocol';
import { kindOf } from '@jade/rules-hkos';
import { characterById } from '../characters/definitions';
import { canDiscard, discardSelected } from '../interaction/actions';
import { faceInfo, WIND_GLYPHS, WIND_LABELS } from '../mahjong/tileFaces';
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
  const order = [0, 1, 2, 3].map((i) => (view.viewer! + i) % 4);
  return (
    <aside className="scoreboard" data-testid="scoreboard">
      <div className="sb-head">
        {view.phase.type === 'matchOver' ? (
          <>Match over · {view.handNumber} hands</>
        ) : (
          <>
            <span className="zh">{WIND_GLYPHS[view.prevailingWind]}風</span> round · hand {view.handNumber}
          </>
        )}
      </div>
      {order.map((seat) => {
        const s = view.seats[seat]!;
        const info = room?.seats[seat];
        return (
          <div key={seat} className={`sb-row ${seat === view.viewer ? 'you' : ''}`}>
            <span className="wind">{WIND_GLYPHS[s.seatWind]}</span>
            <span className="sb-name">
              {nameOf(room, seat)}
              {seat === view.dealer && <span className="dealer"> 莊</span>}
              {info && !info.connected && <span className="off"> · offline</span>}
            </span>
            <span className={`sb-score ${view.scores[seat]! > 0 ? 'pos' : view.scores[seat]! < 0 ? 'neg' : ''}`}>{view.scores[seat]}</span>
          </div>
        );
      })}
    </aside>
  );
}

function label(a: LegalAction): { text: string; zh: string; tiles?: readonly number[] } {
  switch (a.type) {
    case 'CLAIM_WIN':
      return { text: `${a.selfDraw ? 'Self-draw win' : 'Win'} · ${a.faan} faan`, zh: a.selfDraw ? '自摸' : '食糊' };
    case 'DECLARE_KONG':
      return { text: `${a.mode === 'concealed' ? 'Concealed kong' : a.mode === 'added' ? 'Add kong' : 'Kong'} ${faceInfo(a.kind).name}`, zh: '槓' };
    case 'CLAIM_PONG':
      return { text: `Pong ${faceInfo(a.kind).name}`, zh: '碰' };
    case 'CLAIM_CHOW':
      return { text: 'Chow', zh: '上', tiles: a.tiles };
    case 'PASS':
      return { text: 'Pass', zh: '過' };
    case 'DISCARD_TILE':
      return { text: 'Discard', zh: '打' };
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
  if (!actions.length) return null;
  return (
    <div className="actions" role="group" aria-label="Available actions">
      {actions.map((a, i) => {
        const l = label(a);
        return (
          <button
            key={`${a.type}-${i}`}
            className={`act ${a.type === 'CLAIM_WIN' ? 'win' : a.type === 'PASS' ? 'pass' : ''}`}
            data-testid={`act-${a.type}`}
            disabled={busy}
            onClick={() => {
              click();
              void act(a.type as PlayerActionType, payloadOf(a));
            }}
          >
            <span className="zh">{l.zh}</span> {l.text}
            {l.tiles && <Tiles ids={l.tiles} width={18} />}
          </button>
        );
      })}
    </div>
  );
}

function StatusText({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const p = view.phase;
  const me = view.viewer;
  switch (p.type) {
    case 'selfAction':
      return p.seat === me ? <span className="you">Your turn — discard a tile{view.legal.length > 1 ? ' or declare' : ''}</span> : <>{nameOf(room, p.seat)} is thinking…</>;
    case 'awaitingDraw':
      return <>{nameOf(room, p.seat)} draws</>;
    case 'claimWindow':
      if (p.youMayClaim && !p.youResponded) return <span className="you">{nameOf(room, p.from)} discarded — claim it?</span>;
      if (p.youResponded) return <>Waiting for other players…</>;
      return <>{p.reason === 'robKong' ? 'Kong may be robbed…' : 'Waiting for claims…'}</>;
    case 'handEnded':
    case 'handSettled':
      return <>Hand over</>;
    case 'matchOver':
      return <>Match over</>;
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
  const myDecision = (p.type === 'selfAction' && p.seat === me) || (p.type === 'claimWindow' && p.youMayClaim && !p.youResponded);
  const character = room?.seats[me]?.character ? characterById(room.seats[me]!.character!) : undefined;
  const selectable = selectedId !== null && canDiscard(selectedId);
  return (
    <footer className="bottombar">
      <div className={`player ${myDecision ? 'active' : ''}`}>
        <span className="wind">{WIND_GLYPHS[mine.seatWind]}</span>
        <div>
          <div className="nm">
            {character && <span className="zh">{character.chineseName}</span>} {nameOf(room, me)} <span className="dim">· You · {WIND_LABELS[mine.seatWind]}</span>
          </div>
          <div className="turn" data-testid="status">
            <StatusText view={view} />
          </div>
          <DeadlineTimer highlight={myDecision} />
        </div>
      </div>
      <div className="selection">
        <ActionButtons view={view} />
        {p.type === 'selfAction' && p.seat === me && (
          <>
            <div className="sel-tile" aria-live="polite">
              {selectedId !== null ? (
                <>
                  <TileGlyph kind={kindOf(selectedId)} />
                  <div>
                    <div className="sel-name">{faceInfo(kindOf(selectedId)).name}</div>
                    <div className="sel-zh">{faceInfo(kindOf(selectedId)).chinese}</div>
                  </div>
                </>
              ) : (
                <span className="dim">Select a tile</span>
              )}
            </div>
            <button className="discard" data-testid="discard" disabled={!selectable} onClick={() => discardSelected()} title="Discard selected tile (Space)">
              Discard
            </button>
          </>
        )}
      </div>
      <div className="wall">
        <span className="count">{view.liveWall}</span>
        <span className="label">tiles left</span>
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
      <TileGlyph kind={kindOf(p.tile)} width={44} />
      <div>
        <div className="dim">{p.reason === 'robKong' ? `${nameOf(room, p.from)} is adding a kong with` : `${nameOf(room, p.from)} discarded`}</div>
        <div className="sel-name">{faceInfo(kindOf(p.tile)).name}</div>
      </div>
    </div>
  );
}

const METHOD: Record<string, string> = { discard: 'won on a discard', selfDraw: 'won by self-draw', robKong: 'won by robbing a kong' };

export function HandResult({ view }: { view: PlayerView }) {
  const room = useNetStore((s) => s.room);
  const cont = useNetStore((s) => s.continueNext);
  const st = view.lastSettlement;
  if (!st || (view.phase.type !== 'handSettled' && view.phase.type !== 'matchOver')) return null;
  const o = st.outcome;
  const me = view.viewer!;
  return (
    <div className="result-panel" role="dialog" aria-label="Hand result" data-testid="hand-result">
      {o.type === 'exhaustive' ? (
        <>
          <div className="zh big">流局</div>
          <div>The wall is exhausted — no winner, no payment. The dealer keeps the deal.</div>
        </>
      ) : (
        <>
          <div className="zh big">{o.winner === me ? '食糊!' : '糊'}</div>
          <div className="headline">
            <b>{o.winner === me ? 'You' : nameOf(room, o.winner)}</b> {METHOD[o.method] ?? 'won'}
            {o.payer !== null && o.method !== 'selfDraw' && <> · paid by {o.payer === me ? 'you' : nameOf(room, o.payer)}</>}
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
                  <td className="n">{p.category === 'limit' ? 'Limit' : `${p.faan} faan`}</td>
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
                  Total{o.score.capApplied ? ` (capped from ${o.score.rawFaan})` : ''}
                  {o.score.limit ? ' · limit hand' : ''}
                </td>
                <td className="n">{o.score.totalFaan} faan</td>
              </tr>
            </tbody>
          </table>
          <div className="transfers">
            Base {st.basePoints} pts ·{' '}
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
          <span className="dim">{st.dealerStays ? 'Dealer stays.' : 'The deal passes to the right.'} Next hand starts automatically.</span>
          <DeadlineTimer highlight={false} />
          <button
            className="primary"
            data-testid="continue"
            onClick={() => {
              click();
              void cont();
            }}
          >
            Continue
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
    <div className="match-panel" role="dialog" aria-label="Match result" data-testid="match-result">
      <div className="zh big">終局</div>
      <div className="headline">Match complete · {view.handNumber} hands</div>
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
        Back to menu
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
      <ClaimBanner view={view} />
      <BottomBar view={view} />
      <HandResult view={view} />
      <MatchResult view={view} />
    </>
  );
}

export { canDiscard };
