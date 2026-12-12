# Testing

Jade Room has four test layers. Each layer runs from the repository root.

| Layer | Command | What it covers |
| --- | --- | --- |
| Domain (rules, engine) | `npx vitest run --project packages` | Tiles, walls, claims, winning hands, faan, payments, match flow, properties |
| Server integration | `npx vitest run --project server` | Real Socket.IO server with 4 `socket.io-client` clients; sessions, rooms, commands, timeouts, reconnection, restart recovery |
| Web unit | `npx vitest run --project apps/web` | Table model mapping, layout, stores, animation clips, arm/table collision scan |
| End to end | `npm run test:e2e` | 4 browser contexts play a full match through the built client and server |

`npm test` runs the first three layers together. `npm run typecheck` checks every workspace.

## Determinism

- **Engine:** the engine is a pure reducer, and tests build walls tile by tile
  (`packages/game-engine/test/helpers.ts`). Property tests use `fast-check` with seeded walls.
- **Server:** integration tests start the server with `seededRng(42)`. The `timeScale` option
  shrinks every deadline, so turn, claim, grace and abandonment timers run in milliseconds.
- **End to end:** the e2e server starts with `JADE_TEST_DEALS=rotating-win`. In every hand, the
  seat after the dealer holds a ready hand and draws its winning tile, so a one-round match
  always ends in four hands. Production never sets this variable; the server logs a warning when
  it is set.

## Running the end-to-end test

```sh
npm run test:e2e                                # Playwright's bundled Chromium, SwiftShader
E2E_CHANNEL=chrome npm run test:e2e             # use the installed Chrome
E2E_GL_ARGS="--use-angle=d3d11 --ignore-gpu-blocklist --enable-gpu" E2E_CHANNEL=chrome npm run test:e2e
```

Four WebGL pages on software rendering (SwiftShader) can be slow enough to drop sockets.
Use the GPU arguments on a machine with a GPU.

The pages load with `?quality=low` and the test drives the game through `window.__jade` (the
`&debug` hook). It does not click on canvas pixels. It finds each hand tile's screen position
from the 3D scene, so selection and discard use the real pointer path.

