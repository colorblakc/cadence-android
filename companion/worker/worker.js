import { DurableObject } from "cloudflare:workers";

const limit = 500000;
const headers = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "X-Content-Type-Options": "nosniff"
};
const empty = status => new Response(null, { status, headers });

export class Snapshot extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS latest (id INTEGER PRIMARY KEY, body TEXT NOT NULL)");
  }

  read() {
    return this.sql.exec("SELECT body FROM latest WHERE id = 1").toArray()[0]?.body ?? null;
  }

  write(body) {
    this.sql.exec("INSERT OR REPLACE INTO latest (id, body) VALUES (1, ?)", body);
  }
}

async function handle(request, env) {
  if (new URL(request.url).pathname !== "/status") return empty(404);
  const method = request.method;
  if (method !== "GET" && method !== "PUT") return empty(405);
  const token = method === "GET" ? env.READ_TOKEN : env.WRITE_TOKEN;
  if (!token || env.READ_TOKEN === env.WRITE_TOKEN) return empty(403);
  const encoder = new TextEncoder();
  const expected = encoder.encode("Bearer " + token);
  const actual = encoder.encode(request.headers.get("Authorization") || "");
  if (actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected))
    return empty(403);

  const store = env.SNAPSHOT.get(env.SNAPSHOT.idFromName("latest"));
  if (method === "GET") {
    const body = await store.read();
    return body === null ? empty(404) : new Response(body, { headers });
  }

  if (Number(request.headers.get("Content-Length")) > limit) return empty(413);
  if (!request.body) return empty(400);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (size + value.length > limit) {
      await reader.cancel();
      return empty(413);
    }
    bytes.set(value, size);
    size += value.length;
  }
  let body;
  try {
    body = new TextDecoder("utf-8", {fatal:true}).decode(bytes.subarray(0, size));
    JSON.parse(body);
  } catch {
    return empty(400);
  }
  await store.write(body);
  return empty(204);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch {
      return empty(503);
    }
  }
};
