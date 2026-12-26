import type { CloudflareStore } from "$lib/store.server.js";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

export function d1() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), "utf8"));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    rows: () => db.prepare(sql).all(...(args as never[])) as Record<string, unknown>[],
    async first() {
      return this.rows()[0] ?? null;
    },
    async all() {
      return { results: this.rows() };
    },
    async run() {
      db.prepare(sql).run(...(args as never[]));
      return {};
    },
  });
  return { prepare: (sql: string) => statement(sql), batch: async (list: { rows(): unknown }[]) => list.map((s) => s.rows()) };
}

export function kv() {
  const map = new Map<string, { value: string; metadata: unknown }>();
  const read = (key: string, type?: string) => {
    const value = map.get(key)?.value;
    return value === undefined ? null : type === "json" ? JSON.parse(value) : value;
  };
  return {
    get: async (key: string, type?: string) => read(key, type),
    getWithMetadata: async (key: string, type?: string) => ({ value: read(key, type), metadata: map.get(key)?.metadata ?? null }),
    put: async (key: string, value: string, options?: { metadata?: unknown }) => void map.set(key, { value, metadata: options?.metadata }),
    delete: async (key: string) => void map.delete(key),
  };
}

export async function deliver(store: CloudflareStore, koe: Parameters<CloudflareStore["recordPendingDelivery"]>[0]) {
  await store.recordPendingDelivery(koe);
  await store.confirmDelivery(koe.ownerDid, koe.koeRkey);
}
