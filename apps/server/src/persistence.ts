/**
 * Durable storage. PostgreSQL in production (PgRepo); an in-memory implementation with
 * identical semantics backs unit/integration tests and DB-less local runs.
 */
import type { MatchState, GameAction } from '@jade/game-engine';

export interface StoredSession {
  readonly tokenHash: string;
  readonly playerId: string;
  readonly name: string;
}

/** Serialisable room snapshot (no sockets, no timers). */
export interface StoredRoom {
  readonly code: string;
  readonly status: 'lobby' | 'playing' | 'finished';
  readonly data: unknown;
}

export interface ActionLogEntry {
  readonly version: number;
  readonly action: GameAction;
  readonly actor: string | null;
}

export interface Repo {
  loadSessions(): Promise<StoredSession[]>;
  saveSession(s: StoredSession): Promise<void>;
  saveRoom(r: StoredRoom): Promise<void>;
  deleteRoom(code: string): Promise<void>;
  loadActiveRooms(): Promise<StoredRoom[]>;
  /**
   * Atomically stores the new match state and its action log, only if the stored
   * version is still `prevVersion` (null = new match). Throws on conflict.
   */
  saveMatch(roomCode: string, prevVersion: number | null, state: MatchState, log: readonly ActionLogEntry[]): Promise<void>;
  loadMatch(matchId: string): Promise<MatchState | null>;
  close(): Promise<void>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MemoryRepo implements Repo {
  readonly sessions = new Map<string, StoredSession>();
  readonly rooms = new Map<string, StoredRoom>();
  readonly matches = new Map<string, MatchState>();
  readonly logs = new Map<string, ActionLogEntry[]>();
  async loadSessions() {
    return [...this.sessions.values()].map(clone);
  }
  async saveSession(s: StoredSession) {
    this.sessions.set(s.tokenHash, clone(s));
  }
  async saveRoom(r: StoredRoom) {
    this.rooms.set(r.code, clone(r));
  }
  async deleteRoom(code: string) {
    this.rooms.delete(code);
  }
  async loadActiveRooms() {
    return [...this.rooms.values()].filter((r) => r.status !== 'finished').map(clone);
  }
  async saveMatch(_room: string, prevVersion: number | null, state: MatchState, log: readonly ActionLogEntry[]) {
    const cur = this.matches.get(state.matchId);
    if ((cur?.version ?? null) !== prevVersion) throw new Error(`version conflict for ${state.matchId}`);
    this.matches.set(state.matchId, clone(state));
    this.logs.set(state.matchId, [...(this.logs.get(state.matchId) ?? []), ...clone(log)]);
  }
  async loadMatch(id: string) {
    const m = this.matches.get(id);
    return m ? clone(m) : null;
  }
  async close() {}
}

export const PG_SCHEMA = `
create table if not exists jr_sessions (
  token_hash text primary key,
  player_id uuid not null unique,
  name text not null,
  updated_at timestamptz not null default now()
);
create table if not exists jr_rooms (
  code text primary key,
  status text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists jr_matches (
  match_id text primary key,
  room_code text not null,
  version integer not null,
  finished boolean not null default false,
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists jr_match_actions (
  match_id text not null references jr_matches(match_id) on delete cascade,
  version integer not null,
  actor uuid,
  action jsonb not null,
  created_at timestamptz not null default now(),
  primary key (match_id, version)
);
`;

export async function createPgRepo(connectionString: string): Promise<Repo> {
  const pg = await import('pg');
  const pool = new pg.default.Pool({ connectionString, max: 10 });
  await pool.query(PG_SCHEMA);
  return {
    async loadSessions() {
      const r = await pool.query('select token_hash, player_id, name from jr_sessions');
      return r.rows.map((x) => ({ tokenHash: x.token_hash as string, playerId: x.player_id as string, name: x.name as string }));
    },
    async saveSession(s) {
      await pool.query(
        `insert into jr_sessions (token_hash, player_id, name) values ($1, $2, $3)
         on conflict (token_hash) do update set name = excluded.name, updated_at = now()`,
        [s.tokenHash, s.playerId, s.name],
      );
    },
    async saveRoom(r) {
      await pool.query(
        `insert into jr_rooms (code, status, data) values ($1, $2, $3)
         on conflict (code) do update set status = excluded.status, data = excluded.data, updated_at = now()`,
        [r.code, r.status, JSON.stringify(r.data)],
      );
    },
    async deleteRoom(code) {
      await pool.query('delete from jr_rooms where code = $1', [code]);
    },
    async loadActiveRooms() {
      const r = await pool.query(`select code, status, data from jr_rooms where status <> 'finished'`);
      return r.rows.map((x) => ({ code: x.code as string, status: x.status as StoredRoom['status'], data: x.data as unknown }));
    },
    async saveMatch(roomCode, prevVersion, state, log) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        if (prevVersion === null) {
          await client.query(`insert into jr_matches (match_id, room_code, version, finished, state) values ($1, $2, $3, $4, $5)`, [
            state.matchId,
            roomCode,
            state.version,
            state.phase.type === 'matchOver',
            JSON.stringify(state),
          ]);
        } else {
          const u = await client.query(`update jr_matches set version = $1, finished = $2, state = $3, updated_at = now() where match_id = $4 and version = $5`, [
            state.version,
            state.phase.type === 'matchOver',
            JSON.stringify(state),
            state.matchId,
            prevVersion,
          ]);
          if (u.rowCount !== 1) throw new Error(`version conflict for ${state.matchId}`);
        }
        for (const e of log) {
          await client.query(`insert into jr_match_actions (match_id, version, actor, action) values ($1, $2, $3, $4)`, [state.matchId, e.version, e.actor, JSON.stringify(e.action)]);
        }
        await client.query('commit');
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    async loadMatch(id) {
      const r = await pool.query('select state from jr_matches where match_id = $1', [id]);
      return (r.rows[0]?.state as MatchState | undefined) ?? null;
    },
    async close() {
      await pool.end();
    },
  };
}
