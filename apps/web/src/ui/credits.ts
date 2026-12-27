/**
 * Credits and licences shown in the game (Credits screen). Single source for the in-game text.
 *
 * Every third-party asset here was checked against its own file header (.mhclo) and the
 * metadata of the MakeHuman community pack it came from; the build records both in
 * tools/asset-pipeline/build/<character>/provenance.json, and docs/ASSET_LICENSES.md is the
 * human-readable record. `creditsMatchProvenance` (src/tests/credits.test.ts) fails if a CC BY
 * asset in any character's provenance is missing here, or an entry here is not in provenance.
 */

export interface AttributedAsset {
  /** Asset name as published (the .mhclo name). */
  readonly asset: string;
  readonly what: string;
  readonly author: string;
  /** Licence exactly as the asset's file header states it. */
  readonly licenceAsStated: string;
  readonly licence: { readonly label: string; readonly url: string };
  /** Page in the MakeHuman community asset library, from the pack metadata. */
  readonly source: string;
  readonly usedFor: string;
  readonly changes: string;
}

const CC_BY_4 = { label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' } as const;
/** The author's files say "CC-BY" with no version; the asset library states none either. */
const CC_BY_UNVERSIONED = { label: 'CC BY (no version stated by the author)', url: 'https://creativecommons.org/licenses/' } as const;

/** Assets whose licence requires attribution (CC BY). */
export const ATTRIBUTED_ASSETS: readonly AttributedAsset[] = [
  {
    asset: 'elvs_male_shirt_untucked_bd1',
    what: 'Untucked button-down shirt',
    author: 'Elvaerwyn',
    licenceAsStated: 'CC_by',
    licence: CC_BY_UNVERSIONED,
    source: 'http://www.makehumancommunity.org/node/1800',
    usedFor: 'Ah Kit',
    changes: 'Refitted to the character; sleeves rolled, tucked in, simplified and decimated; recoloured and baked into a new texture atlas.',
  },
  {
    asset: 'elvs_male_trouser',
    what: 'Trousers',
    author: 'Elvaerwyn',
    licenceAsStated: 'CC_by',
    licence: CC_BY_UNVERSIONED,
    source: 'http://www.makehumancommunity.org/node/1796',
    usedFor: 'Ah Kit',
    changes: 'Refitted to the character; recoloured and baked into a new texture atlas.',
  },
  {
    asset: 'mindfront_shoes_oxford_male',
    what: 'Oxford shoes',
    author: 'Mindfront (Sweden)',
    licenceAsStated: 'CC BY 4.0',
    licence: CC_BY_4,
    source: 'http://www.makehumancommunity.org/node/620',
    usedFor: 'Ah Kit',
    changes: 'Refitted to the character and decimated; baked into a new texture atlas.',
  },
  {
    asset: 'mindfront_knitted_sweater_02',
    what: 'Knitted sweater',
    author: 'Mindfront (Sweden)',
    licenceAsStated: 'CC BY 4.0',
    licence: CC_BY_4,
    source: 'http://www.makehumancommunity.org/node/661',
    usedFor: 'Uncle Wah',
    changes: 'Refitted to the character; recoloured and baked into a new texture atlas.',
  },
  {
    asset: 'elvs_50s_updo',
    what: '1950s updo hairstyle',
    author: 'Elvaerwyn',
    licenceAsStated: 'CC_by',
    licence: CC_BY_UNVERSIONED,
    source: 'http://www.makehumancommunity.org/node/2001',
    usedFor: 'Madam Lin',
    changes: 'Fitted to the character; recoloured and baked into a new texture atlas.',
  },
  {
    asset: 'mindfront_shoes_monk_strap_male',
    what: 'Monk-strap shoes',
    author: 'Mindfront (Sweden)',
    licenceAsStated: 'CC BY 4.0',
    licence: CC_BY_4,
    source: 'http://www.makehumancommunity.org/node/622',
    usedFor: 'Mr. Cheung',
    changes: 'Refitted to the character and decimated; baked into a new texture atlas.',
  },
];

/** CC0 assets: no attribution required, credited anyway. */
export const CC0_ASSETS: readonly { readonly what: string; readonly author: string; readonly source: string }[] = [
  {
    what: 'Universal Base Characters (Standard): bodies of the optional Quaternius cast',
    author: 'Quaternius',
    source: 'https://quaternius.com/packs/universalbasecharacters.html',
  },
  {
    what: 'Base body, shape targets, game rig, skins, eyes, eyebrows, eyelashes, short01/short02/short04 hair and the elegant suit',
    author: 'MakeHuman team / Data Collection AB (MakeHuman system assets, via MPFB 2)',
    source: 'http://www.makehumancommunity.org',
  },
  {
    what: 'ARKit face units (faceunits01 pack), used at low weights for each character\'s resting expression',
    author: 'Mika Suominen',
    source: 'http://www.makehumancommunity.org',
  },
  {
    what: 'Wool trousers, cloth shoes and ballet flats',
    author: 'MargaretToigo (MRT)',
    source: 'http://www.makehumancommunity.org',
  },
];

/** Third-party software shipped in the web client or the game server. */
export const SOFTWARE: readonly { readonly name: string; readonly licence: string; readonly url: string }[] = [
  { name: 'three.js', licence: 'MIT', url: 'https://github.com/mrdoob/three.js' },
  { name: 'React and React DOM', licence: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'React Three Fiber and Drei (pmndrs)', licence: 'MIT', url: 'https://github.com/pmndrs/react-three-fiber' },
  { name: 'Zustand', licence: 'MIT', url: 'https://github.com/pmndrs/zustand' },
  { name: 'howler.js', licence: 'MIT', url: 'https://github.com/goldfire/howler.js' },
  { name: 'Socket.IO (client and server)', licence: 'MIT', url: 'https://github.com/socketio/socket.io' },
  { name: 'Zod', licence: 'MIT', url: 'https://github.com/colinhacks/zod' },
  { name: 'Basis Universal transcoder (Binomial LLC)', licence: 'Apache-2.0', url: 'https://github.com/BinomialLLC/basis_universal' },
];

/** The CC BY credit line, as required by the licences above. Mirrors docs/ASSET_LICENSES.md. */
export const CREDIT_LINE =
  'Shirt, trousers and the 50s updo hairstyle by Elvaerwyn; knitted sweater, oxford and monk-strap shoes by Mindfront (CC BY 4.0); ' +
  'from the MakeHuman community asset library. Modified for Jade Room.';
