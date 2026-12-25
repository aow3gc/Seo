# BabaSEO Cloud — Bug report and fixes

Only problems that were confirmed by reading the code or by a test are listed. "Verified" says how.

| # | Severity | Problem | Fix | Verified by |
|---|---|---|---|---|
| 1 | HIGH | robots.txt: `*` in the middle of a rule and `$` were not supported; an Allow with the same length as a Disallow did not win; the "most specific group" rule was missing (our own `BabaSEOBot` group did not beat `*`); query strings were ignored | New parser following RFC 9309: groups, `*` and `$`, longest match wins, Allow wins ties, own group beats `*` | 15 unit checks + live crawl skips `/x/secret/` |
| 2 | HIGH | robots.txt returning a 5xx or unreadable was treated as "allowed" | Treated as "crawling not allowed": crawl stops and the audit is marked partial | code + regression test |
| 3 | HIGH | Rate limit read the counter and then wrote it (race): parallel requests could pass the limit | One atomic SQL statement (`INSERT ... ON CONFLICT ... RETURNING count`) | 14 parallel wrong logins: at most 5 tried, rest got 429 |
| 4 | HIGH | An audit that stopped at the page or time limit was saved as a normal finished audit | Audits now carry `complete` and `stopReason`; stored as status `partial`; UI shows a warning; partial audits are not used as the comparison baseline | regression test + UI |
| 5 | MEDIUM | Score could show 100/100 although several checks (page speed, Core Web Vitals, image size) are never run, and the formula was not explained | Score capped at 99, "Not tested" list, formula and penalty shown in the UI | regression test |
| 6 | MEDIUM | Redirect loops and redirects that leave the domain were silent (the 3xx page was just recorded) | New issues `redirect_loop` (critical), `redirect_external`, long chains reported | live crawl against a mock loop |
| 7 | MEDIUM | Project domain accepted IP addresses and local names (`127.0.0.1`, `x.local`, `.internal`, `.lan`) | Rejected at input (the crawler also refuses them) | 12 domain checks |
| 8 | MEDIUM | Google OAuth state was read and then deleted in two steps (two parallel callbacks could both succeed); a denied login left the state valid | Atomic `DELETE ... RETURNING`; the state is consumed even when the user presses Deny | parallel callback test |
| 9 | MEDIUM | Two audits could run at once for one website; stale "running" rows stayed forever | 409 while one is running; rows older than 2 minutes are marked failed | parallel audit test |
| 9b | MEDIUM | The first fix for #9 still allowed two parallel audits to start (found later by a flaky regression test) | The check and the insert are now one atomic SQL statement | regression test, 3 consecutive runs |
| 10 | LOW | No limits on forced Google refresh, Google connect and page-check saving | 20/hour, 10/hour, 120/hour per user | code |

## Checked and found fine (no change)
- SQL: every query is parameterised; user-supplied text in search only goes into bound LIKE values.
- Isolation: every project/audit query filters by the signed-in user (cross-user tests pass).
- SSRF in the crawler: only the website's own domain, no IP literals, no credentials/odd ports, every redirect hop re-checked, 5 hops max, 8 s timeout. Cloudflare Workers cannot reach private networks anyway.
- Secrets: tokens are AES-GCM encrypted; errors strip bearer tokens; password hash is never returned.

## Could not be fixed or verified (honest limits)
- DNS rebinding cannot be checked from a Worker (no DNS API). The own-domain-only rule plus Cloudflare's network is the protection.
- Password hashing: PBKDF2-SHA256 with 100,000 iterations is the maximum the Workers runtime allows. It was **not** weakened. On the free Workers plan (10 ms CPU) it can fail; Workers Paid is needed. Not tested on real Cloudflare.
- Real Google, Cloudflare and Hostinger were not tested. Everything ran on local workerd + a mock Google server.
- (Password reset, email verification and Cron were added later and are described in README; they were only tested against local mock servers.)

## Round 2 (hardening) — found by parallel/malformed-request probing

| # | Problem found | Fix | Test |
|---|---|---|---|
| 11 | 12 simultaneous "add website" requests stored 6 websites (limit is 5) — check-then-insert race | One atomic `INSERT … WHERE (SELECT COUNT(*)) < limit` | hardening: exactly 5 of 12 |
| 12 | Anyone could add any public domain and make the server crawl / speed-test somebody else's site | **Ownership verification**: a secret code must be published at `/babaseo-verify.txt` or as a `<meta name="babaseo-verification">` tag. Audits, Core Web Vitals and scheduled audits refuse unverified sites (403) | hardening (file, meta, wrong code, other user) |
| 13 | A hostile site could stream an endless body to the crawler | Hard byte caps: robots 100 KB, sitemap 2 MB, page 3 MB | hardening: 10 MB stream stops at cap |
| 14 | Old rate-limit/session/OAuth/reset rows and cached Google data were never deleted | Hourly cron cleanup; project delete also removes its cache | hardening |
| 15 | No way to change a password while signed in | `POST /api/auth/change-password` (needs current password, signs out other devices) + Settings form | hardening |
| 16 | "Forgot password" answered faster for real accounts than unknown ones (account guessing by timing) | Real work now runs after the response is sent | account |

**Important after upgrading:** websites added before this update become *Not verified* until you publish the code (Websites page shows it).
Tested only locally with mock servers, not against real Google/Cloudflare/Resend/Anthropic services.

## Round 3 (A-to-Z audit gaps)
| # | Severity | Problem | Fix | Test |
|---|---|---|---|---|
| 17 | LOW | Orphan pages (listed in sitemap, linked from nowhere) were never detected; sitemap URLs were only counted, not crawled | Own-domain sitemap URLs are queued; `orphan_page` issue only when the crawl completed (otherwise a page could just be linked from an unreached page) | twofa.test: /lonely/ found, linked pages not flagged |
| 18 | MEDIUM | No optional second sign-in factor | TOTP 2FA (RFC 6238, verified against the RFC test vector), secret AES-GCM encrypted, one-time codes (replay blocked atomically), 8 hashed recovery codes, Settings UI, login code field | twofa.test (25) + browser test |
| 19 | LOW | Cleanup queries had no indexes (full scans as tables grow) | Migration 0007 adds 6 indexes (additive) | migration applies on fresh DB |
| 20 | LOW | No Node version declared | `"engines": {"node": ">=20"}` | wrangler 4 requires Node 20+ |
