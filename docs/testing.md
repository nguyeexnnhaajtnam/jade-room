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

## Running the end-to-end tests

There are two Playwright projects. Both start the production server
(`node apps/server/dist/main.js`) with deterministic test deals.

```sh
npm run test:e2e:protocol    # four Socket.IO clients, no browser, no WebGL: runs anywhere
npm run test:e2e:visual      # four Chrome pages rendering the 3D client
E2E_GL_ARGS="--use-angle=d3d11 --ignore-gpu-blocklist --enable-gpu" E2E_CHANNEL=chrome npm run test:e2e:visual
npm run test:e2e             # both
```

**Protocol** (`e2e/protocol.spec.ts`) tests multiplayer correctness on its own. Four independent
clients create and join a room, ready up and play the whole match with the same policy as the
browser bots. One client drops its connection on hand 2 and comes back with its token: it must get
the same seat and a fresh snapshot. Every payload received is scanned for hidden information, and
the final scores must agree and sum to zero.

**Visual** (`e2e/fourPlayers.spec.ts`) tests the 3D client and its interaction. The pages load with
`?quality=low&debug`. Each bot reads its legal actions from `window.__jade` in one read, then acts
through the real UI: it clicks hand tiles at their projected screen positions, then the HUD
buttons. The test checks:
- Lobby flow through the invite link.
- A full match: discards, self-drawn wins and continue votes.
- Reloading one player mid-match: the player recovers the seat, and the URL keeps its parameters.
- The final score panel; a screenshot is saved to `test-results/e2e-match-result.png`.
- Every received frame, scanned for hidden-state keys.

Four WebGL pages on software rendering (SwiftShader) are too slow for the time budget. Use the
GPU arguments on a machine with a GPU.

**Diagnostics.** `e2e/diagnostics.ts` samples every client every 10 s and prints one line per
client. Each line shows:
- connection, state version, hand, seat and phase;
- legal actions;
- the current deadline (kind, seat, ms left);
- the last action sent and its acknowledgement;
- hand tiles on screen and FPS.

At the end, the full timeline goes into the attachment `match-diagnostics.json`, together with:
- per-player step outcomes, including why a step did not act, e.g. `discard:noHandTilesOnScreen`;
- the animation clip per seat;
- page errors and failed acknowledgements.

Server stderr is shown with a `[WebServer]` prefix.

## Last recorded results (2026-12-12/13, Phase 03A.1)

All runs: Windows 11, Node 24.19, Chrome with D3D11 ANGLE on an RTX 3060 where a GPU is used.

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | Clean |
| Production builds | `npm run build` (typecheck, web, server) | Succeeds |
| Unit and integration | `npm test`, 5 consecutive runs on the final code, started from `d:\jaderoom` | **5/5: 214 passed, 5 skipped, 0 failed** (18 files + 1 skipped) |
| ↳ Domain | | 101 passed (game-engine 37 including the 2 R-WALL-4 tests, rules-hkos 60, shared 4) |
| ↳ Server | | 21 passed, 1 skipped (PostgreSQL test: needs `DATABASE_URL`, **never run**). Earlier records said "22 passed"; 22 is the total including the skipped test |
| ↳ Web | | 92 passed, 4 skipped (`postureCalibration`, opt-in). Includes `characterAsset` 35 (collision scan, 4 characters × 4 seats), `collision` 16, `credits` 4, `roomUrl` 2 |
| Protocol E2E (no WebGL) | `npm run test:e2e:protocol` | Passed in every run (6 runs, 138–191 ms of play) |
| Visual E2E, GPU | `E2E_GL_ARGS=… E2E_CHANNEL=chrome npm run test:e2e:visual` | Before the fixes: 3 of 5 passed. **After: 5/5 passed** (43.8–50.9 s) |
| Visual E2E, SwiftShader | `E2E_CHANNEL=chrome npm run test:e2e` | **Visual failed** (240 s test timeout); protocol passed. See the note below |

Notes:
- **SwiftShader.** The diagnostics show the pages rendering at 0–33 fps and one pass of the bot loop
  taking about 60 s. Bots miss the server's 30 s turn deadline, the server auto-discards a winning
  tile, and the deterministic match goes off-script. This is a software-rendering limit, not the
  decision race fixed in 03A.1 (that fix is in). The test still counts as failed. The protocol test
  covers multiplayer correctness on machines without a GPU.
- **System sleep.** The machine slept twice during these sessions (Windows Kernel-Power event 42).
  - One full-suite batch hung at the start of its fifth run, exactly when the machine went to
    sleep at 19:21:47. That process tree was stopped and all five runs were repeated; the table
    shows the repeated batch.
  - One unfixed visual E2E run (run 4 of the first batch) shows a 5.5-hour wall-clock span.
    Inside the test, the 200 s budget expired with the same failure pattern as run 3.
- Earlier records are kept in the history of this file and in `docs/review/characters/README.md`.

## Intermittent visual E2E timeout (root cause, Phase 03A.1)

**Symptom.** In some GPU-backed runs the four-browser test failed with "match should finish": the
match was not over after 200 s.

**Reproduced with diagnostics** on the unfixed code (2026-12-12, Chrome + D3D11): 5 runs, 3
passed and 2 failed. Both failures show the same sequence.

1. **App defect: the reload drops URL parameters.** On joining, `netStore.joinRoom` replaced the
   query string with `?room=CODE` only.
   - After the test reloads Cy mid-match, `?debug` and `?quality=low` are gone.
   - The timeline shows Cy with `hooks:false` and 37–270 `discard:noHandTilesOnScreen` outcomes.
   - Cy deals hand 3, so the server's 30 s turn timer discards for Cy.
   - This affected **every** run, passing ones included: their match loop took 48–57 s, with a
     30 s stall in hand 3.
   - Real players were affected too: a reload silently dropped `?quality=` and `?fps=`.
2. **Test defect: a race in the bot.** `step()` checked the buttons one at a time: win, then pass,
   then discard.
   - In the failing runs, Di's update (Di had just drawn the winning tile) arrived between the
     "win?" and the "discard?" checks.
   - Di sent `DISCARD_TILE` with `expectedStateVersion` 14, the very version in which
     `CLAIM_WIN` was legal, and discarded the win.
   - The deterministic match went off-script into a normal hand. Every time it came back to Cy,
     the hand waited another 30 s timeout, so the match could not end within 200 s.
   - The server timer that fires on Cy's behalf makes the update's arrival time vary, which is why
     only some runs failed.

Not the cause: game rules, the server, the network (every acknowledgement in the timeline is `ok`
and no connection dropped), rendering (FPS 40–90), or the timeout values. No timeout was changed.

**Fixes.**
- `apps/web/src/net/roomUrl.ts` keeps every other parameter when setting or clearing `room`
  (unit test `roomUrl.test.ts`).
- The visual test reads the legal actions once per decision and asserts that the reload keeps
  `?debug` and `?quality`.

**After the fixes:** 5 consecutive visual runs passed (43.8–50.9 s each; match loop 16.8–21.6 s, no
stall), and the protocol test passed.

`click:failed` (one per run, Cy): the click on Cy's win button went through (the trace shows
`CLAIM_WIN/v9→ok`), but the button disappeared as the server moved on, so Playwright reported the
click as failed. It is counted, not hidden.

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
