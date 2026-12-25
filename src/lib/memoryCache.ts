export function memoryCache<V>(ttlMs: number, max: number) {
  const entries = new Map<string, { value: V; at: number }>();
  return {
    get(key: string): V | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (Date.now() - entry.at > ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: V): void {
      entries.delete(key);
      entries.set(key, { value, at: Date.now() });
      if (entries.size > max) entries.delete(entries.keys().next().value as string);
    },
    del(key: string): void {
      entries.delete(key);
    },
  };
}
