# KungaCV v3 Web Rebrand + Unified Admin Platform Plan

> **For agentic workers:** Execute phase by phase, top to bottom. Tick checkboxes as tasks complete, run each phase's verification before moving on, and keep the progress table current. Do not start a later phase while an earlier phase has failing checks.

**Goal:** Bring the web product (`frontend/kungacv_client`) and admin dashboard (`frontend/kungacv_admin`) onto the KungaCV v3 "Highlighter yellow" design system, and use one Firestore database as the backend source of truth for both web and Android app data.

**Architecture:**
- The web `kungacv_client` stays a resume builder, restyled with v3 tokens, fonts, and logo. No mobile-only features and no marketing-site takeover.
- The NestJS backend uses Firebase Admin and Firestore for web and mobile domains. Firestore is accessed server-side only; web API contracts and Argon2/JWT authentication are preserved during the storage migration.
- Web and APK records use separate collection namespaces in the same named Firestore database to avoid schema collisions; the admin's `dataProvider.js` talks only to the NestJS backend.
- Admin mutations across web and mobile domains write server-only audit entries. The admin UI provides real aggregated metrics and resource screens, restyled in v3.
- MongoDB Atlas is empty/disposable; no existing Mongo data migration is required. Remove the Mongoose dependency only after all Mongo-backed API domains and health checks have moved to Firestore.

**Tech stack:** NestJS 9 + `firebase-admin` + Firestore; Next.js 13 App Router client (Redux Toolkit, Tailwind, react-beautiful-dnd); Next.js 13 Pages Router admin (React Admin 4, MUI 5, Chart.js); Firebase Auth + Firestore (Android v3).

**Canonical references:**
- Design system, exact logo SVG, copy rules: `/home/zeno/Desktop/Projects/kungacv-v3/docs/WEBSITE_MASTER_PROMPT.md`
- Firestore entity schemas: `/home/zeno/Desktop/Projects/kungacv-v3/firebase-blueprint.json`
- Access rules/collection paths: `/home/zeno/Desktop/Projects/kungacv-v3/firestore.rules`
- Existing admin contract: `frontend/kungacv_admin/ADMIN_API_PROVIDER.md`

---

## 1. Scope and non-goals

### In scope
1. Backend: Firebase Admin SDK integration, migrate all web persistence domains from MongoDB to Firestore, unified admin dashboard endpoint, mobile-data admin endpoints, audit logging, configuration status handling.
2. Admin: real data provider, live dashboard (web + mobile metrics), management screens for mobile users, documents, applications, releases, platform config, bug reports, and audit logs.
3. Admin rebrand: v3 MUI theme, typography, shell, login, logo, resource styling, favicon.
4. Client rebrand: v3 tailwind tokens, global CSS, exact paper-plane logo + pill wordmark, metadata/icons, landing, nav/footer, auth, pricing, legal, editor/profile surfaces.
5. Verification: backend lint/typecheck/tests/build; admin + client install/build/lint where available.

