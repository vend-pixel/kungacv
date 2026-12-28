# React Admin API provider contract

The admin frontend uses the NestJS API; it does not use JSONPlaceholder or `ra-data-json-server`. API calls use `NEXT_PUBLIC_API_URL`, falling back to `https://kungacv-backend.onrender.com`.

## Authentication

`POST /admin/login` accepts the existing login DTO and returns the admin JWT. The frontend stores it as `admin_access_token` and sends:

```http
Authorization: Bearer <token>
```

Admin routes require an authenticated user with `role === 'admin'`. HTTP 401/403 errors are left to the React Admin auth provider and must not be treated as Firebase setup failures.

## Existing web resources

| Resource | List | Detail | Writable behavior |
| --- | --- | --- | --- |
| `templates` | `GET /admin/templates` → `{ templates, count }` | `GET /admin/templates/:uid` → `{ template }` | create/update/delete and publish/disable actions; preview upload is multipart |
| `pricing` | `GET /admin/pricing` → `{ subscriptions, count }` | `GET /admin/pricing/:uid` → `{ subscription }` | create/update/delete and activate/disable actions |
| `payments` | `GET /admin/payments` → `{ payments, count }` | `GET /admin/payments/:txRef` → `{ payment }` | read-only |
| `users` | `GET /admin/get-users` → `{ users, count }` | Existing user admin endpoint | create/update/delete as supported by the web API |

The provider translates React Admin pagination, sort, and allowlisted web filters to query parameters. It does not forward arbitrary filter objects to the backend.

## Dashboard

`dataProvider.getDashboard()` calls `GET /admin/dashboard`. The response contains `web`, `mobile`, `mobileConfigured`, optional `mobileError`, a 30-day `series`, and `generatedAt`. Revenue is grouped by currency and the UI must not convert it into a single currency total.

When Firebase is configured but unreachable, the backend may return `mobile: null` and `mobileError`; the dashboard treats mobile series values as unavailable in that case rather than plotting zeroes. Firebase unavailability must not hide the Mongo-backed web KPIs.

## Mobile resource mappings

All mobile routes require admin JWT authorization and use typed `MobileApiError` instances in the browser for mobile endpoints. A `503` response with `{ configured: false }` is a setup state, not a generic page crash. Configured-but-unreachable responses remain a distinct temporary connection error.

| React Admin resource | API route(s) | Envelope / stable ID |
| --- | --- | --- |
| `mobile-users` | `GET /admin/mobile/users`; `GET /admin/mobile/users/:uid`; `DELETE /admin/mobile/users/:uid?confirm=true` | `{ users, count }`; detail `{ user, counts, ... }`; UID is the ID. Delete is destructive and requires an explicit confirmation in the UI. |
| `mobile-documents` | `GET /admin/mobile/documents`; `GET /admin/mobile/documents/:userId/:documentId` | `{ documents, count }`; detail `{ document }`; stable composite ID `userId:documentId`. Read-only. |
| `mobile-applications` | `GET /admin/mobile/applications`; `GET /admin/mobile/applications/:userId/:applicationId` | `{ applications, count }`; detail `{ application }`; stable composite ID `userId:applicationId`. Read-only. |
| `mobile-releases` | `GET /admin/mobile/releases`; `GET /admin/mobile/releases/:id` | `{ releases, count }`; detail `{ release }`. Read-only. |
| `mobile-config` | `GET /admin/mobile/config`; `PUT /admin/mobile/config` | `{ config }`; fixed ID `public`. Updates are limited server-side to validated public config fields. |
| `mobile-bug-reports` | `GET /admin/mobile/bug-reports`; `GET /admin/mobile/bug-reports/:id`; `PATCH /admin/mobile/bug-reports/:id/status` | `{ bugReports, count }`; detail `{ bugReport }`. The UI status action sends `{ status }`, currently `submitted`, `triaged`, or `resolved`. |
| `mobile-audit-logs` | `GET /admin/mobile/audit-logs` | `{ auditLogs, count }`. Read-only. |

Mobile list requests use `page`, `perPage`, `sort`, and `order`, with allowlisted filters serialized in the `filter` JSON query parameter. Bug-report filters include `status`, exact `category`, and exact `version` (case-insensitive); search covers title, description, category, and version. Audit-log filters include `actorUid`, `action`, `targetPath`, and inclusive `from`/`to` dates (`YYYY-MM-DD` or ISO date-time). Results may include `truncated: true`: Firestore collection scans are capped at 5,000 records, with filtering and pagination performed within that scan.

### Sanitization and secrets

Firestore is accessed only by the backend. Admin responses must not include service-account credentials, raw media/attachment payloads, or base64 blobs. Document and bug-report detail views only display the sanitized response supplied by the backend. The frontend never accepts or stores Firebase credentials.

### Audit behavior

Mobile user deletion, platform-config updates, and bug-report status changes are audited by the backend. The UI must communicate the destructive nature of user deletion and must not claim that read-only actions modify mobile records.

## Template preview upload

Preview upload is a separate multipart request, not a JSON create/update payload:

```http
POST /admin/templates/:uid/preview
Content-Type: multipart/form-data
Authorization: Bearer <token>
```

Send `FormData` without manually setting the multipart boundary. Cloudinary credentials never belong in the browser.
