/** Room lobby: seats, characters, ready states, host controls and the invite link. */
import type { CharacterId } from '@jade/game-protocol';
import { CHARACTERS } from '../characters/definitions';
import { WIND_LABELS } from '../mahjong/tileFaces';
import { useNetStore } from '../net/netStore';
import { click } from './common';

export function Lobby() {
  const room = useNetStore((s) => s.room)!;
  const busy = useNetStore((s) => s.busy);
  const net = useNetStore.getState();
  const me = room.you.playerId;
  const mySeat = room.you.seat;
  const isHost = room.hostPlayerId === me;
  const mine = mySeat === null ? null : room.seats[mySeat]!;
  const taken = new Set(room.seats.filter((s) => s.playerId && s.playerId !== me).map((s) => s.character));
  const invite = `${location.origin}${location.pathname}?room=${room.code}`;
  const readyCount = room.seats.filter((s) => s.ready).length;

  return (
    <div className="panel lobby" role="main" data-testid="lobby">
      <header>
        <h2>
          Room <span className="code">{room.code}</span>
        </h2>
        <div className="invite">
          <input readOnly value={invite} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <button
            onClick={() => {
              click();
              void navigator.clipboard?.writeText(invite);
            }}
          >
            Copy invite
          </button>
        </div>
      </header>

      <div className="seats">
        {room.seats.map((s) => (
          <div key={s.seat} className={`seat ${s.playerId === me ? 'you' : ''} ${s.ready ? 'ready' : ''}`} data-testid={`seat-${s.seat}`}>
            <div className="seat-head">
              <span className="dim">Seat {s.seat + 1}</span>
              {s.playerId === room.hostPlayerId && <span className="badge">Host</span>}
            </div>
            {s.playerId ? (
              <>
                <div className="seat-name">
                  {s.name} {s.playerId === me && <span className="dim">(you)</span>}
                </div>
                <div className="dim">{s.character ? CHARACTERS.find((c) => c.id === s.character)?.displayName : 'No character'}</div>
                <div className={`state ${s.ready ? 'on' : ''}`}>{!s.connected ? 'Disconnected' : s.ready ? 'Ready' : 'Not ready'}</div>
                {isHost && s.playerId !== me && (
                  <button className="small" onClick={() => void net.kick(s.seat)}>
                    Remove
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="seat-name dim">Empty</div>
                <button className="small" disabled={busy} onClick={() => void net.takeSeat(s.seat)}>
                  Sit here
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <section>
        <h3>Your character</h3>
        <div className="characters">
          {CHARACTERS.map((c) => (
            <button
              key={c.id}
              className={`character ${mine?.character === c.id ? 'on' : ''}`}
              disabled={taken.has(c.id as CharacterId) || mySeat === null || busy}
              onClick={() => {
                click();
                void net.setCharacter(c.id as CharacterId);
              }}
            >
              <span className="zh">{c.chineseName}</span>
              <span>{c.displayName}</span>
              <span className="dim">{c.role}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-line dim">
        {room.settings.rounds === 4 ? 'Full match' : `${room.settings.rounds} wind round${room.settings.rounds > 1 ? 's' : ''}`} · claim{' '}
        {room.settings.claimTimeoutMs / 1000}s · turn {room.settings.turnTimeoutMs / 1000}s · reconnect grace {room.settings.disconnectGraceMs / 1000}s · seat winds are
        assigned from the dealer ({WIND_LABELS[0]} = dealer)
      </section>

      <footer>
        <button className="ghost" onClick={() => void net.leaveRoom()}>
          Leave
        </button>
        <span className="dim">{readyCount}/4 ready — the match starts when all four seats are ready</span>
        <button
          className="primary"
          data-testid="ready"
          disabled={busy || mySeat === null || !mine?.character}
          onClick={() => {
            click();
            void net.setReady(!mine?.ready);
          }}
        >
          {mine?.ready ? 'Not ready' : 'Ready'}
        </button>
      </footer>
    </div>
  );
}
