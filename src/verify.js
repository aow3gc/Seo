// Website ownership check: the owner puts a secret code on the site (a file or a meta tag) and we look for it.
import { HttpError, json, now, rateLimit, audit } from "./lib.js";
import { fetchChain, readCapped } from "./audits.js";

export async function verifyRoutes(request, env, url, h) {
  const mm = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/verify$/);
  if (!mm || request.method !== "POST") return null;
  const u = await h.requireUser(env, request);
  const p = await h.ownedProject(env, u.id, mm[1]);
  if (p.verified_at) return json({ verified: true, already: true });
  await rateLimit(env, "verify:" + u.id, 20, 3600);
  const token = p.verify_token, origin = new URL("https://" + p.domain + "/");
  let found = false;
  try {
    const f = await fetchChain(env, new URL("/babaseo-verify.txt", origin), p.domain);
    if (f.res.status === 200 && !f.blocked) found = (await readCapped(f.res, 2000)).trim() === token; else await f.res.body?.cancel();
  } catch (e) { /* try the meta tag */ }
  if (!found) {
    try {
      const f = await fetchChain(env, origin, p.domain);
      if (f.res.status === 200 && !f.blocked) {
        const html = await readCapped(f.res, 300000);
        for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
          if (/name\s*=\s*["']babaseo-verification["']/i.test(tag)) { const c = tag.match(/content\s*=\s*["']([^"']*)["']/i); if (c && c[1].trim() === token) { found = true; break; } }
        }
      } else await f.res.body?.cancel();
    } catch (e) { /* not reachable */ }
  }
  if (!found) return json({ verified: false, error: "We could not find the code on " + p.domain + ". Add the file or the meta tag exactly as shown, then try again." }, 409);
  await env.DB.prepare("UPDATE projects SET verified_at = ? WHERE id = ? AND user_id = ?").bind(now(), p.id, u.id).run();
  await audit(env, request, u.id, "project_verified", p.id);
  return json({ verified: true });
}
