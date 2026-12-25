# BabaSEO Cloud — Security report

| Area | State |
|---|---|
| SQL injection | All queries use bound parameters. Test: `' OR 1=1--` in audit search returns nothing. |
| XSS | Frontend builds DOM with `textContent`; the only `innerHTML` uses are fixed icon strings in the code. CSP: `script-src 'self'`, no inline scripts. |
| CSRF | Cookie `HttpOnly; Secure; SameSite=Strict`, plus `x-bsa` header and Origin check on every non-GET request. |
| SSRF | Crawler: own domain only, no IP literals/credentials/ports, redirects re-validated, timeouts. Domain input rejects IPs and local names. DNS rebinding: not checkable in Workers. |
| IDOR | Every query is scoped by user id; tested with two users. |
| Sessions | Random token, only its SHA-256 is stored, 7 days, logout deletes it. |
| OAuth | Server-side one-time `state` (atomic), 10 minute expiry, denial handled, read-only scopes, tokens AES-GCM encrypted, revoked at Google on disconnect. |
| Rate limiting | Atomic, per IP (register, login) and per user (audit, Google connect/refresh, page checks). No general per-request limit, to protect the free D1 write quota. |
| Input validation | Body ≤ 20 KB, all fields length/type checked, domain and Google property formats checked. |
| File upload | None exists. |
| Data exposure | Password hashes, tokens, keys and error traces are never returned; unexpected errors give a generic message. |
| Password hashing | PBKDF2-SHA256, 100,000 iterations, random salt (platform maximum). |

Not covered: no email verification, no 2FA, no password reset, no formal penetration test.

## Added later (steps 1-4)
| Feature | Security notes |
|---|---|
| Core Web Vitals | Only pages of the website's own domain are sent to Google; path must start with a single `/`; 10 runs/hour/user; API key in a header-free query only on the server side and stripped from error text. |
| Password reset / email confirmation | 256-bit random tokens, only the SHA-256 stored, single use (atomic), reset 1 hour / confirm 24 hours, link uses `#` so it never reaches server logs, same answer for known and unknown emails, resetting signs out every session, rate limited per IP and per email. |
| AI assistant | Browser sends only a task name, a page from your own audit and a short question; the server writes the prompt; website text is fenced as untrusted data; output shown as plain text; 20 requests/day/user; key is a Worker secret. Prompt injection cannot be fully excluded; the assistant has no tools and cannot change anything. |
| Scheduled audits | Same crawler rules as manual audits; alert emails only to confirmed addresses; max 2 websites per run. |

## Added in hardening round 2
- Website ownership verification (file or meta tag) before any crawl, speed test or scheduled audit.
- Size caps on everything fetched from third-party sites; atomic plan limits; hourly cleanup of expired rows; change-password with other-session sign-out; timing-equalised "forgot password".

## Round 3
- Optional TOTP two-factor sign-in (encrypted secret, single-use codes, hashed recovery codes, failed-code attempts logged as `login_2fa_failed`).
- Security log (`audit_log`) records login, failed login, password change/reset, 2FA on/off; kept 180 days; contains a hashed IP only.
- DNS rebinding: **not preventable from a Worker** (no DNS control). Mitigations: own-domain-only crawling, ownership verification, no IP literals, every redirect hop re-validated, Cloudflare cannot reach private networks.
- Email verification is enforced for alert emails. It is **not** required to use the AI assistant (documented limitation).
