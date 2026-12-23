# Deployment Guide

> ⚠️ Steps marked **[OWNER ACCOUNT REQUIRED]** need the project owner's
> GitHub and Cloudflare accounts. Nothing has been deployed yet; no live URL
> exists until these steps are done. Never share account passwords in chat —
> log in yourself in the browser / use API tokens stored as secrets.

Architecture: one Cloudflare Worker serves the React build (static assets)
and `/api/*`; data lives in Cloudflare D1. **Data updates** (admin dashboard
edits/imports) write straight to D1 and appear live with **no deployment**.
**Code updates** deploy automatically via GitHub Actions on push to `main`.

## 1. Create the D1 database [OWNER ACCOUNT REQUIRED]
```bash
npx wrangler login
npx wrangler d1 create dghs-hospital-directory
```
Copy the printed `database_id` into `wrangler.toml` (replacing
`REPLACE_WITH_YOUR_D1_DATABASE_ID`). This ID is not a secret.

## 2. Apply migrations + create first admin [OWNER ACCOUNT REQUIRED]
```bash
npm run db:migrate:remote
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' node scripts/create-admin.mjs > /tmp/admin.sql
npx wrangler d1 execute dghs-hospital-directory --remote --file /tmp/admin.sql
rm /tmp/admin.sql
```

## 3. First deploy (manual) [OWNER ACCOUNT REQUIRED]
```bash
npm run deploy        # build + wrangler deploy
```
Wrangler prints the live `*.workers.dev` URL. Optionally attach a custom
domain in Cloudflare dashboard → Workers → Settings → Domains & Routes.

## 4. GitHub + automatic deployment [OWNER ACCOUNT REQUIRED]
1. Create a GitHub repository and push this code (`git remote add origin …`,
   `git push -u origin main`).
2. Cloudflare dashboard → My Profile → API Tokens → create token with
   **Workers Scripts: Edit** and **D1: Edit** for the account.
3. GitHub repo → Settings → Secrets and variables → Actions, add:
   - `CLOUDFLARE_API_TOKEN` (the token above)
   - `CLOUDFLARE_ACCOUNT_ID` (Cloudflare dashboard → Workers overview)
4. Push to `main`: `.github/workflows/deploy.yml` runs tests, build, D1
   migrations, then deploy. `ci.yml` runs typecheck/tests/build on PRs.
   (Alternative: Cloudflare dashboard Git integration for Workers Builds.)

## 5. Import real data
```bash
node scripts/fetch-hris-registry.mjs            # polite, cached, resumable
node scripts/import-hospitals.mjs data/hris-hospitals.csv
npx wrangler d1 execute dghs-hospital-directory --remote --file seed/generated-import.sql
```
Or log in to `/#/admin` → Import / Export and upload the CSV/Excel file
(conflict-reviewed). Then cross-reference head contacts per
DATA_VERIFICATION.md.

## 6. Environment variables / secrets
- `wrangler.toml [vars]`: DGHS source URLs, `DGHS_SYNC_FEED_URL` (optional),
  `COOKIE_SECURE=true` (keep true in production).
- Real secrets only via `wrangler secret put NAME` or GitHub Actions secrets.
  Never commit `.dev.vars` / `.env` (already gitignored).

## 7. Backups & recovery
- Export regularly: `npx wrangler d1 export dghs-hospital-directory --remote --output backup-YYYY-MM-DD.sql`
  (or Admin → Export CSV/Excel for the hospital table).
- D1 also supports point-in-time restore (Time Travel) in the Cloudflare
  dashboard / `wrangler d1 time-travel`.
- Keep exports somewhere private — they contain admin password hashes.

## 8. Production hardening checklist
- Cloudflare WAF / Rate Limiting rule on `/api/auth/login` and `/api/*`
  (the Worker's built-in limiter is per-isolate defence-in-depth only).
- Custom domain + HTTPS (automatic on Cloudflare), HSTS via dashboard.
- Review `audit_logs` periodically; keep admin count minimal.

## Deployment record (2026-12-23)
- GitHub repository (public): https://github.com/anassarker/bangladesh-dghs-hospital-directory
- Live site: https://bangladesh-dghs-hospital-directory.anassarker500.workers.dev
- Cloudflare D1 database: dghs-hospital-directory (id in wrangler.toml; not a secret)
- Migrations applied to remote D1; 676 hospitals loaded (changes: 676).
- Worker deployed with Wrangler; daily cron trigger 0 3 * * * active.
- Auto-deploy: Cloudflare Workers Builds connected to the GitHub repo, branch main,
  build `npm run build`, deploy `npx wrangler deploy`. Pushes to main deploy automatically.
- Live verification 2026-12-23: homepage HTTP 200; /api/stats total 676, active 676,
  missing phone 50, missing email 26, missing head name 50, missing beds 246.
