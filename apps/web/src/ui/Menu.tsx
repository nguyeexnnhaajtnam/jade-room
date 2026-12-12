/** Main menu: guest name, create a private room, or join one by code / invite link. */
import { useState } from 'react';
import { useNetStore } from '../net/netStore';
import { click } from './common';

export function Menu() {
  const session = useNetStore((s) => s.session);
  const status = useNetStore((s) => s.status);
  const busy = useNetStore((s) => s.busy);
  const { createRoom, joinRoom, rename } = useNetStore.getState();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [rounds, setRounds] = useState(1);
  const [claimSec, setClaimSec] = useState(15);
  const online = status === 'online' && session;

  const saveName = async () => {
    const n = name.trim();
    if (n && n !== session?.name) await rename(n);
  };

  return (
    <div className="panel menu" role="main">
      <div className="title">
        <div className="zh">翡翠廳</div>
        <div className="en">Jade Room</div>
        <div className="dim">Hong Kong Old Style mahjong for four friends · game points only</div>
      </div>
      {!online && <div className="dim">{status === 'offline' ? 'Cannot reach the server — retrying…' : 'Connecting…'}</div>}
      {online && (
        <>
          <label className="field">
            <span>Your name</span>
            <input
              data-testid="name-input"
              value={name}
              placeholder={session.name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void saveName()}
            />
          </label>
          <div className="menu-cols">
            <section>
              <h3>Create a private room</h3>
              <label className="field">
                <span>Length</span>
                <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                  <option value={1}>East round only (≥ 4 hands)</option>
                  <option value={2}>East + South</option>
                  <option value={4}>Full match (4 winds)</option>
                </select>
              </label>
              <label className="field">
                <span>Claim time</span>
                <select value={claimSec} onChange={(e) => setClaimSec(Number(e.target.value))}>
                  {[8, 15, 25].map((s) => (
                    <option key={s} value={s}>
                      {s} seconds
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="primary"
                data-testid="create-room"
                disabled={busy}
                onClick={async () => {
                  click();
                  await saveName();
                  await createRoom({ rounds: rounds as 1 | 2 | 4, claimTimeoutMs: claimSec * 1000 });
                }}
              >
                Create room
              </button>
            </section>
            <section>
              <h3>Join with a code</h3>
              <label className="field">
                <span>Room code</span>
                <input
                  data-testid="code-input"
                  value={code}
                  maxLength={6}
                  placeholder="ABC234"
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                />
              </label>
              <button
                className="primary"
                data-testid="join-room"
                disabled={busy || code.length !== 6}
                onClick={async () => {
                  click();
                  await saveName();
                  await joinRoom(code);
                }}
              >
                Join room
              </button>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