The test checks:
- Lobby flow through the invite link.
- A full match: discards, self-drawn wins and continue votes.
- Reloading one player mid-match and recovering their seat from the stored token.
- The final score panel; a screenshot is saved to `test-results/e2e-match-result.png`.
- Every `game:update` and `game:snapshot` frame received by each page, scanned for hidden-state
  keys (`wall`, other players' `hand`).

## Last recorded results (2026-12-12, Phase 03B milestone 2: four production characters)

`npm run typecheck` is clean. `npm run build` (typecheck, then web and server) succeeds.

Total `npm test` (third run; see the note below): **206 passed, 5 skipped** across 16 files (+1 skipped file).

| Layer | Result |
| --- | --- |
| Domain | 99 passed (game-engine 35, rules-hkos 60, shared 4) |
| Server | 22 passed, 1 skipped (PostgreSQL test needs `DATABASE_URL`) |
| Web | 86 passed, 4 skipped (`postureCalibration` runs only with `JADE_CALIBRATE`). `characterAsset` 35: per-GLB contract, skin weights, clips, seated posture and the mesh-derived collision scan of all four characters in all four seats |
| E2E, GPU (Chrome, D3D11 ANGLE, RTX 3060) | 3 runs: **2 passed** (1.6 min each), **1 failed**: "match should finish" after 200 s, then the 240 s test timeout. The cause was not determined; the two later runs on the same build passed |
| E2E, SwiftShader (Playwright default GL) | **Failed**: 240 s timeout, as in all three Phase 03B.1 runs with the Ah Kit-only build. Not attributed to the new assets |

Notes:
- **Intermittent vitest load error.** The first two `npm test` runs failed to load every file in the
  `packages` and `server` projects: "Vitest failed to find the current suite / runner", 0 tests
  ran in those files. Web tests passed in both. Running those projects alone, and the third full
  run, passed with no code change. This error also appeared once in Phase 03B.1. Only one vitest
  copy is installed. The cause is not known; it is not a test failure, but it is recorded here
  rather than hidden.
- The four-character review captures and the performance report are in
  [review/characters](review/characters/README.md).

## Vitest drive-letter issue (root cause, Phase 03A.1)

**Symptom.** Every file in the `packages` and `server` projects failed with "Vitest failed to find
the current suite" (or "… the runner") and ran 0 tests. The `web` project passed. It came and went.

**Root cause (reproduced deterministically).** On Windows, the failure depends only on how the
drive letter of the working directory is spelled when Vitest starts:

| Start Vitest from | `--project packages` | full `npm test` |
| --- | --- | --- |
| `d:\jaderoom` (lower-case, as the editor reports the workspace) | 7/7 files fail | 10 files fail, 86 passed / 4 skipped (the exact earlier signature) |
| `D:\jaderoom` | 7/7 pass | 206 passed / 5 skipped |

A probe test printed the paths inside a worker. The worker loaded Vitest from
`d:\jaderoom\node_modules\vitest\…`, while the test file's `import 'vitest'` resolved to
`file:///D:/jaderoom/node_modules/vitest/dist/index.js`. Node's ESM cache keys modules by URL, so
the test file got a second Vitest instance with no runner attached.
- A single file with `--no-file-parallelism` fails the same way. That rules out concurrency,
  shared resources, lifecycle hooks and test order.
- Only one Vitest install exists: `node_modules/vitest` 5.1.2, with no nested copies.
- Why the `web` project is unaffected was **not** established. Its probe resolves `vitest` to the
  same upper-case URL and passes.

**Fix.** `npm test` and `npm run test:watch` run [scripts/vitest.mjs](../scripts/vitest.mjs). It
starts Vitest from the repository root with an upper-case drive letter, passes every argument and
the exit code through, and retries nothing.
- After the fix: 5 consecutive full runs started from `d:\jaderoom` (2026-12-12) each gave 206
  passed, 5 skipped, 0 failed.
- Running `npx vitest` directly from a lower-case drive path can still fail. Use `npm test`.

## Rules compliance matrix

Rule IDs come from [`ruleset.md`](ruleset.md). As §15 there says, a rule counts as implemented only
when a passing automated test is listed here. Abbreviations:

- `engine` = `packages/game-engine/test/engine.test.ts`
- `rules` = `packages/game-engine/test/rules.test.ts`
- `prop` = `packages/game-engine/test/property.test.ts`
- `ex` = `packages/rules-hkos/test/examples.test.ts`
- `ovl` = `packages/rules-hkos/test/overlap.test.ts`
- `pat` = `packages/rules-hkos/test/patterns.test.ts`
- `rng` = `packages/shared/test/rng.test.ts`
- `mp` = `apps/server/test/multiplayer.test.ts`
- `web` = `apps/web/src/tests/tableModel.test.ts`

| Rule | Status | Tests |
| --- | --- | --- |
| R-TILE-1 | ✅ | rules "R-TILE-1: 144 tiles …" |
| R-TILE-2 | ✅ | prop "never violates tile conservation …"; engine "rejects a wall that is not a permutation …" |
| R-TILE-3 | ✅ | pat "B-OWN-FLOWER is awarded" (South seat with flower 2); ovl "all four flowers replaces own flower" |
| R-SEAT-1 | ✅ | rules "R-SEAT-1/R-SEAT-3 …" |
| R-SEAT-2 | ✅ (see note 1) | rng "secureRng draws from crypto.getRandomValues", "… rejects out-of-range draws …", "… roughly uniform over seats …" |
| R-SEAT-3 | ✅ | rules "R-SEAT-1/R-SEAT-3 …" |
| R-SEAT-4 | ✅ | engine "prevailing wind advances only when the dealership returns to the initial dealer" |
| R-WALL-1 | ✅ (see note 1) | engine "rejects a wall that is not a permutation …"; rng "shuffled returns a permutation …" |
| R-WALL-2 | ✅ | engine "exhaustive draw leaves the dead wall …"; rules "HKOS_V1 defaults match the specification" |
| R-WALL-3 | ✅ | rules "R-WALL-3: if nobody claims the last discard …"; engine "exhaustive draw leaves the dead wall …" |
| R-WALL-4 | ✅ | rules "R-WALL-4: when a replacement draw finds the wall empty, the hand ends in an exhaustive draw" (reached by **legal play** from a controlled wall: 7 kongs after the last live draw, then 8 bonus tiles); rules "a kong is not offered at all once the wall is empty" (guard). A mutation check, removing the `endExhaustive` call, makes the first test fail. The old note "cannot be reached by legal play" was wrong |
| R-DEAL-1 | ✅ | engine "deals 14 to the dealer and 13 to the others …" |
| R-DEAL-2 | ✅ | engine "R-DEAL-2: replaces bonus tiles dealt into a hand from the tail" |
| R-TURN-1 | ✅ | rules "R-TURN-1 …" |
| R-TURN-2 | ✅ | prop "bonus tiles drawn during play are exposed and replaced (R-TURN-2)"; engine "chow is taken when the pong player passes …" (normal draw) |
| R-TURN-3 | ✅ | engine "self-drawn win …", "concealed kong is hidden …", "added kong completes …" |
| R-TURN-4 | ✅ | rules "R-TURN-4 …"; engine "pong beats chow regardless of response order" |
| R-TURN-5 | ✅ | rules "R-TURN-5: several kongs in one turn …" |
| R-MELD-CHOW | ✅ | engine "only the next player may chow; any player may pong" |
| R-MELD-PONG | ✅ | engine "only the next player may chow; any player may pong" |
| R-MELD-KONG-EXPOSED | ✅ | engine "exposed kong from a discard draws a replacement from the tail" |
| R-MELD-KONG-CONCEALED | ✅ | engine "concealed kong is hidden from opponents until the hand ends" |
| R-MELD-KONG-ADDED | ✅ | engine "added kong completes with a replacement draw …"; rules "R-MELD-KONG-ADDED: a discard can never be added to an exposed pong" |
| R-CLAIM-1 | ✅ | engine "only the next player may chow …"; mp "claims resolve by rule priority … responses stay private" |
| R-CLAIM-2 | ✅ | engine "RESOLVE_CLAIMS treats missing responses as passes"; mp "an unanswered claim window times out as passes …" |
| R-CLAIM-3 | ✅ | engine "pong beats chow …", "win beats pong …"; mp "claims resolve by rule priority, not arrival order" (both orders) |
| R-CLAIM-4 | ✅ | engine "multiple win claims: the first claimant after the discarder wins, in any arrival order" |
| R-CLAIM-5 | ✅ | rules "R-SEAT-1/R-SEAT-3 …"; engine "chow is taken when the pong player passes …" (all pass → next seat draws) |
| R-CLAIM-6 | ✅ | rules "R-CLAIM-6: the last discard can still be claimed" |
| R-ROB-1 | ✅ | engine "added kong can be robbed; the declarer pays as discarder" |
| R-ROB-2 | ✅ | engine "added kong can be robbed; the declarer pays as discarder" |
| R-ROB-3 | ✅ | rules "an exposed kong claimed from a discard cannot be robbed", "a concealed kong cannot be robbed" |
| R-WIN-1 | ✅ | ovl "accepts standard, seven pairs and thirteen orphans …", "accounts for declared kongs (14 + k tiles)" |
| R-WIN-2 | ✅ | ovl "R-WIN-2: seven pairs need seven different pairs" |
| R-WIN-3 | ✅ | ovl "accepts standard, seven pairs and thirteen orphans …"; ex "3: thirteen orphans …" |
| R-WIN-4 | ✅ | ovl "R-WIN-4: …" (2 tests); ex "4: … fails the minimum"; engine "R-WIN-4: a hand below the minimum faan is never offered a win" |
| R-WIN-5 | ✅ | ovl "R-WIN-5: picks the decomposition with the most faan" |
| R-WIN-6 | ✅ | ex "1: … by discard …"; engine "win beats pong …" |
| R-WIN-7 | ✅ | engine "self-drawn win …", "dealer stays on a dealer win (Heavenly Hand) …" |
| §8 faan table | ✅ | pat "has a test case for every pattern id" plus one test per pattern; ovl overlap and exclusion tests; ex worked examples 1–5 |
| R-PTS-1 | ✅ | ovl "half-spicy and full schedules" |
| R-PAY-1 | ✅ | ex "1: … discarder pays 24"; ovl "payments are zero-sum and paid by the right players" |
| R-PAY-2 | ✅ | engine "self-drawn win: each opponent pays half (R-PAY-2)"; ex "2: … each pays 48" |
| R-PAY-3 | ✅ | engine "added kong can be robbed; the declarer pays as discarder" |
| R-PAY-4 | ✅ | ovl "payments are zero-sum …"; engine "dealer stays on a dealer win …" (score sum 0) |
| R-PAY-5 | ✅ | engine "exhaustive draw leaves the dead wall, pays nothing and keeps the dealer" |
| R-MATCH-1 | ✅ | engine "exhaustive draw … keeps the dealer", "dealer stays on a dealer win …" |
| R-MATCH-2 | ✅ | engine "prevailing wind advances only when …" (dealer passes 2→3→0→1→2) |
| R-MATCH-3 | ✅ | engine "prevailing wind advances only when …" |
| R-MATCH-4 | ✅ | engine "… the match ends after the configured rounds"; web "match ranking (R-MATCH-4)" |
| R-MATCH-5 | ✅ | rules "R-MATCH-5: scores may go negative and play continues" |
| §13 settings | ✅ | mp "turn and claim deadlines apply the fixed timeout policy …", "after the grace period a disconnected player is marked away …" |

**Note 1:** the tests show that `secureRng` uses the platform CSPRNG without modulo bias, and that
the shuffle is a permutation. That production code uses `secureRng` is checked by code review
only: `createGameServer` falls back to `secureRng()` when no `rng` is injected, in
`apps/server/src/server.ts`.

**Summary:** all 49 rule IDs have a passing automated test. HKOS_V1 is still **not** claimed to be
fully compliant. The explicit exclusions are listed in `ruleset.md` §12.

## Multiplayer and security properties

| Property | Test |
| --- | --- |
| Identity comes from the socket session; a forged token gets a fresh identity | mp "a second tab with the same session replaces the first; a forged token gets a fresh identity" |
| Out-of-turn, forged, system-only, malformed, wrong-match and stale commands are rejected; duplicate `actionId` applies once | mp "rejects out-of-turn, forged, system, malformed, wrong-match and stale commands …" |
| No hidden tiles in any frame | `assertNoLeaks` runs on every frame in mp; prop "… never leaks hidden tiles …"; e2e frame scan |
| Host has no extra information | the host gets the same `PlayerView` projection as everyone; asserted through `assertNoLeaks` for all 4 clients |
| No bots; the timeout policy never claims or wins | mp "turn and claim deadlines apply the fixed timeout policy (no bots, never claims)", "an unanswered claim window times out as passes …" |
| Seat recovery only with the session token | mp "reconnects with the session token mid-claim-window …"; e2e mid-match reload |
| Kicked guests cannot rejoin; the room is full at 4 | mp "the host can kick before the start …", "four guests fill a room; a fifth is rejected …" |
| Rate limiting and payload validation | mp "rejects malformed payloads and rate-limits floods" |
| Restart recovery | mp "recovers rooms and matches after a server restart" (memory repo); `lifecycle.test.ts` PostgreSQL test (skipped without `DATABASE_URL`) |
| Abandoned match is paused, not autoplayed | `lifecycle.test.ts` "pauses a match when every player is away …", "a returning player resumes a paused match" |
