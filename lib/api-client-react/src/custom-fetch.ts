export type CustomFetchOptions = RequestInit & {
  /** "response" hands back the raw Response, for reading a stream */
  responseType?: "json" | "text" | "blob" | "auto" | "response";
};

export type ErrorType<T = unknown> = ApiError<T>;

export type BodyType<T> = T;

export type AuthTokenGetter = () => Promise<string | null> | string | null;

const NO_BODY_STATUS = new Set([204, 205, 304]);
const DEFAULT_JSON_ACCEPT = "application/json, application/problem+json";

// ---------------------------------------------------------------------------
// Module-level configuration
// ---------------------------------------------------------------------------

let _baseUrl: string | null = null;
let _authTokenGetter: AuthTokenGetter | null = null;

/**
 * Set a base URL that is prepended to every relative request URL
 * (i.e. paths that start with `/`).
 *
 * Useful for Expo bundles that need to call a remote API server.
 * Pass `null` to clear the base URL.
 */
export function setBaseUrl(url: string | null): void {
  _baseUrl = url ? url.replace(/\/+$/, "") : null;
}

/**
 * Register a getter that supplies a bearer auth token.  Before every fetch
 * the getter is invoked; when it returns a non-null string, an
 * `Authorization: Bearer <token>` header is attached to the request.
 *
 * Useful for Expo bundles making token-gated API calls.
 * Pass `null` to clear the getter.
 *
 * NOTE: This function should never be used in web applications where session
 * token cookies are automatically associated with API calls by the browser.
 */
export function setAuthTokenGetter(getter: AuthTokenGetter | null): void {
  _authTokenGetter = getter;
}

function isRequest(input: RequestInfo | URL): input is Request {
  return typeof Request !== "undefined" && input instanceof Request;
}

function resolveMethod(input: RequestInfo | URL, explicitMethod?: string): string {
  if (explicitMethod) return explicitMethod.toUpperCase();
  if (isRequest(input)) return input.method.toUpperCase();
  return "GET";
}

// Use loose check for URL — some runtimes (e.g. React Native) polyfill URL
// differently, so `instanceof URL` can fail.
function isUrl(input: RequestInfo | URL): input is URL {
  return typeof URL !== "undefined" && input instanceof URL;
}

function applyBaseUrl(input: RequestInfo | URL): RequestInfo | URL {
  if (!_baseUrl) return input;
  const url = resolveUrl(input);
  // Only prepend to relative paths (starting with /)
  if (!url.startsWith("/")) return input;

  const absolute = `${_baseUrl}${url}`;
  if (typeof input === "string") return absolute;
  if (isUrl(input)) return new URL(absolute);
  return new Request(absolute, input as Request);
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (isUrl(input)) return input.toString();
  return input.url;
}

function mergeHeaders(...sources: Array<HeadersInit | undefined>): Headers {
  const headers = new Headers();

  for (const source of sources) {
    if (!source) continue;
    new Headers(source).forEach((value, key) => {
      headers.set(key, value);
    });
  }

  return headers;
}

function getMediaType(headers: Headers): string | null {
  const value = headers.get("content-type");
  return value ? value.split(";", 1)[0].trim().toLowerCase() : null;
}

function isJsonMediaType(mediaType: string | null): boolean {
  return mediaType === "application/json" || Boolean(mediaType?.endsWith("+json"));
}

function isTextMediaType(mediaType: string | null): boolean {
  return Boolean(
    mediaType &&
      (mediaType.startsWith("text/") ||
        mediaType === "application/xml" ||
        mediaType === "text/xml" ||
        mediaType.endsWith("+xml") ||
        mediaType === "application/x-www-form-urlencoded"),
  );
}

