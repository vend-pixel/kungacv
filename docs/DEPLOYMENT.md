# Deployment Runbook

## Render services

The repository defines six Render web services in [`render.yaml`](../render.yaml): three staging services on `develop` and three production services on `main`.

| Service | Runtime      | Build                                                   | Start                                     | Health check    |
| ------- | ------------ | ------------------------------------------------------- | ----------------------------------------- | --------------- |
| API     | Node 24.12+/NestJS | `cd backend && npm ci && npm run build`              | `cd backend && npm run start:prod`        | `/health/ready` |
| Client  | Node/Next.js | `cd frontend/kungacv_client && npm ci && npm run build` | `cd frontend/kungacv_client && npm start` | Render default  |
| Admin   | Node/Next.js | `cd frontend/kungacv_admin && npm ci && npm run build`  | `cd frontend/kungacv_admin && npm start`  | Render default  |

The services use Frankfurt to reduce latency for Malawi and regional users. Free plans are suitable for early staging and low-volume validation, but they can suspend when idle; upgrade the API and client when uptime and cold-start behavior become product requirements.

## First-time Render setup

1. Connect the GitHub repository `vend-pixel/kungacv` to Render.
2. Create the Blueprint from `render.yaml`, or create the six services with the same names and commands.
3. Configure Firebase Workload Identity Federation for each API environment. Production uses the selected Firestore database; staging must use a separate database ID and must never point at production.
4. Enter the environment-specific JWT, PayChangu, Cloudinary, and OIDC values into Render. Do not upload a service-account private key for Render.
5. Set `NEXT_PUBLIC_API_URL` on each client service to the matching API URL. Because this is a public Next.js build variable, changing it requires a new client build.
6. Confirm `/health/ready` returns HTTP 200 before testing authentication or payments. Use `/health/live` to distinguish a running process from a Firestore-ready service.

## Required API environment variables

Non-secret defaults are defined in the Blueprint. Configure the following environment-specific values in Render; secret values must not be committed:

| Variable                                       | Purpose                                                         |
| ---------------------------------------------- | --------------------------------------------------------------- |
| `FIREBASE_PROJECT_ID`                          | Firebase project containing the selected Firestore database    |
| `FIREBASE_DATABASE_ID`                         | Named Firestore database ID for this environment                |
| `GCP_WORKLOAD_IDENTITY_PROVIDER`               | Workload Identity Pool provider resource for Render OIDC        |
| `GCP_SERVICE_ACCOUNT_EMAIL`                    | Optional Google service account to impersonate                    |
| `JWT_SECRET`                                   | Token signing secret; use a unique random value per environment |
| `PAYCHANGU_SECRET_KEY`                         | PayChangu API credential                                        |
| `PAYCHANGU_WEBHOOK_SECRET`                     | Webhook HMAC secret                                             |
| `ADMIN_SIGNUP_TOKEN`                           | Optional protected admin signup token                           |
| `CLOUDINARY_CLOUD_NAME`                        | Cloudinary cloud identifier for template previews               |
| `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Cloudinary server-side upload credentials                       |
| `CLOUDINARY_FOLDER`                            | Root folder for template previews; default `kungacv/templates`  |

`FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_ID`, and `JWT_SECRET` are required. In production, `JWT_SECRET` must be at least 32 characters and must not use the placeholder from `.env.example`. The backend requires Node.js 24.12 or newer for the resolved Firebase Admin dependencies.

Web and Android data share one Firestore database but use separate collection namespaces. Production uses project `gen-lang-client-0860311931` and database `ai-studio-android-kungacvv-9a00b0bf-7293-46bf-9698-bb6e88fff89c`. Atlas is empty/disposable; no Mongo export or dual-write phase is required. The legacy Atlas values remain declared in `render.yaml` temporarily so an early Blueprint sync does not remove existing settings; the Firestore API ignores them. Remove them only after the Firestore-backed API has been deployed and verified.

### Create the first administrator

The API keeps `/admin/signup` disabled unless `ADMIN_SIGNUP_TOKEN` is configured. After the API is healthy, run the one-time helper from `backend/` with secrets supplied only through the environment:

```bash
cd backend
ADMIN_SIGNUP_TOKEN='use-the-render-value' \
ADMIN_EMAIL='admin@example.com' \
ADMIN_PASSWORD='use-a-unique-password' \
ADMIN_NAME='KungaCV Administrator' \
API_URL='https://api.example.com' \
npm run admin:bootstrap
```

Use `npm run admin:bootstrap -- --dry-run` to validate the variables without sending a request. The helper never prints the signup token, password, or returned access token. After the administrator is created, rotate the token and restart the API so the bootstrap endpoint is disabled with the old value:

```bash
# Local .env rotation; restart the API afterward.
npm run admin:rotate-token