### Explicit non-goals
- No dark-mode theme toggle (single light theme for web v3; Android's dark mode is separate).
- No MongoDB data import is needed: the user confirmed the Atlas database is empty/disposable. Keep Atlas intact until the Firestore-backed API has passed verification; do not add MongoDB as a long-term data store.
- No mobile-only product features added to the web resume builder (offline mode, Play Store flows, paid AI drafting, application tracker UI, etc.).
- No fabricated marketing claims, testimonials, counts, ratings, or job guarantees.
- No changes to existing payment ledger semantics or template preview typography inside resume previews (Literata + Source Sans 3 must be preserved in template preview rendering).
- No secrets in Git. Firebase credentials come from environment variables or a mounted service-account file.

---

## 2. Design system contract (v3 "Highlighter yellow")

### Palette
| Token | Value | Usage |
|---|---|---|
| Ground | `#F3F4F6` | Page canvas |
| Paper | `#FFFFFF` | Cards, sheets |
| Tonal | `#E3E6EB` | Subtle surfaces, chips, dividers |
| Ink | `#17202A` | Primary text, dark CTA/nav/footer panels |
| Quiet | `#4B5563` | Secondary copy, metadata |
| FieldEdge | `#7B8494` | Borders, hairline dividers |
| Highlighter | `#FFD23F` | Sole accent: CTAs, active tags, highlights |
| Highlighter pressed | `#F0BD1D` | Hover/active state |
| Error | `#B42318` / fill `#FBE4E1` | Destructive, errors |
| Caution | `#8A4B00` / fill `#FBEBD3` | Warnings |
| Info | `#1D5FA8` / fill `#DCE9F7` | Informational |

### Typography
- **UI / marketing:** Nunito — 400, 600, 700, 800 (display 800, body 16/24, labels 14 bold, captions 12).
- **A4 CV previews only:** Literata (400/600/700/italic) + Source Sans 3 (400/600/700). Always preserve these inside template/resume preview components.

### Geometry & effects
- Radii: A4 preview `3px`; inputs `12–20px`; cards `20–24px`; buttons/filter pills `9999px`.
- Shadow (float): `0 4px 12px rgba(23,32,42,0.18)`.
- Motion: `225ms`; respect `prefers-reduced-motion`.
- 8px spacing rhythm; crisp 1px borders; no neon glow, glassmorphism, blobs, gradients, or generic SaaS clutter.

### Logo & wordmark
- Exact SVG from `WEBSITE_MASTER_PROMPT.md` (viewBox `-4 0 404 350`, polygons `#FFFFFF`/`#D9A400`/`#FFD23F`, `#17202A` strokes, `#FFD23F` dashed swoosh).
- Placed in a `#17202A` rounded-square badge (~28% radius, ~14% padding).
- Wordmark: bold "Kunga" in Ink + "CV" in a rounded `#FFD23F` pill with `#17202A` text.
- Tagline: "Create confidently. Apply professionally."

### Copy rules
Plain, grounded, human language. Describe real capabilities only. No AI hype, invented stats/testimonials, fake urgency, or job guarantees.

---

## 3. Target architecture: unified admin data

### Sources of truth
| Domain | Store | Collections / methods |
|---|---|---|
| Web users and private auth fields | Firestore | `webUsers/{uid}`; `webUserEmails/{normalizedEmail}` transactionally reserves unique emails; password hashes remain server-only |
| Web resumes | Firestore | `webResumes/{resumeUid}`; owner-scoped reads and updates; content omitted from list responses |
| Web templates | Firestore | `webTemplates/{templateUid}`; public and admin access through existing API routes |
| Web pricing | Firestore | `webSubscriptions/{packageUid}` |
| Web payments | Firestore | `webPayments/{txRef}` (server-managed ledger) |
| Web purchases | Firestore | `webPurchases/{purchaseUid}` (entitlement reconciliation records) |
| Mobile users | Firestore | `users/{userId}` (+ subcollections `documents`, `applications`, `profile`, `settings`, `media`) |
| Mobile documents | Firestore | `users/{userId}/documents/{documentId}` collection group |
| Mobile applications | Firestore | `users/{userId}/applications/{applicationId}` collection group |
| Mobile releases | Firestore | `releases/{versionId}` |
| Mobile public config | Firestore | `platformConfig/public` |
| Mobile bug reports | Firestore | `bugReports/{reportId}` |
| Admin audit log | Firestore | `adminAuditLogs/{logId}` (server-only; web and mobile mutations) |

### Firebase configuration (`backend/config/app.config.ts` → `firebase` section)
- `FIREBASE_PROJECT_ID` and `FIREBASE_DATABASE_ID` select the Akodi project and the Android app's named Firestore database.
- Production Render services should use Managed OIDC: `GCP_WORKLOAD_IDENTITY_PROVIDER` (plus optional `GCP_SERVICE_ACCOUNT_EMAIL`) lets Render supply `GOOGLE_APPLICATION_CREDENTIALS`; initialize Firebase Admin with Application Default Credentials, not `cert()` on the WIF config file.
- Local development may use `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_CREDENTIALS_PATH`; never commit credentials.
- Firebase is required for the API's data layer after consolidation. Readiness must verify the Firestore dependency, while liveness remains independent. Never log credential material, password hashes, or full Firestore payloads.

### Unified API surface (all new routes require JWT + `role === 'admin'`)
- `GET /admin/dashboard` → `{ web: { users, resumes, templates, payments, revenue, ... }, mobile: { users, documents, applications, bugReports, releases } | null, series: [{ date, webUsers, resumes, mobileUsers, mobileDocuments }], mobileConfigured: boolean, generatedAt }`.
- `GET /admin/mobile/status` → configuration + connectivity status.
- `GET /admin/mobile/users` (paginated, search/email filter) + `GET /admin/mobile/users/:uid` (profile + counts + recent docs/apps) + `DELETE /admin/mobile/users/:uid` (Firestore user subtree deletion with audit log; explicit confirmation in UI).
- `GET /admin/mobile/documents` (collection-group list; filters: type, status, userId, search) + `GET /admin/mobile/documents/:userId/:documentId` (content preview; strip large/base64 payloads).
- `GET /admin/mobile/applications` (collection-group list; filters: status, userId, search) + `GET /admin/mobile/applications/:userId/:applicationId`.
- `GET /admin/mobile/releases` + `GET /admin/mobile/releases/:id` (read-only in v1; releases stay pipeline-managed).
- `GET /admin/mobile/config` + `PUT /admin/mobile/config` (updates `platformConfig/public` allowlisted fields, writes audit log).
- `GET /admin/mobile/bug-reports` + `GET /admin/mobile/bug-reports/:id` + `PATCH /admin/mobile/bug-reports/:id/status` (`submitted` → `triaged` → `resolved`, audit logged; never attach/return full attachment base64 in lists).
- `GET /admin/mobile/audit-logs` (read-only, newest first, actor/action/target filters; never writable via API except internal service logging).

### Firestore serializer rules
- Convert Firestore `Timestamp` → ISO string; GeoPoint/refs → plain JSON.
- Collection-group queries need `userId` derived from `doc.ref.parent.parent.id`.
- Omit or truncate `dataBase64` / `attachmentBase64` in list responses; expose metadata (`hasAttachment`, `attachmentSizeBytes`, `byteSize`, `mediaId`) only.
- Cap list page sizes and support cursor/page pagination consistently with React Admin conventions (`page`, `perPage`, `sort`, `order`, filters).
- Reuse exact response envelope conventions (`{ users, count }`, `{ documents, count }`, etc.) so `dataProvider.js` maps cleanly.

---

## 4. Phase progress tracker

| Phase | Name | Status | Verification gate |
|---|---|---|---|
| 0 | Discovery, design-token extraction, cleanup | ✅ Complete | Clean tree, tokens/logo/blueprint confirmed |
| 1 | Backend Firebase foundation | ✅ Complete | backend typecheck + tests |
| 2 | Backend unified admin APIs | ✅ Complete | backend typecheck + tests + build + lint |
| 3 | Admin data layer, live dashboard, mobile screens | ✅ Complete | admin build + lint |
| 4 | Firestore as the sole application database | 🟨 Code implemented; Render OIDC + staging verification pending | backend typecheck/tests/lint/build ✅; staging API checks pending |
| 5 | Admin v3 rebrand | ⬜ Blocked by Phase 4 | admin build + lint + visual check |
| 6 | Client v3 rebrand | ⬜ Blocked by Phase 4 | client build + lint + smoke |
| 7 | Final verification & documentation | ⬜ Blocked by earlier phases | all checks green, docs updated |

---

## 5. Phase 1 — Backend Firebase foundation

**Outcome:** Backend can talk to Firestore when configured and fails gracefully when not. `firebase-admin` v14 requires Node.js 22+, so the backend engine declaration is aligned to `>=22`.

### Tasks
- [x] Add `firebase-admin` (v14.x) to `backend/package.json`; install in `backend/`.
- [x] Extend `backend/config/app.config.ts` with a `firebase` config section:
  - [x] `projectId`, `clientEmail`, `privateKey` (replace literal `\\n`), `serviceAccountJson`, `credentialsPath`.
  - [x] Helper `isFirebaseConfigured(config)` / credential-normalization logic kept testable and pure.
  - [x] Update `backend/.env.example` (create/extend) with commented Firebase variables; no real values.
- [x] Create `backend/src/modules/firebase/`:
  - [x] `firebase.module.ts` (global module exporting service).
  - [x] `firebase.service.ts`:
    - [x] Lazy `initializeApp` / `getFirestore` only on first call (never at import time).
    - [x] `isConfigured(): boolean` without throwing when env is incomplete.
    - [x] `getStatus()` → `{ configured, projectId?, lastError? }` (never expose key material).
    - [x] `getFirestore()` throws `ServiceUnavailableException` with `{ message, configured: false }` when unconfigured.
    - [x] `serializeFirestoreData(value)` recursive converter: `Timestamp` → ISO, `DocumentReference` → path, nested maps/arrays, buffer handling.
    - [x] `stripHeavyFields(value)` removing/eliding `dataBase64` and `attachmentBase64` for list/detail responses.
  - [x] Unit tests `firebase.service.spec.ts`: unconfigured behavior, private-key newline handling, serializer (nested maps, timestamps, refs), heavy-field stripping, no re-init on repeated calls (mock `firebase-admin`).
- [x] Ensure module compiles without credentials and does not change existing module boot order.

### Files
- Modify: `backend/package.json`, `backend/package-lock.json`, `backend/config/app.config.ts` (+ spec if present)
- Create: `backend/src/modules/firebase/{firebase.module.ts,firebase.service.ts,firebase.service.spec.ts}`
- Create/modify: `backend/.env.example`

### Verification gate
```bash
cd backend
npm install
npm run typecheck
npm run test
```

**Verification run:** TypeScript compile passed with `node ./node_modules/typescript/bin/tsc --noEmit`; tests passed (19 suites, 119 tests). The package-install attempt timed out on a registry read, so the `npm run typecheck` wrapper had no generated `tsc` symlink; the compiler itself ran successfully. `firebase-admin` v14.7.0 is installed and locked.

---

## 6. Phase 2 — Backend unified admin APIs

**Outcome:** All admin data (web + mobile) is served by guarded NestJS endpoints with safe pagination, validation, and audit logging.

### Tasks

#### 2.1 Dashboard aggregation
- [x] Add `AdminDashboardService` (or extend `AdminService`) with `getDashboard()`:
  - [x] Web counts: total/active users, resumes, templates, payments (count + success/failed/pending), successful-payment revenue grouped by currency (no invented conversion), recent signups.
  - [x] Daily series for the last 30 days (users, resumes, successful payments) via MongoDB aggregations with date boundaries.
  - [x] Mobile counts via Firestore `.count()` aggregate where available: users, documents (collection group), applications (collection group), bug reports (open/resolved), releases; wrapped in `try/catch` so a Firebase outage degrades to `{ mobile: null, mobileError }` without breaking web metrics.
  - [x] `mobileConfigured` flag; `generatedAt` ISO timestamp.
- [x] Add `GET /admin/dashboard` in a dedicated controller behind the existing admin guard pattern.
- [x] Unit tests: web aggregates with mocked models, mobile unconfigured path, mobile configured path, mobile failure degradation.

#### 2.2 Mobile user management
- [x] Service methods: list users (paginated, optional email/displayName search, sorted by createdAt), get user detail with subcollection counts (`documents`, `applications`, plus profile/settings presence, last updated), delete user subtree (`documents`, `applications`, `profile`, `settings`, `media`, `secrets`, base `users/{uid}`) via Firestore recursive deletion.
- [x] Controller routes under `admin/mobile/users`; validate query DTOs and require `?confirm=true` before destructive delete.
- [x] Write `adminAuditLogs` entry on delete: `{ actorUid: req.user.uid, action: 'mobile.user.delete', targetPath: 'users/<uid>', details: { counts, email }, createdAt: serverTimestamp() }`. Actor taken from JWT, never request body.
- [x] Unit tests for list/get/delete + audit parity.

#### 2.3 Mobile documents & applications (read-only)
- [x] Documents: collection-group listing across `users/*/documents/*`, filters (`type`, `status`, `userId`, search on title), paginated; detail returns sanitized content (no base64 media; payload capped); derive `id` as `${userId}:${documentId}` with composite routing fields.
- [x] Applications: collection-group listing across `users/*/applications/*`, filters (`status`, `userId`, search position/organisation), paginated; detail view.
- [x] Tests with mocked Firestore returning nested snapshots.

#### 2.4 Releases, platform config, bug reports, audit logs
- [x] Releases: list/get read-only from `releases`; sort by `publishedAt`/`versionCode`; serialize dates.
- [x] Config: get `platformConfig/public` (default `{}` if absent); `PUT` allowlisted fields only (`minSupportedVersionCode`, `recommendedVersionCode`, `directUpdaterEnabled`, `bugReportingEnabled`, `announcementTitle`, `announcementBody`, `supportEmail`) via DTO with validation; writes `updatedAt` server timestamp + audit log.
- [x] Bug reports: list (omit `attachmentBase64`, include metadata/status/category/version), get detail (omit raw base64), `PATCH :id/status` validated against `submitted|triaged|resolved`, audit logged.
- [x] Audit logs: `GET admin/mobile/audit-logs`, read-only, paginated, sorted desc, optional actor/action/targetPath filters; never expose write endpoints.
- [x] Helpers for audit log writes (`MobileAuditService.record(...)`) that fail soft (log error, do not crash primary action after it succeeded).

#### 2.5 Wiring, DTOs, guards, docs
- [x] Create `backend/src/modules/admin/mobile/` with controllers/services/DTOs; register it in `AdminModule`; ensure `MongooseModule.forFeature` covers dashboard models (`User`, `Resume`, `Template`, `Payment`).
- [x] Keep `AdminController` constructor signature compatible with `admin.controller.spec.ts`.
- [x] Ensure all new routes use `@UseGuards(AuthGuard)` plus explicit `req.user.role !== 'admin'` rejection (`ForbiddenException`).
- [x] Update `docs/ARCHITECTURE.md` / `docs/DEPLOYMENT.md` with Firebase env vars and graceful-degradation behavior.
- [x] Add focused tests for new controllers/services and run the full backend suite.

### Files
- Modify: `backend/src/modules/admin/{admin.module.ts,controllers/admin.controller.ts,services/*}`, `backend/src/modules/admin/controllers/admin.controller.spec.ts` (only if needed), `docs/{ARCHITECTURE.md,DEPLOYMENT.md}`
- Create: `backend/src/modules/admin/services/admin-dashboard.service.ts` (+ spec), `backend/src/modules/admin/mobile/*` (controllers, services, DTOs, specs) or equivalent `mobile` module files

### Verification gate
```bash
cd backend
npm run typecheck
npm run test
npm run lint:check
npm run build
```

**Verification run:** `npm run typecheck`, `npm test -- --runInBand` (24 suites, 136 tests), `npm run lint:check`, and `npm run build` all passed. ESLint emits only its existing TypeScript-version support warning (the installed TypeScript is 5.9.3; `@typescript-eslint` declares support below 5.2).

---

## 7. Phase 3 — Admin data layer, live dashboard, mobile screens

**Outcome:** Admin shows real web + mobile metrics and lets admins browse/manage mobile data; JSONPlaceholder/demo mock data is gone.

### Tasks

#### 3.1 Data provider
- [x] Extend `frontend/kungacv_admin/src/dataProvider.js`:
  - [x] Register resources: `mobile-users`, `mobile-documents`, `mobile-applications`, `mobile-releases`, `mobile-config`, `mobile-bug-reports`, `mobile-audit-logs` mapped to `admin/mobile/*` paths; ensure collection keys match backend envelopes and `withId` picks stable ids (uid for users, composite for docs/apps if needed).
  - [x] `getDashboard()` calling `GET admin/dashboard` and surfacing `mobileConfigured`.
  - [x] Custom actions: `updateBugReportStatus(id, status)`, `updatePlatformConfig(data)` (PUT), `deleteMobileUser(uid, confirm)`.
  - [x] Handle `503` mobile-not-configured gracefully (typed error so screens show setup notice rather than generic crash).
  - [x] Keep existing 4 web resources, filters, and payment read-only behavior unchanged.
- [x] Document the extended provider contract in `frontend/kungacv_admin/ADMIN_API_PROVIDER.md`.

#### 3.2 Dashboard
- [x] Replace `src/Dashboard.jsx` with live data:
  - [x] KPI cards: Web users (active/total), Resumes, Templates, Payments + revenue, and when configured Mobile users, Mobile documents, Applications, Bug reports/releases.
  - [x] If `mobileConfigured === false`: render web KPIs + a clear "Mobile data not connected" setup card listing required env vars (no secret values) — do not hide the web dashboard.
  - [x] Loading skeletons/error states; mobile chart series are only plotted when mobile metrics are available (including Firebase failure degradation).
- [x] Replace `src/chart/Graph.jsx` (using the `../../components/BarChart` import), remove `utils/data.js` mock and all references to it.
- [x] Make `components/BarChart.jsx` data-driven, v3-styled (Highlighter yellow bars on Ink/Quiet grid, Nunito), chart registered properly with Chart.js.
- [x] Show recent web users and, when mobile data is available, recent mobile bug reports/releases using provider list reads (the dashboard endpoint itself only returns aggregate/recent-signup counts).

#### 3.3 Mobile resource screens (`src/resources/`)
- [x] `MobileUsers.jsx`: list (search, pagination), show/detail (profile/settings presence, counts, recent documents/applications), delete action with confirmation dialog + destructive styling and audit explanation.
- [x] `MobileDocuments.jsx` + show: list type/status/search filters, detail with sanitized content preview (no media blobs).
- [x] `MobileApplications.jsx` + show: list status/search filters, detail with current status and created/updated timestamps.
- [x] `MobileReleases.jsx` + show: read-only table (versionName, versionCode, channel, withdrawn, publishedAt, size, apkSha256 truncated with copy).
- [x] `MobileConfig.jsx`: edit form for `platformConfig/public` allowlisted fields + save via custom action; mobile-configured guard.
- [x] `MobileBugReports.jsx` + show: status/category/version filters and broad search across title/description/category/version; detail with diagnostics; forward status transitions (`submitted` → `triaged` → `resolved`).
- [x] `MobileAuditLogs.jsx`: read-only list with actor/action/target/date-range filters and created-date display.
- [x] Shared `MobileNotConfigured` component used when backend returns 503 configured=false.
- [x] Register all resources in `src/App.tsx` with MUI icons declared explicitly in `package.json`.
- [x] Expose navigation entries in `src/layout/Menu.tsx` grouped under Web / Mobile sections with resource icons; pill styling is part of Phase 5 shell rebrand.

### Files
- Modify: `frontend/kungacv_admin/src/dataProvider.js`, `src/Dashboard.jsx`, `src/chart/Graph.jsx`, `src/App.tsx`, `src/layout/Menu.tsx`, `components/BarChart.jsx`, `ADMIN_API_PROVIDER.md`, `package.json` (if adding explicit icon dep)
- Create: `frontend/kungacv_admin/src/resources/{MobileUsers,MobileDocuments,MobileApplications,MobileReleases,MobileConfig,MobileBugReports,MobileAuditLogs}.jsx` (+ shared `MobileNotConfigured` / helpers)
- Delete/stop referencing: `frontend/kungacv_admin/utils/data.js`

### Verification gate
```bash
cd frontend/kungacv_admin
npm install
npm run lint
npm run build
```
(If build requires API at build time, ensure dashboard fetches client-side only.)

---

## 8. Phase 4 — Firestore as the sole application database

**Outcome:** The NestJS API and both products use the selected Firestore database; no MongoDB connection is required. Atlas is empty/disposable, so this phase does not copy or transform existing Mongo records.

### Tasks
- [x] Configure Firebase Admin to use `FIREBASE_PROJECT_ID` + `FIREBASE_DATABASE_ID`; support ADC through `applicationDefault()` and retain local service-account credentials. Never pass an external-account config file to `cert()`.
- [ ] Finish Render/GCP Workload Identity Federation provisioning, grant the production Render API service principal Firestore access, and configure `GCP_WORKLOAD_IDENTITY_PROVIDER` (and optional service-account impersonation) on the production API. Provision a separate GCP/Firebase project for staging before granting its API access; project-scoped Firestore IAM in production would otherwise expose production data to staging.
- [ ] Consolidate repeated Firestore data access into shared repositories/helpers for document IDs, timestamps, pagination, and server-only field handling; document any composite indexes required by production queries.
- [x] Move web users to `webUsers/{uid}` and reserve normalized emails transactionally in `webUserEmails/{email}`. Keep Argon2 hashing and current JWT claims/API shapes; never expose hashes or allow browser writes to these collections.
- [x] Move resume CRUD to `webResumes/{resumeUid}` with owner scoping, list content omission, duplicate/delete behavior, timestamps, and existing resume API contracts.
- [x] Move templates and pricing CRUD to `webTemplates` and `webSubscriptions`, preserving public filtering, admin lifecycle/actions, Cloudinary preview URLs, and slug uniqueness.
- [x] Move payment and purchase records to `webPayments/{txRef}` and `webPurchases/{purchaseUid}`. Preserve PayChangu signature/verification behavior; use Firestore transactions for idempotent status transitions and Pro entitlement/purchase updates.
- [x] Replace Mongo-backed admin dashboard counts/series and resource reads with Firestore queries/aggregation; disclose when revenue is partial due to the bounded scan.
- [x] Update `/health/ready` to check Firestore and keep `/health/live` independent. Require Firestore configuration for this canonical-data deployment.
- [x] Remove Mongoose modules, models, Mongo environment validation/configuration, health dependencies, and package dependencies after migrating backend tests and call sites.
- [x] Update Render Blueprint and deployment docs with production Firestore configuration, staging-only database placeholder, OIDC/ADC inputs, and no Mongo runtime requirements. Do not create or commit service-account keys for Render.
- [x] Add focused tests for email uniqueness, auth, resume ownership, template/pricing filters, payment idempotency, dashboard aggregations, and API boot/readiness without Mongo.

### Files
- Modify: `backend/config/app.config.ts`, `backend/src/app.module.ts`, health controller/tests, all Mongo-backed `user`, `auth`, `resume`, `payment`, `purchase`, `subscription`, `template`, and `admin` modules/services/tests, Firebase service/tests, `backend/package.json`, `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, environment examples.
- Preserve existing client/admin API contracts unless a Firestore query limitation requires a documented and tested compatible adjustment.

### Verification gate
```bash
cd backend
npm run typecheck
npm test -- --runInBand
npm run lint:check
npm run build
```
Then complete Render/GCP OIDC and provision a separate staging Firestore database before deploying staging with no Mongo variables configured. Verify `/health/live`, `/health/ready`, web signup/login/resume CRUD/payment flows, admin web resources, and mobile Firestore resources. These live deployment checks remain pending; only after they pass may the visual rebrand phases begin.

---

## 9. Phase 5 — Admin v3 rebrand

**Outcome:** Admin shell looks unmistakably KungaCV v3 while staying usable as an operations dashboard.

### Tasks
- [ ] `src/layout/themes.ts`: replace purple `#4f3cc9` + Poppins with v3 MUI light theme:
  - [ ] Palette: primary `#FFD23F` with `#17202A` contrast text, secondary/ink `#17202A`, background default `#F3F4F6`, paper `#FFFFFF`, text primary `#17202A`, secondary `#4B5563`, divider `#E3E6EB`, error/caution/info semantic pairs.
  - [ ] Typography: Nunito (400/600/700/800) loaded via `next/font/google` or CSS; pill buttons (`borderRadius: 999`), card/paper radii 20–24px, inputs 12–20px, crisp borders, no heavy shadows; overrides for MuiButton/MuiPaper/MuiAppBar/MuiTableCell/MuiChip/MuiTextField.
- [ ] `styles/globals.css`: remove black background + Poppins; Ground canvas, Ink text, Nunito, focus-visible states, scrollbar niceties, no decorative clutter.
- [ ] `pages/_app.tsx` + document/head: Nunito font setup, page title "KungaCV Admin", meta description, favicon links; remove default Vercel styling (`Home.module.css` if unused).
- [ ] `src/layout/Logo.tsx`: exact paper-plane mark in `#17202A` rounded-square badge + "Kunga" + Highlighter "CV" pill (compact variant for AppBar); optional tagline in Login.
- [ ] `src/layout/AppBar.tsx`: Ink or Paper surface per design choice (light Paper bar with Ink text or Ink bar with white text), no purple, consistent with sidebar; keep user menu/logout working.
- [ ] `src/layout/SideBar.tsx` + `Menu.tsx`: Ground/Paper sidebar, active item Highlighter-adjacent treatment with Ink text, grouped Web/Mobile navigation, readable contrast (never white text on yellow).
- [ ] `src/layout/Login.tsx`: restyle to v3 card on Ground (logo + tagline, pill submit button Ink/Highlighter, rounded inputs); keep `username`→`email` auth behavior; remove undeclared `prop-types` usage or declare dependency.
- [ ] Restyle existing resource screens (`Users.jsx`, `Templates.jsx`, `Pricing.jsx`, `Payments.jsx`) minimally for v3: consistent list header, pills, status chips (using semantic pairs), no purple leftovers; preserve all existing logic/actions.
- [ ] Update dashboard + mobile screens from Phase 3 to v3 tokens (they should already use theme, clean up any hard-coded colors).
- [ ] favicon/assets: generate v3 SVG icon (paper-plane badge) into `public/`, replace `public/favicon.ico` (and remove unused `vercel.svg`).
- [ ] Remove unused demo components if not referenced (`components/Posts/PostsList.jsx`, `components/User/ListUser.jsx`) — confirm no imports first.

### Files
- Modify: `src/layout/{themes.ts,layout.tsx,AppBar.tsx,SideBar.tsx,Menu.tsx,Login.tsx,Logo.tsx}`, `styles/globals.css`, `pages/_app.tsx`, `src/resources/{Users,Templates,Pricing,Payments}.jsx`, `package.json` (if fonts/prop-types dep), `public/favicon.ico`
- Create: `public/*logo/icon*` assets as needed

### Verification gate
```bash
cd frontend/kungacv_admin
npm run lint
npm run build
```
Visual check against the v3 palette/logo/typography checklist.

---

## 10. Phase 6 — Client v3 rebrand

**Outcome:** Public site + resume builder use the v3 "Highlighter yellow" identity while remaining a functional web resume builder; resume/template previews keep Literata + Source Sans 3.

### Tasks

#### 6.1 Design tokens & global styles
- [ ] `tailwind.config.js`:
  - [ ] Replace brand blue scale with Highlighter scale (DEFAULT `#FFD23F`, pressed/600 `#F0BD1D`, light `#FFF3C4`, etc.) and ink scale anchored on `#17202A`; map default `blue` to brand for legacy classes.
  - [ ] Add tokens: ground `#F3F4F6`, paper `#FFFFFF`, tonal `#E3E6EB`, quiet `#4B5563`, field `#7B8494`, error `#B42318`/`#FBE4E1`, caution `#8A4B00`/`#FBEBD3`, info `#1D5FA8`/`#DCE9F7`.
  - [ ] Font families: Nunito (sans), Literata (serif/document), Source Sans 3 (document sans); radii, float shadow `0 4px 12px rgba(23,32,42,0.18)`, motion 225ms.
  - [ ] Keep existing animation/keyframe names used by components where practical.
- [ ] `styles/globals.css`:
  - [ ] Update CSS vars: `--body-color: #f3f4f6`, `--dark-color: #17202a`, `--link-color`, `--gradient-from/to` remapped to Highlighter palette (no blue/purple).
  - [ ] Replace Poppins with Nunito for UI; keep/add `.font-doc`/Literata + Source Sans 3 rules scoped to resume/template preview areas.
  - [ ] Restyle shared helpers (`.bbIOiy` bars, buttons, inputs, cards) to v3 colors/radii; remove gradient/glass effects except where semantically needed; add focus-visible and reduced-motion rules.
  - [ ] Preserve print styles and template preview typography/rendering (watermark/print rules should remain functional).

#### 6.2 Brand assets & fonts
- [ ] `components/Logo.jsx`: implement exact canonical SVG mark (paper-plane) + badge + "Kunga" + Highlighter "CV" pill, preserving props `variant` (`light`|`dark`), `size` (`sm`|`md`|`lg`), `markOnly`.
- [ ] Fonts: load Nunito via `next/font/google` or existing CSS imports; ensure Literata + Source Sans 3 are available to document previews. Check `next.config.js` / `_document` conventions in App Router.
- [ ] `app/icon.svg`: replace with canonical paper-plane badge; regenerate/replace `app/apple-icon.png`, `app/opengraph-image.png`, `app/twitter-image.png` if stale (v3 palette/logo).
- [ ] Remove unused legacy `/public/*.svg` illustrations that conflict with v3 only if confirmed unreferenced (grep first); keep template `.webp` files untouched.

#### 6.3 Metadata & shell
- [ ] `app/layout.jsx`: metadata title/description grounded in real web capability (free web resume builder: ATS-friendly templates, live preview, watermark-free PDF downloads); keep `SITE_URL`, `Analytics`, `Providers`; set light theme color `#F3F4F6`; update OpenGraph/Twitter copy with no fabricated claims.
- [ ] `components/Nav.jsx`: Ink or Paper header per v3 (recommended Paper bar with Ink text + Highlighter CTA pill, or Ink bar matching hero), responsive layout, accessible nav, keep auth logic (`Try for free` → `/resume`, `Log In` → `/login`, profile dropdown, logout).
- [ ] `components/LandingPage/Footer.jsx`: Ground/Ink footer styling, v3 logo, keep existing link groups, feedback box, language select, mailto, social links; ensure contrast and no dead styling.

#### 6.4 Page-by-page restyle (copy stays honest)
- [ ] `app/page.jsx` + `components/LandingPage/*`:
  - [ ] Hero: Highlighter-yellow accent treatment on Ink or Ground; headline/subcopy reflect real web resume builder value (no "job-winning" guarantees); primary CTA pill `#FFD23F`/Ink text; secondary CTA; honest note ("Free · No watermarks · No account needed to start" only if still true — verify).
  - [ ] HowItWorks, TemplatesSection, FAQ, BottomSection: rebuild visual cards/buttons/typography on v3 palette/geometry; preserve template gallery links/deep links (`/resume/create?template=`) and local webp previews.
- [ ] Auth pages (`app/login/page.jsx`, `app/signup/page.jsx`): v3 card on Ground, Nunito, pill buttons (Ink or Highlighter with correct contrast), fix "Create acccount" typo, ensure links/labels match actual routes; keep API URLs/behavior unchanged.
- [ ] `app/pricing/page.jsx`: v3 pricing cards using existing PayChangu Pro details (no invented tiers); pill CTA; honest plan copy.
- [ ] Legal pages (`privacy-policy`, `terms-of-service`, `refund-policy`): v3 typography/colors/layout, readable prose width, grounded copy; no fabricated legal entities.
- [ ] Dashboard/editor/profile surfaces:
  - [ ] `app/resume/page.jsx`, `app/resume/create/page.jsx`, `components/ResumeComponents/*`, `components/customization/*`, `components/UserProfile/*`, `app/payment/result/*`, `app/dev-templates/*`: migrate blue/brand classes to v3 ink/highlighter tokens, pill/rounded geometry, focus states; keep all editor behavior, drag-and-drop, edit/rollback (`editObj`/`prevObj`), `NULL_VALUE` handling, and print/download paths intact.
  - [ ] Do not change internal `.webp` template rendering or Literata/Source Sans 3 styling in template preview components (`components/ResumeTemplate/*` may keep document fonts; only chrome around preview changes).
- [ ] Check for leftover `#1080F0`/`#0070F0`/`#0050e0`/`#4f3cc9` and blue-specific classes across `frontend/kungacv_client`; replace deliberately.

### Files
- Modify: `tailwind.config.js`, `styles/globals.css`, `components/Logo.jsx`, `app/layout.jsx`, `components/Nav.jsx`, `components/LandingPage/Footer.jsx`, `app/page.jsx`, `components/LandingPage/*`, `app/{login,signup,pricing}/page.jsx`, legal pages, `app/resume/*`, `components/{ResumeComponents,customization,UserProfile}/*`, `app/icon.svg`, PNG icons
- Preserve: `public/templates/*.webp`, `components/ResumeTemplate/*` document typography

### Verification gate
```bash
cd frontend/kungacv_client
npm install
npm run lint
npm run build
# Browser/manual check of key routes incl. /resume/create?template=1 and print preview
```

---

## 11. Phase 7 — Final verification & documentation

**Outcome:** Everything builds, tests pass, docs match reality, no regressions.

### Tasks
- [ ] Backend: `npm run typecheck`, `npm run test`, `npm run lint:check`, `npm run build`; `git diff --check`.
- [ ] Admin: `npm run lint`, `npm run build`; smoke-start and verify dashboard renders web metrics with `mobileConfigured:false`; if possible mock/real Firebase env check renders mobile cards.
- [ ] Client: `npm run lint`, `npm run build`; run `scripts/production-smoke.mjs` against a local production server if applicable; manually verify `/`, `/login`, `/signup`, `/pricing`, `/privacy-policy`, `/terms-of-service`, `/refund-policy`, `/resume`, `/resume/create?template=1`.
- [ ] Update `AGENTS.md` (design system section now v3; admin unified data & Firebase env; data provider resources), `README.md` if it references old branding/design, `docs/ARCHITECTURE.md` (Firebase + admin flow diagram), `docs/DEPLOYMENT.md` (Firebase env setup, optional integration), `.env.example` files.
- [ ] Regression sweep: grep for old palette tokens (`#4f3cc9`, `#1080f0`, `#0070f0`, `Poppins` misuse), old demo mock data (`utils/data.js`), broken imports (`BarChart` path), stale titles/descriptions.
- [ ] Fill final progress tracker + summary of changes, known limitations (Firebase must be configured to light up mobile admin screens; mobile releases read-only).

---

## 11. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Render OIDC or Firestore IAM is misconfigured | API cannot use Firestore as its canonical store | Configure OIDC for the exact Render API service; verify least-privilege Firestore IAM and `/health/ready` before cutover |
| Firestore queries, uniqueness, or aggregate behavior differ from MongoDB | Runtime errors, duplicate emails, or inaccurate dashboard metrics | Use transaction-backed email reservations; define indexes and query patterns; test payment idempotency and dashboard aggregates against Firestore before deploy |
| Admin `next build` may execute pages/SSR requiring env/API | Build failures | Keep data fetching client-side (React Admin already client-only via `ssr:false`); verify build without API running |
| Missing admin/client `node_modules` and lockfile drift | Install failures | Use existing lockfiles with `npm ci`/`npm install`; only add necessary deps; verify network |
| Large dependency updates | Regression risk | Avoid major upgrades; add only `firebase-admin` (backend) and explicitly declare any already-transitive admin deps used |
| Over-restyling editor breaks resume templates/print | Functional regression | Scope document fonts/colors to preview components; preserve Redux shape, `NULL_VALUE`, edit/rollback; manual editor + print check |
| Firestore heavy fields/base64 leak into admin lists | Performance/security | Central `stripHeavyFields` + serializer tests; never return raw private keys or tokens |
| Destructive mobile user delete | Data loss | Require explicit `confirm` flag, UI confirmation dialog, audit log entry, batched subtree delete, clear copy about irreversibility |
| Scope creep into mobile-only features on web | Product drift | Non-goals list enforced in review; client changes visual + copy honesty only |

---

## 12. Definition of done

1. Backend exposes guarded `/admin/dashboard` and `/admin/mobile/*` endpoints; gracefully reports unconfigured Firebase; all tests/typecheck/lint/build pass.
2. Firestore is the sole application database for web and mobile domains; the API boots and passes readiness without MongoDB configuration; admin dashboard displays web and mobile metrics from Firestore.
3. Admin and client both use the v3 "Highlighter yellow" tokens, Nunito/Literata/Source Sans 3 typography, campaign-consistent logo, and updated favicons, with no old purple/blue brand palette left behind.
4. Client remains a working web resume builder with preserved template previews and editor behaviors, and all copy is honest and grounded.
5. Documentation (`AGENTS.md`, architecture/deployment docs, env examples, provider contract) matches the implementation.
