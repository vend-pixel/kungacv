import { HttpError } from "react-admin";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "https://kungacv-api.onrender.com";

const RESOURCE_CONFIG = {
  templates: { path: "admin/templates", collection: "templates", singular: "template" },
  pricing: { path: "admin/pricing", collection: "subscriptions", singular: "subscription" },
  payments: { path: "admin/payments", collection: "payments", singular: "payment" },
  users: { path: "admin/get-users", collection: "users", singular: "user" },
  "mobile-users": { path: "admin/mobile/users", collection: "users", singular: "user", mobile: true },
  "mobile-documents": { path: "admin/mobile/documents", collection: "documents", singular: "document", mobile: true },
  "mobile-applications": { path: "admin/mobile/applications", collection: "applications", singular: "application", mobile: true },
  "mobile-releases": { path: "admin/mobile/releases", collection: "releases", singular: "release", mobile: true },
  "mobile-config": { path: "admin/mobile/config", collection: "config", singular: "config", mobile: true },
  "mobile-bug-reports": { path: "admin/mobile/bug-reports", collection: "bugReports", singular: "bugReport", mobile: true },
  "mobile-audit-logs": { path: "admin/mobile/audit-logs", collection: "auditLogs", singular: "auditLog", mobile: true },
};

const LIST_FILTERS = {
  templates: ["search", "access", "active", "published", "packageUid", "includeDeleted"],
  pricing: ["search", "active", "includeDeleted"],
  payments: ["status", "plan", "userUid", "txRef", "from", "to"],
  users: ["name", "email", "active"],
  "mobile-users": ["search"],
  "mobile-documents": ["search", "type", "status", "userId"],
  "mobile-applications": ["search", "status", "userId"],
  "mobile-releases": ["search"],
  "mobile-bug-reports": ["search", "status", "category", "version"],
  "mobile-audit-logs": ["actorUid", "action", "targetPath", "from", "to"],
};

export class MobileApiError extends HttpError {
  constructor(message, status, body = {}) {
    super(message, status, body);
    this.name = "MobileApiError";
    this.mobile = true;
    this.configured = body.configured;
  }
}

export const isMobileNotConfiguredError = (error) =>
  error?.mobile === true && error.status === 503 && error.configured === false;

const configFor = (resource) => RESOURCE_CONFIG[resource] || {
  path: `admin/${resource}`,
  collection: resource,
  singular: resource.endsWith("s") ? resource.slice(0, -1) : resource,
};

const encode = (value) => encodeURIComponent(String(value));

function endpointFor(resource, operation, id) {
  if (resource === "users") {
    if (operation === "create") return "admin/create-user";
    if (operation === "update") return `admin/update-user/${encode(id)}`;
    if (operation === "delete") return `admin/delete-user/${encode(id)}`;
  }
  if (resource === "mobile-documents" || resource === "mobile-applications") {
    const [userId, recordId] = String(id).split(":", 2);
    if (!userId || !recordId) throw new HttpError("Invalid mobile record id", 400);
    const segment = resource === "mobile-documents" ? "documents" : "applications";
    return `admin/mobile/${segment}/${encode(userId)}/${encode(recordId)}`;
  }
  if (resource === "mobile-config") return "admin/mobile/config";
  const config = configFor(resource);
  return id === undefined ? config.path : `${config.path}/${encode(id)}`;
}

