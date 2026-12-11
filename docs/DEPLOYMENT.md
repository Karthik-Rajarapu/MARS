# MARS — Deployment and Operations Runbook

> Status: **Not yet executed.** This runbook describes the approved target ([D-09](DECISION_RECORDS/D-09_TECH_STACK.md)): Google Cloud Run + Cloud SQL for PostgreSQL + Secret Manager. No environment has been deployed from it yet. CI builds the container image from the committed `Dockerfile` on every push and pull request (tag `mars:ci`, never pushed); a passing CI run is the only verification that the image builds. Treat every step as unverified until it has been run once against staging.

## 1. What is needed before the first deployment

| Item | Who provides it | Used for |
|---|---|---|
| A Google Cloud project with billing, for staging (and a separate one for production) | Product owner | Cloud Run, Cloud SQL, Secret Manager, Artifact Registry |
| `gcloud` CLI authenticated as a project owner (first setup only) | Operator | The commands below |
| An OIDC provider tenant (e.g. Auth0, Okta, Google Identity Platform): a **single-page application** client using Authorization Code + PKCE, and an **API** (audience) that issues JWT access tokens | Product owner | Sign-in (D-18) |
| Optional: a Sentry project DSN | Product owner | Error reporting |
| Optional: a custom domain | Product owner | Public URL |

## 2. Configuration

| Variable | Staging / production value | Secret? |
|---|---|---|
| `NODE_ENV` | `production`. **Required**: the server refuses to start without it and never assumes `development` | no |
| `AUTH_MODE` | `oidc`, the default in every environment. Development sign-in needs an explicit `AUTH_MODE=dev`, which the server refuses in production | no |
| `TRUST_PROXY` | `1` on Cloud Run. **Required in production** (the server refuses to start without it): the number of reverse-proxy hops in front of the service whose `X-Forwarded-For` entries are trusted. An integer from 0 to 10; `true`/`false` are rejected. Default `0` outside production. The client address behind Cloud Run's front end is unverified until the first staging deployment (§5) | no |
| `DEMO_CLOCK` | **Never set.** Dev-only demo clock (§8): the server refuses to start with `DEMO_CLOCK=enabled` when `NODE_ENV=production` or without `AUTH_MODE=dev`, and refuses any value other than `enabled` | no |
| `DATABASE_URL` | `postgres://mars_app:<password>@/mars?host=/cloudsql/<PROJECT>:<REGION>:mars-db` | **yes** (Secret Manager) |
| `DB_POOL_MAX` | `5` | no |
| `OIDC_ISSUER` | the provider's issuer URL (https) | no |
| `OIDC_AUDIENCE` | the API identifier configured at the provider | no |
| `OIDC_CLIENT_ID` | the SPA client id (public) | no |
| `OIDC_SCOPE` | `openid profile` | no |
| `SENTRY_DSN` | optional | **yes** |
| `RELEASE` | the git commit hash being deployed | no |
| `SUGGEST_LLM` | **Unset or `off`.** Q-41 Gemini log suggestions: the server refuses `gemini` when `NODE_ENV=production` until D-18 privacy is decided. Locally: `gemini` with `GEMINI_API_KEY` and `GEMINI_MODEL` (no default model), optional `SUGGEST_LLM_TIMEOUT_MS` (default 3000) | no (`GEMINI_API_KEY` **yes**) |

At the provider, allow the callback URL `https://<host>/auth/callback` and the logout URL `https://<host>/`.

Keep `max instances × DB_POOL_MAX` below the database's connection limit (D-09 §5). With `--max-instances=4` and `DB_POOL_MAX=5`, the service uses at most 20 connections.

## 3. One-time setup (staging shown)

```sh
PROJECT=mars-staging REGION=asia-south1
gcloud config set project $PROJECT
gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com

# Container registry
gcloud artifacts repositories create mars --repository-format=docker --location=$REGION

# PostgreSQL with automated backups and point-in-time recovery
gcloud sql instances create mars-db --database-version=POSTGRES_16 --region=$REGION \
  --tier=db-custom-1-3840 --backup-start-time=20:00 --enable-point-in-time-recovery --retained-backups-count=7
gcloud sql databases create mars --instance=mars-db
gcloud sql users create mars_app --instance=mars-db --password="<generated password>"

# Secrets (never in the repository)
printf 'postgres://mars_app:<password>@/mars?host=/cloudsql/%s:%s:mars-db' $PROJECT $REGION | gcloud secrets create mars-database-url --data-file=-

# A dedicated runtime service account
gcloud iam service-accounts create mars-run
SA=mars-run@$PROJECT.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT --member=serviceAccount:$SA --role=roles/cloudsql.client
gcloud secrets add-iam-policy-binding mars-database-url --member=serviceAccount:$SA --role=roles/secretmanager.secretAccessor
```

