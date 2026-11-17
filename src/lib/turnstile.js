/**
 * Cloudflare Turnstile token for requests that spend money (receipt scan,
 * restaurant lead form). See worker/lib/turnstile.js for the server half.
 *
 * Off until VITE_TURNSTILE_SITE_KEY is set at build time: turnstileToken()
 * then resolves to null and callers send no header, which the Worker accepts
 * while TURNSTILE_SECRET_KEY is also unset.
 *
 * The widget renders with appearance "interaction-only": most diners never
 * see it. When Cloudflare does want a tap, it appears pinned to the bottom of
 * the screen and disappears once solved.
 */

export const TURNSTILE_HEADER = "X-Turnstile-Token";
/** See worker/lib/turnstile.js: lets the Worker alarm when this build has no site key. */
export const TURNSTILE_STATUS_HEADER = "X-Turnstile-Status";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TOKEN_TIMEOUT_MS = 30_000;

/** @returns {string} */
function siteKey() {
  try {
    return import.meta.env?.VITE_TURNSTILE_SITE_KEY || "";
  } catch {
    return "";
  }
}

/** @type {Promise<any> | null} */
let loading = null;

function loadScript() {
  const w = /** @type {any} */ (window);
  if (w.turnstile) return Promise.resolve(w.turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error("turnstile missing after load")));
    script.onerror = () => reject(new Error("turnstile script failed to load"));
    document.head.appendChild(script);
  }).catch((error) => {
    loading = null; // allow a later retry
    throw error;
  });
  return loading;
}

/**
 * A fresh, single-use token, or null when Turnstile is not configured or could
 * not produce one. Never throws: a null token is sent as no header, and the
 * Worker decides.
 * @returns {Promise<string | null>}
 */
export async function turnstileToken() {
  const key = siteKey();
  if (!key || typeof window === "undefined") return null;

  let turnstile;
  try {
    turnstile = await loadScript();
  } catch {
    return null;
  }

  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.setAttribute("data-turnstile-host", "");
    host.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000";
    document.body.appendChild(host);

    /** @type {string | undefined} */
    let widgetId;
    let settled = false;
    const finish = (/** @type {string | null} */ token) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (widgetId !== undefined) turnstile.remove(widgetId); } catch { /* already gone */ }
      host.remove();
      resolve(token);
    };
    const timer = setTimeout(() => finish(null), TOKEN_TIMEOUT_MS);

    try {
      widgetId = turnstile.render(host, {
        sitekey: key,
        appearance: "interaction-only",
        callback: (/** @type {string} */ token) => finish(token),
        "error-callback": () => { finish(null); return true; },
        "expired-callback": () => finish(null),
        "timeout-callback": () => finish(null),
      });
    } catch {
      finish(null);
    }
  });
}

/**
 * Headers to merge into a guarded request.
 * @returns {Promise<Record<string, string>>}
 */
export async function turnstileHeaders() {
  if (!siteKey()) return { [TURNSTILE_STATUS_HEADER]: "no-site-key" };
  const token = await turnstileToken();
  return token ? { [TURNSTILE_HEADER]: token } : {};
}
