import type { SentRef } from "./types.js";

export interface AppSession {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
  deviceKey: string;
  replaces?: { sessionId: string; deviceKey: string; did: string }[];
}

export interface SessionEntry {
  session: AppSession;
  expiresAt: number | null;
}

interface SessionMeta {
  expiresAt: number;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

export class CloudflareStore {
  constructor(private env: App.Platform["env"]) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async getOAuthState(key: string): Promise<any> {
    const val = await this.env.OAUTH_STATE.get(key, "json");
    return val ?? undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async setOAuthState(key: string, value: any): Promise<void> {
    await this.env.OAUTH_STATE.put(key, JSON.stringify(value), { expirationTtl: 600 });
  }

  async delOAuthState(key: string): Promise<void> {
    await this.env.OAUTH_STATE.delete(key);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async getOAuthSession(key: string): Promise<any> {
    const row = await this.env.DB.prepare("SELECT value FROM oauth_sessions WHERE key = ?").bind(key).first<{ value: string }>();
    if (row) return JSON.parse(row.value);
    const legacy = await this.env.OAUTH_SESSION.get(key, "json");
    if (legacy == null) return undefined;
    const moved = await this.env.DB.prepare(
      `INSERT INTO oauth_sessions (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = value RETURNING value`
    )
      .bind(key, JSON.stringify(legacy), nowSec())
      .first<{ value: string }>();
    await this.env.OAUTH_SESSION.delete(key);
    return moved ? JSON.parse(moved.value) : legacy;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async setOAuthSession(key: string, value: any): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO oauth_sessions (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
      .bind(key, JSON.stringify(value), nowSec())
      .run();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async updateOAuthSession(key: string, value: any): Promise<boolean> {
    const row = await this.env.DB.prepare("UPDATE oauth_sessions SET value = ?1, updated_at = ?2 WHERE key = ?3 RETURNING key")
      .bind(JSON.stringify(value), nowSec(), key)
      .first();
    return row !== null;
  }

  async delOAuthSession(key: string): Promise<void> {
    await Promise.all([
      this.env.DB.prepare("DELETE FROM oauth_sessions WHERE key = ?").bind(key).run(),
      this.env.OAUTH_SESSION.delete(key),
    ]);
  }

  async hasOAuthSession(key: string): Promise<boolean> {
    const row = await this.env.DB.prepare("SELECT 1 AS found FROM oauth_sessions WHERE key = ?").bind(key).first();
    if (row) return true;
    return (await this.env.OAUTH_SESSION.get(key)) !== null;
  }

  async getSession(sessionId: string): Promise<AppSession | undefined> {
    return (await this.getSessionEntry(sessionId))?.session;
  }

  async getSessionEntry(sessionId: string): Promise<SessionEntry | undefined> {
    const { value, metadata } = await this.env.MADO_SESSION.getWithMetadata<AppSession, SessionMeta>(
      sessionId,
      "json"
    );
    return value ? { session: value, expiresAt: metadata?.expiresAt ?? null } : undefined;
  }

  async signInState(sessionId: string, session: AppSession): Promise<{ signedIn: boolean; ended: boolean }> {
    const key = this.oauthSessionKey(session.deviceKey, session.did);
    const row = await this.env.DB.prepare(
      `SELECT EXISTS (SELECT 1 FROM oauth_sessions WHERE key = ?1) AS signed_in,
              EXISTS (SELECT 1 FROM send_limits WHERE key = ?2 AND expires_at > ?3) AS ended`
    )
      .bind(key, `ended:${sessionId}`, nowSec())
      .first<{ signed_in: number; ended: number }>();
    const signedIn = !!row?.signed_in || (await this.env.OAUTH_SESSION.get(key)) !== null;
    return { signedIn, ended: !!row?.ended };
  }

  async isEndedSession(sessionId: string): Promise<boolean> {
    const row = await this.env.DB.prepare("SELECT 1 AS found FROM send_limits WHERE key = ? AND expires_at > ?")
      .bind(`ended:${sessionId}`, nowSec())
      .first();
    return row !== null;
  }

  async setSession(sessionId: string, value: AppSession, ttlSeconds: number): Promise<void> {
    const expiresAt = nowSec() + ttlSeconds;
    await this.env.MADO_SESSION.put(sessionId, JSON.stringify(value), {
      expirationTtl: ttlSeconds,
      metadata: { expiresAt } satisfies SessionMeta,
    });
  }

  async delSession(sessionId: string): Promise<void> {
    await this.env.MADO_SESSION.delete(sessionId);
  }

  async markSessionEnded(sessionId: string, ttlSeconds: number): Promise<void> {
    await this.hitLimit(`ended:${sessionId}`, ttlSeconds);
  }

  async addUser(did: string): Promise<void> {
    await this.env.DB.prepare(
      "INSERT OR IGNORE INTO users (did, added_at) VALUES (?, ?)"
    )
      .bind(did, nowSec())
      .run();
  }

  async getMainBoxRkey(did: string): Promise<string | null> {
    const row = await this.env.DB.prepare(
      "SELECT main_box_rkey FROM users WHERE did = ?"
    )
      .bind(did)
      .first<{ main_box_rkey: string | null }>();
    return row?.main_box_rkey ?? null;
  }

  async setMainBoxRkey(did: string, rkey: string | null): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO users (did, added_at, main_box_rkey) VALUES (?, ?, ?)
       ON CONFLICT(did) DO UPDATE SET main_box_rkey = excluded.main_box_rkey`
    )
      .bind(did, nowSec(), rkey)
      .run();
  }

  oauthSessionKey(deviceKey: string, did: string): string {
    return `${deviceKey}:${did}`;
  }

  async addDeviceSession(deviceKey: string, did: string): Promise<void> {
    const now = nowSec();
    await this.env.DB.prepare(
      "INSERT OR REPLACE INTO device_sessions (device_key, did, created_at, last_seen) VALUES (?, ?, ?, ?)"
    )
      .bind(deviceKey, did, now, now)
      .run();
  }

  async forgetDevice(deviceKey: string, did: string): Promise<void> {
    await this.delOAuthSession(this.oauthSessionKey(deviceKey, did));
    await this.removeDeviceSession(deviceKey);
  }

  async removeDeviceSession(deviceKey: string): Promise<void> {
    await this.env.DB.prepare("DELETE FROM device_sessions WHERE device_key = ?")
      .bind(deviceKey)
      .run();
  }

  async listDeviceSessions(createdBefore: number): Promise<{ deviceKey: string; did: string }[]> {
    const { results } = await this.env.DB.prepare(
      "SELECT device_key, did FROM device_sessions WHERE created_at < ? ORDER BY created_at, device_key"
    )
      .bind(createdBefore)
      .all<{ device_key: string; did: string }>();
    return results.map((r: { device_key: string; did: string }) => ({
      deviceKey: r.device_key,
      did: r.did,
    }));
  }

  async forgetKeylessDevices(createdBefore: number): Promise<number> {
    const { results } = await this.env.DB.prepare(
      `SELECT device_key, did FROM device_sessions
       WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM oauth_sessions WHERE key = device_key || ':' || did)`
    )
      .bind(createdBefore)
      .all<{ device_key: string; did: string }>();
    let forgotten = 0;
    for (const { device_key, did } of results) {
      const key = this.oauthSessionKey(device_key, did);
      if ((await this.env.OAUTH_SESSION.get(key)) !== null) continue;
      const row = await this.env.DB.prepare(
        `DELETE FROM device_sessions
         WHERE device_key = ?1 AND NOT EXISTS (SELECT 1 FROM oauth_sessions WHERE key = ?2) RETURNING device_key`
      )
        .bind(device_key, key)
        .first();
      if (row) forgotten++;
    }
    return forgotten;
  }

  async listDeviceKeysForDid(did: string): Promise<string[]> {
    const { results } = await this.env.DB.prepare(
      "SELECT device_key FROM device_sessions WHERE did = ? ORDER BY last_seen DESC"
    )
      .bind(did)
      .all<{ device_key: string }>();
    return results.map((r: { device_key: string }) => r.device_key);
  }

  async canReceive(did: string): Promise<boolean> {
    const { results } = await this.env.DB.prepare(
      `SELECT device_key, EXISTS (SELECT 1 FROM oauth_sessions WHERE key = device_key || ':' || did) AS has_key
       FROM device_sessions WHERE did = ?`
    )
      .bind(did)
      .all<{ device_key: string; has_key: number }>();
    if (results.some((r: { has_key: number }) => r.has_key)) return true;
    const legacy = await Promise.all(
      results.map((r: { device_key: string }) => this.env.OAUTH_SESSION.get(this.oauthSessionKey(r.device_key, did)).catch(() => "unreadable"))
    );
    return legacy.some((value: string | null) => value !== null);
  }

  async addBlock(ownerDid: string, targetDid: string): Promise<void> {
    await this.env.DB.prepare(
      "INSERT OR IGNORE INTO blocks (owner_did, target_did, blocked_at) VALUES (?, ?, ?)"
    )
      .bind(ownerDid, targetDid, nowSec())
      .run();
  }

  async removeBlock(ownerDid: string, targetDid: string): Promise<void> {
    await this.env.DB.prepare(
      "DELETE FROM blocks WHERE owner_did = ? AND target_did = ?"
    )
      .bind(ownerDid, targetDid)
      .run();
  }

  async listBlocks(ownerDid: string): Promise<string[]> {
    const { results } = await this.env.DB.prepare(
      "SELECT target_did FROM blocks WHERE owner_did = ? ORDER BY blocked_at DESC"
    )
      .bind(ownerDid)
      .all<{ target_did: string }>();
    return results.map((r: { target_did: string }) => r.target_did);
  }

  async isBlocked(ownerDid: string, targetDid: string): Promise<boolean> {
    const row = await this.env.DB.prepare(
      "SELECT 1 FROM blocks WHERE owner_did = ? AND target_did = ?"
    )
      .bind(ownerDid, targetDid)
      .first();
    return row !== null;
  }

  async findPendingDelivery(d: { ownerDid: string; boxRkey: string; senderDid: string; body: string }): Promise<string | null> {
    const row = await this.env.DB.prepare(
      "SELECT koe_rkey FROM deliveries WHERE owner_did = ? AND sender_did = ? AND box_rkey = ? AND body = ? AND sent_at IS NULL LIMIT 1"
    )
      .bind(d.ownerDid, d.senderDid, d.boxRkey, d.body)
      .first<{ koe_rkey: string }>();
    return row?.koe_rkey ?? null;
  }

  async recordPendingDelivery(d: { ownerDid: string; koeRkey: string; boxRkey: string; senderDid: string; body: string }): Promise<void> {
    await this.env.DB.prepare(
      "INSERT INTO deliveries (owner_did, koe_rkey, box_rkey, sender_did, sent_at, body) VALUES (?, ?, ?, ?, NULL, ?)"
    )
      .bind(d.ownerDid, d.koeRkey, d.boxRkey, d.senderDid, d.body)
      .run();
  }

  async confirmDelivery(ownerDid: string, koeRkey: string): Promise<void> {
    await this.env.DB.prepare("UPDATE deliveries SET sent_at = ? WHERE owner_did = ? AND koe_rkey = ?")
      .bind(nowSec(), ownerDid, koeRkey)
      .run();
  }

  async dropPendingDelivery(ownerDid: string, koeRkey: string): Promise<void> {
    await this.env.DB.prepare("DELETE FROM deliveries WHERE owner_did = ? AND koe_rkey = ? AND sent_at IS NULL")
      .bind(ownerDid, koeRkey)
      .run();
  }

  async recordDelivery(d: { ownerDid: string; koeRkey: string; boxRkey: string; senderDid: string; body: string }): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO deliveries (owner_did, koe_rkey, box_rkey, sender_did, sent_at, body) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (owner_did, koe_rkey) DO UPDATE SET box_rkey = excluded.box_rkey, sender_did = excluded.sender_did, sent_at = excluded.sent_at, body = excluded.body`
    )
      .bind(d.ownerDid, d.koeRkey, d.boxRkey, d.senderDid, nowSec(), d.body)
      .run();
  }

  async deleteDeliveries(ownerDid: string, koeRkeys: string[], boxRkey?: string): Promise<void> {
    const db = this.env.DB;
    const chunks = Array.from({ length: Math.ceil(koeRkeys.length / 90) }, (_, i) => koeRkeys.slice(i * 90, i * 90 + 90));
    const stmts = chunks.map((chunk) =>
      db.prepare(`DELETE FROM deliveries WHERE owner_did = ? AND koe_rkey IN (${chunk.map(() => "?").join(",")})`).bind(ownerDid, ...chunk)
    );
    if (boxRkey) stmts.push(db.prepare("DELETE FROM deliveries WHERE owner_did = ? AND box_rkey = ?").bind(ownerDid, boxRkey));
    if (stmts.length) await db.batch(stmts);
  }

  async getDelivery(ownerDid: string, koeRkey: string): Promise<{ senderDid: string | null; handled: boolean }> {
    const row = await this.env.DB.prepare(
      "SELECT sender_did, owner_handled_at IS NOT NULL AS handled FROM deliveries WHERE owner_did = ? AND koe_rkey = ?"
    )
      .bind(ownerDid, koeRkey)
      .first<{ sender_did: string | null; handled: number }>();
    return { senderDid: row?.sender_did ?? null, handled: !!row?.handled };
  }

  async listDeliveryState(
    ownerDid: string
  ): Promise<{ handled: Set<string>; senders: Map<string, string>; latestSentAt: number }> {
    const { results } = await this.env.DB.prepare(
      "SELECT koe_rkey, sender_did, sent_at, owner_handled_at IS NOT NULL AS handled FROM deliveries WHERE owner_did = ?"
    )
      .bind(ownerDid)
      .all<{ koe_rkey: string; sender_did: string | null; sent_at: number | null; handled: number }>();
    const handled = new Set<string>();
    const senders = new Map<string, string>();
    let latestSentAt = 0;
    for (const r of results) {
      if (r.handled) handled.add(r.koe_rkey);
      if (r.sender_did) senders.set(r.koe_rkey, r.sender_did);
      if (r.sent_at && r.sent_at > latestSentAt) latestSentAt = r.sent_at;
    }
    return { handled, senders, latestSentAt };
  }

  async markHandled(ownerDid: string, rkey: string): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO deliveries (owner_did, koe_rkey, owner_handled_at) VALUES (?, ?, ?)
       ON CONFLICT (owner_did, koe_rkey) DO UPDATE SET owner_handled_at = COALESCE(owner_handled_at, excluded.owner_handled_at)`
    )
      .bind(ownerDid, rkey, nowSec())
      .run();
  }

  async unmarkHandled(ownerDid: string, rkey: string): Promise<void> {
    await this.env.DB.prepare(
      "UPDATE deliveries SET owner_handled_at = NULL WHERE owner_did = ? AND koe_rkey = ?"
    )
      .bind(ownerDid, rkey)
      .run();
  }

  async getSentCopy(
    ownerDid: string,
    koeRkey: string,
    senderDid: string
  ): Promise<{ boxRkey: string | null; sentAt: string; body: string } | null> {
    const row = await this.env.DB.prepare(
      "SELECT box_rkey, sent_at, body FROM deliveries WHERE owner_did = ? AND koe_rkey = ? AND sender_did = ? AND sent_at IS NOT NULL AND body IS NOT NULL"
    )
      .bind(ownerDid, koeRkey, senderDid)
      .first<{ box_rkey: string | null; sent_at: number; body: string }>();
    if (!row) return null;
    return { boxRkey: row.box_rkey, sentAt: new Date(row.sent_at * 1000).toISOString(), body: row.body };
  }

  async listSent(senderDid: string, limit: number): Promise<SentRef[]> {
    type Row = { owner_did: string; koe_rkey: string; box_rkey: string | null; sent_at: number; body: string; sender_read_at: number | null };
    const { results } = await this.env.DB.prepare(
      "SELECT owner_did, koe_rkey, box_rkey, sent_at, body, sender_read_at FROM deliveries WHERE sender_did = ? AND sent_at IS NOT NULL ORDER BY sent_at DESC LIMIT ?"
    )
      .bind(senderDid, limit)
      .all<Row>();
    return results.map((r: Row) => ({
      ownerDid: r.owner_did,
      koeRkey: r.koe_rkey,
      boxRkey: r.box_rkey,
      sentAt: new Date(r.sent_at * 1000).toISOString(),
      body: r.body,
      readAt: r.sender_read_at === null ? null : new Date(r.sender_read_at * 1000).toISOString(),
    }));
  }

  async markSentRead(senderDid: string, ownerDid: string, koeRkey: string, seenUntil: number): Promise<void> {
    await this.env.DB.prepare(
      "UPDATE deliveries SET sender_read_at = MAX(COALESCE(sender_read_at, 0), ?1) WHERE sender_did = ?2 AND owner_did = ?3 AND koe_rkey = ?4"
    )
      .bind(seenUntil, senderDid, ownerDid, koeRkey)
      .run();
  }

  async getNotificationPrefs(did: string): Promise<{ dmEnabled: boolean; touched: boolean }> {
    const row = await this.env.DB.prepare(
      "SELECT dm_enabled FROM notification_prefs WHERE did = ?"
    )
      .bind(did)
      .first<{ dm_enabled: number }>();
    return { dmEnabled: (row?.dm_enabled ?? 0) === 1, touched: row !== null };
  }


  async setDmNotify(did: string, enabled: boolean): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO notification_prefs (did, dm_enabled, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(did) DO UPDATE SET dm_enabled = excluded.dm_enabled, updated_at = excluded.updated_at`
    )
      .bind(did, enabled ? 1 : 0, nowSec())
      .run();
  }

