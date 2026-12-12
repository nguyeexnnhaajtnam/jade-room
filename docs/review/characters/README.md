# Character lineup: review package (Phase 03B, milestone 2)

**Status: awaiting visual approval.** The automated checks below pass. That shows the assets load,
fit the rig contract, sit and animate without collisions in every seat. It is **not** visual approval.

Every image here is a screenshot of the running game. There is no concept art.
- Production web build (`vite preview`), headed Chrome.
- ANGLE D3D11 on an NVIDIA RTX 3060.
- 1280×800 viewport; 1280×720 for the live gameplay stills and video.
- The game's own renderer, lights and tone mapping, unchanged by this milestone.

Every shot is reproducible:
- [capture_cast.mjs](../../../tools/asset-pipeline/capture_cast.mjs) produces the stills and
  [capture_report.json](capture_report.json).
- [capture_gameplay.mjs](../../../tools/asset-pipeline/capture_gameplay.mjs) produces the live
  four-browser match.

## The cast

| Character | Seat label | Brief | GLB |
| --- | --- | --- | --- |
| Ah Kit 阿傑 | The Youngster | Young, slim; cream vintage shirt with rolled sleeves, black side-parted hair | `ah_kit.glb` |
| Uncle Wah 華叔 | The Uncle | Older, stocky with a belly; thinning grey hair; knitted sweater, wool trousers, cloth shoes | `uncle_wah.glb` |
| Madam Lin 林太 | The Lady | Middle-aged, slender; burgundy brocade cheongsam (generated), dark updo, jade bangle, flats | `madam_lin.glb` |
| Mr. Cheung 張生 | The Boss | Tall, middle-aged; dark suit and tie, swept-back hair, monk-strap shoes | `mr_cheung.glb` |

All four use the same pipeline and shared style:
- the shared [style.json](../../../tools/asset-pipeline/config/style.json), extended by one recipe
  per character;
- the same skin shader, eye asset, hair shading, texture sizes and the same skeleton.

The characters differ in macros and face/body targets:
- age, weight, muscle and height;
- head shape, jaw, cheekbones, eye bags, belly and others.

Each also has its own skin, hair, brows and clothes. Sources and licences are in
[ASSET_LICENSES.md](../../ASSET_LICENSES.md). Several assets are **CC BY** and need an in-game
credit, which is not yet shown (see Limitations).

Ah Kit was rebuilt on the shared style, so his skin, eyes and hair shading match the other three.
His design is otherwise unchanged from milestone 1.

## Shot index

