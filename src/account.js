// Password reset and email verification. Mail goes out through the Resend HTTP API (key = Worker secret RESEND_API_KEY).
// Tokens are random, single use, short lived, and only their SHA-256 is stored. Links use the URL fragment (#), which browsers never send to servers.
import { HttpError, json, now, b64url, sha256, ip, rateLimit, audit } from "./lib.js";

export const emailEnabled = (env) => !!(env.RESEND_API_KEY && env.MAIL_FROM);
export async function sendMail(env, to, subject, text) {
  if (!emailEnabled(env)) return false;
  try {
    const r = await fetch(env.RESEND_API || "https://api.resend.com/emails", { method: "POST", headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }), signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch (e) { return false; }
}
async function makeToken(env, userId, kind, ttl) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("DELETE FROM auth_tokens WHERE user_id = ? AND kind = ?").bind(userId, kind).run();
  await env.DB.prepare("INSERT INTO auth_tokens (token_hash, user_id, kind, expires_at) VALUES (?,?,?,?)").bind(await sha256(token), userId, kind, now() + ttl).run();
  return token;
}
// atomic: a token can be used once, even by parallel requests
async function useToken(env, token, kind) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const row = await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id").bind(now(), await sha256(token), kind, now()).first();
  return row ? row.user_id : null;
}
export async function sendVerification(env, request, user) {
  if (!emailEnabled(env)) return false;
  const t = await makeToken(env, user.id, "verify", 86400);
  const link = new URL(request.url).origin + "/#verify=" + t;
  return sendMail(env, user.email, "Confirm your email for BabaSEO AI", `Hello ${String(user.name || "").slice(0, 80)},\n\nConfirm your email address by opening this link (valid for 24 hours):\n${link}\n\nIf you did not create this account you can ignore this message.`);
}

export async function accountRoutes(request, env, url, h) {
  const path = url.pathname, m = request.method;
  if (path === "/api/auth/config" && m === "GET") return json({ email_enabled: emailEnabled(env), registration_open: env.ALLOW_REGISTRATION !== "false" });

  if (path === "/api/auth/forgot" && m === "POST") {
    const b = await h.body(request);
    const email = h.str(b.email, 254, "Email").toLowerCase();
    await rateLimit(env, "forgot-ip:" + (await sha256(ip(request))), 5, 3600);
    await rateLimit(env, "forgot:" + (await sha256(email)), 3, 3600);
    if (!emailEnabled(env)) throw new HttpError(503, "Password reset by email is not set up on this server. Ask the server owner (README: Email setup).");
    const u = await env.DB.prepare("SELECT id, email, name FROM users WHERE email = ?").bind(email).first();
    // Everything that differs between a known and an unknown address happens after the answer is sent, so response time does not reveal accounts.
    if (u) h.waitUntil((async () => {
      const t = await makeToken(env, u.id, "reset", 3600);
      await sendMail(env, u.email, "Reset your BabaSEO AI password", `Hello ${String(u.name).slice(0, 80)},\n\nSomeone asked to reset your password. Open this link within 1 hour to choose a new one:\n${url.origin}/#reset=${t}\n\nIf this was not you, ignore this message. Your password stays the same.`);
      await audit(env, request, u.id, "reset_requested");
    })().catch(() => {}));
    return json({ ok: true, message: "If that email has an account, a reset link was sent." }); // same answer either way
  }

  if (path === "/api/auth/reset" && m === "POST") {
    const b = await h.body(request);
    await rateLimit(env, "reset-ip:" + (await sha256(ip(request))), 10, 3600);
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 10 || password.length > 200) throw new HttpError(400, "Password must be 10 to 200 characters.");
    const uid = await useToken(env, b.token, "reset");
    if (!uid) throw new HttpError(400, "This reset link is invalid or has expired. Ask for a new one.");
    await env.DB.prepare("UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?").bind(await h.hashPassword(password), uid).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(uid).run(); // everyone is signed out
    await audit(env, request, uid, "password_reset");
    return json({ ok: true });
  }

  if (path === "/api/auth/verify/send" && m === "POST") {
    const u = await h.requireUser(env, request);
    if (u.email_verified) return json({ ok: true, already: true });
    if (!emailEnabled(env)) throw new HttpError(503, "Email is not set up on this server (README: Email setup).");
    await rateLimit(env, "vsend:" + u.id, 3, 3600);
    const sent = await sendVerification(env, request, u);
    if (!sent) throw new HttpError(502, "The email could not be sent. Try again later.");
    return json({ ok: true });
  }

  if (path === "/api/auth/verify" && m === "POST") {
    const b = await h.body(request);
    await rateLimit(env, "verify-ip:" + (await sha256(ip(request))), 20, 3600);
    const uid = await useToken(env, b.token, "verify");
    if (!uid) throw new HttpError(400, "This confirmation link is invalid or has expired.");
    await env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = ?").bind(uid).run();
    await audit(env, request, uid, "email_verified");
    return json({ ok: true });
  }
  return null;
}
