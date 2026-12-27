/** The game is desktop only: phones and very small windows get this notice instead. */
import { useSyncExternalStore } from 'react';

const smallWindow = window.matchMedia('(max-width: 799px), (max-height: 399px)');
const touchOnly = window.matchMedia('(pointer: coarse)');

function isTooSmall(): boolean {
  // The screen check still catches phones that request the desktop site.
  return smallWindow.matches || (touchOnly.matches && Math.min(screen.width, screen.height) < 600);
}

function subscribe(onChange: () => void): () => void {
  smallWindow.addEventListener('change', onChange);
  touchOnly.addEventListener('change', onChange);
  return () => {
    smallWindow.removeEventListener('change', onChange);
    touchOnly.removeEventListener('change', onChange);
  };
}

export const useTooSmall = () => useSyncExternalStore(subscribe, isTooSmall);

export function DesktopOnly() {
  return (
    <div className="desktop-only" role="alert" data-testid="desktop-only">
      <div className="zh">翡翠廳</div>
      <h1>Hãy chơi trên máy tính</h1>
      <p>Màn hình này quá nhỏ để thấy rõ bàn mạt chược. Mở lại đường dẫn này trên máy tính để chơi.</p>
      <p>Nếu bạn đang dùng máy tính, hãy phóng to cửa sổ trình duyệt.</p>
    </div>
  );
}
