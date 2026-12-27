/** Main menu: guest name, create a private room, or join one by code / invite link. */
import { useState } from 'react';
import { useNetStore } from '../net/netStore';
import { click } from './common';

export function Menu() {
  const session = useNetStore((s) => s.session);
  const status = useNetStore((s) => s.status);
  const busy = useNetStore((s) => s.busy);
  const roomMissing = useNetStore((s) => s.error?.code === 'ROOM_NOT_FOUND');
  const { createRoom, joinRoom, rename, clearError } = useNetStore.getState();
  const [name, setName] = useState('');
  const [code, setCode] = useState(() => (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [rounds, setRounds] = useState(1);
  const [claimSec, setClaimSec] = useState(15);
  const online = status === 'online' && session;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && !import.meta.env.VITE_SERVER_URL;

  const saveName = async () => {
    const n = name.trim();
    if (n && n !== session?.name) await rename(n);
  };

  return (
    <div className="panel menu" role="main">
      <div className="title">
        <div className="zh">翡翠廳</div>
        <div className="en">Jade Room</div>
        <div className="dim">Mạt chược Hồng Kông cho bốn người · Chỉ tính điểm trong game</div>
      </div>
      {!online && <div className="dim">{status === 'offline' ? 'Mất kết nối. Đang thử lại…' : 'Đang kết nối…'}</div>}
      {online && (
        <>
          <label className="field">
            <span>Tên hiển thị</span>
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
              <h3>Tạo phòng riêng</h3>
              <label className="field">
                <span>Số vòng</span>
                <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                  <option value={1}>Vòng Đông (ít nhất 4 ván)</option>
                  <option value={2}>Đông và Nam</option>
                  <option value={4}>Đủ 4 vòng gió</option>
                </select>
              </label>
              <label className="field">
                <span>Thời gian tranh quân</span>
                <select value={claimSec} onChange={(e) => setClaimSec(Number(e.target.value))}>
                  {[8, 15, 25].map((s) => (
                    <option key={s} value={s}>
                      {s} giây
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
                Tạo phòng
              </button>
              {local && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    click();
                    await saveName();
                    const { startLocalPractice } = await import('../net/localPractice');
                    await startLocalPractice();
                  }}
                >
                  Luyện tập với bot
                </button>
              )}
            </section>
            <section>
              <h3>Vào phòng bằng mã</h3>
              <label className="field">
                <span>Mã phòng</span>
                <input
                  data-testid="code-input"
                  value={code}
                  maxLength={6}
                  placeholder="ABC234"
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                    if (roomMissing) clearError();
                  }}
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
                Vào phòng
              </button>
              {roomMissing && <p className="room-missing" role="alert">Không tìm thấy phòng này. Hãy xin link mới từ chủ phòng hoặc chọn Tạo phòng để chơi bàn mới.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
