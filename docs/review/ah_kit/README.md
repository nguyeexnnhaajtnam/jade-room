# Ah Kit: representative character for approval (Phase 03B, milestone 1)

> **Superseded.** This is the milestone-1 review of the earlier Ah Kit build. The current four-character
> lineup, including the revised Ah Kit, is reviewed in [../characters/README.md](../characters/README.md).

Every image in this folder is a screenshot of the running game:
- the production web build in Chrome;
- the game's three.js renderer, with ACES tone mapping and exposure 1.05;
- the parlour's own lights;
- a GPU: NVIDIA RTX 3060 (ANGLE / Direct3D 11);
- 1280×800.

`tools/asset-pipeline/capture.mjs` produced them. None is a Blender render or a concept image.

Files named `after_*` show the new GLB. Files named `before_*` show the procedural placeholder in
the same shot (`?asset=placeholder`).

| Shot | After | Before |
| --- | --- | --- |
| Standing, front | `after_standing_front.png` | `before_standing_front.png` |
| Standing, three-quarter | `after_standing_threequarter.png` | `before_standing_threequarter.png` |
| Standing, side | `after_standing_side.png` | `before_standing_side.png` |
| Standing, rear | `after_standing_rear.png` | `before_standing_rear.png` |
| Face close-up | `after_standing_face.png` | `before_standing_face.png` |
| Seated, profile (on the chair) | `after_seated_profile.png` | `before_seated_profile.png` |
| Seated, front (across the table) | `after_seated_front.png` | `before_seated_front.png` |
| Third-person gameplay view (default camera, HUD hidden) | `after_gameplay.png` | `before_gameplay.png` |
| Room lighting, whole table | `after_room.png` | `before_room.png` |

The standing shots show the bind pose: arms down, 8° out from the body. The table, chairs and
other players are hidden in those shots. They come from a review-only mode (`?inspect=standing`)
that changes no game state.

## Measurements

The asset numbers come from `tools/asset-pipeline/build/ah_kit/asset_report.json`. The runtime
numbers come from `capture_report.json` in this folder.

| | Ah Kit GLB | Brief |
| --- | --- | --- |
| Triangles | **29,427** (skin 17,848 · clothing 7,675 · hair 3,904) | 10–20k: **over budget** (see limitations) |
| Vertices | 17,147 | |
| Bones | 52: the 34 contract bones plus 18 optional finger joints (thumb, index and middle 3rd joints; ring; little finger) | |
| Materials | 3 (skin, clothing, hair; hair is an alpha cut-out) | 1–3 ✔ |
| Textures | skin 2048² (albedo + ORM) · clothing 2048² (albedo + ORM + normal) · hair 1024² (albedo + ORM); KTX2: ETC1S for colour, UASTC + Zstd for data | 1024–2048 ✔ |
| GLB size | **2.99 MB** (raw Blender export 8.06 MB); meshopt geometry + KTX2 textures | |
| Load time | about 3.0 s from GLB request to the character mounted with every clip baked; 3.5 s from page navigation. Local server, in the menu scene, where the other three characters bake their clips at the same moment | |
| Rendering | Gameplay view, 1280×800: **6.1–6.7 ms/frame with the GLB, 6.1–7.4 ms with the placeholder** across runs. No measurable cost on this GPU. Draw calls 150 vs 146; scene triangles 620.7k vs 573.1k (shadow pass included) | |

Weaker GPUs were not measured: no integrated-GPU or mobile machine was available here.

## Animation and collision compatibility

All of the following are checked automatically in `apps/web/src/tests/characterAsset.test.ts`.
That test runs as part of `npm test`.

- **Skeleton contract.**
  - The 34 contract bones are present, with the contract hierarchy.
  - Every rest rotation is identity.
  - The character faces +Z, and its left is +X.
  - Fingers point down at bind, with the thumb forward.
- **Clips.** All 10 procedural clips bake on this skeleton: idle, breathing, lookAtTiles,
  thinking, draw, discard, pong, kong, win and lose.
  - The 18 optional finger joints follow the contract fingers. The ring and little fingers take
    the middle finger's curl; fingertip joints take 70% of it.
  - Before this, a GLB's ring and little fingers would have stayed rigidly straight.
