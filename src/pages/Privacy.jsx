import { useEffect, useState } from "react";
import Seo from "@/components/Seo";
import { gpcEnabled, isOptedOut, setOptedOut } from "@/lib/privacyChoices";
const Section = ({ title, children }) => (
  <section className="space-y-3">
    <h2 className="text-xl font-bold text-foreground">{title}</h2>
    {children}
  </section>
);

const RETENTION_ROWS = [
  ["Guest display names", "30 days after session completion", 'Replaced with "[removed]" automatically'],
  ["Item claim associations", "30 days after session completion", "Claim lists cleared; item names/prices kept for host records"],
  ["Receipt images", "30 days after session completion", "Deleted from storage automatically"],
  ["Session totals & amounts", "Indefinitely (host's financial records)", "Retained in anonymized form"],
  ["Host account data (email, name)", "Until account deletion is requested", "Deleted upon verified request"],
  ["Analytics data", "90 days (rolling)", "Automatically purged"],
  ["Restaurant guest ratings, comments and opt-in emails", "While the restaurant's account is open", "Deleted when the restaurant closes its account or asks us to remove them"],
  ["Demo restaurant pages", "Up to 7 days", "Deleted automatically, with any ratings and contacts collected on them"],
  ["Financial documents uploaded by a restaurant", "90 days after upload, or sooner if the owner deletes them", "Original files deleted automatically; the figures the owner confirmed are kept"],
  ["Confirmed financial figures", "While the restaurant's account is open", "Deleted with the restaurant's account"],
  ["Groups (roommates, couples, trips): member names, expenses and payments", "While the group is in use", "Deleted at once when someone with the edit link deletes the group, or automatically after 18 months with no activity"],
  ["Group reminder email addresses", "Until the member stops the reminders, is removed from the group, or the group is deleted", "Deleted at once by the \"Stop these reminders\" link in every email; an address never confirmed is deleted after 7 days"],
  ["Group expense receipt photos", "While the expense exists", "Deleted 30 days after the expense is deleted, at once when the photo is removed, and with the group"],
  ["Group expense history and comments", "While the group is in use", "Deleted with the group; whoever keeps the books can delete any comment"],
  ["Group notification subscriptions", "Until the phone turns notifications off, the member is removed, or the group is deleted", "Deleted at once; also deleted when the notification service says the subscription no longer exists"],
  ["Bill history you chose to save to your account (your own share of each bill, its title, total and date)", "Until you turn it off or delete your account", "Removed at once when you tap \"Stop and remove it\", or with your account"],
  ["Subscription and billing records", "As long as tax and accounting law requires", "Kept by us and by Stripe"],
];

const COLLECTION_ROWS = [
  ["Identifiers", "Name, email address", "Yes — from hosts who create an account"],
  ["Guest / Session Data", "Self-entered display name used to claim items", "Yes — from guests (no account required)"],
  ["Receipt Images", "Photos of restaurant bills uploaded for AI parsing", "Yes — temporarily, see retention below"],
  ["Usage Data", "Pages visited, session interactions, device type", "Yes — via analytics (anonymized)"],
  ["Groups", "A group's name, the names its members are given, and the expenses and payments entered in it", "Yes — from whoever creates or edits the group. Members do not need an account, and we never contact a member unless they ask us to (see Group reminder emails)"],
  ["Group reminder emails", "An email address, typed in by the group member it belongs to, and when they confirmed it", "Yes — only from the member themselves, and used only after they confirm it from their inbox. Never shown to anyone else in the group, including whoever keeps the books"],
  ["Group notifications", "For a phone that turned on notifications in a group: the address the phone's notification service gave it (Google, Mozilla, Apple or Microsoft), the phone's public encryption key, and which member it is", "Yes — only from that phone, when the person taps Turn on. Messages are encrypted so only that phone can read them; the notification service sees only that a message was sent"],
  ["Group receipt photos, comments and edit history", "A photo of a receipt attached to a group expense, comments members write on an expense, and a record of each change (what changed, and which member the phone said it was)", "Yes — photos from whoever keeps the books, comments from any member with the group's link. Photos are stored privately and shown only through links that expire after five minutes, to people who can open the group"],
  ["Payments between diners", "Card numbers, bank details", "No — diners pay each other directly through Venmo / Cash App / Zelle / PayPal"],
  ["Subscription Billing", "Plan, subscription status, billing address, Stripe customer and subscription IDs", "Yes — from restaurants and Pro subscribers. Card numbers are entered on Stripe's pages and never reach us"],
  ["Restaurant Guest Feedback", "Star rating, what went wrong, optional comment, table and server", "Yes — from guests at a restaurant that uses BillTap, on that restaurant's behalf"],
  ["Restaurant Guest Contacts", "Email address a guest chooses to leave with a rating or to hear from the restaurant", "Yes — optional, on the restaurant's behalf. Never required to pay, split or review"],
  ["Restaurant Account Data", "Restaurant name, owner name, email, phone, alert email address", "Yes — from restaurants that sign up, request a demo or start a trial"],
  ["Financial Documents", "P&L statements, payroll reports and bank exports a restaurant uploads for Financial Intelligence", "Yes — only from restaurants on a plan that includes it. These can contain employee names and pay"],
];