| Folder | Shots |
| --- | --- |
| `ah_kit/`, `uncle_wah/`, `madam_lin/`, `mr_cheung/` | `standing_front`, `standing_side`, `standing_rear`, `standing_threequarter`, `standing_face` (close-up), `seated_idle_front`, `seated_idle_profile`, `tile_interaction` (discard clip frozen at 42%) |
| `group/` | `lineup_front`, `lineup_threequarter` (same light, standing), `seated_table_room`, `seated_table_overview` (all four seated) |
| `gameplay/` | `seat{0..3}_<name>_third_person` (default camera from each seat), `tactical_camera`, `hands_tiles_<name>` (hands at the tiles, one per character), `live_seat{0..3}_<name>` (live four-browser match, each player's own view), `gameplay_ah_kit_seat.webm` (60 s live match recorded from the host browser) |
| `comparison/` | `before_placeholder_*` vs `after_production_*` (lineup, room, gameplay), `ah_kit_only_previous_milestone_gameplay` |

Notes on the shots:
- The `hands_tiles_*` and `tile_interaction` shots use the lobby table. It shows the wall but no
  hand tiles, so the hands are at the wall. The `live_seat*` stills and the video show real hands
  with real tiles.
- In third-person views the nearest body (the player's own) fades. This is the existing gameplay
  readability feature from Phase 01, not something added to hide problems. The review shots from
  other angles show every body fully opaque.

## Asset statistics

All four use KTX2 textures and Meshopt geometry compression. Skin and cloth textures are
2048²; hair is 1024². Colour textures are ETC1S; normal maps and ORM are UASTC with zstd.

| | Ah Kit | Uncle Wah | Madam Lin | Mr. Cheung | Total |
| --- | --- | --- | --- | --- | --- |
| Triangles | 29,042 | 25,842 | 33,923 | 34,372 | 123,179 |
| — skin / cloth / hair | 17,464 / 7,674 / 3,904 | 18,030 / 6,202 / 1,610 | 20,510 / 10,176 / 3,237 | 16,868 / 11,395 / 6,109 | |
| Vertices | 16,877 | 15,311 | 19,349 | 21,528 | 73,065 |
| Bones (34 contract + 18 optional fingers/twist) | 52 | 52 | 52 | 52 | |
| Materials / draw calls per character | 3 | 3 | 3 | 3 | 12 |
| Textures | 7 | 7 | 6 (no cloth normal map) | 7 | 27 |
| GLB bytes | 2,972,416 | 2,642,936 | 2,985,976 | 2,991,084 | **11,592,412** |

Every character is **above the original 10–20k triangle budget**. Most of it is the MPFB skin
mesh, about 17–20k after hidden-skin removal. The skin mesh is not decimated; reducing it is the
main lever if the budget must be met.

## Performance

Measured by `capture_cast.mjs` (see `capture_report.json` → `perf`) under these conditions:
- the same machine (RTX 3060, D3D11), production build and default graphics settings;
- the room camera;
- 10 s of `requestAnimationFrame` intervals per configuration (about 1,650 frames).

`animCpu` is the measured time spent in `CharacterAnimator.update` per frame, for all four
characters together.

| Configuration | Avg FPS | Avg frame | P95 | P99 | Worst | Draw calls | Scene triangles | Textures | Anim CPU / frame |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Placeholders only | 165 | 6.06 ms | 6.2 ms | 6.2 ms | 6.2 ms | 146 | 573,094 | 16 | 0.057 ms |
| Ah Kit GLB only (milestone-1 configuration) | 165 | 6.06 ms | 6.2 ms | 6.2 ms | 6.3 ms | 150 | 619,894 | 25 | 0.058 ms |
| **Full production cast** | 165 | 6.06 ms | 6.2 ms | 6.2 ms | 6.4 ms | 162 | 774,336 | 51 | 0.079 ms |

**How to read this.** All three runs sit at the display's 165 Hz refresh. The GPU finishes well
inside a frame, so the frame times are capped by vsync. They **do not show** how much more the full
cast costs, only that it stays at refresh rate on this machine. Nothing was measured on a low-end
GPU or a laptop. The full cast adds:
- 16 draw calls over placeholders, 12 over Ah Kit only;
- about 201k triangles over placeholders;
- 35 textures;
- about 0.02 ms of animation CPU per frame.

The "Ah Kit only" row uses the current (revised) Ah Kit GLB with three placeholders. That is the
milestone-1 configuration, not the milestone-1 file.

**Load time** was measured in a fresh browser context (cold HTTP cache) from the local preview
server, with the room open:

| | Transfer | Fetch | Bake (clip retarget + contact) | Ready after navigation |
| --- | --- | --- | --- | --- |
| Ah Kit | 2.97 MB | 1,322 ms | 596 ms | 3.0 s |
| Uncle Wah | 2.64 MB | 1,034 ms | 1,871 ms | 5.0 s |
| Madam Lin | 2.99 MB | 787 ms | 511 ms | 5.6 s |
| Mr. Cheung | 2.99 MB | 560 ms | 776 ms | 6.4 s |
| All four | 11.6 MB | | | **6.4 s** |

Placeholders show until each GLB is ready, so the game is playable throughout. Over a real network,
11.6 MB will take longer than this local measurement. Uncle Wah's bake is the slowest (1.9 s); the
cause has not been profiled.

## Validation

Automated tests ([characterAsset.test.ts](../../../apps/web/src/tests/characterAsset.test.ts)) run
on each GLB:
- Wiring and file size.
- Contract hierarchy and orientation: faces +Z, left is +X, identity rest rotations.
- Skin weights sum to 1.
- All clips and IK followers resolve.
- Seated posture: no sinking into the seat beyond the tolerance, no backrest penetration, soles on
  the floor.
- A mesh-derived collision scan of every clip in **each of the four seats** (16 combinations). It
  checks against the table, rim, chair and neighbours.
- A "four different people" check that compares head height, shoulder width, hip width and vertex
  counts.

Per-character seat postures come from
[postureCalibration.test.ts](../../../apps/web/src/tests/postureCalibration.test.ts) (`JADE_CALIBRATE=1`):

| | hipsY | hipsZ | Seat sink | Back | Soles |
| --- | --- | --- | --- | --- | --- |
| Ah Kit | 0.540 | 0.00 | ≤ 15 mm | 0 | 0 mm |
| Uncle Wah | 0.615 | 0.06 | ≤ 15 mm | 0 | 0 mm |
| Madam Lin | 0.590 | 0.02 | ≤ 15 mm | 0 | 0 mm |
| Mr. Cheung | 0.575 | 0.00 | ≤ 15 mm | 0 | 0 mm |

The seat sink models cushion compression, measured as 13.6–14.3 mm. The seated pose itself, the
hands on the tiles and the clip timing are the existing procedural IK clips. They are shared by all
four characters and adapted per body.

Regression results for this milestone are in [docs/testing.md](../../testing.md).

## Limitations

These are known and visible in the shots. None are hidden by transparency or by removing geometry
that should be seen:
- **No facial animation.** Faces are static: no blinking, expressions or lip movement.
- **Uncle Wah's hair.** The thinning is an alpha mask on a short hair card. Up close, and in the
  seat-0 live view, its edges are hard and speckled rather than soft.
- **Uncle Wah's trousers** still show a small fold at the crotch when standing.
- **Madam Lin's cheongsam** is generated (a loft of body cross-sections):
  - the cap sleeves are a little bulky and show a small step at the shoulder edge;
  - the bust is bridged flat;
  - the satin is quite glossy;
  - it has no cloth simulation; the skirt follows the thighs through skinning.
- **Ah Kit's shirt pockets** read as raised pads.
- **Mr. Cheung's hair** is a swept-back pompadour from the available CC BY asset, not a true
  flat slick-back.
- **Clips are shared.** All four use the same procedural IK clips, adjusted per body. There are no
  per-character mannerisms and no motion capture.
- **Triangle counts** (26–34k each) are above the original 10–20k budget.
- **The CC BY credit is not yet shown in-game.** The attributions are in
  [ASSET_LICENSES.md](../../ASSET_LICENSES.md), but an in-game credits screen is needed before
  release.
- **Lighting and environment** are the unchanged placeholder room. They are out of scope for this
  milestone, and the characters were not tuned to any future lighting.
- **The performance figures** are capped by vsync on one fast desktop GPU (see above).
