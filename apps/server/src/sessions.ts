/** Guest sessions. The secret token authenticates reconnects; only its SHA-256 is stored. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Repo, StoredSession } from './persistence';

export interface Session {
  readonly playerId: string;
  name: string;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class SessionStore {
  private readonly byHash = new Map<string, Session>();
  constructor(private readonly repo: Repo) {}

  async load(): Promise<void> {
    for (const s of await this.repo.loadSessions()) this.byHash.set(s.tokenHash, { playerId: s.playerId, name: s.name });
  }

  /** Resolves a presented token, or creates a new guest session. */
  async authenticate(token: unknown, requestedName: unknown): Promise<{ session: Session; token: string }> {
    if (typeof token === 'string' && token.length >= 32 && token.length <= 128) {
      const s = this.byHash.get(hashToken(token));
      if (s) return { session: s, token };
    }
    const fresh = randomBytes(32).toString('base64url');
    const name = sanitizeName(requestedName) ?? `Guest ${randomBytes(2).toString('hex').toUpperCase()}`;
    const session: Session = { playerId: randomUUID(), name };
    const stored: StoredSession = { tokenHash: hashToken(fresh), playerId: session.playerId, name };
    await this.repo.saveSession(stored);
    this.byHash.set(stored.tokenHash, session);
    return { session, token: fresh };
  }

  async rename(token: string, name: string): Promise<void> {
    const h = hashToken(token);
    const s = this.byHash.get(h);
    if (!s) return;
    s.name = name;
    await this.repo.saveSession({ tokenHash: h, playerId: s.playerId, name });
  }
}

export function sanitizeName(n: unknown): string | null {
  if (typeof n !== 'string') return null;
  const t = n.trim().slice(0, 20);
  return /^[\p{L}\p{N} _.'-]+$/u.test(t) && t.length > 0 ? t : null;
}
