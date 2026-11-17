/**
 * "Do Not Sell or Share My Personal Information", for a visitor whose browser
 * does not send Global Privacy Control.
 *
 * public/analytics.js already loads neither ad-measurement tag when GPC is on.
 * The CCPA also expects a way to opt out that does not depend on the browser,
 * and our marketing pages send page views to Meta, which California can treat
 * as "sharing". So the same opt-out is offered as a choice on /privacy and
 * remembered under this key, which analytics.js reads before it loads anything.
 *
 * The key is spelled out in public/analytics.js too (it is a plain script, not
 * a module). src/privacyPolicy.test.mjs holds the two in agreement.
 */
export const OPT_OUT_KEY = "billtap_privacy_optout";

/** True when the browser itself is sending Global Privacy Control. */
export function gpcEnabled() {
  try {
    // Not yet in TypeScript's DOM types; Firefox, Brave and DuckDuckGo send it.
    return typeof navigator !== "undefined"
      && /** @type {Navigator & { globalPrivacyControl?: boolean }} */ (navigator).globalPrivacyControl === true;
  } catch {
    return false;
  }
}

/** True when this browser has chosen to opt out on /privacy. */
export function isOptedOut() {
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Records the choice. Returns false when the browser will not let us store it
 * (private mode, blocked site data), so the page can say so instead of
 * claiming a choice it cannot keep.
 *
 * Opting out also tells the tags already running on this page to stop, so the
 * choice applies now rather than from the next page load.
 */
export function setOptedOut(optOut) {
  try {
    if (optOut) window.localStorage.setItem(OPT_OUT_KEY, "1");
    else window.localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    return false;
  }
  if (optOut) {
    try {
      if (typeof window.fbq === "function") window.fbq("consent", "revoke");
      if (typeof window.gtag === "function") {
        window.gtag("consent", "update", {
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
          analytics_storage: "denied",
        });
      }
    } catch { /* a tag that will not listen is still not loaded on the next page */ }
  }
  return true;
}
