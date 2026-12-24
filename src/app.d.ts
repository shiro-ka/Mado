declare global {
  namespace App {
    interface Locals {
      store: import("$lib/store.js").CloudflareStore;
      getSessionEntry(): Promise<import("$lib/store.js").SessionEntry | undefined>;
      getSession(): Promise<import("$lib/store.js").AppSession | undefined>;
    }
    interface Platform {
      env: {
        OAUTH_STATE: KVNamespace;
        OAUTH_SESSION: KVNamespace;
        MADO_SESSION: KVNamespace;
        DB: D1Database;
        OAUTH_PRIVATE_KEYS: string;
        APP_URL: string;
        CRON_SECRET: string;
        MADO_TIMING?: string;
        EVENTS?: { writeDataPoint(point: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void };
        MADO_OFFICIAL_IDENTIFIER?: string;
        MADO_OFFICIAL_APP_PASSWORD?: string;
        MADO_OFFICIAL_PDS?: string;
        MADO_OFFICIAL_HANDLE?: string;
      };
      cf: CfProperties;
      ctx: ExecutionContext;
    }
  }
}

export {};
