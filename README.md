# Secerca Ops — self-host setup

This source is being prepared for **Cloudflare Pages + Pages Functions + Supabase PostgreSQL/Storage**. The front end is a static React/Vite app; `/api/*` is served by a tRPC Fetch handler in `functions/api/[[path]].ts`. Database queries use Drizzle/PostgreSQL through a Cloudflare Hyperdrive binding. The app keeps its own local email/password sessions and CSRF protection; it does not use Manus OAuth or a Manus runtime service.

The current code snapshot is a staging candidate, not a production cutover. The SQL files create an empty schema; they do **not** copy live business data, employee accounts, or receipt files from the old system. Do not switch staff to this site until data and receipts have been migrated and checked.

## 1. Accounts and project setup

Create or sign in to a GitHub account and use the repository `zunarsa/secerca-ops`. Create or sign in to Cloudflare and Supabase using accounts controlled by the business owner. Keep ownership, recovery email, and two-factor authentication under the owner’s control. Do not put any API key, password, database URL, or exported business data into a public GitHub repository.

In Supabase, create a project and wait until its database is ready. Create a **private** Storage bucket named `expense-receipts`. In the Supabase SQL Editor, run `supabase/migrations/0000_initial_schema.sql`, then `supabase/setup/RUNTIME_ROLE_AND_RLS.sql`. Afterward, choose a new strong database password and run this SQL in the SQL Editor, replacing the placeholder only in the Supabase console:

```sql
ALTER ROLE secerca_app LOGIN PASSWORD 'PASTE_A_NEW_RANDOM_PASSWORD_HERE';
```

Use the `secerca_app` login for the Cloudflare Hyperdrive connection; do not use the Supabase `service_role` key as the database login. The `service_role` key is only for server-side Storage API requests and must be configured as a Cloudflare secret, never in browser code.

## 2. Connect Cloudflare Pages to GitHub

In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git** and choose `zunarsa/secerca-ops`. Use the `main` branch for production. Set the build command to `pnpm build` and the output directory to `dist/public`. The source includes `wrangler.jsonc`; keep the Workers compatibility date and `nodejs_compat` flag enabled for the Functions runtime. The Pages Function route manifest limits Functions to `/api/*`; other requests are static SPA assets.

Create a Hyperdrive configuration using the Supabase database connection details for the `secerca_app` role, then add a Pages binding named exactly `HYPERDRIVE` that points to it. Add these Pages environment variables for both Preview and Production:

| Name | Value / type |
| --- | --- |
| `SUPABASE_URL` | Supabase Project URL, e.g. `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase server-only service-role key; mark as a secret |
| `SUPABASE_STORAGE_BUCKET` | `expense-receipts` |
| `RECEIPT_STORAGE_MODE` | `supabase_storage` |

If existing receipts are still in the user-owned Google Drive bridge and that bridge will remain active, add `DRIVE_APPS_SCRIPT_URL` and `DRIVE_HMAC_SECRET` as server-side secrets and set `RECEIPT_STORAGE_MODE=google_drive` only if new uploads should continue going to Drive. Old Drive references remain readable when the bridge is configured.

## 3. Local checks

Install Node.js 22 and use the package-manager version pinned in `package.json`:

```bash
corepack enable
corepack prepare pnpm@10.18.0 --activate
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` locally with the Supabase Project URL, service-role key, and a PostgreSQL connection string for local development. `.dev.vars` is ignored by Git; never rename it to a committed file. Start the Pages-compatible local runtime with:

```bash
pnpm dev
```

It serves the app at `http://127.0.0.1:8788`. Before staging, run `pnpm check`, `pnpm test`, and `pnpm build`. The free/local dry test can verify the UI, `/api/health`, and CSRF behavior, but database mutations must be tested only against a staging database with synthetic data.

## 4. Staging, domain, and production cutover

First deploy to the generated `*.pages.dev` URL and verify login, branch access, attendance, stock counts, transactions, expenses, and receipt upload/download with synthetic accounts and records. Supabase Free projects may pause after inactivity, so confirm its current plan behavior and prepare a separate tested backup/export before using it for real operations.

The current SQL migrations do not import existing records or receipt files. Before cutover, export the old records, migrate them into Supabase, move any Manus-hosted receipt objects to the private bucket or an already-working Drive bridge, and compare record counts and receipt references. Preserve the old site until the owner account and staff workflows have been confirmed on staging. Existing owner accounts must have a local password before Manus login is removed from their login path.

Only after the staging and data checks are approved should the custom domain be connected. For a domain registered at IDwebhost, use the exact DNS instructions shown by Cloudflare. Preserve existing MX/TXT records used for email. Do not change nameservers or DNS records until the owner has reviewed the exact values and timing.

## Helpful commands

```bash
pnpm check          # TypeScript
pnpm test           # unit tests
pnpm build          # production static build
pnpm pages:dev      # local Pages/Functions runtime
```
