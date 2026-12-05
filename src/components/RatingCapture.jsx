import { useState, useEffect, useRef } from "react";
import { ISSUES } from "../../shared/guest-recovery.js";
import { Star, Loader2, Check, ExternalLink } from "lucide-react";
import { invoke } from "@/api/functions";
import { t } from "../../shared/i18n.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Page the operator, and keep trying if the first attempt doesn't land.
 *
 * The server claims the alert (GuestRating.alerted_at) before sending and
 * RELEASES that claim when no channel delivered, answering 5xx — a design
 * whose entire point is that a retry can succeed. This is that retry. Without
 * it, one transient failure between this phone and the operator's inbox lost
 * the alert forever, silently, and the alert is the thing the restaurant is
 * paying for.
 *
 * Bounded: three attempts over a few seconds. A 2xx is delivered-or-deduped
 * and a non-429 4xx will answer the same every time, so both stop the loop.
 * Never awaited by callers — the guest's next screen must not wait on an
 * email — and keepalive lets the browser finish the request even if the tab
 * closes underneath it.
 */
async function fireRatingAlert(ratingId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
    try {
      const res = await fetch("/api/rating-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating_id: ratingId }),
        keepalive: true,
      });
      if (res.ok) return;
      if (res.status < 500 && res.status !== 429) return;
    } catch {
      /* Network blip — the next attempt is why the loop exists. */
    }
  }
}

/**
 * The guest's words for each issue. shared/guest-recovery.js keeps the English
 * the owner dashboard shows; the guest picking one may be reading Spanish.
 * A function, not a table: t() must run after the language has loaded.
 *
 * @param {string} id
 */
const issueLabel = (id) => ({
  slow_service: t("Slow service"),
  food_quality: t("Food quality or temperature"),
  order_wrong: t("Order wrong or missing"),
  staff: t("Staff interaction"),
  cleanliness: t("Cleanliness"),
  billing: t("Bill or payment"),
  other: t("Something else"),
})[id];

/**
 * Shown once a guest marks their share paid.
 *
 * This is the whole restaurant product in one screen: the operator hears about
 * an unhappy guest while that guest is still in the building, and every guest
 * is offered the restaurant's Google listing on the way out.
 *
 * ── Why every guest, and not just the happy ones ────────────────────────────
 *
 * This used to fork: above the threshold you got the Google button, at or below
 * it you got a private feedback box and no button at all. That is review
 * gating. Two things are wrong with it.
 *
 * It is against the rules of both parties involved. The FTC's consumer review
 * rule treats suppressing solicited negative reviews as a deceptive practice,
 * and Google's policy names the practice and removes what it catches — usually
 * taking the good reviews collected the same way along with it. A restaurant
 * paying for reviews was paying for reviews that could be deleted for how they
 * were gathered.
 *
 * And it was leaving the actual product on the table. Review count and recency
 * carry more weight in local ranking than the last tenth of a star, and the
 * threshold sat where it silenced four-star guests: happy people, mid-meal
 * glow, who would have written something warm and were never asked.
 *
 * So the fork stayed and the gate went. A low rating still routes through the
 * feedback screen first and still pages the operator — that half is untouched,
 * and it is the half the restaurant is paying for. It just no longer ends
 * there. Being asked what went wrong is what a good manager does before handing
 * you the comment card; it is not a reason to take the comment card away.
 *
 * ── initialStars: the star that was already tapped ─────────────────────────
 *
 * At a table, this component opens after a guest marks their share paid and
 * the first thing they see is the star row. At a pay-first counter there is no
 * "I've paid" — the guest scanned a sticker on the cup — so the star row is on
 * the page they landed on, and by the time this opens they have already
 * answered. Asking again would be the same question twice, and the second
 * asking is where people put the phone down.
 *
 * So the caller passes what they tapped and this submits it once, on mount,
 * exactly as though it had been tapped here. One path, not two: the alert, the
 * threshold and the Google handoff are all the same code either way, which is
 * the property worth protecting — a second rating flow written for counters
 * would drift from this one and the half that drifted would be the alert.
 *
 * Renders nothing unless the session belongs to a restaurant.
 */
