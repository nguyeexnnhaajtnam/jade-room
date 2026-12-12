# Architecture (Phase 02)

Jade Room is a browser 3D Hong Kong mahjong parlour for four human players online. One Node
process serves the web client and runs the authoritative game server. Game state lives in
memory per room and is written through to PostgreSQL when `DATABASE_URL` is set.

```
┌──────────── browser ×4 ───────────────┐            ┌──────────── Node process ───────────────────┐
│ React UI (menu, lobby, HUD)           │            │ HTTP: static web client, /healthz           │
│   ▲  useNetStore (zustand)            │  Socket.IO │ Socket.IO server (server.ts)                │
│   │   ├ session token (localStorage)  │◄──────────►│   auth middleware → SessionStore            │
│   │   ├ RoomView, GameUpdate          │   Zod-     │   rate limit, Zod validation                │
│   │   └ director: events → cues       │  validated │ Room (room.ts), one per code                │
│   ▼                                   │            │   serial queue · lobby · deadlines          │
│ R3F scene: table model → tiles,       │            │   game-engine reduce / project              │
│ characters, camera, animation         │            │ Repo: MemoryRepo | PostgreSQL               │
└───────────────────────────────────────┘            └─────────────────────────────────────────────┘
```

## Workspaces

| Workspace | Role | Depends on |
| --- | --- | --- |
| `packages/shared` | `Seat`, `SEATS`, RNG (`secureRng`, `seededRng`, `shuffled`) | none |
| `packages/rules-hkos` | HKOS_V1 tiles, hand decomposition, faan patterns, points and payments. Pure functions. | shared |
| `packages/game-engine` | Match state machine: `reduce(state, action)`, legal actions, per-seat projection, timeout policy, invariants | rules-hkos, shared |
| `packages/game-protocol` | Zod schemas and TypeScript types for every Socket.IO message | game-engine (types), zod |
| `apps/server` | Socket.IO server, sessions, rooms, deadlines, persistence, production HTTP entry | all packages |
| `apps/web` | Vite + React 19 + R3F client: 3D parlour, characters, UI | game-engine, game-protocol, shared |

The packages export TypeScript source directly (no build step). Vite bundles the client and
esbuild bundles the server. The server bundle leaves `socket.io`, `pg` and `zod` external.

## Rules and engine

- The authoritative rules are in [`ruleset.md`](ruleset.md) (HKOS_V1). Every rule has an ID
  (`R-…`), and [`testing.md`](testing.md) maps each ID to tests.
- `reduce(state, action) → { ok, state, events } | { ok: false, error }` is pure and
  deterministic. Every accepted action increases `version` by 1. Randomness enters only as
  inputs: the wall order in `START_HAND`/`START_NEXT_HAND` and the initial dealer in
  `CREATE_MATCH`.
- After each transition the engine checks tile conservation (`checkInvariants`): all 144 tiles
  exactly once.
- `automaticAction(state)` returns the next system step, if any: draw, bonus replacement,
  settle. `timeoutAction(state)` returns the fixed timeout move: discard, or pass all
  outstanding claims.
- `projectState(state, seat)` and `projectEvent(event, seat)` produce a `PlayerView` and
  `EventView` with hidden information removed. Only these projections leave the server.

## Server

- **Session:** the Socket.IO handshake carries a token. `SessionStore` maps the token's SHA-256
  to a guest identity. The socket's `playerId` is fixed at connection time and is the only
  identity used. Payloads never carry player ids or seats.
- **Room** owns:
  - its members, seats, characters, ready flags and settings;
  - one match and one deadline timer;
  - a cache of the last 256 `actionId` answers.

  Every mutation runs through the room's serial promise queue (`run`), so commands, timers and
  connection events never interleave.
- **Commit:** the order is reduce → automatic steps → `repo.saveMatch` (transactional, with a
  version check) → `game:update` with a personalised view for each member. Persisting before
  publishing means a client never sees a state that a restart could lose.
- **Deadlines:** turn, claim and next-hand. The timeout policy comes from the engine and never
  claims or wins. Away seats get 2 s deadlines. If all seats are away, the match pauses and is
  closed after 15 minutes.
- **Restart:** `createGameServer` restores unfinished rooms from the repo. Seats start
  disconnected, so grace timers apply.
- **Scale:** a single process. Rooms are independent objects in one process, so one Node
  instance serves many rooms. Redis, sharding and multi-instance routing are deliberately not
  implemented, because no requirement for them has been shown. Scaling out would need sticky
  routing by room code.

## Client

- **`net/netStore.ts`** (zustand):
  - Owns the socket, session token, `RoomView` and the latest `GameUpdate`.
  - `apply()` drops updates older than the current version.
  - Snapshots replace state without producing animation cues, so nothing old is replayed after
    a reconnect.
  - Commands send `expectedStateVersion = view.version` and a fresh `actionId`.
  - On `STALE_VERSION` or `WRONG_PHASE` the store calls `game:sync`.
- **`net/tableModel.ts`** turns a `PlayerView` into a `TableModel` in *visual* seats:
  `visual = (logical − viewer) mod 4`. Each client therefore sees itself at visual seat 0, the
  over-the-shoulder camera seat. Wall head and tail counts follow the view's wall counts.
- **`net/director.ts`** maps projected events to presentation cues: animate, drawn, discarded,
  meld, result. The cues trigger character clips, tile flights and sounds through
  `stores/events.ts`.
- **Animations never gate state.** The table model always reflects the latest server view
  immediately, and cues are fire-and-forget decoration. A slow or hidden tab cannot block play
  or deadlines.
- **`net/lineup.ts`** places each seated player's chosen character at that player's visual
  seat. Clip libraries are baked per character and chair offset in *character-local* space and
  cached (`characters/clipCache.ts`). The arm/table collision scan
  (`tests/collision.test.ts`) covers every character at every visual seat.
- **UI** (`ui/`):
  - `Menu` and `Lobby` for invite links, seats, characters, ready and kick.
  - `GameHud`: scoreboard, actions built from `view.legal`, deadline timer, claim banner,
    hand result with the faan breakdown, match result.
  - The rules reference and the reconnect and replaced-tab overlays.

## Security and fairness invariants

| Invariant | Where it is enforced |
| --- | --- |
| Identity from the session only | `server.ts` auth middleware; `Room.gameAction` uses the member's seat |
| No hidden information to any client, host included | `projectState`/`projectEvent`; claim responses are acked privately |
| Inputs validated | Zod schemas in `game-protocol`; the engine rejects anything illegal |
| No double application | `actionId` cache; version window `decisionVersion ≤ expected ≤ version` |
| No bots | Timeout policy only: discard the drawn tile or pass. It never claims or wins. Abandoned matches pause. |
| Seat recovery only by token | `SessionStore`; kicked or forged identities cannot take seats |
| No real money | Points only; negative scores allowed (R-MATCH-5); no payments of any kind |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | HTTP listen address |
| `DATABASE_URL` | unset (in-memory) | PostgreSQL connection string; tables are created on start |
| `STATIC_DIR` | `apps/web/dist` | Built web client |
| `CORS_ORIGIN` | unset (same origin) | Comma-separated origins, if the client is hosted elsewhere |
| `JADE_TEST_DEALS` | unset | `rotating-win`: deterministic deals for e2e only. Never set it in production. |

Client URL parameters:
- `?room=CODE`: invite link.
- `?quality=low|medium|high`: graphics preset.
- `?fps=N`: frame cap.
- `?debug`: exposes `window.__jade` for tests.
