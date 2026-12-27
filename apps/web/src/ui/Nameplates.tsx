/** Opponent name plates anchored above each character's head (DOM via drei <Html>). */
import { Html } from '@react-three/drei';
import { seatToWorld } from '../mahjong/layout';
import { WIND_GLYPHS } from '../mahjong/tileFaces';
import { useLineup } from '../net/lineup';
import { useGameStore } from '../stores/gameStore';
import { nameplateLayer } from './overlayLayer';

export function Nameplates() {
  const lineup = useLineup();
  const active = useGameStore((s) => s.table.activeSeat);
  const tableActive = useGameStore((s) => s.table.active);
  const winds = useGameStore((s) => s.table.seatWinds);
  const counts = useGameStore((s) => s.table.hands.map((h) => h.length).join(','));
  const dealer = useGameStore((s) => s.table.dealerSeat);
  const sizes = counts.split(',').map(Number);
  return (
    <>
      {lineup
        .filter((e) => e.visual !== 0 && e.name)
        .map((e) => {
          const pos = seatToWorld(e.visual, [0, 0.9, 0.52]) as [number, number, number];
          const status = !e.playerId ? '' : e.away ? 'away' : !e.connected ? 'offline' : '';
          return (
            <Html key={e.visual} position={pos} center portal={nameplateLayer} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
              <div className={`nameplate ${active === e.visual ? 'active' : ''} ${status}`} data-testid={`nameplate-${e.visual}`}>
                {tableActive && <span className="wind">{WIND_GLYPHS[winds[e.visual] ?? 0]}</span>}
                <span className="nm">
                  {e.character && <span className="zh">{e.character.chineseName}</span>} {e.name}
                  {tableActive && dealer === e.visual && <span className="dealer"> 莊</span>}
                </span>
                {status && <span className="status">{status === 'away' ? 'Vắng mặt' : 'Đang kết nối lại…'}</span>}
                {tableActive && <span className="tiles">{sizes[e.visual]}</span>}
              </div>
            </Html>
          );
        })}
    </>
  );
}
