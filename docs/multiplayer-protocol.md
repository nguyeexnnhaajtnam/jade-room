# Multiplayer protocol (version 1)

The server and the browser talk over Socket.IO. The schemas and types are in
`packages/game-protocol/src/index.ts`. The server validates **every** inbound payload with Zod
before it reaches room or game logic. A payload that fails validation is answered with
`BAD_REQUEST` or `INVALID_PAYLOAD`. Client→server events carry an acknowledgement callback that
receives `Ack<T> = { ok: true, data } | { ok: false, error: { code, message } }`.

## 1. Sessions and identity

- **Handshake:** the client connects with `auth: { token?, name? }`.
  - If the token matches a stored session (SHA-256 hash), the socket gets that identity.
  - A missing or unknown token creates a new guest identity with a new random token.
  - A forged token never takes over a seat: it gets a fresh identity.
- **`session:info`** (server→client) is sent on connect: `{ playerId, name, token }`.
  - The client keeps the token in `localStorage` (`jade.session.v1`).
  - The token is the only seat-recovery credential and is never sent to other players.
- **Identity:** the player identity always comes from the socket's authenticated session.
  - No command carries a `playerId` or a seat.
  - The seat for a game action is the seat the session holds in the room.
- **One socket per player:** a second connection with the same token replaces the first.
  - The old socket receives `session:replaced` and is disconnected.
  - The client shows a "this game is open in another tab" overlay and does not reconnect by itself.
- **`session:name`** `{ name }`: renames the guest. The name is sanitised: 1–20 characters, from letters, digits, space and `_ . ' -`.

## 2. Rooms

A room code is 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. The invite link is
`/?room=CODE`.

| Event | Payload | Effect |
| --- | --- | --- |
| `room:create` | `{ settings? }` | Creates a room. The caller becomes host and joins it. |
| `room:join` | `{ code }` | Joins as unseated. Fails with `ROOM_NOT_FOUND` or `ROOM_FULL`, or if the player was kicked. |
| `room:leave` | `{}` | Lobby: frees the seat. Playing: the seat stays reserved and is marked away. |
| `room:seat` | `{ seat: 0–3 \| null }` | Take or release a seat (lobby only). `SEAT_TAKEN` if occupied. |
| `room:character` | `{ character }` | Choose `youngster`, `uncle`, `lady` or `boss`. Each character is unique per room (`CHARACTER_TAKEN`). |
| `room:ready` | `{ ready }` | Ready toggle. The match starts once all four seats are filled, ready and connected. |
| `room:kick` | `{ seat }` | Host only, lobby only. A kicked player cannot rejoin that room. |
| `room:settings` | `{ settings }` | Host only, lobby only. See ruleset §13 for ranges. |

After every change the server broadcasts **`room:state`** (`RoomView`) to every member. It holds
seats, names, characters, ready, connected and away flags, settings, status and the host id.
`RoomView.you` is personalised. The host role grants lobby management only; the host receives
exactly the same game projection as every other player.

If the host leaves, the next member becomes host. When the last member leaves a lobby, the room
is closed.

## 3. Game commands

All gameplay goes through one event, `game:action`, with this envelope:

```ts
{
  matchId: string,              // must equal the current match, else WRONG_MATCH
  actionId: string,             // 8–64 chars [A-Za-z0-9_-], unique per client action
  expectedStateVersion: number, // the PlayerView.version the client acted on
  actionType: 'DISCARD_TILE' | 'CLAIM_CHOW' | 'CLAIM_PONG' | 'DECLARE_KONG' | 'CLAIM_WIN' | 'PASS',
  actionPayload: { … }          // strict per-type schema
}
```

| `actionType` | `actionPayload` |
| --- | --- |
| `DISCARD_TILE` | `{ tile }` (tile id 0–143) |
| `CLAIM_CHOW` | `{ tiles: [a, b] }`: two concealed tile ids |
| `CLAIM_PONG`, `CLAIM_WIN`, `PASS` | `{}` |
| `DECLARE_KONG` | `{ mode: 'exposed' \| 'concealed' \| 'added', kind? }` |

The server answers with `{ ok: true, data: { version } }` or an error code.

Processing order, inside the room's serial queue:

1. Validate the envelope (`BAD_REQUEST`).
2. **Idempotency:** if `(playerId, actionId)` was already processed, return the stored answer.
   The action is not applied twice. The room keeps the last 256 answers and persists them with
   the match.
3. Check `NO_MATCH`, `WRONG_MATCH` and `NOT_SEATED`.
4. **Version check:** see below. A failure returns `STALE_VERSION`.
5. Parse the action type and payload. System actions (`RESOLVE_CLAIMS`, `SETTLE_HAND`, …) and
   unknown types are rejected with `INVALID_PAYLOAD`.