## 4. Release procedure (every deployment)

```sh
SHA=$(git rev-parse --short HEAD)
IMAGE=$REGION-docker.pkg.dev/$PROJECT/mars/mars:$SHA

# 1. Build and push an immutable image
gcloud builds submit --tag $IMAGE .

# 2. Migrations first, as a job (forward-only and backward compatible, D-09 §2)
gcloud run jobs deploy mars-migrate --image=$IMAGE --region=$REGION --service-account=$SA \
  --set-cloudsql-instances=$PROJECT:$REGION:mars-db --set-secrets=DATABASE_URL=mars-database-url:latest \
  --command=node --args=apps/api/dist/db/migrate-cli.js
gcloud run jobs execute mars-migrate --region=$REGION --wait

# 3. Reference data (idempotent; a changed version under the same id is refused)
gcloud run jobs deploy mars-ingest --image=$IMAGE --region=$REGION --service-account=$SA \
  --set-cloudsql-instances=$PROJECT:$REGION:mars-db --set-secrets=DATABASE_URL=mars-database-url:latest \
  --command=node --args=apps/api/dist/reference/ingest-cli.js
gcloud run jobs execute mars-ingest --region=$REGION --wait

# 4. The service
gcloud run deploy mars --image=$IMAGE --region=$REGION --service-account=$SA \
  --set-cloudsql-instances=$PROJECT:$REGION:mars-db \
  --set-secrets=DATABASE_URL=mars-database-url:latest \
  --set-env-vars=NODE_ENV=production,AUTH_MODE=oidc,TRUST_PROXY=1,DB_POOL_MAX=5,RELEASE=$SHA,OIDC_ISSUER=...,OIDC_AUDIENCE=...,OIDC_CLIENT_ID=... \
  --max-instances=4 --min-instances=0 --allow-unauthenticated \
  --startup-probe=httpGet.path=/readyz --liveness-probe=httpGet.path=/healthz
```

`--allow-unauthenticated` only lets requests reach the service; every `/api` route except `/api/config` still requires a valid OIDC token.

## 5. Verification after a deployment

1. `curl https://<host>/healthz` returns `{"status":"ok"}`, and `/readyz` returns `{"status":"ready"}` (database reachable, all migrations applied).
2. Sign in through the provider, register, start a GATE CSE journey, log learning, and check the dashboard says nothing is due today.
3. On the next local day: take the required quiz and submit it; the result shows the score, retention and the next review date; the dashboard shows readiness.
4. Cloud Logging shows JSON lines with `reqId`, and no `authorization` header and no free text.
5. If Sentry is configured, check that a deliberate test error appears there with no request body.

## 6. Rollback

- **Application:** send traffic back to the previous revision: `gcloud run services update-traffic mars --to-revisions=<previous-revision>=100 --region=$REGION`. Migrations are expand-then-contract, so the previous revision works with the newer schema.
- **Database:** never run down-migrations in production. Fix forward with a new migration. For data loss or corruption, restore (section 7).
- **Engine or parameter version change:** not supported by this release. Changing `ENGINE_VERSION` or the parameter set requires the replay-under-new-version procedure first (D-09 §3.5, decision C).

## 7. Backup and restore drill

Automated daily backups and point-in-time recovery are enabled at instance creation (section 3). Before launch, and periodically:

1. Restore to a **new** instance: `gcloud sql instances clone mars-db mars-db-drill --point-in-time=<RFC 3339 time>`.
2. Point a staging revision or a local `DATABASE_URL` at the clone; check `/readyz`.
3. Run the replay verifier over all journeys (`verifyJourney` in `apps/api/src/services/replay.ts`) and expect no mismatches.
4. Record how long the restore took (the measured recovery time), then delete the clone.

## 8. Local development

```sh
npm ci
npm run build                   # core, contracts, api, web
# With a local PostgreSQL (UTF-8) at DATABASE_URL:
DATABASE_URL=postgres://... npm run migrate -w apps/api
DATABASE_URL=postgres://... npm run ingest -w apps/api
NODE_ENV=development AUTH_MODE=dev DATABASE_URL=postgres://... WEB_DIST_DIR=../web/dist npm start -w apps/api
# open http://localhost:8080 and sign in with any development name
```

