import { useEffect, useMemo } from 'react';
import { placeholderClips } from './clipCache';
import { CharacterAnimator } from '../animation/CharacterAnimator';
import type { CharacterDefinition } from './definitions';
import { buildPlaceholderCharacter } from './placeholderBuilder';
import { useCharacterRuntime } from './useCharacterRuntime';
import { registerRig, unregisterRig } from './rigRegistry';

export function PlaceholderCharacterView({ def }: { def: CharacterDefinition }) {
  const built = useMemo(() => {
    const character = buildPlaceholderCharacter(def);
    const clips = placeholderClips(def, character);
    const animator = new CharacterAnimator(character.root, clips, def.seat === 0 ? 'lookAtTiles' : 'idle');
    return { character, animator };
  }, [def]);

  useEffect(() => {
    built.animator.start();
    registerRig(def.seat, {
      id: def.id,
      animator: built.animator,
      attachments: built.character.attachments,
      head: built.character.bones.Head,
      rightHand: built.character.bones.Hand_R,
      stats: built.character.stats,
      placeholder: true,
    });
    return () => {
      unregisterRig(def.seat);
      built.animator.dispose();
      built.character.dispose();
    };
  }, [built, def]);

  useCharacterRuntime(def.seat, built.animator, built.character.bones, [built.character.material]);
  return <primitive object={built.character.root} />;
}
