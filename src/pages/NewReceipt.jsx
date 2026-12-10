import { useState, useRef, useEffect } from "react";
import * as Sentry from "@sentry/react";
import { invoke } from "@/api/functions";
import { useNavigate } from "react-router";
import { createPortal } from "react-dom";
import { Upload, Camera, Loader2, Wand2, X, Plus, AlertCircle, Zap, Pencil, Check, QrCode, ChevronDown, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import TipSelector from "@/components/TipSelector";
import SplitModeSelector from "@/components/SplitModeSelector";
import DesktopWarningModal from "@/components/DesktopWarningModal";
import { trackDeviceAction } from "@/lib/deviceAnalytics";
import { compressImage } from "@/lib/compressImage";
import { uploadReceipt } from "@/lib/uploadReceipt";
import { rememberHostKey } from "@/lib/hostKey";
import { rememberSplit } from "@/lib/splitHistory";
import { startScanTimer } from "@/lib/scanTiming";
import ErrorNotice from "@/components/ErrorNotice";
import { logClientError } from "@/lib/clientLog";
import { validateReceiptParse, parseConfidence, reconcileReceipt, suspectLine } from "../../shared/receipt-math";
import { sessionPath } from '@/lib/sessionLinks';
import { turnstileHeaders } from "@/lib/turnstile";
import { t } from "../../shared/i18n.js";
import { tx } from "@/lib/tx";

const RESTAURANT_SUGGESTIONS = [
  "McDonald's", "Chipotle", "Chick-fil-A", "Cheesecake Factory",
  "Olive Garden", "Applebee's", "Domino's", "Subway", "Panera Bread",
  "Buffalo Wild Wings", "IHOP", "Denny's", "Outback Steakhouse",
  "Red Lobster", "Texas Roadhouse", "P.F. Chang's", "Five Guys",
  "Shake Shack", "In-N-Out", "Raising Cane's"
];

const isDesktop = !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

/** One line of the receipt: what it was on the left, what it cost on the right. */
/** @param {{ label?: any, amount?: any, muted?: any, [key: string]: any }} props */
function MoneyRow({ label, amount, muted, flag = null }) {
  return (
    <div className={flag ? "-mx-2 px-2 py-1 my-0.5 rounded-xl bg-warning-muted" : ""} data-suspect={flag ? "" : undefined}>
      <div className="flex items-baseline justify-between gap-4 py-1.5">
        <span className={`text-base leading-snug ${muted ? "text-ink-2" : "text-ink"}`}>
          {label}
        </span>
        <span className="mono font-semibold text-base text-ink tabular-nums shrink-0">
          ${amount.toFixed(2)}
        </span>
      </div>
      {flag && <p className="pb-1 text-xs font-semibold text-warning-muted-foreground">{flag}</p>}
    </div>
  );
}

/**
 * The photo the host just took, next to the lines read from it, so checking
 * the bill is looking from one to the other instead of from memory. Beside
 * the receipt card on a wide screen; above it, as a strip, on a phone. Either
 * way a tap opens the whole photo.
 */
function ReceiptPhoto({ url }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button
        type="button"
        data-no-constraint
        onClick={() => setOpen(true)}
        aria-label={t("See the whole receipt photo")}
        className="block w-full rounded-2xl overflow-hidden text-left sm:sticky sm:top-4"
        style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}
      >
        <img src={url} alt="" className="w-full h-36 sm:h-auto sm:max-h-[60vh] object-cover object-top sm:object-contain" />
        <span className="block px-3 py-2 text-xs font-semibold text-muted-foreground">{t("Your photo · tap to see it all")}</span>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={t("Receipt photo")} className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4"
          onClick={() => setOpen(false)}>
          <button type="button" onClick={() => setOpen(false)} aria-label={t("Close")} className="self-end w-12 h-12 flex items-center justify-center rounded-full text-white">
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
          <img src={url} alt={t("Receipt")} className="flex-1 min-h-0 w-full object-contain" />
        </div>
      )}
    </>
  );
}

