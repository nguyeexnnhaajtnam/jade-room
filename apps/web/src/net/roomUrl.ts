/**
 * The page URL carries the room code (`?room=CODE`) so a reload rejoins the same room. Setting or
 * clearing it must keep every other parameter (`quality`, `fps`, `debug`, …): before Phase 03A.1
 * joining a room replaced the whole query string, so a reload silently dropped the player's
 * graphics preset and the automation hooks.
 */
export function withRoomParam(search: string, code: string | null): string {
  const p = new URLSearchParams(search);
  if (code) p.set('room', code);
  else p.delete('room');
  // Flags such as `debug` have no value; keep them as bare flags rather than `debug=`.
  const q = [...p].map(([k, v]) => (v === '' ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join('&');
  return q ? `?${q}` : '';
}