// Use strict equality: in browsers, `response.body` is `null` when the
// response genuinely has no content.  In React Native, `response.body` is
// always `undefined` because the ReadableStream API is not implemented —
// even when the response carries a full payload readable via `.text()` or
// `.json()`.  Loose equality (`== null`) matches both `null` and `undefined`,
// which causes every React Native response to be treated as empty.
function hasNoBody(response: Response, method: string): boolean {
  if (method === "HEAD") return true;
  if (NO_BODY_STATUS.has(response.status)) return true;
  if (response.headers.get("content-length") === "0") return true;
  if (response.body === null) return true;
  return false;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function looksLikeJson(text: string): boolean {
  const trimmed = text.trimStart();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function getStringField(value: unknown, key: string): string | undefined {
  if (!value || typeof value !== "object") return undefined;

  const candidate = (value as Record<string, unknown>)[key];
  if (typeof candidate !== "string") return undefined;

  const trimmed = candidate.trim();
  return trimmed === "" ? undefined : trimmed;
}

function truncate(text: string, maxLength = 300): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function buildErrorMessage(response: Response, data: unknown): string {
  const prefix = `HTTP ${response.status} ${response.statusText}`.trim();

  if (typeof data === "string") {
    const text = data.trim();
    if (/^<!doctype\s+html|^<html/i.test(text)) {
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        return "The study server is waking up from sleep. Wait a few seconds and click Try again.";
      }
      return `${prefix}: The server returned an unexpected error page.`;
    }
    return text ? `${prefix}: ${truncate(text)}` : prefix;
  }

  const title = getStringField(data, "title");
  const detail = getStringField(data, "detail");
  const message =
    getStringField(data, "message") ??
    getStringField(data, "error_description") ??
    getStringField(data, "error");

  if (title && detail) return `${prefix}: ${title} — ${detail}`;
  if (detail) return `${prefix}: ${detail}`;
  if (message) return `${prefix}: ${message}`;
  if (title) return `${prefix}: ${title}`;

  return prefix;
}

export class ApiError<T = unknown> extends Error {
  readonly name = "ApiError";
  readonly status: number;
  readonly statusText: string;
  readonly data: T | null;
  readonly headers: Headers;
  readonly response: Response;
  readonly method: string;
  readonly url: string;

  constructor(
    response: Response,
    data: T | null,
    requestInfo: { method: string; url: string },
  ) {
    super(buildErrorMessage(response, data));
    Object.setPrototypeOf(this, new.target.prototype);

    this.status = response.status;
    this.statusText = response.statusText;
    this.data = data;
    this.headers = response.headers;
    this.response = response;
    this.method = requestInfo.method;
    this.url = response.url || requestInfo.url;
  }
}

export class ResponseParseError extends Error {
  readonly name = "ResponseParseError";
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
  readonly response: Response;
  readonly method: string;
  readonly url: string;
  readonly rawBody: string;
  readonly cause: unknown;

  constructor(
    response: Response,
    rawBody: string,
    cause: unknown,
    requestInfo: { method: string; url: string },
  ) {
    super(
      `Failed to parse response from ${requestInfo.method} ${response.url || requestInfo.url} ` +
        `(${response.status} ${response.statusText}) as JSON`,
    );
    Object.setPrototypeOf(this, new.target.prototype);

    this.status = response.status;
    this.statusText = response.statusText;
    this.headers = response.headers;
    this.response = response;
    this.method = requestInfo.method;
    this.url = response.url || requestInfo.url;
    this.rawBody = rawBody;
    this.cause = cause;
  }
}

async function parseJsonBody(
  response: Response,
  requestInfo: { method: string; url: string },
): Promise<unknown> {
  const raw = await response.text();
  const normalized = stripBom(raw);

  if (normalized.trim() === "") {
    return null;
  }

  try {
    return JSON.parse(normalized);
  } catch (cause) {
    throw new ResponseParseError(response, raw, cause, requestInfo);
  }
}

async function parseErrorBody(response: Response, method: string): Promise<unknown> {
  if (hasNoBody(response, method)) {
    return null;
  }

  const mediaType = getMediaType(response.headers);

  // Fall back to text when blob() is unavailable (e.g. some React Native builds).
  if (mediaType && !isJsonMediaType(mediaType) && !isTextMediaType(mediaType)) {
    return typeof response.blob === "function" ? response.blob() : response.text();
  }

  const raw = await response.text();
  const normalized = stripBom(raw);
  const trimmed = normalized.trim();

  if (trimmed === "") {
    return null;
  }

  if (isJsonMediaType(mediaType) || looksLikeJson(normalized)) {
    try {
      return JSON.parse(normalized);
    } catch {
      return raw;
    }
  }

  return raw;
}

function inferResponseType(response: Response): "json" | "text" | "blob" {
  const mediaType = getMediaType(response.headers);

  if (isJsonMediaType(mediaType)) return "json";
  if (isTextMediaType(mediaType) || mediaType == null) return "text";
  return "blob";
}

async function parseSuccessBody(
  response: Response,
  responseType: "json" | "text" | "blob" | "auto",
  requestInfo: { method: string; url: string },
): Promise<unknown> {
  if (hasNoBody(response, requestInfo.method)) {
    return null;
  }

  const effectiveType =
    responseType === "auto" ? inferResponseType(response) : responseType;

  switch (effectiveType) {
    case "json":
      return parseJsonBody(response, requestInfo);

    case "text": {
      const text = await response.text();
      return text === "" ? null : text;
    }

    case "blob":
      if (typeof response.blob !== "function") {
        throw new TypeError(
          "Blob responses are not supported in this runtime. " +
            "Use responseType \"json\" or \"text\" instead.",
        );
      }
      return response.blob();
  }
}

const GATEWAY_WAKEUP_STATUSES = new Set([502, 503, 504]);
const WAKEUP_TIMEOUT_MS = 95_000;
const WAKEUP_POLL_MS = 2_500;

let sharedWakeupPromise: Promise<boolean> | null = null;

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isColdStartGatewayError(response: Response, errorData: unknown): boolean {
  if (!GATEWAY_WAKEUP_STATUSES.has(response.status)) return false;
  if (typeof errorData === "string") {
    const trimmed = errorData.trim();
    return trimmed === "" || /^<!doctype\s+html|^<html/i.test(trimmed);
  }
  const msg = getStringField(errorData, "message") ?? getStringField(errorData, "error") ?? "";
  if (response.status === 502 || response.status === 504) {
    return !msg.startsWith("Stripe checkout session failed");
  }
  return /waking up|gateway/i.test(msg);
}

function notifyServerAwake(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("server-awake"));
  window.dispatchEvent(new CustomEvent("billing-updated"));
}

