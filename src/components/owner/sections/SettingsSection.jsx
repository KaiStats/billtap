import { QRCodeSVG } from "qrcode.react";
import { AlertTriangle, Link2, Loader2, Save, TrendingUp } from "lucide-react";
import BillingCard from "./BillingCard";
import { GOLD, field, fieldStyle } from "../ownerStyles";

/** Settings: billing, the two codes, and the restaurant's settings form. */
export default function SettingsSection({
  restaurant, plan, billing, startCheckout, openPortal,
  form, setForm, save, saving, savedAt, formError, sendTest, testAlert,
}) {
  const tableUrl = `${window.location.origin}/r/${restaurant.slug}`;
  /**
   * The code for a room that never presents a check.
   *
   * Every restaurant gets it, whichever style they are set to. A dining room
   * with a takeout window wants the tent on the tables and this on the bags,
   * and one flag on the row cannot describe both halves of that building —
   * see the note on `ratingFirst` in src/pages/TableEntry.jsx.
   */
  const ratingUrl = `${tableUrl}/rate`;
  const counter = restaurant.service_style === "counter";

  /**
   * The two codes, in the order this room needs them.
   *
   * The placement lines are the whole training, and they are the part an
   * operator gets wrong on their own. At a table the app can watch for the
   * moment a guest is finished, because they mark their share paid. At a
   * counter there is no such moment to observe, so the code has to already be
   * sitting on whatever they are holding when they get there. Put it at the
   * register instead and you collect ratings of the queue.
   */
  const codes = [
    {
      key: "rating",
      url: ratingUrl,
      label: "Rating code",
      where: "Put it where the meal ends: the order-number tent, the cup, the takeout bag, the receipt footer, a sticker by the bins on the way out. It opens straight on the stars — no bill, no app, nothing to type.",
    },
    {
      key: "tent",
      url: tableUrl,
      label: "Table tent code",
      where: "Split the check, join a split, or rate. This is the one printed on the tents.",
    },
  ];
  // An operator should not have to scroll past a card for somebody else's kind
  // of restaurant to reach the one they are about to send to the printer.
  if (!counter) codes.reverse();

  return (<>
        {/* Billing */}
        <BillingCard restaurant={restaurant} plan={plan} billing={billing} startCheckout={startCheckout} openPortal={openPortal} />

        {/* The codes + settings */}
        <section className="mt-12 grid lg:grid-cols-2 gap-6">
          {/*
            ── Two codes, and the order they are printed in matters ─────────

            The tent code opens on the check. The rating code opens on the
            question. Which one an operator needs first is not a preference,
            it is a fact about their room: a place that takes the money before
            the food has no check to present, so a tent that leads with "Start
            the split" is a card their guests are right to ignore.

            Both are always shown. A dining room with a takeout window needs
            the tent on the tables and the rating sticker on the bags, and the
            style setting below only decides which of the two a bare scan of
            /r/<slug> opens on.

            Where each one goes is in `codes` above, and it is the half an
            operator gets wrong on their own.
          */}
          <div className="p-6 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Link2 className="w-4 h-4" style={{ color: "var(--notice-text)" }} /> Your codes
            </h2>
            <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
              {counter
                ? "You take the money first, so the rating code is the one that matters. Print it big."
                : "The tent goes on the tables. The rating code is for anything a guest carries out."}
            </p>

            <div className="mt-5 space-y-5">
              {codes.map(({ key, url, label, where }) => (
                <div key={key} className="flex items-start gap-5">
                  <div className="p-3 rounded-xl bg-white shrink-0">
                    <QRCodeSVG value={url} size={112} level="M" title={`QR code: ${label}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{label}</p>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-tertiary)" }}>{where}</p>
                    <p className="mt-2 text-xs break-all" style={{ color: "var(--text-secondary)" }}>{url}</p>
                    <button
                      onClick={() => navigator.clipboard?.writeText(url)}
                      className="mt-3 text-sm font-semibold px-4 py-2 rounded-full"
                      style={{ background: "hsl(var(--secondary))" }}>
                      Copy link
                    </button>
                    <a href={`/tent/${restaurant.slug}${key === "rating" ? "?rate=1" : ""}`} target="_blank" rel="noreferrer"
                      className="mt-3 ml-2 inline-block text-sm font-semibold px-4 py-2 rounded-full"
                      style={{ background: GOLD, color: "var(--text-primary)" }}>
                      Print table tent
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-6 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: "var(--money-owed)" }} /> Settings
            </h2>
            <div className="mt-5 space-y-4">
              {/*
                The one setting that changes what a guest sees before they have
                done anything.

                Asked as a question about the room rather than as a mode,
                because that is the fact the operator has and "counter service"
                is a phrase they may or may not use about themselves. What it
                controls is stated plainly underneath: the default screen for a
                bare scan, and nothing else. The rating code above works at
                every restaurant either way, which is what keeps this from
                being a switch anybody can lose reviews by getting wrong.
              */}
              <div>
                <label htmlFor="ss" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  How do guests pay?
                </label>
                <select id="ss" className={field} style={fieldStyle} value={form.service_style}
                  onChange={(e) => setForm({ ...form, service_style: e.target.value })}>
                  <option value="table" style={{ background: "hsl(var(--background))" }}>We bring the check at the end</option>
                  <option value="counter" style={{ background: "hsl(var(--background))" }}>They pay at the counter first</option>
                </select>
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Sets which screen a plain scan of your link opens on. Pay-first rooms
                  get the stars straight away — there is no check to split, and asking at
                  the register would be asking about a meal nobody has eaten yet.
                </p>
              </div>

              <div>
                <label htmlFor="g" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Google review link
                </label>
                <input id="g" className={field} style={fieldStyle} value={form.google_review_url}
                  onChange={(e) => setForm({ ...form, google_review_url: e.target.value })}
                  placeholder="https://g.page/r/.../review" />
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Happy guests go straight here. Without it, the handoff button stays disabled.
                </p>
              </div>

              {/*
                The two numbers that make the panel at the top mean anything.

                Asked for as "what does your listing say right now" rather than
                as a baseline, because the first reading becomes the baseline
                server-side and an operator should never have to know the word.
                Blank is a legitimate answer and stays blank — the save omits
                an empty box rather than sending it as a zero.
              */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="grc" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                    Google reviews today
                  </label>
                  <input id="grc" className={field} style={fieldStyle} type="number" inputMode="numeric"
                    min="0" step="1"
                    value={form.google_review_count}
                    onChange={(e) => setForm({ ...form, google_review_count: e.target.value })}
                    placeholder="89" />
                </div>
                <div>
                  <label htmlFor="grs" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                    Star average
                  </label>
                  <input id="grs" className={field} style={fieldStyle} type="number" inputMode="decimal"
                    min="0" max="5" step="0.1"
                    value={form.google_rating}
                    onChange={(e) => setForm({ ...form, google_rating: e.target.value })}
                    placeholder="4.1" />
                </div>
                <p className="col-span-2 -mt-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Open your Google listing and copy what it says. The first time you save these
                  we remember them as your starting point, so the panel above can show what
                  BillTap actually earned you. Update them whenever you like.
                </p>
              </div>

              <div>
                <label htmlFor="a" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>Alert email</label>
                <input id="a" className={field} style={fieldStyle} type="email" value={form.alert_email}
                  onChange={(e) => setForm({ ...form, alert_email: e.target.value })} />
              </div>
              <div>
                <label htmlFor="p" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Alert phone (text messages)
                </label>
                <input id="p" className={field} style={fieldStyle} type="tel" inputMode="tel"
                  value={form.alert_phone} placeholder="(702) 555-0134"
                  onChange={(e) => setForm({ ...form, alert_phone: e.target.value })} />
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Leave blank for email only.
                </p>
              </div>
              <div>
                <label htmlFor="t" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Alert me at or below
                </label>
                <select id="t" className={field} style={fieldStyle} value={form.rating_threshold}
                  onChange={(e) => setForm({ ...form, rating_threshold: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n} style={{ background: "hsl(var(--background))" }}>{n} star{n > 1 ? "s" : ""}</option>
                  ))}
                </select>
                {/*
                  Spelled out because this setting used to do a second thing
                  nobody was told about: below it, the guest was never shown the
                  Google link. An operator who set it to 4 to get more alerts
                  was, without knowing, switching off four-star reviews.
                */}
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Sets when we page you, nothing else. Every guest is shown your
                  Google link either way.
                </p>
              </div>
              {formError && <p className="text-sm" style={{ color: "var(--error-text)" }} role="alert">{formError}</p>}
              <button onClick={save} disabled={saving}
                className="w-full py-3.5 rounded-2xl font-black flex items-center justify-center gap-2 disabled:opacity-60"
                style={{ background: GOLD, color: "var(--text-primary)" }}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {savedAt && !saving ? "Saved" : "Save settings"}
              </button>

              {/* Prove the alert reaches a phone before the restaurant relies on
                  it. Save first: it uses the saved email and phone. */}
              <div className="pt-4" style={{ borderTop: "1px solid var(--card-edge)" }}>
                <button onClick={sendTest} disabled={testAlert === "sending"}
                  className="w-full py-3 rounded-2xl font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ background: "hsl(var(--secondary))", color: "var(--text-primary)" }}>
                  {testAlert === "sending" ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertTriangle className="w-4 h-4" />}
                  Send a test alert
                </button>
                {testAlert && testAlert !== "sending" && (
                  <div className="mt-3 text-sm space-y-1" role="status">
                    {[["Email", testAlert.email], ["Text", testAlert.sms]].filter(([, r]) => r).map(([label, r]) => (
                      <p key={label} style={{ color: r.ok ? "var(--money-owed)" : "var(--error-text)" }}>
                        {r.ok
                          ? `✓ ${label} sent to ${r.to}. Check it arrived.`
                          : `✗ ${label}: ${{
                            no_alert_email: "no alert email saved",
                            no_alert_phone: "no alert phone saved (optional)",
                            email_not_configured: "email isn't set up on the server",
                            sms_not_configured: "texting isn't set up on the server",
                            email_send_failed: "the email service refused it",
                            suppressed_outside_production: "test site: nothing is sent",
                            bad_phone_number: "that phone number isn't valid",
                            sms_send_failed: "the text service refused it",
                            daily_budget: "today's text limit is reached; try again tomorrow",
                          }[r.reason] || r.reason || "failed"}`}
                      </p>
                    ))}
                    {testAlert.email?.ok && (
                      <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        Not in your inbox within a minute? Check Spam, and mark it &ldquo;Not spam&rdquo;.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
  </>);
}