export default /** @param {{ restaurantId?: any, sessionId?: any, onDismiss?: any, initialStars?: any, initialRestaurant?: any, onRated?: any, [key: string]: any }} props */
function RatingCapture({ restaurantId, sessionId, onDismiss, initialStars = 0, initialRestaurant = null, onRated = undefined }) {
  /**
   * Seeded from the caller when the caller already holds this exact record.
   *
   * TableEntry loaded it through getPublicRestaurant a moment ago — the same
   * endpoint, the same allow-listed projection this component would fetch.
   * Fetching it again put a full round trip between the star tap and the
   * rating write on the pay-first screen, because the submit below waits for
   * `restaurant` before it may decide whether to page anyone. At a counter
   * that is the guest standing by the bins with a phone in one hand and a
   * tray in the other; the fewer round trips between their tap and the write,
   * the fewer of them walk out before it lands.
   *
   * Only trusted when the ids match. A seed for some other restaurant would
   * put the wrong threshold in front of the paging decision.
   */
  const seeded = initialRestaurant && initialRestaurant.id === restaurantId ? initialRestaurant : null;
  const [restaurant, setRestaurant] = useState(seeded);
  const hasSeed = Boolean(seeded);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [issue, setIssue] = useState("");
  const [email, setEmail] = useState("");
  // The offers address is its own field. It used to share `email` with the
  // complaint's reply box, so a guest who typed a reply address, tapped Skip
  // and then "No thanks" landed on the marketing list without ever touching
  // the offers field. Only this one is consent to promotions.
  const [offersEmail, setOffersEmail] = useState("");
  const [ratingId, setRatingId] = useState(null);
  const [phase, setPhase] = useState("rate"); // rate | feedback | review | done
  const [busy, setBusy] = useState(false);
  // Whether this rating was at or below the operator's alert threshold, kept
  // because the review screen is shown to both kinds of guest and the sentence
  // above the button is the only thing that differs.
  const [flagged, setFlagged] = useState(false);
  // Set once the feedback form is submitted, so the review screen does not ask
  // a second time for an email the guest has already handed over.
  const [sentFeedback, setSentFeedback] = useState(false);

  useEffect(() => {
    // Already in hand — see `seeded` above. Nothing to wait for.
    if (hasSeed) return undefined;
    let alive = true;
    (async () => {
      try {
        // Restaurant.read is owner-scoped now, so this goes through the public
        // projection — which is all this component ever needed anyway: the
        // name, the Google URL and the threshold.
        const res = await invoke("getPublicRestaurant", { id: restaurantId });
        if (alive) setRestaurant(res?.data?.restaurant || null);
      } catch {
        if (alive) setRestaurant(null);
      }
    })();
    return () => { alive = false; };
  }, [restaurantId, hasSeed]);

  // Three, matching DEFAULT_RATING_THRESHOLD in worker/routes/functions.js.
  //
  // One job now: at or below this, the guest is asked what went wrong and the
  // operator is paged. It does not decide who is shown the Google button —
  // everyone is, on the review screen below. When this number and the server's
  // disagree, an operator is not paged about a complaint this screen showed the
  // guest making, which is why both readings go through ratingThreshold.
  const alertAt = restaurant?.rating_threshold ?? 3;

  /** Record the star count immediately — before we know if they'll finish. */
  const pickStars = async (value) => {
    if (busy) return;
    setStars(value);
    setBusy(true);
    const needsManager = value <= alertAt;
    setFlagged(needsManager);

    try {
      // Server-side: it derives restaurant_id from the stored session rather
      // than trusting this component, so a forged rating cannot be attributed
      // to a restaurant the guest was never at.
      const res = await invoke("submitGuestRating", {
        action: "rate",
        session_id: sessionId,
        stars: value,
      });
      const id = res?.data?.rating_id || null;
      setRatingId(id);
      /**
       * Tell the page this visit has been rated — only when the server said so.
       *
       * The pay-first screen stays mounted underneath this sheet, star row and
       * all. Without this, "Done" dropped the guest back onto five blank stars
       * and a second tap opened a second session, a second rating and a second
       * page to the manager's phone about one guest. A manager paged twice for
       * one complaint starts reading the alert as noise.
       */
      if (id && typeof onRated === "function") onRated(value);

      /**
       * Page the manager now, before the guest has typed anything.
       *
       * This used to wait for "Send to the manager" on the next screen, which
       * meant a guest who tapped one star and walked out paged nobody — and
       * that is the guest this product exists to catch. Somebody angry enough
       * to write a paragraph is already engaged; the one who leaves without a
       * word is the one who is not coming back, and they were the only one the
       * manager never heard about.
       *
       * Not awaited. The guest's next screen must not wait on an email, and
       * they may well close the tab before this resolves — which is fine, the
       * request is already on its way. If they do go on to say what happened,
       * sendPrivate fires again and the server sends one follow-up carrying
       * the comment; it decides that, not this component.
       */
      if (needsManager && id) {
        void fireRatingAlert(id);
      }
    } catch {
      /* Never block the guest on our bookkeeping. */
    }

    setBusy(false);
    // The low path takes the extra step first and lands on the same review
    // screen afterwards; the difference is the order, not the destination.
    setPhase(needsManager ? "feedback" : "review");

    if (typeof window.gtag === "function") {
      window.gtag("event", "guest_rating", { stars: value, restaurant: restaurant?.name });
    }
  };

  /**
   * Submit the star the guest already tapped, once, and never again.
   *
   * Guarded by a ref rather than by state because the guard has to hold within
   * a single render pass: pickStars sets state, which re-runs this effect
   * before `stars` has settled, and a second submission is a second row in the
   * operator's queue and a second alert to their phone about one guest.
   *
   * Waits for `restaurant`, because pickStars reads the alert threshold off it
   * to decide whether anybody gets paged — running before it lands would send
   * a two-star guest down the happy path and page nobody, which is the exact
   * guest this product exists to catch.
   */
  const submitted = useRef(false);
  useEffect(() => {
    if (!restaurant || !initialStars || submitted.current) return;
    submitted.current = true;
    void pickStars(initialStars);
    // pickStars is redefined every render and listing it would re-run this on
    // every keystroke in the feedback box; the ref above is what makes once
    // mean once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant, initialStars]);

  if (!restaurant) return null;

  /**
   * Hand the email, and optionally the comment, to the server in one call.
   *
   * This used to be a filter-then-create-or-update against GuestContact
   * straight from the browser, which is why that entity's read and update rules
   * had to be open to everyone. The upsert now happens as service role inside
   * submitGuestRating, so the rules could be closed.
   */
  const saveContact = async (/** @type {{ comment?: any, issue?: any, marketing?: boolean }} */ { comment: text, issue: picked, marketing = false } = {}) => {
    const clean = (marketing ? offersEmail : email).trim().toLowerCase();
    /** @type {Record<string, any>} */
    const body = clean && EMAIL_RE.test(clean) ? { email: clean } : {};
    if (text) body.comment = text;
    if (picked) body.issue = picked;
    // Only the "send me offers" field is consent to the restaurant's list. A
    // reply address typed into a complaint is for the reply, nothing else.
    if (marketing && body.email) body.marketing_opt_in = true;
    if (!ratingId || (!body.email && !body.comment && !body.issue)) return;
    try {
      await invoke("submitGuestRating", {
        action: "contact",
        rating_id: ratingId,
        ...body,
      });
    } catch {
      /* Best effort — the rating itself is already stored. */
    }
  };

  /**
   * Marks the rating as having actually reached Google.
   *
   * The server used to write this at rating time from the star count, which
   * recorded permission rather than an event — under the old fork, "sent to
   * Google" on the operator's dashboard counted the guests the app had been
   * willing to let go. Now that every guest is offered the link, the only fact
   * left worth storing is whether they took it, and this tap is the only place
   * that knows.
   */
  const reportRouted = async () => {
    if (!ratingId) return;
    try {
      await invoke("submitGuestRating", { action: "routed", rating_id: ratingId });
    } catch {
      /* Best effort — the rating itself is already stored. */
    }
  };

  /**
   * Opens the restaurant's listing, and records that the guest went.
   *
   * Nothing is awaited before `window.open`. Safari only allows a popup inside
   * the user-gesture that asked for it, and an `await` ends that gesture — so a
   * round trip here would cost some guests the tab entirely. Both requests are
   * fired and left to land; the page stays alive behind the new tab, and the
   * rating row they are updating is already stored either way.
   */
  const goToGoogle = () => {
    // Not again if the feedback screen already sent it. The contact upsert
    // counts visits, and a guest who typed their email into the complaint box
    // and then tapped through would otherwise be recorded as having eaten here
    // twice in one sitting.
    if (!sentFeedback) void saveContact({ marketing: true });
    void reportRouted();
    if (restaurant?.google_review_url) {
      window.open(restaurant.google_review_url, "_blank", "noopener,noreferrer");
    }
    setPhase("done");
  };

  const sendPrivate = async () => {
    setBusy(true);
    // Email and comment land in one server call, so the comment is stored
    // before the alert fires and the operator's email is never emptier than
    // the record behind it.
    await saveContact({ comment: comment.trim(), issue });

    // Page the operator. The rating is already stored, so a failure here costs
    // the alert, not the record. The server looks the rating up to find the
    // restaurant's alert contact, which is what stops this being a relay.
    // Fired, not awaited: the retry loop can run for a few seconds and the
    // guest tapping "send" must not watch a spinner for the length of it.
    void fireRatingAlert(ratingId);

    setBusy(false);
    setSentFeedback(true);
    setPhase("review");
  };

  const wrap = "fixed inset-0 z-60 flex items-end sm:items-center justify-center p-0 sm:p-4";
  const sheet =
    "w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 sm:p-8 shadow-2xl";
  // --rating-sheet is set only by the bright theme; dark keeps the navy it always had.
  const sheetStyle = { background: "var(--rating-sheet, #111827)", border: "1px solid var(--card-edge)" };

  return (
    <div className={`${wrap} bg-ink/60 backdrop-blur-sm`}>
      <div className={sheet} style={sheetStyle} role="dialog" aria-modal="true" aria-label={t("Rate your visit")}>

        {/*
          The guest who already answered does not get asked again, not even for
          the half-second the submit is in flight.

          Without this, a star tapped on the pay-first page opens this sheet on
          the star row — the same question, blank, while the write lands. A
          person who taps it again is not being difficult, they are answering
          what is on the screen; `busy` swallows the second tap, so what they
          get for it is a screen that ignored them. Better to show the work.
        */}
        {phase === "rate" && initialStars ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-ink-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            {t("Thanks — one moment")}
          </div>
        ) : null}

        {/* BillTap 2.0 (Figma "08 · Rate your visit"): the restaurant's
            monogram, the question in the display face, and the stars on a
            white card, drawn the way the table page draws them. Still one
            tap: the design's comment box and "Send rating" would put a second
            step in front of every five-star guest. The comment is asked for
            on the low path, where it reaches the manager. */}
        {phase === "rate" && !initialStars && (
          <>
            {restaurant.name && (
              <div className="flex justify-center mb-4" aria-hidden="true">
                <span className="w-12 h-12 rounded-2xl bg-secondary border border-card-edge flex items-center justify-center font-display text-xl font-bold text-ink">
                  {restaurant.name.trim().charAt(0).toUpperCase()}
                </span>
              </div>
            )}
            <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] font-bold text-ink text-center">
              {t("How was {name}?", { name: restaurant.name })}
            </h2>
            <p className="mt-2 text-sm text-center text-ink-2">
              {t("Takes one tap.")}
            </p>
            <div className="mt-6 rounded-2xl border border-card-edge bg-card-fill shadow-surface px-3 py-5 flex justify-center gap-1" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => pickStars(n)}
                  onMouseEnter={() => setHover(n)}
                  disabled={busy}
                  aria-label={n === 1 ? t("1 star") : t("{n} stars", { n })}
                  className="w-14 h-14 flex items-center justify-center rounded-xl transition-transform hover:scale-110 active:scale-95 disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Star
                    className={`w-10 h-10 ${(hover || stars) >= n ? "fill-primary stroke-ink" : "fill-transparent stroke-ink-3"}`}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
            <button
              onClick={onDismiss}
              className="mt-5 w-full h-12 rounded-xl text-sm font-semibold text-ink-2 hover:bg-secondary"
            >
              {t("Skip")}
            </button>
          </>
        )}

        {/*
          The extra step in front of the review screen, not instead of it. The
          copy no longer promises this stays off the internet — it did once, and
          that promise was only keepable by withholding the link on the next
          screen. What it can honestly promise is speed: the manager hears this
          while the guest is still sitting down, which is the whole reason an
          operator pays for it.
        */}
        {/* BillTap 2.0 (Figma "09 · Low rating — tell the manager"): the
            question in the display face, ink chips for the kind of problem,
            and labelled boxes rather than placeholder-only ones. */}
        {phase === "feedback" && (
          <>
            <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] font-bold text-ink">
              {t("What went wrong?")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              {t("This reaches the manager right now, while you're still here — so they have a chance to put it right tonight.")}
            </p>

            {/* One tap for the kind of problem, so the monthly report can say
                which complaint keeps coming back. Optional: the words below
                are still the record that matters. */}
            <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t("What kind of problem")}>
              {ISSUES.map((i) => (
                <button key={i.id} type="button" aria-pressed={issue === i.id}
                  onClick={() => setIssue(issue === i.id ? "" : i.id)}
                  className={`inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full text-sm font-semibold border focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${issue === i.id ? "bg-ink text-white border-ink" : "bg-card-fill text-ink border-card-edge hover:border-ink/30"}`}>
                  {issue === i.id && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  {issueLabel(i.id) || i.label}
                </button>
              ))}
            </div>
            <label htmlFor="rating-comment" className="mt-5 block text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("What happened?")}</label>
            <textarea
              id="rating-comment"
              rows={4} value={comment} onChange={(e) => setComment(e.target.value)}
              placeholder={t("What happened?")}
              className="mt-1.5 w-full rounded-xl px-4 py-3 text-ink text-base resize-none bg-card-fill border border-input placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
            <label htmlFor="rating-email" className="mt-4 block text-sm font-semibold text-ink">{t("Email, if you'd like a reply")}</label>
            <input
              id="rating-email"
              type="email" inputMode="email" autoComplete="email"
              placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full h-12 rounded-xl px-4 text-ink text-base bg-card-fill border border-input placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />

            <button
              onClick={sendPrivate} disabled={busy}
              className="mt-5 w-full h-12 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 bg-primary text-primary-foreground shadow-surface"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("Send to the manager")}
            </button>
            {/*
              Skipping lands on the review screen too. A guest who does not feel
              like typing has not forfeited anything — routing them straight out
              of the flow instead would be the gate again, wearing a different
              button.
            */}
            <button
              onClick={() => setPhase("review")} disabled={busy}
              className="mt-2 w-full h-12 rounded-xl text-sm font-semibold disabled:opacity-40 text-ink-2 hover:bg-secondary"
            >
              {t("Skip")}
            </button>
          </>
        )}

        {/*
          One screen, every guest, the same button. The sentence above it is the
          only thing that changes — a five-star guest is being asked a favour,
          and a guest who just typed a complaint is being told the link is
          theirs. Neither is given a different amount of friction to get to it.
        */}
        {/* BillTap 2.0 (Figma "10 · Thank you"). A guest who wrote to the
            manager gets the design's green check — the note is sent, and that
            is true — and everyone else sees the stars they gave. The Google
            button is the same gold for both: see the comment above. */}
        {phase === "review" && (
          <>
            {sentFeedback ? (
              <div className="flex justify-center mb-5" aria-hidden="true">
                <span className="w-16 h-16 rounded-full bg-success-muted border border-success/20 flex items-center justify-center">
                  <Check className="w-8 h-8 text-success-muted-foreground" strokeWidth={2.25} />
                </span>
              </div>
            ) : (
              <div className="flex justify-center gap-1 mb-5" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={`w-7 h-7 ${n <= stars ? "fill-primary stroke-ink" : "fill-transparent stroke-ink-3"}`}
                    strokeWidth={1.5}
                  />
                ))}
              </div>
            )}
            <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] font-bold text-ink text-center">
              {flagged ? t("Thanks for telling us.") : t("That means a lot.")}
            </h2>
            <p className="mt-2.5 text-sm text-center leading-relaxed text-ink-2">
              {flagged
                ? t("If you want to post about tonight publicly, here's our Google listing — it's the same link every guest gets, and what you write there is yours.")
                : t("Would you put that on Google? It takes about fifteen seconds and it's the single biggest thing you can do for a place like ours.")}
            </p>

            {!sentFeedback && (
              <input
                type="email" inputMode="email" autoComplete="email"
                placeholder={restaurant.name ? t("Offers from {name} (optional)", { name: restaurant.name }) : t("Offers from us (optional)")}
                aria-describedby="offers-note"
                value={offersEmail} onChange={(e) => setOffersEmail(e.target.value)}
                className="mt-6 w-full h-12 rounded-xl px-4 text-ink text-base bg-card-fill border border-input placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
            {!sentFeedback && (
              <p id="offers-note" className="mt-1.5 text-xs text-center text-ink-2">
                {t("Only if you want them. Not needed to leave a review, and never needed to pay.")}
              </p>
            )}

            <button
              onClick={goToGoogle}
              disabled={!restaurant.google_review_url}
              className="mt-4 w-full h-12 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 bg-primary text-primary-foreground shadow-surface"
            >
              <ExternalLink className="w-4 h-4" />
              {t("Review us on Google")}
            </button>
            {/* Saving the offers email does not depend on reviewing: a guest
                who typed it and skipped Google still gets what they asked for. */}
            <button onClick={() => { if (!sentFeedback) void saveContact({ marketing: true }); onDismiss?.(); }}
              className="mt-2 w-full h-12 rounded-xl text-sm font-semibold text-ink-2 hover:bg-secondary">
              {flagged ? t("No thanks") : t("Maybe later")}
            </button>
          </>
        )}

        {phase === "done" && (
          <div className="py-6 text-center">
            <div
              className="w-16 h-16 rounded-full mx-auto flex items-center justify-center mb-5 bg-success-muted border border-success/20"
              aria-hidden="true"
            >
              <Check className="w-8 h-8 text-success-muted-foreground" strokeWidth={2.25} />
            </div>
            <h2 className="font-display text-[1.75rem] leading-tight tracking-[-0.02em] font-bold text-ink">{t("Thank you.")}</h2>
            <p className="mt-2 text-sm text-ink-2">
              {t("Enjoy the rest of your night.")}
            </p>
            <button
              onClick={onDismiss}
              className="mt-6 w-full h-12 rounded-xl font-semibold bg-card-fill border border-card-edge text-ink hover:bg-secondary"
            >
              {t("Done")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
