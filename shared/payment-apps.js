/**
 * The payment apps a host or group member can be paid through: Venmo, Cash App,
 * Zelle and PayPal.
 *
 * Shared by the Worker, which checks the handle a host saves, and the claim
 * screen, which turns that handle into the link a diner taps. One module
 * because the two used to disagree: the server accepted any URL-safe string for
 * any app, so a host could save a phone number as their Venmo or `@name` as
 * their Cash App, and every diner at the table was then handed a link that
 * opened the app on nobody.
 *
 * ── What each app can be handed ─────────────────────────────────────────────
 *
 * Venmo    a username. The app link and venmo.com both take amount and note.
 * Cash App a $cashtag. cash.app/$tag/amount opens the app with the amount
 *          filled in, on a phone that has it, and the web page otherwise.
 *          There is no way to fill in the "For" line, so the diner is shown
 *          the memo to paste, as with Zelle.
 * Zelle    the email or US phone number the host enrolled. Zelle lives inside
 *          each bank's own app and has no public link at all, so the diner is
 *          shown the handle, the amount and the memo to copy.
 * PayPal   a PayPal.Me username. paypal.me/<name>/<amount><CUR> opens PayPal
 *          with the amount and currency filled in (PayPal's own help: "You can
 *          request a specific currency by adding its code to the amount ...
 *          PayPal.Me/DiaRusso/25AUD"). No note can be carried, so the memo is
 *          shown to paste, as with Cash App.
 *
 * Nothing here moves money or proves it moved. See confirmPayment.
 */
import { t } from './i18n.js';

export const PAYMENT_METHODS = /** @type {const} */ (['venmo', 'cashapp', 'zelle', 'paypal']);

/**
 * Currencies a PayPal.Me link is built for. Others still show the handle, and
 * the payer chooses the currency in PayPal.
 */
export const PAYPAL_CURRENCIES = /** @type {const} */ (['USD', 'EUR', 'GBP', 'CAD', 'AUD']);

/** "Venmo", "Cash App", "Zelle": the name a diner recognises. */
export function methodName(method) {
  if (method === 'venmo') return 'Venmo';
  if (method === 'cashapp') return 'Cash App';
  if (method === 'zelle') return 'Zelle';
  if (method === 'paypal') return 'PayPal';
  return 'the payment app';
}

/** What the host is asked for, per app: the label and an example. */
// Getters: read in the page's language when shown, not when this loads.
export const HANDLE_PROMPT = {
  venmo: { get label() { return t("Venmo username"); }, get placeholder() { return t("e.g. @yourname"); } },
  cashapp: { get label() { return t("Cash App $Cashtag"); }, get placeholder() { return t("e.g. $yourname"); } },
  zelle: { get label() { return t("Email or phone enrolled in Zelle"); }, placeholder: 'e.g. (555) 123-4567' },
  paypal: { get label() { return t("PayPal.Me username"); }, get placeholder() { return t("e.g. paypal.me/yourname"); } },
};

/**
 * Whether the diner can be sent straight into the app with everything filled
 * in. Zelle cannot, so it is shown instead; Cash App cannot carry the memo, so
 * it is shown first and then opened.
 */
export const OPENS_APP = { venmo: true, cashapp: true, zelle: false, paypal: true };
export const MEMO_TYPED_BY_HAND = { venmo: false, cashapp: true, zelle: true, paypal: true };

// Venmo usernames: letters, digits, hyphens and underscores, up to 30.
const VENMO_RE = /^[A-Za-z0-9_-]{1,30}$/;
// Cashtags: letters and digits, up to 20, with at least one letter.
const CASHTAG_RE = /^(?=.*[A-Za-z])[A-Za-z0-9]{1,20}$/;
// PayPal.Me usernames: letters, digits, hyphens and underscores, up to 20.
const PAYPAL_RE = /^[A-Za-z0-9_-]{1,20}$/;
const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// A US number as people type it: digits with optional spaces, dots, dashes,
// brackets and a leading +1.
const PHONE_RE = /^\+?[0-9 ().-]{10,20}$/;