function runSharedWakeupPoll(): Promise<boolean> {
  if (sharedWakeupPromise) return sharedWakeupPromise;

  sharedWakeupPromise = (async () => {
    const healthUrl = resolveUrl(applyBaseUrl("/api/healthz"));
    const deadline = Date.now() + WAKEUP_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await sleepWithAbort(WAKEUP_POLL_MS);
      try {
        const res = await fetch(healthUrl, { method: "GET" });
        if (res.ok) {
          notifyServerAwake();
          return true;
        }
      } catch {
        // Keep polling until the backend finishes booting or the deadline expires
      }
    }
    return false;
  })().finally(() => {
    sharedWakeupPromise = null;
  });

  return sharedWakeupPromise;
}

async function waitForServerWakeup(signal?: AbortSignal | null): Promise<boolean> {
  if (!signal) {
    return runSharedWakeupPoll();
  }
  if (signal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  return new Promise<boolean>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    runSharedWakeupPoll().then(
      (awake) => {
        signal.removeEventListener("abort", onAbort);
        resolve(awake);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Probes `/api/healthz` on app startup and polls cleanly if the backend is waking from sleep,
 * notifying billing/account listeners as soon as the server comes online.
 */
export async function warmServer(): Promise<boolean> {
  const healthUrl = resolveUrl(applyBaseUrl("/api/healthz"));
  try {
    const res = await fetch(healthUrl, { method: "GET" });
    if (res.ok) return true;
    if (!GATEWAY_WAKEUP_STATUSES.has(res.status)) return false;
  } catch {
    // Transient network error while cold-starting; fall through to wakeup poller
  }
  return waitForServerWakeup();
}

export async function customFetch<T = unknown>(
  input: RequestInfo | URL,
  options: CustomFetchOptions = {},
): Promise<T> {
  input = applyBaseUrl(input);
  const { responseType = "auto", headers: headersInit, ...init } = options;

  const method = resolveMethod(input, init.method);

  if (init.body != null && (method === "GET" || method === "HEAD")) {
    throw new TypeError(`customFetch: ${method} requests cannot have a body.`);
  }

  const headers = mergeHeaders(isRequest(input) ? input.headers : undefined, headersInit);

  if (
    typeof init.body === "string" &&
    !headers.has("content-type") &&
    looksLikeJson(init.body)
  ) {
    headers.set("content-type", "application/json");
  }

  if (responseType === "json" && !headers.has("accept")) {
    headers.set("accept", DEFAULT_JSON_ACCEPT);
  }

  if (_authTokenGetter && !headers.has("authorization")) {
    const token = await _authTokenGetter();
    if (token) {
      headers.set("authorization", `Bearer ${token}`);
    }
  }

  // Inject user-provided API keys if present
  if (typeof window !== "undefined") {
    const geminiKey = window.localStorage.getItem("study-notebook-gemini-key") || window.localStorage.getItem("study-notebook-api-key");
    if (geminiKey) headers.set("x-gemini-api-key", geminiKey);
    
    const openaiKey = window.localStorage.getItem("study-notebook-openai-key");
    if (openaiKey) headers.set("x-openai-api-key", openaiKey);
    
    const anthropicKey = window.localStorage.getItem("study-notebook-anthropic-key");
    if (anthropicKey) headers.set("x-anthropic-api-key", anthropicKey);
  }

  const requestInfo = { method, url: resolveUrl(input) };

  /** A question refused for its plan opens Plan & Usage, where it can be sorted out */
  const fail = (errorData: unknown): never => {
    const code = getStringField(errorData, "code");
    if (typeof window !== "undefined" && (code === "quota_exceeded" || code === "pro_model_required")) {
      const notice = getStringField(errorData, "title");
      window.dispatchEvent(new CustomEvent("open-settings", { detail: { tab: "plan", notice } }));
    }
    throw new ApiError(response, errorData, requestInfo);
  };

  let response = await fetch(input, { ...init, method, headers });

  if (!response.ok) {
    let errorData = await parseErrorBody(response, method);
    if (
      !requestInfo.url.includes("/healthz") &&
      isColdStartGatewayError(response, errorData) &&
      (await waitForServerWakeup(init.signal))
    ) {
      response = await fetch(input, { ...init, method, headers });
      if (!response.ok) {
        errorData = await parseErrorBody(response, method);
        fail(errorData);
      }
    } else {
      fail(errorData);
    }
  }

  if (responseType === "response") return response as T;

  const parsed = (await parseSuccessBody(response, responseType, requestInfo)) as T;
  if (typeof window !== "undefined" && method === "POST" && requestInfo.url.includes("/study/")) {
    window.dispatchEvent(new CustomEvent("billing-updated"));
  }
  return parsed;
}
