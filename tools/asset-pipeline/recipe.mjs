/**
 * Recipe loading for the Node tools, identical to jr_common.load_recipe in Blender: a character
 * recipe is deep-merged over the shared art direction named in "extends" (dicts merge key by
 * key, other values replace, null removes the inherited key).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = join(dirname(fileURLToPath(import.meta.url)), 'config');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (v === null) delete out[k];
    else if (isObj(v) && isObj(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}

export function loadRecipe(id) {
  let recipe = JSON.parse(readFileSync(join(CONFIG, `${id}.json`), 'utf8'));
  if (recipe.extends) {
    const { id: _i, displayName: _d, brief: _b, description: _x, ...base } = loadRecipe(recipe.extends);
    recipe = deepMerge(base, recipe);
  }
  delete recipe.extends;
  return recipe;
}
