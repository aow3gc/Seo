// Optional two-factor sign-in (TOTP, RFC 6238: 6 digits, 30 s, HMAC-SHA1) compatible with Google Authenticator, Authy, 1Password, etc.
// The secret is stored AES-GCM encrypted (key = Worker secret TOKEN_ENC_KEY). Recovery codes are stored only as SHA-256 hashes.
import { HttpError, json, now, b64url, sha256, rateLimit, audit } from "./lib.js";
import { seal, unseal } from "./google.js";

const A32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const enc32 = (bytes) => { let bits = 0, v = 0, o = ""; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { o += A32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) o += A32[(v << (5 - bits)) & 31]; return o; };
const dec32 = (s) => { let bits = 0, v = 0; const out = []; for (const ch of s.replace(/[\s=]/g, "").toUpperCase()) { const i = A32.indexOf(ch); if (i < 0) throw new Error("bad"); v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); };

export async function hotp(secretBytes, step) {
  const k = await crypto.subtle.importKey("raw", secretBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new Uint8Array(8); new DataView(msg.buffer).setUint32(4, step >>> 0); new DataView(msg.buffer).setUint32(0, Math.floor(step / 4294967296));
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, msg)), o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, "0");
}
export const totpAvailable = (env) => !!env.TOKEN_ENC_KEY;
// Returns the matching time step (so it can be remembered and not accepted twice) or 0.
export async function checkTotp(secretB32, code, lastStep) {
  if (!/^\d{6}$/.test(code)) return 0;
  const sec = dec32(secretB32), cur = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) { const st = cur + d; if (st > lastStep && (await hotp(sec, st)) === code) return st; }
  return 0;
}
const norm = (c) => String(c || "").replace(/[\s-]/g, "").toLowerCase();
// Called from login after the password was correct. Returns true when the second factor is fine.
export async function checkSecondFactor(env, u, rawCode) {
  const code = String(rawCode || "").trim();
  if (/^\d{6}$/.test(code)) {
    const st = await checkTotp(await unseal(env, u.totp_secret), code, u.totp_last_step);
    if (!st) return false;
    const r = await env.DB.prepare("UPDATE users SET totp_last_step = ? WHERE id = ? AND totp_last_step < ?").bind(st, u.id, st).run(); // atomic: a code works once
    return r.meta.changes === 1;
  }
  const h = await sha256("rc:" + norm(code));
  const r = await env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ? AND code_hash = ?").bind(u.id, h).run();
  return r.meta.changes === 1;
}

export async function twofaRoutes(request, env, url, h) {
  const path = url.pathname, m = request.method;
  if (!path.startsWith("/api/auth/2fa")) return null;
  const u = await h.requireUser(env, request);
  const row = await env.DB.prepare("SELECT password_hash, totp_secret, totp_enabled FROM users WHERE id = ?").bind(u.id).first();
  if (path === "/api/auth/2fa" && m === "GET") return json({ available: totpAvailable(env), enabled: !!row.totp_enabled, pending: !!row.totp_secret && !row.totp_enabled });
  if (!totpAvailable(env)) throw new HttpError(503, "Two-factor sign-in needs the server secret TOKEN_ENC_KEY (README).");
  await rateLimit(env, "2fa:" + u.id, 15, 3600);
  const b = await h.body(request);
  const pw = typeof b.password === "string" ? b.password.slice(0, 200) : "";
  const pwOk = async () => h.verifyPassword(pw, row.password_hash);
  if (path === "/api/auth/2fa/setup" && m === "POST") {
    if (row.totp_enabled) throw new HttpError(409, "Two-factor sign-in is already on.");
    if (!(await pwOk())) throw new HttpError(403, "Password is wrong.");
    const secret = enc32(crypto.getRandomValues(new Uint8Array(20)));
    await env.DB.prepare("UPDATE users SET totp_secret = ?, totp_last_step = 0 WHERE id = ?").bind(await seal(env, secret), u.id).run();
    const uri = `otpauth://totp/BabaSEO:${encodeURIComponent(u.email)}?secret=${secret}&issuer=BabaSEO&algorithm=SHA1&digits=6&period=30`;
    return json({ secret, uri });
  }
  if (path === "/api/auth/2fa/enable" && m === "POST") {
    if (row.totp_enabled) throw new HttpError(409, "Two-factor sign-in is already on.");
    if (!row.totp_secret) throw new HttpError(400, "Start the setup first.");
    const st = await checkTotp(await unseal(env, row.totp_secret), String(b.code || "").trim(), 0);
    if (!st) throw new HttpError(400, "That code is not right. Check the time on your phone and try again.");
    const codes = Array.from({ length: 8 }, () => b64url(crypto.getRandomValues(new Uint8Array(6))).toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 10));
    const batch = [env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(u.id), env.DB.prepare("UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?").bind(st, u.id)];
    const hashes = await Promise.all(codes.map((c) => sha256("rc:" + c)));
    hashes.forEach((x) => batch.push(env.DB.prepare("INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)").bind(u.id, x)));
    await env.DB.batch(batch);
    await audit(env, request, u.id, "2fa_enabled");
    return json({ ok: true, recovery_codes: codes });
  }
  if (path === "/api/auth/2fa/disable" && m === "POST") {
    if (!row.totp_enabled) throw new HttpError(409, "Two-factor sign-in is not on.");
    if (!(await pwOk())) throw new HttpError(403, "Password is wrong.");
    const full = await env.DB.prepare("SELECT id, totp_secret, totp_last_step FROM users WHERE id = ?").bind(u.id).first();
    if (!(await checkSecondFactor(env, full, b.code))) throw new HttpError(403, "The code is not right.");
    await env.DB.batch([env.DB.prepare("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?").bind(u.id), env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(u.id)]);
    await audit(env, request, u.id, "2fa_disabled");
    return json({ ok: true });
  }
  throw new HttpError(404, "Not found.");
}
