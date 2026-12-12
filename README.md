# Jade Room 翡翠廳 — Phase 02: online multiplayer

Jade Room is a browser-based, third-person 3D mahjong parlour set in 1990s Hong Kong. **Four human
players** meet in a private room and play complete Hong Kong mahjong matches against each other,
using the **HKOS_V1** ruleset ([docs/ruleset.md](docs/ruleset.md)). Each player sees the table over
their own character's shoulder.

- **Rooms:** private rooms with a 6-character code and an invite link (`/?room=CODE`). Guest
  identities, no account needed.
- **Lobby:**
  - Choose your seat and character (Ah Kit, Uncle Wah, Madam Lin, Mr. Cheung), then mark ready.
  - The host can kick before the start and change timers and rounds.
- **Authoritative server:** claim windows with server deadlines, chow, pong, three kinds of kong,
  robbing a kong, flowers and seasons, the full faan table with an explanation of every hand,
  dealer continuation, prevailing-wind rounds and a final ranking.
- **Reconnection:**
  - Reload or lose the network and you rejoin your seat with your stored session token.
  - Disconnected players get short fixed timeouts, never a bot.
  - A server restart recovers rooms when PostgreSQL is configured.
- **Points only.** There is no real-money play of any kind.

> **Status:** see [Known limitations](#known-limitations) and the rules compliance matrix in
> [docs/testing.md](docs/testing.md). All 49 rule IDs in the specification have passing automated tests
> (R-WALL-4 since Phase 03A.1). HKOS_V1 is still **not** claimed as fully compliant: the ruleset
> leaves out several common rules (ruleset §12), and the tests check this specification only. **Tile art, textures, sounds and the room are
> procedurally generated placeholders** ([docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md)). All four
> characters are production GLBs built by [tools/asset-pipeline](tools/asset-pipeline/README.md); the
> lineup is **awaiting visual approval** ([docs/review/characters](docs/review/characters/README.md)).
> The procedural bodies remain as the loading fallback.

Further documentation:
- [docs/architecture.md](docs/architecture.md): system design, workspaces, invariants, configuration.
- [docs/multiplayer-protocol.md](docs/multiplayer-protocol.md): every Socket.IO message, versions,
  deadlines, reconnection.
- [docs/ruleset.md](docs/ruleset.md): the HKOS_V1 rules, with IDs.
- [docs/testing.md](docs/testing.md): test layers, how to run them, compliance matrix.

---

## Quick start

Requirements: Node.js ≥ 22 (developed on Node 24) and a WebGL 2 browser.

```bash
npm install
npm run dev:server   # game server on http://localhost:8080 (in-memory state)
npm run dev          # web client on http://localhost:5173 (proxies /socket.io to :8080)
```

Open `http://localhost:5173` and create a room. Then open the invite link in three more browser
windows or profiles; each window is one player. One browser profile shares one session token,
so use separate profiles or private windows for separate players on one machine.

| Command | What it does |
| --- | --- |
| `npm test` | Vitest: domain, server integration and web unit tests |
| `npm run typecheck` | Type-checks every workspace |
| `npm run build` | Type-check, then build the web client (`apps/web/dist`) and the server bundle (`apps/server/dist`) |
| `npm run test:e2e` | Playwright: 4 browser contexts play a full match ([docs/testing.md](docs/testing.md)) |
| `node apps/server/dist/main.js` | Production server: serves `apps/web/dist` and the game on one port |

### Deployment

The repository includes a multi-stage `Dockerfile` (a single container serving the client, the
game and `/healthz`) and a `docker-compose.yml` that adds PostgreSQL:

```bash
docker compose up --build            # http://localhost:8080
```

The environment variables are listed in [docs/architecture.md](docs/architecture.md#configuration):
`PORT`, `HOST`, `DATABASE_URL`, `STATIC_DIR`, `CORS_ORIGIN`. Run the server behind a TLS-terminating
reverse proxy that supports WebSockets. It is a single process with no horizontal scaling (see
the architecture doc).

**Client URL parameters:**
- `?room=CODE`: join a room.
- `?quality=low|medium|high`: graphics preset.
- `?fps=N`: frame cap.
- `?debug`: exposes `window.__jade` for automation.

## Controls

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Highlight a tile | hover over your hand | — |
| Select a tile (it rises) | click it | — |
| Discard selected tile | click it again, or press **Discard** | Space / Enter |
| Clear selection | — | Esc |
| Claim / declare | the action buttons that appear (Chow, Pong, Kong, Win, Pass) | — |
| Look around (limited) | drag (mouse or one finger) | Arrow keys |
| Zoom (limited, smooth) | wheel / pinch | + / − |
| Reset camera | **Reset** button | R |
| Elevated tactical camera | **Tactical** button | T |
| Performance overlay | **Stats** button | F2 |

Only buttons for actions the server says are legal for you right now appear. A countdown shows the
server deadline. The **Rules** button in the top bar opens a rules and faan reference.

### Match flow
1. **Deal:** the server shuffles with a CSPRNG and picks the first dealer at random. Bonus tiles
   are exposed and replaced automatically.
2. **Your turn:** draw (automatic), then discard, declare a kong, or win by self-draw.
3. **Claim window:** after each discard, eligible players can claim (win > pong/kong > chow) or pass
   until the deadline. Responses stay private, and arrival order never matters.
4. **Hand end:** the hand result shows every faan pattern, the exclusions, the base points and who
   paid whom. Everyone presses **Continue**; otherwise the next hand starts at the deadline.
5. **Match end:** after the configured number of wind rounds, the final ranking is shown. Ties
   break by seat order from the first dealer.

---

## Architecture

```
apps/web/          Vite + React + R3F client
  src/net/         Socket store, PlayerView → TableModel mapping, event → animation director, ranking
  src/ui/          Menu, lobby, game HUD, hand/match results, rules reference, overlays
  src/scene/ …     3D parlour, characters, animation, camera, tiles (Phase 01 systems)
apps/server/       Socket.IO game server: sessions, rooms, deadlines, persistence, HTTP entry
packages/shared/        Seat type, CSPRNG and seeded RNG
packages/rules-hkos/    HKOS_V1 tiles, hand analysis, faan, points, payments
packages/game-engine/   Pure match reducer, legal actions, projection, timeout policy
packages/game-protocol/ Zod schemas and message types
```

See [docs/architecture.md](docs/architecture.md) for the full design.

### Key design decisions

- **The server is authoritative.** Clients send intents (`game:action` with an `actionId` and the
  expected state version). The server validates them, applies them through the pure engine,
  persists, and then sends each player its own projected view. No client, not even the host's,
  ever receives other players' concealed tiles or the wall order.
- **Animations decorate; they never gate.** The table always shows the latest server state at
  once, and server events only trigger fire-and-forget character clips, tile flights and sounds.
- **Each player sits at visual seat 0.** Logical seats are rotated per viewer, so everyone gets
  the over-the-shoulder view of their own character.
- **Game state is kept apart from visual state.** The table model comes only from the server view.
  Hover, selection and per-tile positions live in `interactionStore` and `PlayerHand`. Discard flight
  paths live in `stores/visualStore.ts`. They are read imperatively inside the render loop, so an
  animation never re-renders React.
- **Tiles are instanced and share one set of resources.** Every tile on the table uses one merged
  `BufferGeometry` (ivory front layer, jade back layer, face quad) and one `MeshStandardMaterial`
  backed by a canvas atlas (42 tile faces: 34 playing tiles, 4 flowers, 4 seasons). A per-instance `instanceUvOffset` attribute is injected into the
  vertex shader, so each group is a single draw call: the wall (144), opponents' hands, discards,
  exposed melds and bonus tiles, and your hand. The client never receives the identity of a
  concealed opponent tile, so it cannot draw it.
- **The camera is not OrbitControls.** `CameraRig` is a damped orbit around a fixed table-side
  target. Each mode (`shoulder`, `tactical`) has its own yaw, pitch and zoom limits. The tactical
  camera stays below the pendant lamp. A portrait FOV boost keeps every opponent in frame.
- **Your own body never hides key information.** Each frame, ray–sphere tests run from the camera
  to your hand, every discard zone and the table centre against your head, neck, chest and shoulder
  bones. When one of those is blocked, your body fades to a ghost and fades back afterwards.

---

## Characters & animation

- **Shared skeleton:** 34 bones (`characters/skeleton.ts`). The bind pose is standing with arms down,
  and every bone's local rotation is identity. Each character builds its own `THREE.Skeleton`, so
  poses and animation states are independent.
- **Production bodies:** each character is a rigged GLB in `public/assets/characters/`
  (Blender + MPFB2, mapped onto the 34-bone contract; see
  [tools/asset-pipeline/README.md](tools/asset-pipeline/README.md)). `GltfCharacterView` bakes the
  same procedural clips onto it with a per-character seated posture (`glbPosture`).
- **Placeholder bodies (loading fallback):** `characters/placeholderBuilder.ts` generates each character as **one
  SkinnedMesh with one material** (vertex-painted). The skin weights blend smoothly across the
  spine, elbows, knees and wrists. Each character uses 5,000–8,000 triangles (enforced by a unit
  test), concentrated in the head, hair, shoulders, arms and hands (five fingers on three finger
  chains), with simpler legs and shoes.
- **Animation controller:** `animation/CharacterAnimator.ts` wraps `THREE.AnimationMixer`, driven by
  the pure state machine in `animationStateMachine.ts`:
  - Rest clips loop. Action clips play once and then return to the current rest clip.
  - Changing the rest clip during an action is deferred until the action finishes.
  - Action priorities decide what can interrupt what.
  - Clips cross-fade between each other.
  - **Breathing** is an always-on **additive** layer.
- **Clips:** `idle`, `breathing`, `lookAtTiles`, `thinking`, `draw`, `discard`, `pong`, `kong`, `win`
  and `lose` all exist. They are **procedural placeholder clips**: keyframed poses authored with
  IK targets (hands on the table, reaching the wall or discard area, hand to chin). They are not
  motion capture. Server events trigger them: draw, discard, pong (also used for chow), kong, win and
  lose. Every clip can be interrupted, and the game state never waits for one. All clips can
  also be previewed from the **Stats** overlay buttons.
- **Contact avoidance (bake time):** before baking, each character gets the table slab, rim, every
  tile row, the walls and the discard zones as boxes in its own space (`characters/tableContacts.ts`).
  After the arm IK runs, probe spheres fitted to the real skinned mesh check for overlap. Slices
  cover the forearm and upper arm, small cells cover the palm and fingers, and joint spheres cover
  blended skin. On any overlap, a small search adjusts the wrist height, depth and pitch and the
  elbow pole (`animation/contacts.ts`, `poseBaker.ts`). Extra in-between keys move along straight
  lines and are resolved the same way. Hands moving between the lap and the table are routed round
  the table edge. A unit test samples every clip and fails if any skinned arm vertex is more than
  2 mm inside the table, rim, tiles or walls.
- **IK:** `animation/ik.ts` defines `IKChain`, `IKGoal` and `IKSolver` plus an analytic two-bone solver
  with a pole vector. Phase 01 uses it to author poses. Each character also has
  `HandAttach_L` / `HandAttach_R` attachment points for future runtime tile pickup.

## Graphics presets & performance

| Preset | DPR range (adaptive) | AA | Shadows | Film grain | Extra lights | Animated window |
| --- | --- | --- | --- | --- | --- | --- |
| Low (mobile default) | 0.6–1.0 | off | off | off | off | static |
| Medium (desktop default) | 0.8–1.5 | on | lamp only, 1024² | CSS overlay | off | on |
| High | 1.0–2.0 | on | lamp only, 2048² | CSS overlay | shrine, door, TV | on |

- **Adaptive DPR:** drei's `PerformanceMonitor` drives the DPR within each preset's range.
- **One shadow-casting light:** only the pendant lamp casts shadows. The rest is cheap fill:
  a hemisphere light, neon spill and a shader fill term on the characters.
- **Baked lighting:** grime, ceiling occlusion and floor occlusion are painted into the wall,
  wainscot and floor textures.
- **Cheap post effects:** there is no post-processing pass. Film grain and vignette are CSS overlays,
  and Low disables the grain.
- **Lazy loading:** the 3D scene chunk is lazy-loaded, so the HUD shell appears first. Production GLBs
  load lazily under `<Suspense>` with Meshopt and KTX2 support (transcoder in `public/basis/`).
- **Hidden tabs:** the render loop stops (`frameloop="never"`) and audio mutes while the tab is hidden.
- **GPU resource disposal:** `useDisposable` frees imperatively created geometries, materials and
  textures on unmount. Every helper is StrictMode-safe (mount → unmount → remount).
- **Dev overlay** (on by default in `npm run dev`, or press **Stats**): FPS, frame time (with worst
  frame), draw calls, triangles, geometries, textures, shader programs and DPR. All of it is read
  from `WebGLRenderer.info`. **No GPU memory figure is shown**, because WebGL cannot measure it.

**Measured on one development machine** (Chrome, ANGLE/D3D11, RTX 3060, 1600×900, DPR 1): about
150 draw calls and 445k triangles per frame on Medium/High (shadow pass included) at 120–165 fps.
Low drops to about 95 draw calls and 223k triangles. These figures are indicative only. The 60 fps
desktop / 30 fps mobile goals are **targets, not guarantees**, and nothing has been profiled on real
mobile hardware yet.

## Testing

See **[docs/testing.md](docs/testing.md)** for the layers, the commands, the deterministic test deals and
the rules compliance matrix. In short:
- **Domain** (`packages/*/test`):
  - Every HKOS_V1 rule ID and every faan pattern.
  - Worked scoring examples.
  - Property tests for tile conservation, no hidden-tile leaks and rejected illegal actions.
- **Server integration** (`apps/server/test`): a real Socket.IO server with four clients. It covers:
  - lobby, kick and full rooms;
  - forged, stale and duplicate commands;
  - claim priority in either arrival order;
  - turn and claim timeouts;
  - reconnection mid-claim and duplicate tabs;
  - away players and abandonment;
  - restart recovery and a full match;
  - static-file hardening.
- **Web** (`apps/web/src/tests`): the view → table mapping, layout, animation clips and the
  arm/table interpenetration scan for all four characters at all four seats.
- **End to end** (`e2e/`): Playwright drives four browser contexts through a whole match,
  including a mid-match reload.

**Debug hooks:** add `?debug` to the URL to expose `window.__jade` (stores, event bus, and the
screen positions of hand tiles) for automated smoke tests. `?cam=yaw,pitch,dist,tx,ty,tz,fov`
overrides the default shoulder camera, which is useful for framing work.

---

## Asset replacement (summary)

The reproducible Blender + MPFB2 build is documented in
**[tools/asset-pipeline/README.md](tools/asset-pipeline/README.md)**, including how to make the next
character. The asset contract is in [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md). In short:

1. Export each character as a rigged, skinned **GLB** that follows the bone names in
   `apps/web/src/characters/skeleton.ts` (or ship your own clips named after `AnimationName`).
2. Compress it with glTF-Transform (Meshopt geometry, KTX2 textures) and place it in
   `apps/web/public/assets/characters/`.
3. Set `glbUrl` and update the `asset` provenance (source and license) for that character in
   `apps/web/src/characters/definitions.ts`. `CharacterSlot` then lazy-loads the GLB, clones it so the seat
   owns its skeleton, and drives it with the same animation controller. Any missing clips are
   reported in the dev console.

## Known limitations

**Multiplayer, rules and operations**
- **HKOS_V1 compliance:** all 49 rule IDs have automated tests. Full compliance is not claimed (see
  the unsupported rules below and docs/testing.md).
- **Unsupported rules** (ruleset §12):
  - False-win penalties (impossible, because illegal wins are rejected).
  - Responsibility (包) rules.
  - Last-discard pattern 河底撈魚.
  - The automatic win with 7 or 8 bonus tiles.
  - Kong payments.
  - Multiple winners on one discard.
  - The discarder-pays-half payment variant.
- **Single process:** no horizontal scaling and no Redis, by design (see the architecture doc).
  With the in-memory store (no `DATABASE_URL`), a restart loses every room.
- **Not verified in this environment:**
  - The PostgreSQL repository has its own integration test, but it is skipped without
    `DATABASE_URL` and has **not been run against a real database**.
  - The Dockerfile and compose file have **not been built**, because no Docker daemon was
    available. The runtime stage was simulated by hand: pinned runtime dependencies, server
    bundle and web build, with `/healthz` and the client served.
  - There has been no deployment to a public host and no testing over real WAN latency.
- **Guests only:**
  - No accounts, so a guest identity lives in one browser profile's `localStorage`.
  - Clearing it loses the seat. Seat recovery deliberately has no other path.
- **Version gaps during claim windows:** private claim acknowledgements mean other players may
  see the version jump without seeing an event. That shows *that* someone responded, but not who
  responded or how.
- **The end-to-end test** needs a GPU-backed browser to run in reasonable time
  (`E2E_CHANNEL=chrome`, `E2E_GL_ARGS`). With software GL, four WebGL pages are very slow. It
  relies on deterministic deals enabled by `JADE_TEST_DEALS`, which is for tests only.

**Visuals and assets**

- **Placeholder art outside the characters.** The four characters are production GLBs awaiting
  visual approval; see [docs/review/characters/README.md](docs/review/characters/README.md) for their
  measured limitations (no facial animation, no in-game CC BY credit screen yet, triangle counts
  above the original 10–20k budget, and others).
  - **Fallback bodies:** the procedural placeholders still show while a GLB streams in.
  - **Animations:** procedural IK-authored keyframes, not motion capture. Their timing is approximate.
  - **Tile faces:** canvas-drawn vector symbols, readable and laid out to HK conventions but not a
    commissioned illustration set. Faces rely on system CJK serif fonts (PMingLiU, Songti, Noto
    Serif TC…), so glyph style varies by OS.
  - **Room, textures and neon:** procedural.
  - **Audio:** synthesised (tile clacks, rain, room hum).
- **Contact handling:** it runs at bake time only. There is no physics, and live cross-fades between
  two clips are not checked, so a brief graze is possible mid-blend. Legs and the torso are not tested.
  Clip baking takes about 0.1 s per character when the scene loads.
- **Animation coupling:** tiles are not physically carried by the characters' hands. Discards use a
  scripted flight timed to the arm motion. Runtime IK for tile pickup is prepared (interfaces and
  attachment points) but not wired up.
- **The player ghost effect** fades the whole body (a single material), not just the blocking part.
- **Compressed assets:** no production GLB or KTX2 assets are bundled. The Meshopt/KTX2 loading path
  is implemented but has not been tested with real assets.
- **Portrait phones:** the camera widens its FOV, but the side opponents are still partly cut off at
  the screen edges. Landscape is the intended mobile orientation.
- **Hardware coverage:** performance has not been profiled on mobile GPUs. WebGPU is not targeted.
- **Exposed melds and bonus tiles** sit in a fixed zone in front of each player. In extreme
  hands (four kongs plus many bonus tiles) they can crowd each other. That zone is not part of
  the characters' contact boxes.
