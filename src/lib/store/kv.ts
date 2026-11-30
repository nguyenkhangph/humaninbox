import fs from "node:fs";
import path from "node:path";
import { settings } from "../config";

/**
 * The smallest key-value surface HumanInbox needs. Two backends:
 *  - Upstash Redis / Vercel KV in production (atomic SET NX for the daily quota)
 *  - an in-process map, optionally persisted to .data/store.json, for dev and tests
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { nx?: boolean; exSeconds?: number }): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Prepend to a list (newest first). */
  lpush(key: string, value: string): Promise<void>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
}

type Entry = { v: unknown; exp?: number };

export class MemoryKV implements KV {
  private data = new Map<string, Entry>();
  private mtime = 0;
  constructor(private file?: string) {
    this.reload();
  }
  /** Dev only: pick up writes made by scripts in another process. */
  private reload() {
    if (!this.file || !fs.existsSync(this.file)) return;
    const m = fs.statSync(this.file).mtimeMs;
    if (m === this.mtime) return;
    this.mtime = m;
    const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as Record<string, Entry>;
    this.data = new Map(Object.entries(raw));
  }
  private flush() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(Object.fromEntries(this.data)));
    this.mtime = fs.statSync(this.file).mtimeMs;
  }
  private live(key: string): Entry | undefined {
    this.reload();
    const e = this.data.get(key);
    if (e?.exp && e.exp < Date.now()) {
      this.data.delete(key);
      return undefined;
    }
    return e;
  }
  async get<T>(key: string) {
    const e = this.live(key);
    return e ? (structuredClone(e.v) as T) : null;
  }
  async set(key: string, value: unknown, opts: { nx?: boolean; exSeconds?: number } = {}) {
    if (opts.nx && this.live(key)) return false;
    this.data.set(key, {
      v: structuredClone(value),
      exp: opts.exSeconds ? Date.now() + opts.exSeconds * 1000 : undefined,
    });
    this.flush();
    return true;
  }
  async del(key: string) {
    this.data.delete(key);
    this.flush();
  }
  async lpush(key: string, value: string) {
    const list = ((this.live(key)?.v as string[]) ?? []).slice();
    list.unshift(value);
    this.data.set(key, { v: list });
    this.flush();
  }
  async lrange(key: string, start: number, stop: number) {
    const list = (this.live(key)?.v as string[]) ?? [];
    return list.slice(start, stop === -1 ? undefined : stop + 1);
  }
}

class UpstashKV implements KV {
  // Lazy import keeps @upstash/redis out of tests.
  private clientP: Promise<import("@upstash/redis").Redis>;
  constructor(url: string, token: string) {
    this.clientP = import("@upstash/redis").then(({ Redis }) => new Redis({ url, token }));
  }
  async get<T>(key: string) {
    return ((await (await this.clientP).get<T>(key)) ?? null) as T | null;
  }
  async set(key: string, value: unknown, opts: { nx?: boolean; exSeconds?: number } = {}) {
    const c = await this.clientP;
    const o: Record<string, unknown> = {};
    if (opts.nx) o.nx = true;
    if (opts.exSeconds) o.ex = opts.exSeconds;
    const r = await c.set(key, value, o as never);
    return r === "OK";
  }
  async del(key: string) {
    await (await this.clientP).del(key);
  }
  async lpush(key: string, value: string) {
    await (await this.clientP).lpush(key, value);
  }
  async lrange(key: string, start: number, stop: number) {
    return (await (await this.clientP).lrange<string>(key, start, stop)).map(String);
  }
}

let singleton: KV | undefined;

/**
 * Where state lives:
 *  - "redis"     Upstash / Vercel KV: durable
 *  - "file"      .data/store.json: local dev only
 *  - "ephemeral" a serverless deploy without KV: every write would vanish
 */
export type StorageMode = "redis" | "file" | "ephemeral";

export function storageMode(): StorageMode {
  if (settings.kv()) return "redis";
  if (process.env.VERCEL) return "ephemeral";
  return "file";
}

/** Refuse writes that would silently disappear, so nobody pays for a message that is then lost. */
export function durableStorageError(): string | null {
  return storageMode() === "ephemeral"
    ? "Storage is not configured on this deployment (KV_REST_API_URL / KV_REST_API_TOKEN missing). Nothing was saved and nobody was charged."
    : null;
}

export function kv(): KV {
  if (singleton) return singleton;
  const cfg = settings.kv();
  if (cfg) {
    singleton = new UpstashKV(cfg.url, cfg.token);
  } else {
    if (process.env.VERCEL) {
      console.warn("[humaninbox] No KV configured on Vercel: writes are refused until KV_REST_API_URL is set.");
    }
    const file = process.env.NODE_ENV === "test" || process.env.VERCEL ? undefined : path.join(process.cwd(), ".data", "store.json");
    singleton = new MemoryKV(file);
  }
  return singleton;
}

/** Tests swap the backend. */
export function setKV(next: KV) {
  singleton = next;
}