export default function NewReceipt() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [title, setTitle] = useState("");
  const [items, setItems] = useState([]);
  const [tax, setTax] = useState(0);
  const [tip, setTip] = useState(0);
  /**
   * Table, server and check number, when the receipt printed them.
   *
   * Carried through untouched and never shown to the diner. It is not their
   * information and there is nothing for them to correct — it exists so that
   * when this table leaves a low rating, the alert can say "Table 14" instead
   * of asking a manager to walk the room. See supabase/migrations/0015.
   */
  const [ticket, setTicket] = useState(null);
  const [splitMode, setSplitMode] = useState("itemized");
  const [saving, setSaving] = useState(false);
  const [restaurantSlug, setRestaurantSlug] = useState(null);
  const [restaurants, setRestaurants] = useState([]);
  // Drives the inline picker that replaced a blocking prompt() dialog.
  const [picking, setPicking] = useState(false);
  /**
   * Whether the "is this <restaurant>?" question has been dealt with.
   *
   * Its own flag rather than a signal borrowed from `title`, because the title
   * is the name of the bill and clearing it to hide a prompt left the split
   * uncreatable. Reset with the receipt below, so a second photograph asks
   * again rather than inheriting the last one's answer.
   */
  const [restaurantAsked, setRestaurantAsked] = useState(false);
  const [restaurantQuery, setRestaurantQuery] = useState("");
  /**
   * The last failure, shown in the page rather than in a modal.
   *
   * alert() froze the page on a phone at a table, said "please try again" for
   * failures where trying again could not help, and left nothing to report. See
   * src/components/ErrorNotice.jsx.
   */
  const [failure, setFailure] = useState(null);
  const [dismissedDesktopWarning, setDismissedDesktopWarning] = useState(false);
  const [parseValidation, setParseValidation] = useState(null);
  // What the receipt itself printed, kept from the scan so the bill can be
  // checked against it live as the host edits (see reconcileReceipt).
  const [printed, setPrinted] = useState({ total: 0, tip: 0 });
  // The calculated total the host agreed to use despite a mismatch. Keyed by
  // the amount, so changing a price after agreeing asks again.
  const [acceptedTotal, setAcceptedTotal] = useState(null);
  const [titleSuggestions, setTitleSuggestions] = useState([]);
  const [showQuickEven, setShowQuickEven] = useState(false);
  const [quickTotal, setQuickTotal] = useState("");
  /**
   * The review screen opens read-only.
   *
   * It used to open with every item as two text inputs — an eight-item receipt
   * meant nineteen editable fields, which reads as an instruction to check all
   * nineteen. Almost nobody needs to: the scan is usually right. Showing the
   * receipt as a receipt makes the default action "does this look like what I
   * ate? yes" instead of "audit this form". Editing is one tap away, and opens
   * by itself below when the parse is known to be shaky.
   */
  const [editing, setEditing] = useState(false);

  /**
   * The even-split panel, so a failed scan can put it in front of somebody.
   *
   * Opening it without scrolling to it changes something below the fold, which
   * on a phone is indistinguishable from nothing happening.
   *
   * Scrolled from an effect and not from the click handler, because the panel
   * is conditionally rendered: at the moment setShowQuickEven(true) runs, the
   * element this ref points at does not exist yet and scrollIntoView is called
   * on null — a fallback that quietly does nothing, which is worse than not
   * offering one.
   */
  const quickEvenRef = useRef(null);
  const scrollToQuickEven = useRef(false);

  /**
   * The restaurant the table tent already told us about.
   *
   * TableEntry writes the slug into sessionStorage when a guest scans
   * `/r/<slug>`, and both create paths read it back at the moment they submit —
   * so attribution has always been correct. What was not correct was the
   * question: this state stayed null on the tent path, and the confirmation
   * below is gated on it being null, so a guest who had just scanned Herb &
   * Rye's own table tent was asked "Is this HERB & RYE?".
   *
   * One wasted tap, and an odd one — it invites somebody to correct a fact the
   * tent is more certain about than the scan is. Seeding it here answers the
   * question before it is asked.
   */
  useEffect(() => {
    try {
      const fromTent = sessionStorage.getItem("billtap_restaurant_slug");
      if (fromTent) setRestaurantSlug(fromTent);
    } catch {
      // Private mode. The create paths read sessionStorage directly, so the
      // split is still attributed; the guest just gets asked to confirm.
    }
  }, []);

  useEffect(() => {
    if (!showQuickEven || !scrollToQuickEven.current) return;
    scrollToQuickEven.current = false;
    quickEvenRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [showQuickEven]);

  useEffect(() => {
    const fetchRestaurants = async () => {
      try {
        /**
         * listRestaurants, not list-restaurants.
         *
         * The fn map is dispatched by exact key — `HANDLERS[name]` — and the
         * handler has always been camelCase, so this 404'd every single time.
         * The catch below called it an optional feature and swallowed it, which
         * is why nobody noticed: the restaurant list simply stayed empty, and an
         * empty list renders as no picker at all rather than as an error.
         *
         * So the "which restaurant are you at?" picker has never worked for
         * anyone who opened the app without scanning a table tent. Found in
         * production traffic, not in a test — every test that touches this
         * screen stubs the fetch.
         */
        const response = await fetch("/api/fn/listRestaurants", { method: "POST", body: JSON.stringify({}) });
        if (response.ok) {
          const data = await response.json();
          setRestaurants(data.restaurants || []);
        } else {
          logClientError("load the restaurant list", new Error(`HTTP ${response.status}`), { feature: "restaurant_picker" });
        }
      } catch (err) {
        // Still not fatal — the guest can carry on without naming a restaurant,
        // and the question is only ever an extra offer. But it is reported now
        // rather than vanishing, which is the whole reason the bug above lived
        // this long.
        logClientError("load the restaurant list", err, { feature: "restaurant_picker" });
      }
    };
    fetchRestaurants();
  }, []);

  /**
   * The upload, started the moment a photo is chosen.
   *
   * It used to begin when "Parse Receipt with AI" was tapped, which meant the
   * network sat idle through the seconds between picking a photo, looking at
   * the preview and finding the button — reliably two to four of them, and on a
   * restaurant's wifi the upload is the longest phase of the whole scan. Now it
   * runs underneath that, so by the time the button is pressed the file is
   * usually already there and the tap goes straight to the model.
   *
   * A ref rather than state: nothing renders from it, and re-rendering on every
   * transition of an upload would be noise.
   */
  const uploadRef = useRef(null);

  /**
   * A finger rather than a mouse. Decides only the words on the photo box:
   * "drop here or click" means nothing on a phone. Read once — nobody swaps
   * input devices halfway through photographing a bill.
   */
  const [touch] = useState(() => {
    try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
  });

  const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
  const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

  const validateAndSetFile = (file) => {
    if (!file) return;
    setFailure(null);
    if (!ALLOWED_IMAGE_TYPES.includes(file.type) && !file.name.match(/\.(jpe?g|png|webp|heic|heif)$/i)) {
      setFailure({ status: 400, data: { error: t("That file is not an image we can read."), code: "bad_file_type" } });
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFailure({ status: 400, data: { error: t("That image is over 10MB. Try taking the photo again."), code: "file_too_large" } });
      return;
    }
    setImageFile(file);
    setImageUrl(URL.createObjectURL(file));
    beginUpload(file);
    // Read it straight away. Picking the photo is the decision; making the
    // guest find and tap "Parse Receipt with AI" afterwards was a second tap
    // standing between them and the bill, and it was the only thing on the
    // screen they had to work out. The button stays, as the retry.
    void handleParseReceipt(file);
  };

  /**
   * Compress and upload in the background, keyed to the file it belongs to.
   *
   * Keyed, because someone retakes a photo: the second pick must not be matched
   * with the first upload, which is a receipt for the wrong table. Failures are
   * swallowed here and retried on tap — telling somebody their upload failed
   * before they have asked for anything is noise, and the retry usually works.
   */
  const beginUpload = (file) => {
    const attempt = { file, compression: null };

    // Compression is the only thing the scan waits on. Everything downstream
    // of it forks.
    attempt.compressed = (async () => {
      const upload = await compressImage(file);
      attempt.compression = upload.__compression || null;
      return upload;
    })();

    // Storing the image runs alongside and nothing blocks on it until a split
    // is actually created — by which point it finished minutes ago. It used to
    // be the first half of the critical path, and the model call could not
    // start until it returned a URL.
    attempt.stored = attempt.compressed.then((upload) => uploadReceipt(upload));

    // Nothing awaits these yet, and an unhandled rejection would surface as a
    // console error on a screen where nothing has gone wrong.
    attempt.compressed.catch(() => {});
    attempt.stored.catch(() => {});
    uploadRef.current = attempt;
  };

  /**
   * Read the receipt.
   *
   * Straight to /api/scan-receipt, which sends the image inline to the model
   * from the Worker — one hop, and nothing in between.
   *
   * There was a fallback here that re-ran the parse through Base44's InvokeLLM
   * against the stored URL. It has been dead since operators moved to Supabase:
   * reaching Base44 needs a Base44 session and there is no longer one to have,
   * so the "degraded" path could only fail a second time — more slowly, after
   * waiting on an upload the fast path does not wait for. Failing here instead
   * puts the error in ErrorNotice, whose retry can genuinely work.
   */
  const readReceipt = async (upload) => {
    const res = await fetch("/api/scan-receipt", {
      method: "POST",
      headers: { "Content-Type": upload.type || "image/jpeg", ...(await turnstileHeaders()) },
      body: upload,
    });
    if (res.ok) return { result: await res.json(), via: "direct" };

    // The server's own sentence and code, so the notice can say what went wrong
    // rather than "something went wrong".
    const detail = await res.json().catch(() => ({}));
    const error = new Error(detail.error || t("Couldn't read that receipt ({status})", { status: res.status }));
    /** @type {any} */ (error).status = res.status;
    /** @type {any} */ (error).data = detail;
    throw error;
  };

  const handleFileChange = (e) => {
    validateAndSetFile(e.target.files[0]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    validateAndSetFile(e.dataTransfer.files[0]);
  };

  /**
   * Guards a second read starting while one is running. A ref, not the
   * uploading/parsing state, because the read is kicked off in the same tick
   * the file is set and state has not caught up yet.
   */
  const readingRef = useRef(false);

  /** @param {File} [file] the photo just picked; defaults to the one on screen (retry). */
  const handleParseReceipt = async (file = imageFile) => {
    if (!file || readingRef.current) return;
    readingRef.current = true;
    setFailure(null);
    const timer = startScanTimer();
    try {
      setUploading(true);

      // Started when the photo was picked, so this has usually finished. If the
      // background attempt belongs to a different file, redo it.
      let attempt = uploadRef.current;
      if (!attempt || attempt.file !== file) {
        beginUpload(file);
        attempt = uploadRef.current;
      }

      let upload;
      try {
        upload = await attempt.compressed;
      } catch {
        // Compression failing is not fatal — it falls back to the original file
        // — so reaching here means something stranger. Try once more.
        beginUpload(file);
        attempt = uploadRef.current;
        upload = await attempt.compressed;
      }

      timer.mark('compress');
      setUploading(false);
      setParsing(true);

      // Nothing waits for storage any more. The old path could not start the
      // model until the image had been uploaded and a URL came back; the image
      // now goes to the model inline, and storing it runs alongside.
      const { result, via } = await readReceipt(upload);

      timer.mark('model');

      // Computed here rather than asked of a server.
      //
      // This was a third round trip, awaited before the diner saw anything, to
      // add up a column of numbers the phone was already holding — the function
      // touches no database and needs no credentials. On a restaurant's wifi
      // that was several hundred milliseconds of somebody watching a spinner.
      // shared/receipt-math.js is the same code /api/fn/validateReceiptParse
      // runs, so the two answers cannot drift.
      const check = validateReceiptParse({
        items: result.items || [],
        tax: result.tax || 0,
        tip: result.tip || 0,
        total: result.total || 0,
      });
      const validation = parseConfidence(check);
      if (validation?.issues) {
        validation.issues.expectedTotal = Number(result.total || 0).toFixed(2);
      }

      setTitle(result.title || "Receipt");
      // A new receipt is a new question. Without this, waving the prompt away
      // once would silently suppress it for every later photograph in the
      // same visit, including one taken at a different restaurant.
      setRestaurantAsked(false);
      setItems((result.items || []).map((item, i) => ({ ...item, id: `item-${i}`, claimed_by: [] })));
      setTax(result.tax || 0);
      setTip(result.tip || 0);
      // Absent on most receipts and on the Base44 fallback path, which is why
      // this is `|| null` rather than a shape the rest of the screen relies on.
      setTicket(result.ticket || null);
      setPrinted({ total: Number(result.total) || 0, tip: Number(result.tip) || 0 });
      setAcceptedTotal(null);
      if (validation) setParseValidation(validation);
      // Only pre-open the editor when we already know the numbers are suspect.
      // Anything else and the diner is being asked to fix what is not broken.
      setEditing(validation?.confidence === 'low' || (result.items || []).length === 0);
      setStep(2);
      timer.finish({
        items: (result.items || []).length,
        confidence: validation?.confidence || 'unknown',
        via,
        compression: attempt.compression,
      });
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'receipt_scanned', { items_count: (result.items || []).length });
      }
    } catch (err) {
      // Not console.error(err) — that printed the message and the stack into
      // the devtools console of every phone at the table. See lib/clientLog.js.
      logClientError('parse receipt', err, { feature: 'receipt_scan' });
      setFailure(err);
    } finally {
      readingRef.current = false;
      setUploading(false);
      setParsing(false);
    }
  };

  const updateItem = (i, field, value) => setItems(prev => prev.map((item, idx) => idx === i ? { ...item, [field]: value } : item));
  const removeItem = (i) => setItems(prev => prev.filter((_, idx) => idx !== i));
  const addItem = () => setItems(prev => [...prev, { id: `item-${Date.now()}`, name: "", price: 0, quantity: 1, claimed_by: [] }]);

  /**
   * Straight to the host screen. Whoever just made the split is the host, and
   * the button they pressed said "Show the QR code".
   *
   * This used to ask Base44 whether the caller was signed in and send a guest
   * to /claim instead, because /session-host would have bounced them to /login.
   * That was a workaround for the auth gate rather than a decision: it dropped
   * the guest on the diner's screen, which has no QR, so the button promised a
   * code and delivered a page without one. The people they needed to invite had
   * no way in. Now the host key proves who they are, the gate is gone, and both
   * kinds of host go to the same place.
   *
   * It also removes a round-trip from the moment they are least patient — the
   * auth check sat between the tap and the QR appearing, and for a guest its
   * only possible answer was no.
   */
  const afterCreate = (sessionId) => {
    navigate(sessionPath('/session-host', sessionId));
  };

  const handleCreateSession = async () => {
    setFailure(null);
    setSaving(true);
    try {
      /**
       * Named apart from the state, because it used to shadow it.
       *
       * `const restaurantSlug = ...` declared inside this function hid the
       * state variable of the same name for the whole body, so the spread below
       * read sessionStorage rather than the guest's answer. A diner who opened
       * the app instead of scanning the tent, was asked "Is this Herb & Rye?"
       * and tapped Yes, watched the question disappear as though it had been
       * recorded — and the split was created with no restaurant at all. No star
       * rating, no Google review ask, and no low-rating alert for that table,
       * at a restaurant paying $149 a month for exactly those three things.
       *
       * The scanned tent still wins where both exist: it is the table the guest
       * is physically sitting at, and the question is only ever asked when
       * there is no tent to have scanned.
       */
      const sessionStorageSlug = sessionStorage.getItem("billtap_restaurant_slug");
      // Resolved here rather than during the scan. The upload started when the
      // photo was picked and has had the whole review screen to finish; if it
      // failed, the split is created without an image, which is a missing
      // thumbnail rather than a lost bill.
      const storedImage = await (uploadRef.current?.stored ?? Promise.resolve(null))
        .catch(() => null);

      const res = await invoke("createSession", {
        title,
        image_url: storedImage,
        items,
        tax,
        tip,
        split_mode: splitMode,
        total_amount: total,
        ...(restaurantSlug ? { restaurant_slug: restaurantSlug } : {}),
        ...(sessionStorageSlug ? { restaurant_slug: sessionStorageSlug } : {}),
        // Only on this path. The quick even split below is created from a typed
        // total with no photograph, so there is no receipt to have read a table
        // off — sending an empty ticket there would be inventing one.
        ...(ticket ? { ticket } : {}),
      });
      if (res.data?.error) {
        // The server's own sentence — it has the amounts and the names, and a
        // generic message here would throw that away.
        setFailure({ data: res.data, status: 400 });
        setSaving(false);
        return;
      }
      const session = res.data.session;
      // Returned once and never again. This is what lets whoever created the
      // split confirm payments later — including a guest from a table tent, who
      // has no account for Base44's ownership rules to key off.
      rememberHostKey(session.id, res.data.host_key);
      // Their own record of the bill. Without it a guest host closes the tab
      // and the split is gone from their phone, whatever the server still holds.
      rememberSplit({
        id: session.id, title: session.title, total: session.total_amount,
        status: session.status, role: 'host',
      });
      Sentry.addBreadcrumb({ category: 'session', message: 'Bill split session created', level: 'info' });
      Sentry.setTag('split_mode', splitMode);
      trackDeviceAction('split_created');
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'session_created', { session_id: session.id, split_mode: splitMode });
      }
      await afterCreate(session.id);
    } catch (err) {
      logClientError('create session', err, { feature: 'join_session' });
      setFailure(err);
      setSaving(false);
    }
  };

  const handleTitleChange = (val) => {
    setTitle(val);
    if (val.length >= 2) {
      const q = val.toLowerCase();
      setTitleSuggestions(RESTAURANT_SUGGESTIONS.filter(r => r.toLowerCase().includes(q)).slice(0, 4));
    } else {
      setTitleSuggestions([]);
    }
  };

  const handleQuickEvenCreate = async () => {
    setFailure(null);
    const amt = parseFloat(quickTotal);
    if (!amt || amt <= 0) return;
    setSaving(true);
    try {
      const sessionStorageSlug = sessionStorage.getItem("billtap_restaurant_slug");
      const res = await invoke("createSession", {
        title: title || "Quick Split",
        items: [],
        tax: 0,
        tip: 0,
        split_mode: "even",
        total_amount: amt,
        ...(restaurantSlug ? { restaurant_slug: restaurantSlug } : {}),
        ...(sessionStorageSlug ? { restaurant_slug: sessionStorageSlug } : {}),
      });
      if (res.data?.error) { setFailure({ data: res.data, status: 400 }); setSaving(false); return; }
      rememberHostKey(res.data.session.id, res.data.host_key);
      rememberSplit({
        id: res.data.session.id, title: res.data.session.title,
        total: res.data.session.total_amount, status: res.data.session.status, role: 'host',
      });
      trackDeviceAction('split_created');
      await afterCreate(res.data.session.id);
    } catch (err) {
      logClientError('create an even split', err, { feature: 'quick_even' });
      setFailure(err);
      setSaving(false);
    }
  };

  const subtotal = items.reduce((s, item) => s + (item.price * (item.quantity || 1)), 0);
  const total = subtotal + (tax || 0) + (tip || 0);
  // Live, not the scan-time verdict: recomputed on every edit, so the warning
  // clears when the misread line is fixed and returns if a good one is broken.
  const check = reconcileReceipt({ items, tax, scannedTip: printed.tip, printedTotal: printed.total });
  const mismatch = check.status === 'mismatch';
  const gapAccepted = mismatch && acceptedTotal === check.calculated;
  // An itemized bill that does not add up to the receipt would leave someone
  // short or overcharged, so the host must look before the table is invited.
  const needsAcceptance = mismatch && !gapAccepted && splitMode === "itemized";
  // The one line that explains the gap exactly, if there is one.
  const suspect = mismatch ? suspectLine(items, check.difference) : null;
  const suspectNote = suspect && (suspect.reason === "quantity"
    ? t("Check the quantity: the bill is over by exactly one of these.")
    : t("Check this line: the bill is over by exactly this amount."));
  const pageUrl = `${window.location.origin}/new-receipt`;

  return (
    <div className="min-h-screen bg-background pb-28">
      {isDesktop && !dismissedDesktopWarning && (
        <DesktopWarningModal url={pageUrl} onDismiss={() => setDismissedDesktopWarning(true)} />
      )}

      {/*
        BillTap 2.0 header (Figma "02 · Scan the bill" / "03 · Review the bill"):
        a way back, what this step is, and where it sits in the two. The step
        title replaces "New Split" because a guest from a table tent did not
        start anything new — they were handed the check.

        The back button matters most for that guest: a table-tent visit hides
        the tab bar (BottomNav, ?from=table), so without it the only way back
        to the restaurant's page was the browser's own button.
      */}
      <header className="mx-auto w-full max-w-2xl px-4 pt-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))}
            aria-label={t("Back")}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-card-edge bg-card-fill text-ink shadow-surface"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold leading-tight text-ink">
              {step === 1 ? t("Scan the bill") : t("Review the bill")}
            </h1>
            <p className="text-sm text-ink-2">
              {step === 1 ? t("Take a photo of the receipt") : t("Check it looks right, then share the code")}
            </p>
          </div>
        </div>
        {/* Two steps, as a short progress bar with words under it. */}
        <ol className="mt-4 grid grid-cols-2 gap-2">
          {[t("Take a photo"), t("Check it")].map((s, i) => (
            <li key={s} aria-current={step === i + 1 ? "step" : undefined} className="flex flex-col gap-1.5">
              <span aria-hidden="true" className={`h-1.5 rounded-full ${step >= i + 1 ? "bg-primary" : "bg-secondary"}`} />
              <span className={`text-xs font-bold ${step === i + 1 ? "text-ink" : step > i + 1 ? "text-owed" : "text-ink-3"}`}>
                {i + 1}. {s}
              </span>
            </li>
          ))}
        </ol>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-5 space-y-4">

        {/*
          One place for failures, above both steps. Whichever action failed, the
          message appears where the person is already looking rather than in a
          dialog that stops the page.

          The retry is the scan and only the scan: it is the step that fails for
          reasons a second attempt genuinely fixes — a slow network, a busy
          model. Re-submitting a rejected form would produce the same rejection.
        */}
        {/*
          And the way round, when the scan is what failed.

          Reading the receipt is the one step in this product that depends on a
          third party — /api/scan-receipt calls a model, and a model that is
          down stays down for the length of the outage. The retry above is right
          for a slow network and useless against that: it fails again, more
          slowly, and the table gives up on the app.

          The even split needs no model. It is `handleQuickEvenCreate` — type a
          total, share a QR — and it was already on this screen, collapsed
          behind "Skip setup", never mentioned at the moment it became the only
          thing that worked. The incident runbook made the opposite mistake and
          pointed at a "manual mode" that has never existed, which is how an
          operator concludes the product is down when it is not.

          Offered only for a failed scan on step 1. A rejected file type or an
          oversized image is not an outage, and sending somebody to a different
          flow because they picked a PDF would be answering a question they did
          not ask.
        */}
        <ErrorNotice
          error={failure}
          onRetry={step === 1 && imageFile ? () => handleParseReceipt() : null}
          fallback={step === 1 && (failure?.status >= 500 || failure?.data?.code === "challenge_failed") ? {
            label: t("Split evenly instead"),
            onSelect: () => {
              setFailure(null);
              scrollToQuickEven.current = true;
              setShowQuickEven(true);
            },
          } : null}
          onDismiss={() => setFailure(null)}
        />

        {/* Scanning animation overlay */}
        {(uploading || parsing) && imageUrl && createPortal(
          <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-ink p-6">
            {/* The photo inside the same gold frame the pick screen showed,
                with a bar sweeping it and a light passing over it while it is
                read. CSS only (src/index.css, "Diner flow motion"); all of it
                holds still under reduced motion. */}
            <div className="viewfinder rounded-3xl p-3 w-full max-w-xs shadow-float">
              <div className="scan-beam relative rounded-xl overflow-hidden bg-white" style={{ maxHeight: 300 }}>
                <img src={imageUrl} alt={t("Receipt being scanned")} className="w-full object-cover opacity-80" style={{ maxHeight: 300 }} />
                <div
                  aria-hidden="true"
                  className="animate-scanline absolute left-0 right-0 h-0.5"
                  style={{ background: 'linear-gradient(90deg, transparent, hsl(var(--primary)), transparent)', boxShadow: '0 0 12px hsl(var(--primary) / 0.8)' }}
                />
              </div>
            </div>
            <div className="mt-5 w-full max-w-xs space-y-2" aria-hidden="true">
              {[0.92, 0.7, 0.82].map((w, i) => (
                <div key={i} className="animate-rise-sm flex items-center justify-between gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5" style={{ animationDelay: `${0.35 + i * 0.5}s` }}>
                  <span className="h-2 rounded-full bg-white/25" style={{ width: `${w * 60}%` }} />
                  <span className="h-2 w-10 rounded-full bg-primary/70" />
                </div>
              ))}
            </div>
            <div className="mt-6 text-center space-y-2">
              <p className="text-white font-bold text-lg">{uploading ? t("Uploading receipt…") : t("Reading your receipt…")}</p>
              <div className="flex items-center justify-center gap-1.5">
                {[0, 1, 2].map(i => (
                  <div
                    key={i}
                    aria-hidden="true"
                    className="animate-dotpulse w-1.5 h-1.5 rounded-full bg-primary"
                    style={{ animationDelay: `${i * 0.2}s` }}
                  />
                ))}
              </div>
              <p className="text-sm text-white/75">{t("Finding every dish, the tax and the tip")}</p>
            </div>
          </div>,
          // Out of the page's animated wrapper, whose transform would trap the
          // overlay below the bottom nav whatever its z-index.
          document.body,
        )}

        {step === 1 && (
          <>
          {/*
            The frame first, the way a camera app opens: a dark panel with the
            gold corner brackets, so the paper check is the brightest thing on
            the screen. It is still the one button and the one input it always
            was (#file-input, "Upload receipt photo"), so a desktop can drop a
            file on it and a phone can tap it.
          */}
          <div
            role="button"
            tabIndex={0}
            aria-label={t("Upload receipt photo")}
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && document.getElementById("file-input").click()}
            onClick={() => document.getElementById("file-input").click()}
            className="group cursor-pointer rounded-2xl bg-ink p-4 shadow-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="viewfinder rounded-xl p-3 text-center" style={{ backgroundColor: "transparent" }}>
              {imageUrl ? (
                <img src={imageUrl} alt={t("Receipt")} loading="lazy" decoding="async" className="mx-auto max-h-72 rounded-lg object-contain" />
              ) : (
                <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10">
                  <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5 transition-transform duration-200 ease-out-expo group-active:scale-95">
                    {touch
                      ? <Camera className="h-7 w-7 stroke-primary" aria-hidden="true" />
                      : <Upload className="h-7 w-7 stroke-primary" aria-hidden="true" />}
                  </span>
                  {/* A phone has no drag and drop and no click. Same input either
                      way; iOS and Android offer camera or library from it. */}
                  {touch ? (
                    <>
                      <p className="text-lg font-semibold text-white">{t("Tap to take a photo")}</p>
                      <p className="mt-1 text-sm text-white/75">{t("Or choose one from your photos. We read it right away.")}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-semibold text-white">{t("Drop receipt photo here or click to upload")}</p>
                      <p className="mt-1 text-sm text-white/75">{t("JPG, PNG, HEIC supported")}</p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          <p className="text-center text-sm font-semibold text-ink-2">{t("Hold the check flat, all four corners in view")}</p>

          <input id="file-input" type="file" accept="image/*" className="sr-only" onChange={handleFileChange} aria-label={t("Upload receipt image")} />
          {/*
            The phone's camera, straight away. `capture` skips the "camera or
            library?" sheet that the input above opens, for the person holding
            the paper check right now. Hidden from the accessibility tree: the
            button below is how it is reached, and two inputs with the same job
            would be read out twice.
          */}
          <input id="camera-input" type="file" accept="image/*" capture="environment" className="sr-only" onChange={handleFileChange} tabIndex={-1} aria-hidden="true" />

          {/*
            Before a photo: one gold action. On a phone it opens the camera and
            the library is the secondary; on a desktop, which has no camera to
            point at a check, choosing a file is the only action there is.
            After a photo, reading starts on its own, so the gold slot belongs
            to "Read the receipt again" — busy while it reads, and the way to
            try again after.
          */}
          {imageFile ? (
            <button
              onClick={() => handleParseReceipt()}
              disabled={uploading || parsing}
              className="press flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground shadow-surface transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{" "}{t("Uploading…")}</> :
               parsing   ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{" "}{t("Analyzing receipt…")}</> :
                           <><Wand2 className="h-5 w-5" aria-hidden="true" />{" "}{t("Read the receipt again")}</>}
              {(uploading || parsing) && <span className="sr-only" role="status" aria-live="polite">{uploading ? t("Uploading receipt image") : t("Analyzing receipt with AI.")}</span>}
            </button>
          ) : touch ? (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => document.getElementById("camera-input").click()}
                className="press flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground shadow-surface"
              >
                <Camera className="h-5 w-5" aria-hidden="true" />
                {t("Take a photo of the check")}
              </button>
              <button
                type="button"
                onClick={() => document.getElementById("file-input").click()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-card-edge bg-card-fill font-semibold text-ink shadow-surface"
              >
                <Upload className="h-5 w-5" aria-hidden="true" />
                {t("Upload a photo")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => document.getElementById("file-input").click()}
              className="press flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground shadow-surface"
            >
              <Upload className="h-5 w-5" aria-hidden="true" />
              {t("Upload a photo")}
            </button>
          )}

          {/*
            The even split, for a table that does not want to itemize — and the
            way round when reading fails (see ErrorNotice above). Kept as a
            disclosure under the photo rather than above it: it is the second
            choice, and its icon tile is no longer gold so the screen keeps one
            gold action.
          */}
          <button
            type="button"
            onClick={() => setShowQuickEven(v => !v)}
            aria-expanded={showQuickEven}
            aria-controls="quick-even-panel"
            className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl text-left transition-all active:scale-[0.99] bg-card-fill border border-card-edge shadow-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-secondary border border-card-edge">
              <Zap className="w-5 h-5 text-notice-ink" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-ink text-sm">{t("Skip setup → Just split evenly")}</p>
              <p className="text-xs text-ink-2">{t("Enter total, share QR — done in one tap")}</p>
            </div>
            <ChevronDown className={`w-5 h-5 shrink-0 text-ink-3 transition-transform duration-200 ease-out-expo ${showQuickEven ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>

          {showQuickEven && (
            <div id="quick-even-panel" ref={quickEvenRef} className="rounded-2xl p-4 space-y-4 bg-card-fill border border-card-edge shadow-surface">
              <div className="space-y-1.5">
                <Label htmlFor="quick-name" className="text-sm font-medium text-ink-2">{t("Restaurant / occasion name")}</Label>
                <Input id="quick-name" value={title} onChange={e => handleTitleChange(e.target.value)} placeholder={t("e.g. Dinner at Chipotle")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-total" className="text-sm font-medium text-ink-2">{t("Total bill amount")}</Label>
                <Input id="quick-total" type="number" inputMode="decimal" value={quickTotal} onChange={e => setQuickTotal(e.target.value)} placeholder="$0.00" className="mono text-lg font-bold tabular-nums" />
              </div>
              <button
                onClick={handleQuickEvenCreate}
                disabled={saving || !quickTotal || parseFloat(quickTotal) <= 0}
                className="press w-full h-12 bg-primary text-primary-foreground font-bold rounded-xl flex items-center justify-center gap-2 shadow-surface transition hover:brightness-105 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Zap className="w-4 h-4" />{" "}{t("Generate QR Code →")}</>}
              </button>
            </div>
          )}
          </>
        )}

        {step === 2 && (
          <div className="space-y-4">

            {/*
              The check against the paper, first thing on the screen (Figma "03 ·
              Review the bill"). Recomputed on every edit, never silently trusted:
              green when the lines add up to what the receipt printed, amber with
              both numbers when they do not. Nothing is said when the receipt
              printed no total to compare with — there is nothing true to say.
            */}
            {check.status === "match" && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-success/25 bg-success-muted px-4 py-3 text-sm text-success-muted-foreground" data-testid="receipt-check">
                <Check className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="font-semibold">{t("Matches the {amount} printed on the receipt", { amount: `$${check.printed.toFixed(2)}` })}</span>
              </div>
            )}
            {mismatch && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-warning/30 bg-warning-muted px-4 py-3 text-sm text-warning-muted-foreground" role="status" data-testid="receipt-check">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  {tx("The receipt says {printed}, but these lines add up to {calculated}", { printed: <span className="mono font-semibold tabular-nums">${check.printed.toFixed(2)}</span>, calculated: <span className="mono font-semibold tabular-nums">${check.calculated.toFixed(2)}</span> })}
                  {" "}({check.difference > 0 ? "+" : "−"}${Math.abs(check.difference).toFixed(2)}).
                </span>
              </div>
            )}

            {/*
              Restaurant confirmation.

              Hidden once it has been answered *or* waved away — see
              `restaurantAsked`. It used to be dismissed by clearing the title,
              which hid it for the right reason and broke the split for the
              wrong one: `title` is also the name of the bill, createSession
              refuses without one, and the diner was left on a screen holding a
              fully parsed receipt and a button that answered "title is
              required" every time they pressed it. Found by walking the guest
              path with a real photograph.
            */}
            {!restaurantSlug && title && !restaurantAsked && (
              <div className="space-y-3 rounded-2xl border border-card-edge bg-card-fill p-4 shadow-surface">
                <p className="text-base font-semibold text-ink">{t("Is this {title}?", { title: title })}</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      const match = restaurants.find(r => r.name.toLowerCase().includes(title.toLowerCase()) || title.toLowerCase().includes(r.name.toLowerCase()));
                      setRestaurantSlug(match?.slug || title.toLowerCase().replace(/\s+/g, '-'));
                    }}
                    className="flex-1 min-h-12 px-3 rounded-xl bg-ink text-sm font-semibold text-white transition hover:bg-ink/90"
                  >
                    {t("Yes")}
                  </button>
                  <button
                    onClick={() => { setPicking(true); setRestaurantQuery(title || ""); }}
                    className="flex-1 min-h-12 px-3 rounded-xl border border-card-edge bg-card-fill text-sm font-semibold text-ink transition hover:bg-secondary"
                  >
                    {t("Find it")}
                  </button>
                  <button
                    // Dismiss the question, keep the bill's name. "Do not ask
                    // me which restaurant this is" and "this bill has no name"
                    // are different answers, and only one of them was asked.
                    onClick={() => setRestaurantAsked(true)}
                    aria-label={t("Not a restaurant")}
                    className="min-h-12 min-w-12 rounded-xl px-3 text-ink-2 transition hover:text-ink"
                  >
                    ✕
                  </button>
                </div>

                {/* Inline picker. Filters the list already fetched on mount, so
                    typing costs no round trip. If nothing matches, the typed
                    text is still usable — an unlisted restaurant shouldn't be
                    a dead end at the moment someone is trying to pay. */}
                {picking && (
                  <div className="space-y-2">
                    <input
                      autoFocus
                      value={restaurantQuery}
                      onChange={(e) => setRestaurantQuery(e.target.value)}
                      placeholder={t("Type a restaurant name")}
                      className="w-full min-h-12 px-3 text-base rounded-xl bg-background border border-input text-ink focus:outline-hidden focus:ring-2 focus:ring-ring"
                    />
                    <div className="max-h-44 overflow-y-auto space-y-1">
                      {restaurants
                        .filter((r) => r.name.toLowerCase().includes(restaurantQuery.trim().toLowerCase()))
                        .slice(0, 8)
                        .map((r) => (
                          <button
                            key={r.slug}
                            onClick={() => { setRestaurantSlug(r.slug); setPicking(false); }}
                            className="w-full min-h-11 text-left px-3 py-2 text-sm rounded-lg hover:bg-secondary text-ink transition"
                          >
                            {r.name}
                          </button>
                        ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => {
                          const q = restaurantQuery.trim();
                          if (!q) return;
                          setRestaurantSlug(q.toLowerCase().replace(/\s+/g, "-"));
                          setPicking(false);
                        }}
                        className="flex-1 min-h-12 px-3 text-sm font-semibold rounded-xl bg-ink text-white hover:bg-ink/90 transition"
                      >
                        {t("Use \"{value}\"", { value: restaurantQuery.trim() || "\u2026" })}
                      </button>
                      <button
                        onClick={() => setPicking(false)}
                        className="min-h-12 px-3 text-sm text-ink-2 hover:text-ink transition"
                      >
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Only speak up when there is something wrong. A banner on a clean
                parse trains people to ignore the banner on a bad one. */}
            {parseValidation?.confidence === 'low' && (
              <div className="bg-danger-muted border border-destructive/30 rounded-2xl p-4 text-danger-muted-foreground text-sm flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold">{t("This receipt was hard to read")}</p>
                  <p className="mt-1">{t("Please check the prices below before you share the code.")}</p>
                </div>
              </div>
            )}
            {parseValidation?.confidence === 'medium' && (
              <div className="bg-warning-muted border border-warning/30 rounded-2xl p-4 text-warning-muted-foreground text-sm flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                <p className="font-bold">{t("Give the prices a quick look before sharing.")}</p>
              </div>
            )}

            {/* The receipt, shown as a receipt, beside the photo it was read from */}
            <div className={imageUrl ? "space-y-4 sm:space-y-0 sm:grid sm:grid-cols-[minmax(0,1fr)_200px] sm:gap-4 sm:items-start" : ""}>
            {imageUrl && <div className="sm:order-2"><ReceiptPhoto url={imageUrl} /></div>}
            <div className="rounded-2xl overflow-hidden sm:order-1 bg-card-fill border border-card-edge shadow-surface">
              <div className="px-5 pt-5 pb-1">
                {editing ? (
                  <div className="relative">
                    <Label htmlFor="bill-title" className="text-sm text-muted-foreground">{t("Where were you?")}</Label>
                    <Input id="bill-title" value={title} onChange={e => handleTitleChange(e.target.value)} className="mt-1 rounded-xl" autoComplete="off" />
                    {titleSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-20 rounded-xl overflow-hidden bg-popover border border-card-edge shadow-lg">
                        {titleSuggestions.map(s => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => { setTitle(s); setTitleSuggestions([]); }}
                            className="w-full text-left px-4 py-3 text-sm text-foreground hover:bg-foreground/10 transition-colors"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <h2 className="font-display text-xl font-bold text-ink truncate">{title || t("Receipt")}</h2>
                    <SectionLabel className="mt-1 flex items-baseline justify-between gap-3 text-ink-3">
                      <span>{items.length === 1 ? t("1 item") : t("{length} items", { length: items.length })}</span>
                      <span>{t("Subtotal")} <span className="mono tabular-nums">${subtotal.toFixed(2)}</span></span>
                    </SectionLabel>
                  </>
                )}
              </div>

              <div className="px-5 py-3">
                {editing ? (
                  <div className="space-y-2">
                    {items.map((item, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <Input value={item.name} onChange={e => updateItem(i, "name", e.target.value)} placeholder={t("Item name")} aria-label={t("Item {value} name", { value: i + 1 })} className="flex-1 min-w-0 rounded-xl text-sm" />
                        {/* w-24 clipped the cents — "19.95" rendered as "19.9", which is
                            the one thing on this screen that must never be misread. The
                            box is narrower than it looks: the root font-size is fluid, so
                            6rem is 84px here, and index.css gives every number input 16px
                            of side padding via input[type="number"] — an attribute
                            selector, which outranks a px-* utility. Hence extra width
                            rather than less padding. */}
                        <Input type="number" inputMode="decimal" value={item.price} onChange={e => updateItem(i, "price", parseFloat(e.target.value) || 0)} placeholder={t("Price")} aria-label={t("Item {value} price", { value: i + 1 })} aria-describedby={suspect?.index === i ? "suspect-note" : undefined} className={`w-28 shrink-0 rounded-xl text-sm text-right tabular-nums ${suspect?.index === i ? "ring-2 ring-warning" : ""}`} />
                        <button onClick={() => removeItem(i)} aria-label={(item.name ? t("Remove {name}", { name: item.name }) : t("Remove item {n}", { n: i + 1 }))} className="min-w-[44px] min-h-[44px] flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors rounded-lg">
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {suspect && (
                      <p id="suspect-note" className="text-xs font-semibold text-warning-muted-foreground">
                        {items[suspect.index]?.name ? `${items[suspect.index].name}: ` : ""}{suspectNote}
                      </p>
                    )}
                    <Button variant="outline" onClick={addItem} className="w-full rounded-xl h-11">
                      <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />{" "}{t("Add an item")}
                    </Button>
                    <div className="pt-2">
                      <Label htmlFor="tax-input" className="text-sm text-muted-foreground">{t("Tax")}</Label>
                      <Input id="tax-input" type="number" inputMode="decimal" value={tax} onChange={e => setTax(parseFloat(e.target.value) || 0)} className="mt-1 rounded-xl" />
                    </div>
                  </div>
                ) : items.length > 0 ? (
                  <ul className="divide-y divide-foreground/6">
                    {items.map((item, i) => (
                      <li key={i}>
                        <MoneyRow
                          label={(item.quantity || 1) > 1 ? `${item.quantity}× ${item.name}` : item.name}
                          amount={item.price * (item.quantity || 1)}
                          flag={suspect?.index === i ? suspectNote : null}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground py-2">
                    {tx("No items yet — tap {button} below to add them.", { button: <span className="font-semibold text-foreground">{t("Change something")}</span> })}
                  </p>
                )}
              </div>

              {/* The money, always visible — this is the part people actually read */}
              <div className="px-5 py-4 border-t border-card-edge bg-secondary">
                {/* A "$0.00" line is noise. Only show what was actually charged. */}
                {!editing && items.length > 0 && <MoneyRow label={t("Subtotal")} amount={subtotal} muted />}
                {!editing && tax > 0 && <MoneyRow label={t("Tax")} amount={tax} muted />}
                {tip > 0 && <MoneyRow label={t("Tip")} amount={tip} muted />}
                <div className="flex items-baseline justify-between gap-4 pt-3 mt-2 border-t border-card-edge">
                  <span className="font-display text-lg font-bold text-ink">{t("Total")}</span>
                  <span className="mono font-bold text-3xl text-ink tabular-nums">${total.toFixed(2)}</span>
                </div>
              </div>
            </div>
            </div>

            <Button variant="white" size="cta" onClick={() => setEditing(v => !v)} className="w-full shadow-surface">
              {editing
                ? <><Check className="w-4 h-4" aria-hidden="true" />{" "}{t("Looks good, I'm done")}</>
                : <><Pencil className="w-4 h-4" aria-hidden="true" />{" "}{t("Change something")}</>}
            </Button>

            <div className="pt-1">
              <h3 className="mb-2 font-display text-lg font-bold text-ink">{t("Add a tip?")}</h3>
              <TipSelector subtotal={subtotal} tip={tip} onChange={setTip} />
            </div>

            <div className="pt-1">
              <SplitModeSelector value={splitMode} onChange={setSplitMode} />
            </div>

            {needsAcceptance && (
              <div className="rounded-2xl p-4 space-y-3 bg-warning-muted border border-warning/30 text-warning-muted-foreground" data-testid="receipt-gap">
                <p className="text-sm">
                  <span className="font-bold">{t("Check the prices before you share.")}</span>{" "}{check.difference > 0
                    ? t("The bill is {amount} more than the receipt, so someone would be overcharged.", { amount: `$${check.difference.toFixed(2)}` })
                    : t("The bill is {amount} less than the receipt, so someone would be left short.", { amount: `$${Math.abs(check.difference).toFixed(2)}` })}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="flex-1 min-h-[44px] rounded-xl font-semibold text-sm bg-foreground/10 border border-foreground/15 text-foreground"
                  >
                    {t("Fix the prices")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAcceptedTotal(check.calculated)}
                    className="flex-1 min-h-[44px] rounded-xl font-semibold text-sm bg-transparent border border-warning/40"
                  >
                    {t("Use ${value} anyway", { value: check.calculated.toFixed(2) })}
                  </button>
                </div>
              </div>
            )}

            <button
              onClick={handleCreateSession}
              disabled={saving || needsAcceptance || (splitMode === "itemized" && items.length === 0)}
              className="press w-full h-12 bg-primary text-primary-foreground font-semibold text-base rounded-xl flex items-center justify-center gap-2 shadow-surface transition hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving
                ? <><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />{" "}{t("Making your code…")}</>
                : <><QrCode className="w-5 h-5" aria-hidden="true" />{" "}{t("Show the QR code")}</>}
            </button>
            <p className="text-center text-sm text-ink-2">
              {t("Everyone at the table scans it — no app, no sign-up.")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}