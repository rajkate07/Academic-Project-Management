let cachedCsrfToken = null;

export function clearCsrfToken() {
  cachedCsrfToken = null;
}

async function ensureCsrfToken() {
  if (cachedCsrfToken) return cachedCsrfToken;
  const res = await fetch("/api/auth/csrf-token", { credentials: "include" });
  const data = await res.json().catch(() => ({}));
  if (data.csrf_token) {
    cachedCsrfToken = data.csrf_token;
  }
  return cachedCsrfToken;
}

export async function apiRequest(path, options = {}, _retriedCsrf = false) {
  const method = (options.method || "GET").toUpperCase();
  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  const isFormData = options.body instanceof FormData;

  const headers = isFormData
    ? { ...(options.headers || {}) }
    : { "Content-Type": "application/json", ...(options.headers || {}) };

  if (isMutating && !headers["X-CSRFToken"] && !headers["X-CSRF-Token"]) {
    const token = await ensureCsrfToken().catch(() => null);
    if (token) {
      headers["X-CSRFToken"] = token;
    }
  }

  const response = await fetch(path, {
    credentials: "include",
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (data.csrf_token) {
    cachedCsrfToken = data.csrf_token;
  }
  if (path === "/api/auth/logout" && response.ok) {
    cachedCsrfToken = null;
  }

  if (!response.ok) {
    if (
      response.status === 400 &&
      !_retriedCsrf &&
      String(data.error || "").toLowerCase().includes("csrf")
    ) {
      cachedCsrfToken = null;
      return apiRequest(path, options, true);
    }

    if (response.status === 401 && data.session_expired && typeof window !== "undefined") {
      cachedCsrfToken = null;
      window.dispatchEvent(new CustomEvent("apm:session-expired"));
    }

    const err = new Error(data.error || data.message || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}