`NODE_ENV` is required and `AUTH_MODE` defaults to `oidc` everywhere, so both must be set for local development. This also applies to `npm run dev -w apps/api` (the source with `--watch`): prefix it with the same `NODE_ENV=development AUTH_MODE=dev DATABASE_URL=...` variables.

**Demo clock (stage demos only).** With `NODE_ENV=development AUTH_MODE=dev DEMO_CLOCK=enabled`, a signed-in, registered student can call `POST /api/dev/clock/advance` with `{"days": n}` (an integer from 1 to 30). It moves the server's clock forward by n whole days of 24 hours (the UTC time of day is kept) and returns `{ "now", "today" }`, with `today` as the student's local date (A-01). The next request opens and closes local days through the day ledger as usual (DEBT-01). It writes nothing: stored facts keep their timestamps. Without all three settings the route does not exist (404). Token expiry and database `created_at` columns keep real time. The offset is held in memory: **a restart resets it**, and a journey whose days were already closed then fails with "dates never move backwards" until the same number of days is advanced again. Use a throwaway database for demos.

**Demo server.** `npm run demo:server -w apps/api` refuses to run when `NODE_ENV=production`. Otherwise it runs the root `npm run build`, starts a fresh embedded PostgreSQL server in a new temporary directory, creates the database `mars_demo`, migrates it, ingests the development fixture and then GATE CSE 2027.1 (so 2027.1 is the active version, SYL-04), and starts the API serving `apps/web/dist` on `http://localhost:8080` (`PORT` overrides the port) with `NODE_ENV=development AUTH_MODE=dev DEMO_CLOCK=enabled`. It prints the database URL and the exact `demo:seed` and `demo:run` commands, ready to paste in the shell it runs in: PowerShell on Windows (`$env:NAME='value'; …`, which leaves the variables set in that terminal), POSIX syntax elsewhere. Demo sign-in tokens last 12 hours (dev mode only; OIDC is unchanged). Ctrl+C stops the API and PostgreSQL and deletes the data directory: nothing survives a restart, which suits the demo clock (its offset is in memory). It uses the same embedded server as the tests, so the Windows note below applies.

**Demo scripts.** Both drive the running demo server over HTTP, so its one clock stays the only time source, and both read `DATABASE_URL` (the server's database) and `MARS_URL` (default `http://localhost:8080`). Both refuse to run when `NODE_ENV=production` or `DEMO_CLOCK` is not `enabled`. Both use GATE CSE 2027.1 and log only loggable units (Q-39). Run them on the demo day itself: Day 0 is the server's real date when the first student enrols.

- `npm run demo:seed -w apps/api` refuses unless the database has no students. It registers two students (Asia/Kolkata) in GATE CSE:
  - `exit-demo` logs only *Asymptotic notation and recurrences* (the one 2027.1 unit with enough L3 and L4 PYQs to exit) and passes every review before Day 21 with all answers correct, moving the clock to the dashboard's next review date each time (Days 1, 3 and 7; the unit reaches L3). It stops on the day before its Day-21 review.
  - `demo`, the main student, enrols on that day with nothing logged.

  It prints both names, the demo-clock date and what "Next day" does: for `exit-demo` the Day-21 review becomes due, and passing it exits the unit (the result page says "Retention locked in for …" and the dashboard drops it); for `demo` it is Day 1, with nothing due until it logs learning. The clock is left 20 days after the real date.
- `npm run demo:run -w apps/api` rehearses six stage steps. With its own student `demo-rehearsal`: log learning (readiness does not move); advance to the first review and pass it; advance to the next review, fail it, and advance past midnight to show the backlog; the readiness breakdown; replay with zero mismatches. Then, with a second student `demo-exit-rehearsal`, as seeded for the stage: log only the asymptotics unit, pass the reviews up to the eve of Day 21, press "Next day", pass the Day-21 review, and check the exit on the result, the dashboard and replay. It stops at the first unexpected response, names the step and prints what came back. It advances the shared clock about 25 days in all, which also moves any seeded student on, so rehearse on its own fresh `demo:server`, not the one you seed for the stage (the seed refuses a database the rehearsal has used).

Tests need no local database: `npm test -w apps/api` starts an embedded PostgreSQL server (real server binaries) unless `MARS_TEST_PG_URL` points to one. On Windows the embedded server needs the Microsoft Visual C++ 2015–2022 x64 runtime (`vcruntime140_1.dll`).
