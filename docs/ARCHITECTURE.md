# KungaCV System Architecture

## Runtime topology

KungaCV is a three-application monorepo with independently deployable services:

```text
                           ┌──────────────────────────┐
                           │  kungacv-client (Next.js) │
                           │  Render Web Service       │
                           └────────────┬─────────────┘
                                        │ HTTPS / JSON
                                        ▼
┌───────────────┐              ┌────────────────────────┐
│ Browser users │─────────────▶│ kungacv-api (NestJS)   │
└───────────────┘              │ Render Web Service     │
                               └───────┬─────────┬──────┘
                                       │         │
                                Firestore       │ PayChangu
                                       ▼         ▼
                               ┌──────────┐  ┌────────────┐
                               │ Firestore│  │ PayChangu  │
                               │ database │  │ webhooks   │
                               └──────────┘  └────────────┘

             ┌──────────────────────────┐
             │ kungacv-admin (Next.js)  │
             │ Render Web Service       │
             └──────────────────────────┘
```

The public client, API, and admin dashboard are separate Render web services. The API is the only service that talks to Firestore through Firebase Admin or to PayChangu. The browser never receives database credentials, Firebase credentials, payment secrets, or JWT signing material.

## Environments

| Environment | Git branch | Render services | Data policy |
|---|---|---|---|
| Staging | `develop` | `kungacv-api-staging`, `kungacv-client-staging`, `kungacv-admin-staging` | Separate GCP/Firebase project, JWT secret, OIDC binding, and PayChangu test credentials |
| Production | `main` | `kungacv-api`, `kungacv-client`, `kungacv-admin` | Selected production Firestore database and live payment credentials |

Staging must never share the production GCP/Firebase project, JWT secret, OIDC binding, or PayChangu credential. The staging project is not yet provisioned. The Render Blueprint in [`render.yaml`](../render.yaml) is the source of truth for service names, branches, build commands, health checks, and non-secret configuration.

## Request boundaries

- **Client → API:** HTTPS requests using `NEXT_PUBLIC_API_URL`; authentication uses bearer tokens.
- **PayChangu → API:** webhook requests to `/payments/webhook`; raw request bodies are retained so the `Signature` HMAC can be validated.
- **API → Firestore:** server-side Firebase Admin access using Application Default Credentials and the configured Firestore database ID. Render should use Workload Identity Federation (OIDC); local development may use ADC or a local service account. Firestore is never called directly from a browser.
- **Admin → API:** protected `/admin/dashboard` and `/admin/mobile/*` routes require a valid admin JWT.
- **Render health checks:** `GET /health` returns a small JSON response without exposing secrets or user data.

## Unified admin data

Firestore is the single application database for both products. Web data uses separate collections (`webUsers`, `webUserEmails`, `webResumes`, `webTemplates`, `webSubscriptions`, `webPayments`, and `webPurchases`); the Android APK retains its existing collection names (`users`, `releases`, `platformConfig`, and related mobile collections). This namespace boundary lets both products share one database without merging their schemas.

`GET /admin/dashboard` returns web metrics and, when the APK collections are available, mobile counts and a 30-day series. The API also reads mobile users, documents, applications, releases, public platform configuration, bug reports, and audit logs. User deletion, public-config updates, and bug-report status changes write to `adminAuditLogs`; raw document and attachment base64 fields are not returned. Release data is read-only. Firebase credentials remain on the API service. Revenue totals are grouped by currency without conversion and explicitly marked potentially incomplete if the 10,000-payment scan cap is reached.

## Availability and rollback

Render performs an automatic deploy when the tracked branch changes. A failed build does not replace the currently running version. A bad release is rolled back by selecting the previous successful deploy in Render. Database changes must be backward-compatible before the application deploy; destructive migrations require a separate reviewed release plan.

## Design rules

1. Keep secrets in Render environment variables or GitHub secrets, never in Git.
2. Keep production and staging credentials and databases separate.
3. Keep API contracts versionable and add tests when routes or payloads change.
4. Make health checks cheap, deterministic, and free of external side effects.
5. Prefer small pull requests and promote the same commit from staging to production.