const TableHead = ({ cols }) => (
  <thead className="bg-surface text-muted-foreground font-semibold">
    <tr>
      {cols.map((c) => (
        <th key={c} className="text-left px-4 py-3 border-b border-border">{c}</th>
      ))}
    </tr>
  </thead>
);

/**
 * "Your privacy choices": the CCPA opt-out of sale or sharing, for a browser
 * that does not send Global Privacy Control. Read after mount, because the
 * choice lives in this browser's storage and the prerendered page has none.
 */
const PrivacyChoices = () => {
  const [state, setState] = useState({ ready: false, gpc: false, optedOut: false, failed: false });

  useEffect(() => {
    setState({ ready: true, gpc: gpcEnabled(), optedOut: isOptedOut(), failed: false });
    // Footers link to /privacy#privacy-choices; a client-side navigation does
    // not scroll to a hash on its own.
    if (window.location.hash === "#privacy-choices") {
      requestAnimationFrame(() => document.getElementById("privacy-choices")?.scrollIntoView({ block: "start" }));
    }
  }, []);

  const choose = (optOut) => {
    const saved = setOptedOut(optOut);
    setState((s) => ({ ...s, optedOut: saved ? optOut : s.optedOut, failed: !saved }));
  };

  const covered = state.gpc || state.optedOut;
  return (
    <div id="privacy-choices" className="mt-4 rounded-lg border border-border p-4 scroll-mt-6">
      <h3 className="font-semibold text-foreground">Your privacy choices</h3>
      <p className="mt-1 text-sm">
        Opting out stops this browser loading Google Analytics and the Meta Pixel on BillTap, so no page
        views from it are shared with Meta. It is remembered in this browser only; opt out again on each
        browser or device you use.
      </p>
      {state.ready && (
        <div className="mt-3 text-sm" aria-live="polite">
          {state.gpc ? (
            <p className="text-foreground">
              Your browser is sending Global Privacy Control, so you are already opted out. Nothing else to do.
            </p>
          ) : (
            <>
              <p className="text-foreground">
                {covered ? "You have opted out on this browser." : "You have not opted out on this browser."}
              </p>
              <button
                type="button"
                onClick={() => choose(!state.optedOut)}
                className="mt-2 inline-flex items-center rounded-md border border-border px-3 py-1.5 font-medium text-foreground hover:bg-surface"
              >
                {state.optedOut ? "Opt back in" : "Do not sell or share my personal information"}
              </button>
            </>
          )}
          {state.failed && (
            <p className="mt-2 text-destructive">
              This browser would not let us save the choice (private browsing or blocked site data). Turn on
              Global Privacy Control, or email privacy@billtap.app.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const Privacy = () => (
  <div className="min-h-screen bg-background px-5 py-16">
    <Seo
      path="/privacy"
      title="Privacy Policy | BillTap"
      description="What BillTap collects, how long it is kept, and how it is deleted. Includes the full data retention schedule."
    />
    <div className="max-w-2xl mx-auto">
      <a href="/" className="text-primary text-sm font-medium mb-8 block hover:underline">← Back to BillTap</a>
      <h1 className="text-4xl font-black text-foreground mb-2">Privacy Policy</h1>
      <p className="text-muted-foreground text-sm mb-2">Last updated: December 11, 2026</p>
      <p className="text-muted-foreground text-sm mb-10">
        This policy applies to BillTap, operated by C&amp;H Consulting Services, LLC (&ldquo;we&rdquo;, &ldquo;us&rdquo;), and describes how we collect, use, retain, and delete personal information in compliance with the California Consumer Privacy Act (CCPA) and other applicable privacy laws.
      </p>

      <div className="space-y-10 text-muted-foreground leading-relaxed text-[15px]">

        <Section title="1. Information We Collect">
          <p>We collect the following categories of personal information:</p>
          <div className="overflow-x-auto mt-2" tabIndex={0} role="region" aria-label="Information we collect (scrolls sideways)">
            <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
              <TableHead cols={["Category", "Examples", "Collected?"]} />
              <tbody className="divide-y divide-border">
                {COLLECTION_ROWS.map(([cat, ex, col]) => (
                  <tr key={cat}>
                    <td className="px-4 py-3 font-medium text-foreground">{cat}</td>
                    <td className="px-4 py-3 text-muted-foreground">{ex}</td>
                    <td className="px-4 py-3">{col}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="2. How We Use Your Information">
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Providing the service</strong> — processing receipt images, creating bill-split sessions, and enabling guests to claim items.</li>
            <li><strong>AI receipt parsing</strong> — uploaded receipt images are sent to an AI provider solely to extract line-item data. They are not used to train models.</li>
            <li><strong>Restaurant guest recovery</strong> — when a guest rates a visit at a restaurant that uses BillTap, the rating, comment and any email they leave are passed to that restaurant. A low rating is emailed to the restaurant right away so a manager can respond.</li>
            <li><strong>Restaurant guest lists</strong> — an email a guest chooses to leave is added to that restaurant&apos;s list. The restaurant decides how to use it. BillTap does not email, text or market to a restaurant&apos;s guests, and does not use the list for anything else.</li>
            <li><strong>Financial Intelligence</strong> — documents a restaurant uploads are sent to an AI provider to read the figures into a draft the owner confirms. They are used only to produce that restaurant&apos;s own reports.</li>
            <li><strong>Billing</strong> — keeping track of who is on which plan, and sending subscription receipts and notices.</li>
            <li><strong>Analytics</strong> — anonymized usage data helps us understand how the app is used and improve features.</li>
            <li><strong>Measuring our own advertising</strong> — our marketing pages load Google Analytics and the Meta Pixel so we can tell which ads bring visitors. The Meta Pixel is not loaded on the signed-in app, on a split, or on any restaurant&apos;s guest page. If your browser sends the Global Privacy Control signal, or you opt out under <a href="#privacy-choices" className="text-primary hover:underline">Your privacy choices</a>, neither Google Analytics nor the Meta Pixel is loaded at all.</li>
            <li><strong>Security</strong> — rate-limiting and abuse prevention.</li>
            <li><strong>Legal compliance</strong> — retaining records we are required to keep by law.</li>
          </ul>
          <p className="mt-2">We do <strong>not</strong> sell your data, build advertising profiles from what you do in the app, or use guest feedback, guest emails or financial documents for anything beyond operating BillTap for you or for the restaurant you visited.</p>
        </Section>

        <Section title="3. Data Retention">
          <p>We apply the following retention schedule:</p>
          <div className="overflow-x-auto mt-2" tabIndex={0} role="region" aria-label="Data retention schedule (scrolls sideways)">
            <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
              <TableHead cols={["Data Type", "Retention Period", "What Happens After"]} />
              <tbody className="divide-y divide-border">
                {RETENTION_ROWS.map(([type, period, after]) => (
                  <tr key={type}>
                    <td className="px-4 py-3 font-medium text-foreground">{type}</td>
                    <td className="px-4 py-3 text-muted-foreground">{period}</td>
                    <td className="px-4 py-3">{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Automated cleanup runs nightly. The 30-day clock starts when a session reaches <em>completed</em> status.</p>
          <p className="mt-3 text-sm text-muted-foreground">On your own phone, BillTap also keeps the groups you have opened, the last copy of each one (so it can be read with no signal), expenses added with no signal until they are sent, and the people and budget choices you make on the People and Spending screens. These stay in your browser&apos;s storage, are never sent to us except to add those expenses, and are removed when you clear this site&apos;s data.</p>
        </Section>

        <Section title="4. Guests of a restaurant that uses BillTap">
          <p>
            When you rate a visit from a code on a restaurant&apos;s table or counter, BillTap is collecting that
            rating, your comment and any email address you choose to leave <strong>for that restaurant</strong>.
            The restaurant receives them and is responsible for how it uses them. Leaving an email is always
            optional, and you are offered the same link to the restaurant&apos;s public review page whatever you
            rate.
          </p>
          <p>
            To have your rating, comment or email removed, ask the restaurant or email{" "}
            <a href="mailto:privacy@billtap.app" className="text-primary hover:underline">privacy@billtap.app</a>
            {" "}with the restaurant&apos;s name and we will remove them and tell the restaurant.
          </p>
        </Section>

        <Section title="5. Your Privacy Rights (CCPA)">
          <p>If you are a California resident, you have the following rights under the CCPA:</p>
          <ul className="list-disc pl-5 space-y-2 mt-2">
            <li><strong>Right to Know</strong> — You may request disclosure of the categories and specific pieces of personal information we have collected about you. If you have an account, you can also get a copy yourself at any time: <strong>Profile → Download my data</strong> (see section 6).</li>
            <li><strong>Right to Delete</strong> — You may request deletion of personal information we hold about you, subject to legal exceptions.</li>
            <li><strong>Right to Correct</strong> — You may request correction of inaccurate personal information.</li>
            <li><strong>Right to Opt-Out of Sale or Sharing</strong> — We do <strong>not</strong> sell personal information. Our marketing pages do send page-view events to Meta to measure our own ads, which California law can treat as &ldquo;sharing&rdquo;. You can opt out of that below, or by turning on Global Privacy Control in your browser.</li>
            <li><strong>Right to Non-Discrimination</strong> — Exercising any of these rights will not result in denial of service.</li>
          </ul>
          <p className="mt-3">
            To exercise any right, email{" "}
            <a href="mailto:privacy@billtap.app" className="text-primary hover:underline">privacy@billtap.app</a>
            {" "}with the subject line <em>&ldquo;Privacy Request&rdquo;</em>. We will respond within <strong>45 days</strong> as required by the CCPA.
          </p>
          <PrivacyChoices />
        </Section>

        <Section title="6. Downloading & Deleting Your Data">
          <p>
            <strong>Download a copy.</strong> Signed in, tap <strong>Profile → Download my data</strong> for one file
            (JSON, readable in any text editor) of everything tied to your account: your account and plan, any
            restaurants you own, the bills you hosted or saved, every group you created or saved with all of its
            expenses and payments, and our audit records of your own actions. It is made on request, sent only to
            you, and never includes keys, passwords or other secrets. You can download it as often as you like,
            including just before deleting your account.
          </p>
          <p className="mt-3">Registered hosts can delete their account at any time from the app&apos;s profile settings. Upon deletion:</p>
          <ul className="list-disc pl-5 space-y-1 mt-2">
            <li>Your account, email and plan are permanently removed, and any paid subscription is cancelled.</li>
            <li>Any demo pages you created are deleted outright, along with the ratings and contacts collected on them.</li>
            <li>
              Bills you hosted are <strong>unlinked from you</strong> rather than deleted. A split is a shared
              record of what several people each paid, so erasing one would erase other diners&apos; records too.
              Guest names and item claims are removed from every split after 30 days regardless.
            </li>
            <li>
              We keep our payment audit records, with your identity removed from them. They are how a disputed
              payment is resolved, and we are required to be able to answer that question.
            </li>
            <li>Deletion is irreversible.</li>
          </ul>
          <p className="mt-2">
            Two honest caveats. If your account still owns a restaurant, we will ask you to cancel or transfer it
            first — deleting it would take its QR codes down mid-service for a business that has not asked for
            that. And encrypted backups written before your request expire on their own schedule rather than
            being rewritten; nothing is restored from them except to recover from an outage.
          </p>
          <p className="mt-2">
            You may also email{" "}
            <a href="mailto:privacy@billtap.app" className="text-primary hover:underline">privacy@billtap.app</a>
            {" "}to request deletion if you cannot access your account.
          </p>
        </Section>

        <Section title="7. Data Sharing & Third Parties">
          <p>We share data only as strictly necessary to operate BillTap:</p>
          <ul className="list-disc pl-5 space-y-2 mt-2">
            <li><strong>The restaurant you visited</strong> — receives the rating, comment and any email you left there.</li>
            <li><strong>AI providers (Google, Anthropic)</strong> — receipt images are sent to Google or Anthropic to be read, and, for Financial Intelligence, uploaded financial documents are sent to Anthropic. They are sent for reading only and are not used to train models.</li>
            <li><strong>Stripe</strong> — processes subscription payments and holds the card details. We receive the subscription status and billing address, never the card number.</li>
            <li><strong>Email and text delivery (Postmark, Resend, Twilio)</strong> — send alert emails, monthly reports and sign-in links, text low-rating alerts to the restaurant when it has asked for them, and send weekly group reminders to members who asked for them.</li>
            <li><strong>Analytics and ad measurement</strong> — anonymized usage data is sent to Google Analytics; on marketing pages only, page-view events are sent to Meta.</li>
            <li><strong>Error monitoring (Sentry)</strong> — receives crash reports so we can fix faults.</li>
            <li><strong>Hosting infrastructure (Cloudflare, Supabase)</strong> — serves the app and stores the data.</li>
            <li><strong>Push notification services (Google, Mozilla, Apple, Microsoft)</strong> — when a phone has turned on notifications for a group, we hand an encrypted message to the service that phone uses. The service cannot read it; it learns that a message was sent to that phone.</li>
            <li><strong>Exchange rates (Frankfurter, European Central Bank reference rates)</strong> — when you add a group expense in another currency, our server asks for that day&apos;s rate. Only the two currency codes are sent: no amounts, names or anything about you.</li>
            <li><strong>Bot protection (Cloudflare Turnstile)</strong> — when switched on, the receipt scanner and the restaurant contact form ask Cloudflare to check that the request comes from a real browser. Cloudflare receives browser signals and your IP address for that check only.</li>
          </ul>
          <p className="mt-2">We do <strong>not</strong> sell, rent, or trade personal information with any third party for commercial purposes.</p>
        </Section>

        <Section title="8. Children's Privacy">
          <p>BillTap is not directed to children under 13. We do not knowingly collect personal information from children. If you believe a child has provided us with personal information, contact us and we will delete it promptly.</p>
        </Section>

        <Section title="9. Security">
          <p>
            We use industry-standard security measures including encrypted connections (HTTPS/TLS), access controls, and automated data minimization. No system is 100% secure — if you believe your data has been compromised, contact us immediately at{" "}
            <a href="mailto:security@billtap.app" className="text-primary hover:underline">security@billtap.app</a>.
          </p>
        </Section>

        <Section title="10. Changes to This Policy">
          <p>We may update this policy to reflect changes in our practices or legal requirements. We will post the revised policy with an updated date at the top. Continued use of BillTap after changes constitutes acceptance of the updated policy.</p>
        </Section>

        <Section title="11. Contact Us">
          <p>For any privacy questions or to exercise your rights:</p>
          <div className="mt-3 p-4 bg-surface rounded-xl text-sm space-y-1">
            <p><strong>BillTap</strong></p>
            <p>Email: <a href="mailto:privacy@billtap.app" className="text-primary hover:underline">privacy@billtap.app</a></p>
            <p>Response time: within 45 days of verified request</p>
          </div>
        </Section>

      </div>
    </div>
  </div>
);

export default Privacy;