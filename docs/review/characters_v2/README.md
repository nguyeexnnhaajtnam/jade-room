# Character quality pass: review package

**Status: awaiting a new visual review. The characters are NOT visually approved.**

This pass responds to the "Character quality review & refinement" verdict:
- scores: Ah Kit 53, Uncle Wah 46, Madam Lin 42, Mr. Cheung 62;
- the main criticism: generic MakeHuman mannequins.

The automated tests pass (see below). That shows the assets load, fit the rig contract, sit and
animate without collisions. It does not show that they look good.

All images are screenshots of the running game. There are no concept images.
- Production build, headed Chrome, ANGLE D3D11, NVIDIA RTX 3060.
- `before/` is captured from commit `c8a5135`: the review studio with the previous assets and
  animation.
- `after/` is captured from the current commit.

Both sets use the same script: [capture_characters.mjs](../../../tools/review/capture_characters.mjs).
They use the same cameras and the same neutral studio light (`?studio`), and each set has a
`capture_report.json`.

## What to look at first

| File | What it shows |
| --- | --- |
| `comparison/<id>_before_after.png` | One sheet per character, top row before, bottom row after: portrait, face 3/4, front, side, seated 3/4, discard frame |
| `comparison/group_before_after.png` | Identical-light lineup front and 3/4, and the four seated at the table |
| `comparison/gameplay_all_seats.png` | The live four-browser match, each player's default view (seats 0–3) |
| `after/video/animation_review.webm` | Clips triggered on all four seats: table view and the player's hands view |
| `after/gameplay/gameplay_ah_kit_seat.webm` | 40 s of a live match, recorded from the host browser |

## Shot index (per set, per character folder)

| Group | Files |
| --- | --- |
| Standing, studio light | `standing_front`, `standing_threequarter`, `standing_side`, `standing_rear`, `standing_portrait`, `standing_face`, `standing_facethreequarter` |
| Seated at the table | `seated_front`, `seated_threequarter`, `seated_profile`, `seated_rear` |
| Hand poses (after only) | `hands_<relaxed\|reach\|pinch\|hold\|place\|release>_<back\|palm>` |
| Pickup / placement frames | `draw_t15 … draw_t85` (7 frames), `discard_t10 … discard_t85` (8 frames) |
| `group/` | `lineup_front`, `lineup_threequarter`, `seated_table` |

The hand-pose shots exist only in `after/`, because the old build had no named hand poses
(fingers were one curl value).

## What changed

### Shared, all four characters

- **Skin.** Roughness 0.52 with low-frequency noise, a fine pore bump baked into a 1024² normal
  map, and lower specular. Before, the skin was uniformly smooth and glossy ("wax").
- **Resting expressions.** Small weights of MakeHuman's CC0 ARKit face units (see
  [ASSET_LICENSES.md](../../ASSET_LICENSES.md)), so faces are no longer neutral:
  - Madam Lin: a faint smile;
  - Mr. Cheung: lowered brows and pressed lips;
  - Uncle Wah: tired lids;
  - Ah Kit: a slight squint.
- **Cloth.** Rougher fabrics, lower specular, fold bands baked into the normal maps (shirt
  elbows and waist, trouser knees, jacket, cheongsam waist and lap).
- **Cut-out cards.** Hair, brows and lashes are rendered with alpha-to-coverage: softer edges
  and less stair-stepping.
- **Hands.** Explicit hand poses replace the single finger-curl value:
  - the poses are `relaxed`, `restTable`, `reach`, `pinch`, `hold`, `place`, `release`, `fist`,
    `chin` and `present`;
  - each pose sets every finger joint, with graded curl from index to little finger;
  - the thumb is posed separately, with opposition (roll toward the fingers) for pinch and hold;
  - draw and discard are keyed through reach → pinch → hold → place → release, and each
    intermediate frame was checked as a still (`draw_t*`, `discard_t*`).
- **Idle posture differs per character:** shoulder set, head tilt, torso turn, how much they
  look around, and how much the resting fingers curl.
- **Gameplay light** (not used in studio shots): a warm, low point light over the table works
  as table bounce, so seated faces are lit from below as well as from the lamp.

### Per character

| Character | Changes |
| --- | --- |
| Ah Kit | Hair swapped to `short02`, pulled toward the scalp (less helmet). Patch pockets smoothed flat; before, they stood off the chest. Shirt fold bands. Warmer skin. Rest hands curl more (a restless young player). |
| Uncle Wah | Smaller belly with less tone, which removes the "pregnant" look of the stomach target. Older face (age target and eye bags). Hair thinned more at the front and crown, grey, tightened to the scalp. Grey brows. Lower sweater noise. Darker trousers with knee folds. Left hand rests on his lap; slumped shoulders, head tilt. |
| Madam Lin | **Set-in sleeves** replace the grown-on cap sleeves that read as rigid shoulder armour. The silk is rougher and much less glossy, with fold bands at the waist and lap. Smile expression. Raised, composed posture. |
| Mr. Cheung | Hair swapped to `short01`, slicked back and recoloured (the old hair had a heavy fringe volume). Older face (age, eye bags), stern expression, slightly broader shoulders. Matte suit fabric with folds. Upright, still idle posture. |