const authHeaders = (extra = {}) => {
  const token = typeof window !== "undefined"
    ? localStorage.getItem("admin_access_token")
    : null;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}/${path.replace(/^\//, "")}`, {
    ...options,
    headers: authHeaders({
      "Content-Type": "application/json",
      ...(options.headers || {}),
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(body.message)
      ? body.message.join(", ")
      : body.message || `Request failed (${response.status})`;
    const mobile = path.startsWith("admin/mobile/");
    throw mobile
      ? new MobileApiError(message, response.status, body)
      : new HttpError(message, response.status, body);
  }
  return body;
}

function withId(record, fallback) {
  if (!record || typeof record !== "object") return { id: fallback };
  return {
    ...record,
    id: record.id || record.uid || record.tx_ref || fallback,
  };
}

function withoutId(data = {}) {
  const { id: _id, ...payload } = data;
  return payload;
}

function queryFor(resource, params) {
  const query = new URLSearchParams();
  query.set("page", String(params.pagination?.page || 1));
  query.set("perPage", String(params.pagination?.perPage || 25));
  if (resource === "users") query.set("count", "true");
  const sortField = params.sort?.field;
  if (sortField) query.set("sort", sortField);
  if (params.sort?.order) {
    query.set("order", configFor(resource).mobile ? params.sort.order.toUpperCase() : params.sort.order.toLowerCase());
  }

  const allowed = LIST_FILTERS[resource] || [];
  const filters = Object.fromEntries(
    Object.entries(params.filter || {}).filter(([key, value]) =>
      allowed.includes(key) && value !== undefined && value !== null && value !== "",
    ),
  );
  if (configFor(resource).mobile) {
    if (Object.keys(filters).length) query.set("filter", JSON.stringify(filters));
  } else {
    Object.entries(filters).forEach(([key, value]) => query.set(key, String(value)));
  }
  return query.toString();
}

function mappedRecord(resource, body, fallback) {
  const config = configFor(resource);
  const record = body[config.singular] || body[config.collection]?.[0] || body.user || body.payment || body.subscription || body.template;
  if (resource === "mobile-users" && record) {
    return withId({
      ...record,
      counts: body.counts,
      profilePresent: body.profilePresent,
      settingsPresent: body.settingsPresent,
      lastUpdated: body.lastUpdated,
      recentDocuments: body.recentDocuments,
      recentApplications: body.recentApplications,
    }, fallback);
  }
  return withId(record, fallback);
}

async function postAction(resource, id, action) {
  const body = await request(`${configFor(resource).path}/${encode(id)}/${action}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  return { data: mappedRecord(resource, body, id) };
}

const dataProvider = {
  async getList(resource, params) {
    const config = configFor(resource);
    const query = queryFor(resource, params);
    const body = await request(`${config.path}${query ? `?${query}` : ""}`);
    const rows = body[config.collection] || [];
    return {
      data: rows.map((row, index) => withId(
        body.truncated ? { ...row, __truncatedScan: true } : row,
        `${resource}-${index}`,
      )),
      total: body.count ?? rows.length,
    };
  },

  async getOne(resource, params) {
    const config = configFor(resource);
    const body = await request(endpointFor(resource, "getOne", params.id));
    return { data: mappedRecord(resource, body, params.id) };
  },

  async create(resource, params) {
    if (resource === "payments") throw new HttpError("Payments are read-only", 405);
    if (configFor(resource).mobile) throw new HttpError(`${resource} cannot be created in the admin UI`, 405);
    const body = await request(endpointFor(resource, "create"), {
      method: "POST",
      body: JSON.stringify(withoutId(params.data)),
    });
    return { data: mappedRecord(resource, body, params.data.id) };
  },

  async update(resource, params) {
    if (resource === "payments") throw new HttpError("Payments are read-only", 405);
    if (resource === "mobile-config") return dataProvider.updatePlatformConfig(withoutId(params.data));
    if (resource === "mobile-bug-reports") {
      return dataProvider.updateBugReportStatus(params.id, params.data.status);
    }
    if (["mobile-users", "mobile-documents", "mobile-applications", "mobile-releases", "mobile-audit-logs"].includes(resource)) {
      throw new HttpError(`${resource} is read-only`, 405);
    }
    const body = await request(endpointFor(resource, "update", params.id), {
      method: "PATCH",
      body: JSON.stringify(withoutId(params.data)),
    });
    return { data: mappedRecord(resource, body, params.id) };
  },

  async delete(resource, params) {
    if (resource === "payments") throw new HttpError("Payments are read-only", 405);
    if (resource === "mobile-users") return dataProvider.deleteMobileUser(params.id, true);
    if (configFor(resource).mobile) throw new HttpError(`${resource} is read-only`, 405);
    const config = configFor(resource);
    const body = await request(endpointFor(resource, "delete", params.id), { method: "DELETE" });
    return { data: mappedRecord(resource, body, params.id) };
  },

  async getMany(resource, params) {
    const records = await Promise.all(params.ids.map((id) => dataProvider.getOne(resource, { id })));
    return { data: records.map((result) => result.data) };
  },

  async getManyReference(resource, params) {
    return dataProvider.getList(resource, {
      ...params,
      filter: { ...(params.filter || {}), [params.target]: params.id },
    });
  },

  async updateMany(resource, params) {
    const results = await Promise.all(params.ids.map((id) => dataProvider.update(resource, { id, data: params.data })));
    return { data: results.map((result) => result.data.id) };
  },

  async deleteMany(resource, params) {
    const results = await Promise.all(params.ids.map((id) => dataProvider.delete(resource, { id })));
    return { data: results.map((result) => result.data.id) };
  },

  async getDashboard() {
    return request("admin/dashboard");
  },

  async updateBugReportStatus(id, status) {
    const body = await request(`admin/mobile/bug-reports/${encode(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    return { data: mappedRecord("mobile-bug-reports", body, id) };
  },

  async updatePlatformConfig(data) {
    const body = await request("admin/mobile/config", {
      method: "PUT",
      body: JSON.stringify(withoutId(data)),
    });
    return { data: mappedRecord("mobile-config", body, "public") };
  },

  async deleteMobileUser(uid, confirm = false) {
    const body = await request(`admin/mobile/users/${encode(uid)}?confirm=${confirm ? "true" : "false"}`, {
      method: "DELETE",
    });
    return { data: withId(body.user || body, uid) };
  },

  async activatePricing(id) { return postAction("pricing", id, "activate"); },
  async disablePricing(id) { return postAction("pricing", id, "disable"); },
  async publishTemplate(id) { return postAction("templates", id, "publish"); },
  async disableTemplate(id) { return postAction("templates", id, "disable"); },

  async uploadTemplatePreview(templateUid, file) {
    const formData = new FormData();
    formData.append("file", file);
    const token = typeof window !== "undefined" ? localStorage.getItem("admin_access_token") : null;
    const response = await fetch(`${API_BASE}/admin/templates/${encode(templateUid)}/preview`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new HttpError(body.message || `Upload failed (${response.status})`, response.status, body);
    }
    return { data: withId(body.template, templateUid) };
  },
};

export { API_BASE, dataProvider };
export default dataProvider;
