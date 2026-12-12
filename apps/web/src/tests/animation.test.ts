import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { INITIAL_ANIM_STATE, finished, request } from '../animation/animationStateMachine';
import { twoBoneIK } from '../animation/ik';
import { CHARACTERS } from '../characters/definitions';
import { buildPlaceholderCharacter } from '../characters/placeholderBuilder';
import { buildClipLibrary } from '../animation/clipLibrary';
import { tableContactEnv } from '../characters/tableContacts';
import { ANIMATION_NAMES } from '../animation/clipNames';
import { CharacterAnimator } from '../animation/CharacterAnimator';

describe('animation state machine', () => {
  it('plays actions and returns to the rest clip', () => {
    let r = request(INITIAL_ANIM_STATE, 'draw');
    expect(r.command).toEqual({ type: 'play', clip: 'draw', fade: expect.any(Number) });
    r = request(r.state, 'thinking'); // deferred while acting
    expect(r.command.type).toBe('none');
    expect(r.state).toEqual({ current: 'draw', rest: 'thinking' });
    r = finished(r.state, 'draw');
    expect(r.command).toMatchObject({ type: 'play', clip: 'thinking' });
    expect(r.state.current).toBe('thinking');
  });

  it('does not let a low-priority action interrupt a higher one', () => {
    const k = request(INITIAL_ANIM_STATE, 'kong');
    const d = request(k.state, 'discard');
    expect(d.command.type).toBe('none');
    expect(d.state.current).toBe('kong');
    const w = request(k.state, 'win');
    expect(w.state.current).toBe('win');
  });

  it('holds win at the end and ignores stale finish events', () => {
    const w = request(INITIAL_ANIM_STATE, 'win');
    expect(finished(w.state, 'win').command.type).toBe('none');
    expect(finished(INITIAL_ANIM_STATE, 'draw').command.type).toBe('none');
  });

  it('treats breathing as a layer, not a state', () => {
    const b = request(INITIAL_ANIM_STATE, 'breathing');
    expect(b.state).toBe(INITIAL_ANIM_STATE);
  });
});

describe('two-bone IK', () => {
  it('reaches a reachable target', () => {
    const a = new THREE.Object3D();
    const b = new THREE.Object3D();
    const c = new THREE.Object3D();
    b.position.set(0, -0.3, 0);
    c.position.set(0, -0.25, 0);
    a.add(b);
    b.add(c);
    a.updateMatrixWorld(true);
    const target = new THREE.Vector3(0.2, -0.2, 0.25);
    twoBoneIK.solve({ root: a, mid: b, end: c }, { target, pole: new THREE.Vector3(0, -0.5, -1) });
    const end = c.getWorldPosition(new THREE.Vector3());
    expect(end.distanceTo(target)).toBeLessThan(1e-3);
    // Elbow bends toward the pole (-Z side).
    expect(b.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(0.15);
  });
});

describe('placeholder characters', () => {
  for (const def of CHARACTERS) {
    it(`${def.id} meets the technical budget and has every clip`, () => {
      const c = buildPlaceholderCharacter(def);
      expect(c.stats.bones).toBeGreaterThanOrEqual(30);
      expect(c.stats.bones).toBeLessThanOrEqual(50);
      expect(c.stats.triangles).toBeGreaterThanOrEqual(5000);
      expect(c.stats.triangles).toBeLessThanOrEqual(8000);
      expect(c.stats.materials).toBeLessThanOrEqual(2);
      const clips = buildClipLibrary(c, def.posture, tableContactEnv(def));
      expect([...clips.keys()].sort()).toEqual([...ANIMATION_NAMES].sort());
      for (const clip of clips.values()) {
        expect(clip.duration).toBeGreaterThan(0);
        for (const t of clip.tracks) expect(t.values.every(Number.isFinite)).toBe(true);
      }
      const anim = new CharacterAnimator(c.root, clips);
      anim.play('draw');
      anim.update(0.3);
      expect(anim.current).toBe('draw');
      anim.update(2);
      expect(anim.current).toBe('idle');
      // Seated: hips well below standing height, hand rests near the table top.
      c.root.updateMatrixWorld(true);
      const hips = c.bones.Hips.getWorldPosition(new THREE.Vector3());
      expect(hips.y).toBeLessThan(0.6);
      const hand = c.bones.Hand_R.getWorldPosition(new THREE.Vector3());
      expect(hand.y).toBeGreaterThan(0.55);
      expect(hand.y).toBeLessThan(1.3);
      anim.dispose();
      c.dispose();
    });
  }
});