## Asset statistics

All four keep the same 52-joint skeleton (34 contract and 18 finger joints). Polygon counts were
not reduced.

| Character | GLB before | GLB after | Triangles before → after | Vertices after | Textures (KTX2) |
| --- | --- | --- | --- | --- | --- |
| Ah Kit | 2.97 MB | 3.24 MB | 29,042 → 29,052 | 16,874 | skin albedo/ORM 2048, **skin normal 1024 (new)**, cloth albedo/ORM/normal 2048, hair 1024 |
| Uncle Wah | 2.64 MB | 2.93 MB | 25,842 → 25,850 | 15,322 | same as Ah Kit |
| Madam Lin | 2.99 MB | 3.65 MB | 33,923 → 36,530 (sleeves) | 20,778 | skin 2048 + normal 1024 (new), cloth albedo/ORM 2048, **cloth normal 1024 (new)**, hair 1024 |
| Mr. Cheung | 2.99 MB | 3.61 MB | 34,372 → 30,479 (different hair asset) | 18,557 | same as Ah Kit |

Source, licence and rig details of every asset:
- [ASSET_LICENSES.md](../../ASSET_LICENSES.md);
- `tools/asset-pipeline/build/<id>/provenance.json`;
- `tools/asset-pipeline/build/<id>/asset_report.json`.

The ASSET_LICENSES document also lists the assets tried and rejected in this pass:
- `short03`: its fringe covers an eye;
- `cortu`: broken cards;
- `maxwell`: spiky;
- `culturalibre_05`: fringe.

## Gameplay camera

The default third-person camera was left unchanged. Lower or more central angles were tried.
Each one put the player's own head in the middle of the frame, which is worse for play than the
current framing.

What the gameplay stills show:
- From every seat the player's own character fills about a fifth of the frame on one side. In
  seat 1, Uncle Wah's head is between the camera and the table.
- When the head is in the line of sight to the table, the existing occlusion fade makes it
  partly transparent, visible in `live_seat1_uncle_wah`. This fade is temporary and depends on
  the camera. The character is not permanently transparent, and the fade is not a collision fix.
- A proper fix is a per-seat camera offset or a shoulder-camera option. That is a game-camera
  design decision and was **not** made in this pass.

## Tests run on this state

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm test` (unit, character asset, seating, collision at all four seats for every clip, cast) | 214 passed, 5 skipped, 0 failed |
| `playwright --project=protocol` (four Socket.IO clients, full match) | passed |
| `playwright --project=visual` (four Chrome pages, GPU: ANGLE D3D11) | passed (1 match, 1.0 min; diag recorded one `click:failed` step for the Cy bot; the match still completed) |
| Capture scripts | before: 107 shots, 0 errors; after: 155 shots, 0 errors |

An earlier version of the Uncle Wah lap pose made the browser pose bake take about 9 s instead
of about 2.6 s, because the contact resolver kept iterating on an arm that collided with the
table. The pose was fixed. Timeouts were not raised.

Passing tests are **not** evidence that the characters meet the visual target.

## Limitations

These need better source assets or manual modelling. The MPFB pipeline cannot reach them by
parameters alone.

1. **Faces are still MakeHuman faces.** Expressions and age targets change the mood, not the
   underlying topology and proportions. Distinctive, characterful faces need sculpted head
   meshes (or face shape keys authored by hand) and hand-painted or scanned skin textures.
2. **No subsurface scattering.** The skin is a baked albedo with roughness. It looks less
   waxy than before but is not a skin shader.
3. **Hair is stock MakeHuman cards**, recoloured and pulled toward the scalp. Real hairlines,
   flyaways and Uncle Wah's thinning pattern need custom hair cards.
4. **Folds are normal-map only.** The silhouettes of the shirts, sweater, suit and cheongsam do
   not change. On Madam Lin's hem the fold bands read as stripes in close shots.
5. **Shoulder skinning.** Shirt and jacket shoulders bulge when the arm is raised (discard and
   draw frames). This comes from MPFB auto-weights and needs weight painting or corrective shape
   keys.
6. **No tile is attached to the hand** in the clips. The hand mimes the pickup.
7. **Colours.** Under the neutral studio light, Ah Kit's cream shirt reads greyish, and Uncle
   Wah's brows are still darker than his hair.
8. **The gameplay camera obstruction is documented, not solved** (see above).

## Reproduce

```sh
npm run build -w @jade/web
node tools/review/capture_characters.mjs after                       # this set
WEB_DIR=<checkout of c8a5135>/apps/web node tools/review/capture_characters.mjs before
npm run build -w @jade/server
node tools/asset-pipeline/capture_gameplay.mjs docs/review/characters_v2/after/gameplay 40
```

Single shots use URL switches:
- `?studio&inspect=standing&who=madam_lin&shot=portrait`
- `?studio&inspect=standing&who=ah_kit&shot=hand&hand=pinch&side=R`

See [inspectParams.ts](../../../apps/web/src/inspect/inspectParams.ts) for the full list.
