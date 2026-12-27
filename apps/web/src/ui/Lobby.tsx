/** Room lobby: seats, characters, ready states, host controls and the invite link. */
import type { CharacterId } from '@jade/game-protocol';
import { useRef, useState } from 'react';
import { CHARACTERS } from '../characters/definitions';
import { WIND_LABELS } from '../mahjong/tileFaces';
import { useNetStore } from '../net/netStore';
import { click } from './common';

export function Lobby() {
  const room = useNetStore((s) => s.room)!;
  const busy = useNetStore((s) => s.busy);
  const name = useNetStore((s) => s.session?.name ?? '');
  const [draftName, setDraftName] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const inviteInput = useRef<HTMLInputElement>(null);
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
          Phòng <span className="code">{room.code}</span>
        </h2>
        <div className="invite">
          <input ref={inviteInput} readOnly value={invite} aria-label="Link mời" onFocus={(e) => e.target.select()} />
          <button
            onClick={async () => {
              click();
              try {
                await navigator.clipboard.writeText(invite);
                setCopyStatus('Đã sao chép link');
              } catch {
                inviteInput.current?.focus();
                inviteInput.current?.select();
                setCopyStatus('Link đã được chọn để bạn sao chép.');
              }
            }}
          >
            Sao chép link
          </button>
        </div>
      </header>
      {copyStatus && <p className="lobby-feedback" role="status">{copyStatus}</p>}
      <form className="lobby-rename" onSubmit={async (event) => {
        event.preventDefault();
        const next = draftName?.trim();
        if (!next || next === name || savingName) return;
        setSavingName(true);
        try {
          if (await net.rename(next)) setDraftName(null);
        } finally {
          setSavingName(false);
        }
      }}>
        <label htmlFor="lobby-name">Tên hiển thị</label>
        <input id="lobby-name" autoComplete="off" maxLength={20} value={draftName ?? name} disabled={savingName} onChange={(event) => setDraftName(event.target.value)} />
        <button type="submit" disabled={savingName || !draftName?.trim() || draftName.trim() === name}>
          {savingName ? 'Đang lưu…' : 'Lưu tên'}
        </button>
      </form>

      <div className="seats">
        {room.seats.map((s) => (
          <div key={s.seat} className={`seat ${s.playerId === me ? 'you' : ''} ${s.ready ? 'ready' : ''}`} data-testid={`seat-${s.seat}`}>
            <div className="seat-head">
              <span className="dim">Ghế {s.seat + 1}</span>
              {s.playerId === room.hostPlayerId && <span className="badge">Chủ phòng</span>}
            </div>
            {s.playerId ? (
              <>
                <div className="seat-name">
                  {s.name} {s.playerId === me && <span className="dim">(bạn)</span>}
                </div>
                <div className="dim">{s.character ? CHARACTERS.find((c) => c.id === s.character)?.displayName : 'Chưa chọn nhân vật'}</div>
                <div className={`state ${s.ready ? 'on' : ''}`}>{!s.connected ? 'Mất kết nối' : s.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng'}</div>
                {isHost && s.playerId !== me && (
                  <button className="small" onClick={() => void net.kick(s.seat)}>
                    Mời rời phòng
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="seat-name dim">Ghế trống</div>
                <button className="small" disabled={busy} onClick={() => void net.takeSeat(s.seat)}>
                  Ngồi đây
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <section>
        <h3>Nhân vật của bạn</h3>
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
        {room.settings.rounds} vòng gió · Tranh quân {room.settings.claimTimeoutMs / 1000}s · Lượt đánh {room.settings.turnTimeoutMs / 1000}s
        · Chờ kết nối lại {room.settings.disconnectGraceMs / 1000}s · {WIND_LABELS[0]} là nhà cái
      </section>

      <footer>
        <button className="ghost" onClick={() => void net.leaveRoom()}>
          Rời phòng
        </button>
        <span className="dim">{readyCount}/4 sẵn sàng · Trận tự bắt đầu khi đủ bốn người</span>
        <button
          className="primary"
          data-testid="ready"
          disabled={busy || mySeat === null || !mine?.character}
          onClick={() => {
            click();
            void net.setReady(!mine?.ready);
          }}
        >
          {mine?.ready ? 'Hủy sẵn sàng' : 'Sẵn sàng'}
        </button>
      </footer>
    </div>
  );
}
