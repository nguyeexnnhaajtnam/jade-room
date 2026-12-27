/**
 * Runtime animation controller: wraps THREE.AnimationMixer with the pure
 * state machine, cross-fades between clips and runs breathing as an additive layer.
 */
import * as THREE from 'three';
import { ANIMATION_NAMES, type AnimationName } from './clipNames';
import { CLIP_SPECS, INITIAL_ANIM_STATE, finished, request, type AnimState, type Command } from './animationStateMachine';

export class CharacterAnimator {
  readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimationName, THREE.AnimationAction>();
  private state: AnimState = INITIAL_ANIM_STATE;
  private active: THREE.AnimationAction | null = null;
  private running = false;
  private readonly onFinished = (e: { action: THREE.AnimationAction }) => {
    const name = e.action.getClip().name as AnimationName;
    this.apply(finished(this.state, name));
  };

  constructor(
    private readonly root: THREE.Object3D,
    private readonly clips: ReadonlyMap<AnimationName, THREE.AnimationClip>,
    private readonly initial: AnimationName = 'idle',
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    this.start();
  }

  /**
   * Creates actions and starts the initial clip. Idempotent, and valid again
   * after dispose() (React StrictMode mounts → unmounts → re-mounts effects).
   */
  start(): void {
    if (this.running) return;
    this.running = true;
    for (const [name, clip] of this.clips) {
      const action = this.mixer.clipAction(clip);
      const spec = CLIP_SPECS[name];
      if (spec.kind === 'action') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      this.actions.set(name, action);
    }
    this.mixer.addEventListener('finished', this.onFinished as never);

    const breathing = this.actions.get('breathing');
    if (breathing) {
      breathing.blendMode = THREE.AdditiveAnimationBlendMode;
      breathing.play();
    }
    const initial = this.actions.has(this.initial) ? this.initial : 'idle';
    const first = this.actions.get(initial);
    if (first) {
      first.play();
      // Desynchronise characters so they never breathe / glance in unison.
      first.time = Math.random() * first.getClip().duration;
      this.active = first;
      this.state = { current: initial, rest: CLIP_SPECS[initial].kind === 'rest' ? (initial as AnimState['rest']) : 'idle' };
    }
  }

  /** Clip names this character can actually play. */
  available(): AnimationName[] {
    return ANIMATION_NAMES.filter((n) => this.clips.has(n));
  }

  missing(): AnimationName[] {
    return ANIMATION_NAMES.filter((n) => !this.clips.has(n));
  }

  get current(): AnimationName {
    return this.state.current;
  }

  get currentTime(): number {
    return this.active?.time ?? 0;
  }

  play(name: AnimationName): void {
    if (!this.actions.has(name)) {
      if (import.meta.env?.DEV) console.info(`[animation] clip "${name}" unavailable for ${this.root.name}`);
      return;
    }
    this.apply(request(this.state, name));
  }

  update(dt: number): void {
    if (this.running && !this.frozen) this.mixer.update(dt);
  }

  private frozen = false;

  /**
   * Review captures only (?pose=): holds one clip at a fraction of its duration, without the
   * breathing layer, so every character can be photographed mid-action. Not used in play.
   */
  freeze(name: AnimationName, at01: number): void {
    const action = this.actions.get(name);
    if (!action) return;
    this.mixer.stopAllAction();
    action.reset();
    action.setEffectiveWeight(1);
    action.play();
    action.time = Math.min(0.999, Math.max(0, at01)) * action.getClip().duration;
    this.mixer.update(0);
    this.frozen = true;
  }

  private apply(result: { state: AnimState; command: Command }): void {
    this.state = result.state;
    const cmd = result.command;
    if (cmd.type !== 'play') return;
    const next = this.actions.get(cmd.clip);
    if (!next) return;
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();
    if (this.active && this.active !== next) {
      this.active.crossFadeTo(next, cmd.fade, false);
    } else {
      next.fadeIn(cmd.fade);
    }
    this.active = next;
  }

  dispose(): void {
    if (!this.running) return;
    this.running = false;
    this.mixer.removeEventListener('finished', this.onFinished as never);
    this.mixer.stopAllAction();
    for (const action of this.actions.values()) this.mixer.uncacheAction(action.getClip(), this.root);
    this.actions.clear();
    this.active = null;
    this.state = INITIAL_ANIM_STATE;
  }
}
