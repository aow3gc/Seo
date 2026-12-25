// Shared helpers.
export const enc = new TextEncoder();

export const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const now = () => Math.floor(Date.now() / 1000);
export const uid = () => crypto.randomUUID();

export async function sha256(text) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SEC_HEADERS, ...headers } });
export const SEC_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

export function ip(request) { return request.headers.get("cf-connecting-ip") || "local"; }

// One atomic statement (no read-then-write gap), so parallel requests cannot slip past the limit.
export async function rateLimit(env, key, max, windowSec) {
  const t = now();
  const row = await env.DB.prepare(
    "INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1) ON CONFLICT(key) DO UPDATE SET " +
    "count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END, " +
    "window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END RETURNING count"
  ).bind(key, t, windowSec).first();
  if (row.count > max) throw new HttpError(429, "Too many attempts. Try again later.");
}
export async function audit(env, request, userId, action, detail = "") {
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, detail, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(userId, action, String(detail).slice(0, 200), (await sha256(ip(request))).slice(0, 16), now()).run();
}


export function requireVerified(p) {
  if (!p.verified_at) throw new HttpError(403, "Verify that you own this website first (Websites page). This stops other people from crawling sites that are not theirs.");
}
