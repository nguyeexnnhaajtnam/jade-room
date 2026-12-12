# Phase 01 implementation plan & status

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

# Phase 02 plan & status: online multiplayer and HKOS_V1 rules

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

# Phase 03B plan & status: visual overhaul

| # | Milestone | Status | Notes |
| --- | --- | --- | --- |
| 1 | Representative character (Ah Kit) | ✅ superseded by 2 | Blender 5.3 + MPFB 2.0.18 pipeline (`tools/asset-pipeline/`); first review in `docs/review/ah_kit/` |
| 2 | Full lineup: Ah Kit (revised), Uncle Wah, Madam Lin, Mr. Cheung | ⏸ awaiting approval | Shared `style.json` + per-character recipes; GLBs in `apps/web/public/assets/characters/`; review package, performance report and limitations in `docs/review/characters/`; licences in `docs/ASSET_LICENSES.md`. Environment, lighting, HUD and audio not started (out of scope until approval) |