# Render rotation; updates the service variable and queues a deploy.
RENDER_API_KEY='read-from-your-secret-manager' \
RENDER_SERVICE_ID='srv-xxxxxxxx' \
npm run admin:rotate-token -- --render --confirm
```

Use `--dry-run` with either mode to validate the target without changing it. Render mode requires `--confirm` because it changes a live service credential and starts a deployment. The rotation helper never prints the generated token or Render API key. A repeated bootstrap run for the same email is expected to fail rather than overwrite the existing account.

### Scheduled token rotation

The repository includes [`.github/workflows/rotate-admin-signup-token.yml`](../.github/workflows/rotate-admin-signup-token.yml). It rotates the production token on the first day of each month at 03:17 UTC, updates the Render service variable, and queues a deploy. Configure `RENDER_API_KEY` and `RENDER_SERVICE_ID` as GitHub Actions **repository or environment secrets**; never put either value in workflow YAML, repository variables, commit messages, or logs. The workflow requests only `contents: read` and serializes rotations so two runs cannot overlap.

Use the manual workflow dispatch with `dry_run=true` first. It validates the Render API URL, service ID, and credentials are present without changing the service. Set `dry_run=false` only after reviewing the run output. The scheduled path performs the confirmed rotation automatically. Prefer a protected GitHub environment such as `production-admin-rotation` with required reviewers if the organization wants human approval before each live rotation.

Environment-variable review rules:

- Keep `sync: false` declarations in `render.yaml`; values belong in Render’s encrypted environment settings or an approved secret manager.
- Use separate Render service IDs, GCP projects/Firestore databases, JWT secrets, payment credentials, and signup tokens for staging and production.
- Do not echo environment variables, serialize `process.env`, or include request headers in CI output. GitHub masks registered secrets, but masking is not a substitute for avoiding logs.
- Grant the Render API key only the minimum service-management scope required and rotate that key independently.
- After a failed rotation, confirm whether the Render variable update succeeded before retrying; a deploy failure can leave the new value stored but not loaded by the running service.
- Revoke the old token by completing a successful deploy, then verify `/admin/signup` rejects the old value and accepts no signup request without the new value.

Use Workload Identity Federation (Render OIDC → Google Workload Identity Pool) for Render. Set `GCP_WORKLOAD_IDENTITY_PROVIDER` to the provider resource name; optionally set `GCP_SERVICE_ACCOUNT_EMAIL` if using service-account impersonation. After redeploy, Render creates the external-account ADC configuration and sets `GOOGLE_APPLICATION_CREDENTIALS` automatically. Do not set `GOOGLE_APPLICATION_CREDENTIALS` manually, load the generated external-account file with `cert()`, or create a long-lived service-account key for Render. The Firebase Admin SDK uses `applicationDefault()` to consume Render’s managed ADC credentials.

For local development, use `gcloud auth application-default login` with `FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS=true`, or a dedicated local service-account credential configured outside version control. Never commit credential files or private keys.

Staging uses the separate GCP/Firebase project `kungacv-staging-api` (project number `140173261558`) and its own default Firestore database. Production uses project `gen-lang-client-0860311931` and database `ai-studio-android-kungacvv-9a00b0bf-7293-46bf-9698-bb6e88fff89c`. Keep staging and production IAM principals, service-account access, and environment-specific secrets separate; `roles/datastore.user` is project-scoped. Never point staging at production or copy production credentials into staging.

The API now requires Firestore for web and mobile persistence. `/health/ready` checks access to the configured Firestore database; `/health/live` only checks process liveness. The protected dashboard combines web and mobile metrics when both collection namespaces are available. Atlas is empty/disposable; no Mongo export or dual-write phase is required. The legacy Atlas values remain declared in `render.yaml` temporarily so an early Blueprint sync does not remove existing settings; the Firestore API ignores them. Remove them only after the Firestore-backed API has been deployed and verified.

Template preview uploads use Cloudinary. Enter `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` as encrypted Render environment variables for each API service. The API stores only the returned secure URL and public ID in the `webTemplates` Firestore collection; Cloudinary secrets never reach the browser. Preview uploads are limited to 5 MB and JPEG, PNG, or WebP images. Use separate Cloudinary folders or credentials for staging and production when practical.

### Configure Cloudinary for the production API

1. In Cloudinary, open the production account dashboard and copy the **Cloud name**, **API Key**, and **API Secret**. Never put the API Secret in frontend variables or GitHub.
2. In Render, open the `kungacv-api` service, then open **Environment**.
3. Add or update these values:

   ```text
   CLOUDINARY_CLOUD_NAME=<Cloudinary cloud name>
   CLOUDINARY_API_KEY=<Cloudinary API key>
   CLOUDINARY_API_SECRET=<Cloudinary API secret>
   CLOUDINARY_FOLDER=kungacv/templates
   ```

4. Save the environment changes and deploy the API. Do the same for `kungacv-api-staging` with a staging Cloudinary account or folder if available.
5. Verify the API health endpoint, then use the protected admin upload route with a JPEG, PNG, or WebP preview no larger than 5 MB:

   ```text
   POST /admin/templates/:uid/preview
   multipart field: file
   Authorization: Bearer <admin JWT>
   ```

5. Confirm the template record stores a Firestore document in `webTemplates` with a Cloudinary `previewUrl` and `previewPublicId`. Do not expect the Cloudinary secret or signed upload data in any API response.

If Render reports missing Firebase or JWT configuration, update the matching API service environment, confirm its Firestore database ID is environment-specific, and verify its OIDC ADC configuration before redeploying. The `sync: false` entries in `render.yaml` declare values that must be provisioned in Render; they do not create the Google identity federation or credentials automatically. Confirm `/health/ready` returns HTTP 200 after the Google service account has Firestore access.

## Release procedure

1. Merge a feature PR into `develop` after CI is green.
2. Confirm Render staging has deployed the new commit.
3. Run smoke checks: `/health/live`, `/health/ready`, landing page, login page, resume editor, registration, and a PayChangu test transaction when payment code changed.
4. Open a release PR from `develop` to `main` and merge only after staging verification.
5. Confirm the three production Render services deploy the same commit.
6. Record the release tag and deploy IDs in the release notes.

## Firestore indexes and rate limits

Firestore creates single-field indexes automatically. If a query needs a composite index, the Firestore error includes a link to create it; add the resulting index to the project’s Firebase configuration and deploy it with the application. The API uses transactional document-ID indexes for normalized user emails, template slugs, and pricing-package slugs.

The API currently applies per-IP in-memory limits to login, signup, admin authentication, payment initiation, and payment webhooks. Responses include `X-RateLimit-*`, `RateLimit-Policy`, and `Retry-After` headers when a quota is active. These limits reset when an instance restarts and are not shared across multiple API instances.

### Redis migration strategy

Before horizontal scaling, migrate the guard storage behind a `RateLimitStore` interface using this staged plan:

1. **Prepare:** provision a private Redis instance in the same region, restrict network access, enable TLS/authentication, and add `REDIS_URL` as a Render secret. Define a key version such as `rl:v1:{policy}:{client}:{windowStart}`; hash or truncate untrusted client identifiers so keys cannot grow without bound.
2. **Shadow mode:** write Redis counters with an atomic `INCR` plus `EXPIRE` (or one Lua script), but continue enforcing the local store. Emit sampled comparison metrics for local versus Redis decisions; do not log IP addresses or request bodies.
3. **Redis primary:** switch enforcement to Redis after shadow counts agree across a staging load test. Use one atomic operation for increment, limit, and remaining count so concurrent instances cannot overshoot the quota.
4. **Fallback policy:** fail closed for credential-probing routes (`/auth/login`, `/admin/login`) if Redis is unavailable; fail open with an alert for signed payment webhooks so provider retries are not discarded. Keep a short-lived local emergency bucket only as a circuit-breaker guard, not as the source of truth.
5. **Rollback:** retain the local implementation behind a feature/config switch for one release. If Redis latency or errors breach the error budget, switch enforcement back to local storage, drain the Redis keys, and investigate without changing route limits.

Monitor Redis command latency, error rate, key cardinality, limiter decision mismatches, and 429 rates before and after cutover. Never put credentials, raw request bodies, or full IP addresses in logs.

## Rollback procedure

Render keeps prior deploys for each service. Open the affected service, select the last successful deploy, and choose rollback. Roll back the API before the clients when an API contract regression is causing user impact. Do not roll back database changes unless the migration is explicitly reversible; prefer a forward-compatible fix.

## Operational checks

- Monitor Render deploy events and logs after every production release.
- Confirm CORS allows only the matching client URL plus explicitly documented origins.
- Confirm payment webhooks use HTTPS and signature validation remains enabled.
- Rotate JWT, OIDC federation bindings, and payment secrets after suspected exposure.
- Keep the `develop` staging Firestore database separate, disposable, and scrubbed of real user data.
- Monitor rate-limit responses and review whether legitimate PayChangu webhook retries are being throttled.
- Treat missing required Render secrets as a deployment-blocking configuration error, not an application retry condition.