  async getCardStyle(did: string): Promise<{ style: unknown; updatedAt: number } | null> {
    const row = await this.env.DB.prepare("SELECT style, updated_at FROM card_styles WHERE did = ?")
      .bind(did)
      .first<{ style: string; updated_at: number }>();
    if (!row) return null;
    try {
      return { style: JSON.parse(row.style), updatedAt: row.updated_at };
    } catch {
      return null;
    }
  }

  async setCardStyle(did: string, style: unknown): Promise<number> {
    const now = nowSec();
    await this.env.DB.prepare(
      `INSERT INTO card_styles (did, style, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (did) DO UPDATE SET style = excluded.style, updated_at = excluded.updated_at`
    )
      .bind(did, JSON.stringify(style), now)
      .run();
    return now;
  }

  async hitLimit(key: string, windowSeconds: number): Promise<number> {
    const now = nowSec();
    const row = await this.env.DB.prepare(
      `INSERT INTO send_limits (key, count, expires_at) VALUES (?1, 1, ?2 + ?3)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN expires_at <= ?2 THEN 1 ELSE count + 1 END,
         expires_at = CASE WHEN expires_at <= ?2 THEN excluded.expires_at ELSE expires_at END
       RETURNING count`
    )
      .bind(key, now, windowSeconds)
      .first<{ count: number }>();
    return row?.count ?? 1;
  }

  async releaseLimits(keys: string[]): Promise<void> {
    const stmt = this.env.DB.prepare("UPDATE send_limits SET count = count - 1 WHERE key = ? AND count > 0");
    await this.env.DB.batch(keys.map((key) => stmt.bind(key)));
  }

  async pruneLimits(): Promise<void> {
    await this.env.DB.prepare("DELETE FROM send_limits WHERE expires_at <= ?")
      .bind(nowSec())
      .run();
  }

  async acquireLock(key: string, token: string, ttlSeconds: number): Promise<boolean> {
    const now = nowSec();
    const row = await this.env.DB.prepare(
      `INSERT INTO oauth_locks (key, token, expires_at) VALUES (?1, ?2, ?3 + ?4)
       ON CONFLICT (key) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at
       WHERE oauth_locks.expires_at <= ?3
       RETURNING token`
    )
      .bind(key, token, now, ttlSeconds)
      .first<{ token: string }>();
    return row?.token === token;
  }

  async releaseLock(key: string, token: string): Promise<void> {
    await this.env.DB.prepare("DELETE FROM oauth_locks WHERE key = ? AND token = ?")
      .bind(key, token)
      .run();
  }
}
