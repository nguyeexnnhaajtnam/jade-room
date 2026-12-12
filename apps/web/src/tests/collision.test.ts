/**
 * Static interpenetration check for the placeholder bodies: every character, posed at each
 * visual seat and sampled through every clip, keeps its arms and hands out of the table and
 * tiles (scan in collisionScan.ts; the production GLB is checked in characterAsset.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { CHARACTERS, placeCharacter } from '../characters/definitions';
import { reportHits, scanCharacter } from './collisionScan';

// Online play seats any character at any visual seat: the local player's chair (visual 0)
// is offset for the shoulder camera, the others are centred. Both chair types are checked.
const PLACEMENTS = CHARACTERS.flatMap((d) => [placeCharacter(d, 0), placeCharacter(d, 1), placeCharacter(d, 2), placeCharacter(d, 3)]);

describe('character / table interpenetration', () => {
  PLACEMENTS.forEach((def) => {
    it(`${def.id} at visual seat ${def.seat} keeps arms and hands out of the table and tiles`, () => {
      const hits = scanCharacter(def);
      reportHits(def.id, hits);
      expect(hits).toEqual([]);
    });
  });
});
