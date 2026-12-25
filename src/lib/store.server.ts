import type { AnswerRef, BoxRef, SentRef } from "./types.js";
import { tidSeconds } from "./urls.js";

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
    await this.setOAuthSession(key, legacy);
    await this.env.OAUTH_SESSION.delete(key);
    return legacy;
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

  async listDeviceKeysForDid(did: string): Promise<string[]> {
    const { results } = await this.env.DB.prepare(
      "SELECT device_key FROM device_sessions WHERE did = ? ORDER BY last_seen DESC"
    )
      .bind(did)
      .all<{ device_key: string }>();
    return results.map((r: { device_key: string }) => r.device_key);
  }

  async canReceive(did: string): Promise<boolean> {
    const row = await this.env.DB.prepare(
      "SELECT 1 FROM device_sessions WHERE did = ? LIMIT 1"
    )
      .bind(did)
      .first();
    return row !== null;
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
    for (const chunk of chunks) {
      stmts.push(db.prepare(`DELETE FROM answers WHERE owner_did = ? AND koe_rkey IN (${chunk.map(() => "?").join(",")})`).bind(ownerDid, ...chunk));
    }
    if (boxRkey) {
      stmts.push(db.prepare("DELETE FROM deliveries WHERE owner_did = ? AND box_rkey = ?").bind(ownerDid, boxRkey));
      stmts.push(db.prepare("DELETE FROM boxes WHERE owner_did = ? AND rkey = ?").bind(ownerDid, boxRkey));
    }
    if (stmts.length) await db.batch(stmts);
  }

  async upsertAnswer(a: AnswerRef): Promise<void> {
    await this.env.DB.prepare(
      "INSERT INTO answers (owner_did, rkey, koe_rkey, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner_did, rkey) DO UPDATE SET koe_rkey = excluded.koe_rkey, created_at = excluded.created_at"
    )
      .bind(a.ownerDid, a.rkey, a.koeRkey, a.createdAt)
      .run();
  }

  async deleteAnswer(ownerDid: string, rkey: string): Promise<void> {
    await this.env.DB.prepare("DELETE FROM answers WHERE owner_did = ? AND rkey = ?").bind(ownerDid, rkey).run();
  }

  async upsertBox(b: BoxRef): Promise<void> {
    await this.env.DB.prepare(
      "INSERT INTO boxes (owner_did, rkey, slug, title) VALUES (?, ?, ?, ?) ON CONFLICT (owner_did, rkey) DO UPDATE SET slug = excluded.slug, title = excluded.title"
    )
      .bind(b.ownerDid, b.rkey, b.slug, b.title)
      .run();
  }

  async listAnswerRefs(ownerDid: string, koeRkey: string): Promise<AnswerRef[]> {
    type Row = { rkey: string; created_at: number };
    const { results } = await this.env.DB.prepare(
      "SELECT rkey, created_at FROM answers WHERE owner_did = ? AND koe_rkey = ? ORDER BY created_at, rkey"
    )
      .bind(ownerDid, koeRkey)
      .all<Row>();
    return results.map((r: Row) => ({ ownerDid, rkey: r.rkey, koeRkey, createdAt: r.created_at }));
  }

  async listSentAnswerRefs(senderDid: string, koes: { ownerDid: string; koeRkey: string }[], perKoe: number): Promise<AnswerRef[]> {
    if (!koes.length) return [];
    type Row = { owner_did: string; rkey: string; koe_rkey: string; created_at: number };
    const { results } = await this.env.DB.prepare(
      `SELECT owner_did, rkey, koe_rkey, created_at FROM (
         SELECT a.owner_did, a.rkey, a.koe_rkey, a.created_at,
           ROW_NUMBER() OVER (PARTITION BY a.owner_did, a.koe_rkey ORDER BY a.created_at DESC, a.rkey DESC) AS n
         FROM answers a JOIN deliveries d ON d.owner_did = a.owner_did AND d.koe_rkey = a.koe_rkey
         WHERE d.sender_did = ? AND (${koes.map(() => "(a.owner_did = ? AND a.koe_rkey = ?)").join(" OR ")})
       ) WHERE n <= ? ORDER BY created_at, rkey`
    )
      .bind(senderDid, ...koes.flatMap((k) => [k.ownerDid, k.koeRkey]), perKoe)
      .all<Row>();
    return results.map((r: Row) => ({ ownerDid: r.owner_did, rkey: r.rkey, koeRkey: r.koe_rkey, createdAt: r.created_at }));
  }

  async listAnswerRkeys(ownerDid: string, koeRkeys: string[]): Promise<string[]> {
    const { results } = await this.env.DB.prepare(
      "SELECT rkey FROM answers WHERE owner_did = ?1 AND koe_rkey IN (SELECT value FROM json_each(?2)) ORDER BY created_at DESC"
    )
      .bind(ownerDid, JSON.stringify(koeRkeys))
      .all<{ rkey: string }>();
    return results.map((r: { rkey: string }) => r.rkey);
  }

  async deleteBox(ownerDid: string, rkey: string): Promise<void> {
    await this.env.DB.prepare("DELETE FROM boxes WHERE owner_did = ? AND rkey = ?").bind(ownerDid, rkey).run();
  }

  async syncAnswers(ownerDid: string, answers: AnswerRef[], goneBefore: number): Promise<void> {
    const db = this.env.DB;
    type Row = { rkey: string; koe_rkey: string; created_at: number };
    const { results } = await db.prepare("SELECT rkey, koe_rkey, created_at FROM answers WHERE owner_did = ?").bind(ownerDid).all<Row>();
    const rows = new Map<string, Row>(results.map((r: Row) => [r.rkey, r]));
    const changed = answers.filter((a) => {
      const row = rows.get(a.rkey);
      return row?.koe_rkey !== a.koeRkey || row.created_at !== a.createdAt;
    });
    const live = new Set(answers.map((a) => a.rkey));
    const gone = answers.length ? [...rows.values()].filter((r) => !live.has(r.rkey) && r.created_at < goneBefore).map((r) => r.rkey) : [];

    const stmts = [];
    if (changed.length)
      stmts.push(
        db
          .prepare(
            `INSERT INTO answers (owner_did, rkey, koe_rkey, created_at)
             SELECT ?1, value ->> 'rkey', value ->> 'koeRkey', value ->> 'createdAt' FROM json_each(?2) WHERE true
             ON CONFLICT (owner_did, rkey) DO UPDATE SET koe_rkey = excluded.koe_rkey, created_at = excluded.created_at`
          )
          .bind(ownerDid, JSON.stringify(changed))
      );
    if (gone.length)
      stmts.push(
        db.prepare("DELETE FROM answers WHERE owner_did = ?1 AND rkey IN (SELECT value FROM json_each(?2))").bind(ownerDid, JSON.stringify(gone))
      );
    if (stmts.length) await db.batch(stmts);
  }

  async syncBoxes(ownerDid: string, boxes: BoxRef[], goneBefore: number): Promise<void> {
    const db = this.env.DB;
    type Row = { rkey: string; slug: string; title: string };
    const { results } = await db.prepare("SELECT rkey, slug, title FROM boxes WHERE owner_did = ?").bind(ownerDid).all<Row>();
    const rows = new Map<string, Row>(results.map((r: Row) => [r.rkey, r]));
    const changed = boxes.filter((b) => {
      const row = rows.get(b.rkey);
      return row?.slug !== b.slug || row.title !== b.title;
    });
    const live = new Set(boxes.map((b) => b.rkey));
    const gone = boxes.length ? [...rows.keys()].filter((rkey) => !live.has(rkey) && tidSeconds(rkey) < goneBefore) : [];

    const stmts = [];
    if (changed.length)
      stmts.push(
        db
          .prepare(
            `INSERT INTO boxes (owner_did, rkey, slug, title)
             SELECT ?1, value ->> 'rkey', value ->> 'slug', value ->> 'title' FROM json_each(?2) WHERE true
             ON CONFLICT (owner_did, rkey) DO UPDATE SET slug = excluded.slug, title = excluded.title`
          )
          .bind(ownerDid, JSON.stringify(changed))
      );
    if (gone.length)
      stmts.push(
        db.prepare("DELETE FROM boxes WHERE owner_did = ?1 AND rkey IN (SELECT value FROM json_each(?2))").bind(ownerDid, JSON.stringify(gone))
      );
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

  async listSent(senderDid: string): Promise<SentRef[]> {
    type Row = {
      owner_did: string;
      koe_rkey: string;
      box_rkey: string | null;
      sent_at: number;
      body: string;
      sender_read_at: number | null;
      box_slug: string | null;
      box_title: string | null;
      answer_count: number;
      last_answer_at: number | null;
    };
    const { results } = await this.env.DB.prepare(
      `SELECT d.owner_did, d.koe_rkey, d.box_rkey, d.sent_at, d.body, d.sender_read_at, b.slug AS box_slug, b.title AS box_title,
         (SELECT COUNT(*) FROM answers a WHERE a.owner_did = d.owner_did AND a.koe_rkey = d.koe_rkey) AS answer_count,
         (SELECT MAX(a.created_at) FROM answers a WHERE a.owner_did = d.owner_did AND a.koe_rkey = d.koe_rkey) AS last_answer_at
       FROM deliveries d LEFT JOIN boxes b ON b.owner_did = d.owner_did AND b.rkey = d.box_rkey
       WHERE d.sender_did = ? AND d.sent_at IS NOT NULL ORDER BY d.sent_at DESC`
    )
      .bind(senderDid)
      .all<Row>();
    return results.map((r: Row) => ({
      ownerDid: r.owner_did,
      koeRkey: r.koe_rkey,
      boxRkey: r.box_rkey,
      sentAt: new Date(r.sent_at * 1000).toISOString(),
      body: r.body,
      readAt: r.sender_read_at === null ? null : new Date(r.sender_read_at * 1000).toISOString(),
      boxSlug: r.box_slug,
      boxTitle: r.box_title,
      answerCount: r.answer_count,
      lastAnswerAt: r.last_answer_at === null ? null : new Date(r.last_answer_at * 1000).toISOString(),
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
