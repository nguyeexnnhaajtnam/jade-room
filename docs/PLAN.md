# Jade Room roadmap

Last updated: 2026-12-12 (Phase 03A.1). Status values are **NOT STARTED**, **IN PROGRESS**,
**BLOCKED** and **COMPLETED**. A phase is COMPLETED only when every acceptance criterion has
verified evidence: a passing test, a recorded run, or a review by the project owner. Code existing
is not enough. The phase-by-phase logs of the earlier milestones are kept unchanged under
[Historical milestone logs](#historical-milestone-logs).

## Summary

| Phase | Status | Depends on | Blocked by |
| --- | --- | --- | --- |
| 01: 3D Foundation | COMPLETED (mobile performance criterion moved to 04) | — | — |
| 02: Multiplayer and Rules | COMPLETED (persistence and container criteria moved to 03A.2) | 01 | — |
| 03A.1: Project Stabilization | IN PROGRESS, awaiting owner approval | 02 | Owner review |
| 03A.2: Infrastructure and Security Hardening | NOT STARTED | 03A.1 | Docker daemon not running on the dev machine; owner decisions (host, secrets) |
| 03B: Visual Overhaul | IN PROGRESS | 02 | Owner visual approval of the four characters |
| 03C: Private Alpha Deployment | NOT STARTED | 03A.2; 03B characters approved or accepted as-is | Hosting account (owner) |
| 04: Closed Alpha | NOT STARTED | 03C | — |
| 05: Public Beta | NOT STARTED | 04; production environment, tile art and audio (03B) | — |

---

## Phase 01: 3D Foundation (COMPLETED)

**Goal.** Browser 3D Hong Kong mahjong parlour that runs a single-player table.

**Acceptance criteria**

| Criterion | Status | Evidence |
| --- | --- | --- |
| 3D room, table and instanced tiles render in Chrome (desktop) | ✅ | Phase 01 log below; current screenshots in `docs/review/characters/gameplay/` |
| Shoulder and tactical cameras, zoom, reset, keyboard and touch input | ✅ | `apps/web/src/camera/`; used in E2E and review captures |
| Four skinned characters on a shared 34-bone skeleton, 10 clips, IK | ✅ | `animation.test.ts`, `collision.test.ts` |
| Tile selection and discard interaction | ✅ | Four-browser E2E clicks tiles in the 3D scene |
| HUD and graphics presets | ✅ | E2E; Phase 01 log |
| Performance targets on mobile | ➜ moved to Phase 04 | Never measured on real mobile hardware |

---

## Phase 02: Multiplayer and Rules (COMPLETED)

**Goal.** Four players in one room play HKOS_V1 through an authoritative server.

**Acceptance criteria**

| Criterion | Status | Evidence |
| --- | --- | --- |
| HKOS_V1 specified with rule IDs and sources | ✅ | `docs/ruleset.md` |
| Every rule ID has a passing automated test | ✅ (49/49 since 03A.1) | `docs/testing.md` compliance matrix; R-WALL-4 added in 03A.1. Full HKOS compliance is **not** claimed (ruleset §12 exclusions) |
| Authoritative engine, no hidden-information leaks | ✅ | property tests; server leak checks; protocol and visual E2E leak scans |
| Rooms, lobby, claims, timeouts, reconnection, duplicate tabs | ✅ | `apps/server/test/multiplayer.test.ts`, `lifecycle.test.ts` |
| A complete four-player match through the real server | ✅ | `e2e/protocol.spec.ts` (no WebGL) and `e2e/fourPlayers.spec.ts` (four browsers) |
| Durable persistence (PostgreSQL) verified | ➜ moved to 03A.2 | Code exists (`apps/server/src/persistence.ts`); never run against a database |
| Container build verified | ➜ moved to 03A.2 | `Dockerfile`, `docker-compose.yml` exist; never built |

---

## Phase 03A.1: Project Stabilization (IN PROGRESS, awaiting owner approval)

**Goal.** A trustworthy baseline before more visual work or deployment.

**Acceptance criteria**

| Criterion | Status | Evidence |
| --- | --- | --- |
| Local Git repository with a reviewed `.gitignore`, no secrets, baseline commit | ✅ | Commit `fee621b`; Git LFS for review media only; see the 03A.1 report |
| Roadmap reflects actual status, with criteria, dependencies and evidence | ✅ | This file |
| Intermittent Vitest failure: root cause found with evidence; 5 consecutive clean full runs | ✅ | `docs/testing.md` → "Vitest drive-letter issue"; fix in `scripts/vitest.mjs` |
| Intermittent GPU E2E failure: diagnostics, root cause, fix without raising timeouts | ✅ | `e2e/diagnostics.ts`. Two causes: the URL rewrite dropped `?debug`/`?quality` on reload (app), and a decision race in the bot (test). Unfixed code: 2 of 5 runs failed; fixed code: 5/5 passed. See `docs/testing.md` |
| Protocol-level multiplayer E2E without WebGL | ✅ | `e2e/protocol.spec.ts`, `npm run test:e2e:protocol` |
| Four-browser visual E2E preserved | ✅ | `e2e/fourPlayers.spec.ts`, `npm run test:e2e:visual`. On SwiftShader it still fails: pages render at 0–33 fps and the bots miss the 30 s turn deadlines. That is a rendering limit, recorded separately |
| R-WALL-4 covered | ✅ | `packages/game-engine/test/rules.test.ts` (legal-play fixture + guard + mutation check) |
| Accessible in-game Credits and Licences screen, verified against provenance | ✅ | `apps/web/src/ui/CreditsScreen.tsx`, `credits.test.ts`, screenshots in `docs/review/credits/` |
| Owner approval of 03A.1 | ⏳ | — |

**Out of scope (by instruction):** character redesign, polygon reduction, environment, rule
changes, multiplayer architecture, deployment, purchases, publishing the repository.

---

## Phase 03A.2: Infrastructure and Security Hardening (NOT STARTED)

**Depends on:** 03A.1. **Blocked by:** Docker daemon not running on this machine (Docker CLI
29.6.2 is installed); owner decisions on hosting and secrets.

**Acceptance criteria**

| Criterion | Status |
| --- | --- |
| `docker build` succeeds; the container serves `/healthz`, the client and a full protocol E2E run against it | ❌ |
| `docker compose up` with PostgreSQL: the skipped PostgreSQL integration test passes against it | ❌ |
| Real restart recovery: kill and restart the server process with PostgreSQL mid-match; all four clients resume | ❌ (only simulated in-process today) |
| Versioned schema migrations instead of `create table if not exists` | ❌ |
| Security headers on static responses (CSP, frame-ancestors, referrer policy), reviewed against the client's needs | ❌ (`nosniff` only) |
| `npm audit` (or equivalent) reviewed; no known high or critical issues in shipped dependencies | ❌ |
| Secrets only from environment variables; documented `.env.example`; no default database password outside local compose | ❌ |
| CI: typecheck, unit tests, builds and protocol E2E on every commit | ❌ |
| Structured server logs and an error-reporting path | ❌ |

---

## Phase 03B: Visual Overhaul (IN PROGRESS)

**Depends on:** Phase 02. **Blocked by:** owner visual approval of the character lineup. Must not
be marked complete without it.

**Milestones**

| # | Milestone | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Representative character (Ah Kit) | ✅ superseded by 2 | `docs/review/ah_kit/` |
| 2 | Four production characters | ⏸ visual review rejected (scores 42–62); quality pass done, awaiting a new visual review | `docs/review/characters_v2/README.md` (before/after, hands, limitations); `docs/review/characters/README.md` (first package); `characterAsset.test.ts` |
| 3 | Environment (room GLB, baked lighting) | NOT STARTED | — |
| 4 | Tile artwork | NOT STARTED | — |
| 5 | HUD visual redesign | NOT STARTED | — |
| 6 | Audio (recorded or licensed) | NOT STARTED | — |

**Acceptance criteria**

| Criterion | Status |
| --- | --- |
| Four characters approved by the owner from real screenshots and footage | ❌ pending |
| Every shipped third-party asset documented and credited in-game | ✅ (03A.1) |
| No placeholder art in the room, tiles or audio | ❌ |
| Desktop performance re-measured after each visual milestone (uncapped frame timing) | ❌ (current numbers are vsync-capped) |
| Known character defects resolved or accepted by the owner (see the review README) | ❌ |

---

## Phase 03C: Private Alpha Deployment (NOT STARTED)

**Depends on:** 03A.2; 03B characters approved (or accepted as-is) by the owner.
**Blocked by:** hosting account and budget decision (owner). Nothing may be purchased without approval.

**Acceptance criteria**

| Criterion | Status |
| --- | --- |
| Hosting chosen for a long-running Node process with WebSockets (not serverless) | ❌ |
| Deployed container reachable over HTTPS; Socket.IO over WSS | ❌ |
| PostgreSQL attached; rooms survive a redeploy | ❌ |
| Protocol E2E passes against the deployed URL | ❌ |
| Four people on different networks finish a match; latency and load time recorded | ❌ |
| Access limited to invited testers | ❌ |
| Rollback procedure documented and tried once | ❌ |

---

## Phase 04: Closed Alpha (NOT STARTED)

**Depends on:** 03C.

**Acceptance criteria**

| Criterion | Status |
| --- | --- |
| A defined tester group plays scheduled sessions; feedback and bugs tracked | ❌ |
| Desktop and mobile performance measured on reference devices | ❌ |
| No open P0/P1 defects from alpha sessions | ❌ |
| Server monitoring and error reports reviewed after each session | ❌ |

---

## Phase 05: Public Beta (NOT STARTED)

**Depends on:** 04; 03B complete.

**Acceptance criteria**

| Criterion | Status |
| --- | --- |
| No placeholder art or audio | ❌ |
| Capacity plan for the single-process server (room limits, or scaling design) | ❌ |
| Abuse controls (name moderation, rate limits reviewed under load) | ❌ |
| Privacy and terms pages; guest data retention defined | ❌ |
| Load test at the planned concurrent-room count | ❌ |

---

## Roadmap decisions that changed

- **Character source.** Phase 01 planned to commission or license character GLBs. Phase 03B built
  them instead with Blender + MPFB 2 from CC0/CC BY assets, with no purchases.
- **Approval gate.** Per-character approval, starting with Ah Kit, was replaced by building and
  reviewing all four characters together.
- **Triangle budget.** The 10–20k per-character budget is exceeded (26–34k). The owner has not
  decided whether to keep this or reduce it. 03A.1 does not reduce it, by instruction.
- **Hosting.** Serverless hosting (for example Vercel) cannot run the stateful Socket.IO server.
  03C needs a host for a long-running process.
- **R-WALL-4.** It was documented as unreachable by legal play. That was wrong: it is now tested
  through legal play, and the ruleset note is corrected (the rule itself is unchanged).
- **E2E split.** Multiplayer correctness is now tested without WebGL (`protocol`). The four-browser
  test is kept as the visual and interaction test (`visual`).

---

# Historical milestone logs

## Phase 01 implementation plan & status (historical)

| # | Step | Status | Notes |
| --- | --- | --- | --- |
| 1 | Inspect repository | ✅ | Started from an empty directory. |
| 2 | Initialise project | ✅ | Vite 8, React 19, TypeScript (strict), R3F 9, drei 10, three 0.187, Zustand 5, Howler, Vitest. |
| 3 | 3D environment | ✅ | Parlour room, rainy neon window shader, signboards, shrine, calendars, CRT cabinet, ceiling fan, pendant lamp. |
| 4 | Camera | ✅ | Constrained over-the-shoulder rig, tactical mode, zoom, reset, keyboard and touch input, player-occlusion fade. |
| 5 | Table & tiles | ✅ | Instanced tiles from one merged geometry and one atlas material; wall, hands and discards. |
| 6 | Characters & animation | ✅ (placeholder) | 4 procedural skinned characters; 34-bone shared skeleton; 10 clips; cross-fade and additive breathing; two-bone IK. |
| 7 | Interaction | ✅ | Hover, select (tile rises), click again or Discard, flight animation, auto-draw. |
| 8 | HUD | ✅ | Names, turn, wall count, selected tile, discard, camera, sound and graphics controls, nameplates. |
| 9 | Performance controls | ✅ | Presets, adaptive DPR, hidden-tab pause, disposal, lazy chunk, dev overlay. |
| 10 | Tests & build | ✅ | 44 unit tests, including the arm/table interpenetration test; production build passes. |
| 11 | Fix issues | ✅ | Verified in headless Chrome (desktop + mobile viewports, dev + production builds). |
| 12 | Document limitations | ✅ | README → Known limitations; docs/ASSET_PIPELINE.md. |

## Suggested Phase 02

1. Commission or license production character GLBs and the animation set. Wire up runtime IK
   tile pickup using `HandAttach_*`.
2. Rules engine: claims (pong/kong/chow) with a priority window, win detection, HK faan scoring,
   flowers, rounds and dealer rotation. Trigger the pong/kong/win/lose clips from these.
3. Bundle a licensed CJK webfont for the tile atlas and add a commissioned tile illustration set.
4. Environment GLB with baked lightmaps. Optional bloom on High only.
5. Profile on reference mobile devices and tune the presets.

## Phase 02 plan & status (historical)

| # | Milestone | Status | Notes |
| --- | --- | --- | --- |
| 1 | Ruleset specification | ✅ | `docs/ruleset.md` (HKOS_V1), with rule IDs, exclusions, worked examples |
| 2 | Monorepo split | ✅ | `apps/web`, `apps/server`, `packages/{shared,rules-hkos,game-engine,game-protocol}` |
| 3 | Rules library | ✅ | Hand decomposition, all faan patterns with overlap rules, points, payments |
| 4 | Authoritative engine | ✅ | Pure reducer, claim windows, kongs and robbing, settlement, rounds, projection, invariants |
| 5 | Protocol and server | ✅ | Zod-validated Socket.IO, sessions, rooms and lobby, idempotency, versions, deadlines, rate limit |
| 6 | Reconnection and persistence | ✅ / ⚠️ | Token reconnect, grace, away, pause, restart recovery. PostgreSQL repo written but never run against a real database |
| 7 | 3D client integration | ✅ | Server-driven table model, per-viewer seat rotation, event-driven animation, melds and bonus zones, collision scan at all seats |
| 8 | UI | ✅ | Menu, lobby, legal-action buttons, timers, scoreboard, faan breakdown, match result, reconnect overlay, rules reference |
| 9 | Tests | ✅ | Domain, property, server integration, web, Playwright 4-context full match (`docs/testing.md`) |
| 10 | Deployment and docs | ✅ / ⚠️ | Dockerfile and compose written; Docker not available here, so they are unbuilt (runtime stage simulated). Docs: architecture, protocol, testing |

Defects found and fixed during Phase 02 (beyond feature work):
- **Collision test:** the Phase 01 collision test baked clips in world space, so it missed real
  penetrations (3–12 mm) in pong and discard clips. Baking now always happens in character-local
  space, and the clips were corrected.
- **Engine:** the reducer accepted unknown action types (no error, version bumped). It now
  rejects them with `INVALID_PAYLOAD`. The network was never exposed: the protocol schema already
  rejected them.
- **Production HTTP server:** a request with a malformed percent-escape (e.g. `/%E0%A4%A`)
  crashed the whole process, ending every room. It now returns 400, and handler errors are caught.

## Phase 03B milestone log (see the roadmap above for current status)

| # | Milestone | Status | Notes |
| --- | --- | --- | --- |
| 1 | Representative character (Ah Kit) | ✅ superseded by 2 | Blender 5.3 + MPFB 2.0.18 pipeline (`tools/asset-pipeline/`); first review in `docs/review/ah_kit/` |
| 2 | Full lineup: Ah Kit (revised), Uncle Wah, Madam Lin, Mr. Cheung | ⏸ awaiting approval | Shared `style.json` + per-character recipes; GLBs in `apps/web/public/assets/characters/`; review package, performance report and limitations in `docs/review/characters/`; licences in `docs/ASSET_LICENSES.md`. Environment, lighting, HUD and audio not started (out of scope until approval) |
| 2a | Character quality pass after the rejected visual review (2026-12-13) | ⏸ awaiting a new visual review | Skin roughness/pore normal, resting expressions (CC0 face units), fold normal maps, Madam Lin set-in sleeves, hair swaps/tightening, Uncle Wah body and age, explicit hand poses with thumb opposition, per-character idle posture, neutral review studio. Review package `docs/review/characters_v2/`. Faces, hair cards, SSS and shoulder skinning still need better source assets or manual modelling |
