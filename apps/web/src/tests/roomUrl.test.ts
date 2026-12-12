import { describe, expect, it } from 'vitest';
import { withRoomParam } from '../net/roomUrl';

describe('room code in the page URL', () => {
  it('sets the room and keeps every other parameter (quality, fps, debug)', () => {
    expect(withRoomParam('?debug&quality=low', 'ABC234')).toBe('?debug&quality=low&room=ABC234');
    expect(withRoomParam('?room=OLD222&fps=30', 'NEW333')).toBe('?room=NEW333&fps=30');
  });
  it('clears only the room when leaving', () => {
    expect(withRoomParam('?room=ABC234&debug&quality=low', null)).toBe('?debug&quality=low');
    expect(withRoomParam('?room=ABC234', null)).toBe('');
  });
});