function usPhoneDigits(value) {
  if (!PHONE_RE.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return null;
}

/**
 * The handle as it should be stored for this app, or the sentence to show the
 * host when it cannot be used.
 *
 * Normalised to the form the app itself prints — `@name` for Venmo, `$name`
 * for Cash App — so a host who types `kai` or `$kai` into Venmo gets the same
 * result, and diners are shown the handle the way they will see it in the app.
 *
 * @param {string} method
 * @param {string} raw trimmed already
 * @returns {{ handle: string } | { error: string }}
 */
export function normalizeHandle(method, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return { error: t("A payment handle is required") };

  if (method === 'venmo') {
    const name = value.replace(/^[@$]/, '');
    if (!VENMO_RE.test(name)) {
      return { error: t("Venmo needs your username, like @yourname — letters, numbers, - and _ only.") };
    }
    return { handle: `@${name}` };
  }

  if (method === 'cashapp') {
    const tag = value.replace(/^[$@]/, '');
    if (!CASHTAG_RE.test(tag)) {
      return { error: t("Cash App needs your $Cashtag, like $yourname — letters and numbers only.") };
    }
    return { handle: `$${tag}` };
  }

  if (method === 'zelle') {
    if (EMAIL_RE.test(value) && value.length <= 64) return { handle: value };
    if (usPhoneDigits(value)) return { handle: value };
    return { error: t("Zelle needs the email or US phone number you enrolled with.") };
  }

  if (method === 'paypal') {
    const name = value.replace(/^(https?:\/\/)?(www\.)?paypal\.me\//i, '').replace(/^[@$]/, '').replace(/\/+$/, '');
    if (!PAYPAL_RE.test(name)) return { error: t("PayPal needs your PayPal.Me username, like paypal.me/yourname: letters, numbers, - and _ only.") };
    return { handle: name };
  }

  return { error: t("Pick Venmo, Cash App, Zelle or PayPal") };
}

/**
 * Where tapping "Pay" sends the diner, for the apps that can be opened.
 *
 * `app` is tried first; `web` is the fallback when the app did not open (no app
 * installed, or a desktop). For Cash App they are the same https link, which
 * the phone hands to the app itself when it is installed.
 *
 * @param {{ method: string, handle: string }} info the host's saved details
 * @param {number} amount the diner's share, in dollars (or `currency`, for PayPal)
 * @param {string} note the memo, unencoded
 * @param {string} [currency] ISO code; PayPal links carry it, the others are USD only
 * @returns {{ app: string, web: string } | null} null for Zelle and anything unknown
 */
export function paymentLinks(info, amount, note, currency = 'USD') {
  const method = info?.method;
  const raw = String(info?.handle ?? '').trim();
  const amt = (Math.round((Number(amount) || 0) * 100) / 100).toFixed(2);
  const memo = encodeURIComponent(String(note ?? ''));

  if (method === 'venmo') {
    // Encoded: the handle is another person's input, and it lands inside a URL.
    const user = encodeURIComponent(raw.replace(/^[@$]/, ''));
    return {
      app: `venmo://paycharge?txn=pay&recipients=@${user}&amount=${amt}&note=${memo}`,
      web: `https://venmo.com/u/${user}?txn=pay&amount=${amt}&note=${memo}`,
    };
  }

  if (method === 'cashapp') {
    const tag = encodeURIComponent(raw.replace(/^[$@]/, ''));
    const link = `https://cash.app/$${tag}/${amt}`;
    return { app: link, web: link };
  }

  if (method === 'paypal') {
    if (!PAYPAL_CURRENCIES.includes(/** @type {any} */ (currency))) return null;
    const name = encodeURIComponent(raw.replace(/^[@$]/, ''));
    const link = `https://paypal.me/${name}/${amt}${currency}`;
    return { app: link, web: link };
  }

  return null;
}