6. Run the engine `reduce` with the session's seat. Engine errors come back as their codes:
   `WRONG_PHASE`, `NOT_YOUR_TURN`, `ILLEGAL_TILE`, `NOT_ELIGIBLE`, `ALREADY_RESPONDED`,
   `MATCH_OVER`.
7. Run automatic transitions, such as draws, bonus replacements and claim resolution once all
   responses are in.
8. **Persist, then publish.** The new state and the action log are saved first; only then are
   updates sent.

### Versions

Each engine action increases `MatchState.version` by 1. The server also keeps a
**decision version**: the version at which the current decision (a turn or a claim window)
opened. A command is accepted only if
`decisionVersion ≤ expectedStateVersion ≤ version`.

A claim response that causes no visible change, such as a pass while others are still deciding,
is acknowledged **privately** to the responder. It does not move the decision version, so the
other claimants' commands stay valid. Other players therefore cannot tell who has already
answered: the only thing they could notice is a version jump, which shows that a response
arrived, not which one or from whom.

## 4. Server → client game messages

| Event | When | Payload |
| --- | --- | --- |
| `game:update` | after every committed change | `GameUpdate` |
| `game:snapshot` | on (re)connect and on match start | `GameUpdate` with `events: []` |

```ts
interface GameUpdate {
  matchId: string;
  version: number;
  events: EventView[];   // projected per viewer
  view: PlayerView;      // projected per viewer
  deadline: { kind: 'turn' | 'claim' | 'nextHand', at: number, seat: number | null } | null;
  serverTime: number;    // for clock-offset correction of `deadline.at`
}
```

### Projection

`projectState` and `projectEvent` in `packages/game-engine` build a separate view for each
seat. They never send the internal `MatchState`.

- **Your seat:** your own concealed tiles, your claim options and your legal actions.
- **Other seats:**
  - Concealed tile *counts* only.
  - Concealed kongs show as present, with no tile kind, until settlement.
  - Draws show as "drew a tile", with no id.
  - Claim responses are hidden.
- **Wall:** only the counts of the live and dead wall.
- **Settlement:** every hand is revealed when the hand is settled.

The server integration tests run `assertNoLeaks` on every frame for all four clients. The e2e
test scans every browser frame too.

### Other requests

- **`game:sync`** `{}`: returns the current `GameUpdate`. The client calls it after
  `STALE_VERSION` or `WRONG_PHASE`, or when it detects a version gap.
- **`game:continue`** `{}`: after a hand is settled, votes to start the next hand. The next hand
  starts when every connected, non-away seated player has voted, or when the `nextHand`
  deadline passes.

## 5. Deadlines and timeouts (no bots)

Each room has one server timer, for one of the deadline kinds below. The deadline is part of
every update.

- **turn** (`turnTimeoutMs`): the engine's `timeoutAction` discards the tile just drawn, or else
  the last tile in sorted order. It never wins and never declares a kong.
- **claim** (`claimTimeoutMs`): missing responses count as passes (`RESOLVE_CLAIMS`). A win that
  was on offer is **not** taken for the player.
- **nextHand** (`nextHandDelayMs`): starts the next hand.

The client's countdown is for display only. Only the server timer decides.

## 6. Disconnects, reconnection and abandonment

1. **Disconnect:** the seat is marked `connected: false`. Its normal deadlines keep running.
2. **After `disconnectGraceMs`:** the seat is marked `away`. Each later deadline that waits only
   on away seats uses a 2000 ms timeout with the same fixed policy. This keeps the other three
   players moving without bots that claim or play strategically.
3. **Reconnect:** connecting with the same token restores the seat at any time, clears `away`
   and sends a `game:snapshot`. This also works across page reloads and while a claim window
   is open.
4. **Everyone away:** if all four seated players are away, the match is **paused**: there are no
   deadlines and no timeout play.
   - Any returning player resumes it.
   - If nobody returns within 15 minutes, the room is closed and the match is saved with status
     `finished` (the server logs it as abandoned).

A new guest can never take an occupied seat. The only recovery mechanism is the seat holder's
session token.

## 7. Abuse controls

- **Rate limit:** per-socket token bucket, capacity 30 and refill 15/s. Excess events get
  `RATE_LIMITED`.
- **Payload size:** Socket.IO `maxHttpBufferSize` is 16 KiB, and every string field has a length limit.
- **CORS:** same-origin only unless `CORS_ORIGIN` is set.

## 8. Persistence and restart

`Repo` (`apps/server/src/persistence.ts`) stores sessions (token hashes), rooms, matches and
the action log.

- **Backends:**
  - `MemoryRepo`: used when `DATABASE_URL` is unset.
  - `createPgRepo`: PostgreSQL, used when it is set. It creates its tables on start
    (`PG_SCHEMA`).
- **Match saves** are transactional. A version check rejects concurrent writers with
  "version conflict".
- **Restart recovery:**
  1. On start the server restores every unfinished room and match (`Room.restore`).
  2. All seats start disconnected, with their grace timers running.
  3. Players reconnect with their tokens.