- **Table and tiles, all four seats.**
  - Both chair types are covered: seat 0's chair is offset for the shoulder camera; seats 1–3 are
    centred.
  - The test samples every clip. No arm or hand vertex of the skin or clothing meshes enters the
    table, the rim, the player's own tiles or the tile walls by more than 2 mm.
  - The contact probes are fitted to Ah Kit's real skinned vertices, fingers included.
- **Chair.** In the seated idle pose:
  - the lowest point of the body is at 0.441 m; the seat top is at 0.46 m;
  - the seat cushion compresses by 18 mm (the test allows at most 25 mm);
  - nothing reaches the backrest.
- **Fallback.** A GLB that fails to load falls back to the placeholder. It does not take down the
  scene.

Two pose-baker changes were needed. Both apply to every character, and every placeholder test
still passes.
1. **Mesh probes.** The contact probes now use every skinned mesh of a character, not only the
   first. Ah Kit's sleeves are in the clothing mesh.
2. **Adaptive keys.** Two neighbouring keys could each be clear of the table while the
   interpolation between them was not:
   - The solver may settle the elbow differently at each key. With real-length fingers, the
     movement between those keys swept the thumb 8 mm into a tile.
   - The baker now checks each midpoint between keys. Where the midpoint overlaps the table or
     tiles, it inserts a contact-resolved key.

No body part is hidden or made transparent to pass a collision check. The pipeline removes skin
only where clothing covers it from every outward direction (a ray test).

## Remaining limitations (honest assessment)

1. **The triangle budget is exceeded:** 29.4k against 10–20k.
   - The visible skin (17.8k) is most of it. This includes the face, ears, hands, forearms and
     neck, and MakeHuman's high-poly eyes.
   - The measured frame cost is nil on this GPU. Following "quality first, then optimise from
     measurements", I did not cut detail without a measured need.
   - Ways to reach 20k: low-poly eyes (about −1.5k), decimating the neck and forearms, and a
     lighter hair shell. Each costs some close-up quality. This needs your decision.
2. **No facial animation.** The face shape keys are baked into the mesh: no blinking, no
   expressions. MakeHuman's face rig (`faceunits01`) is installed but not used.
3. **Hairline.** The hair is one alpha-cut shell. Up close (face shot), the front hairline is a hard,
   slightly saw-toothed edge. It has no strand cards and no soft alpha.
4. **Clothing is skinned, not simulated.**
   - Folds come from baked ambient occlusion and a weave texture; there are no modelled wrinkles.
   - Under the strong pendant light, the shirt's chest pockets read as raised pads.
   - The rolled cuffs are a simple band.
5. **Hands at rest.** The resting hand pose is shared with the placeholders: the wrists sit just
   above the table rim, with fingers lightly curled. With real fingers, this reads stiffer than it
   did on the placeholder (see `after_seated_front.png`).
6. **Load time.** About 3 s until Ah Kit is ready. Most of it is the clip baking for all four
   characters, which runs on the main thread. The placeholder is shown until then.
7. **Credits.** The CC BY credit for the shirt, trousers and shoes is not yet shown in the game.
   The shirt and trousers state no CC BY version (`docs/ASSET_LICENSES.md`).
8. **Is MPFB 2 good enough?**
   - At gameplay distance, Ah Kit reads as a believable 1990s Hong Kong young man:
     - East Asian features, a defined jaw, short black hair;
     - a cream shirt with rolled sleeves, tucked into dark belted trousers;
     - oxford shoes.
   - Close up, he is a well-made realistic game character in the style of mid-2010s games, not a
     hand-authored hero character.
   - The face keeps MakeHuman's generic topology and proportions. The stylisation is mostly in
     texture and material: softened detail, grading, warm painted occlusion.
   - If the target is a strongly stylised or hero-quality look, MPFB 2 alone will not reach it.
     That would need hand sculpting of the head, custom hair cards and authored clothing.
