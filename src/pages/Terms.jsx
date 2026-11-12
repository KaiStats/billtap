import Seo from "@/components/Seo";

/*
 * These terms have to describe what is actually sold. They used to describe
 * "a bill-splitting tool" and nothing else, while /restaurants sold three
 * monthly plans with a trial. Every mechanic stated below is what the code
 * does:
 *
 *   - Restaurant trial: 30 days, no card, once per restaurant, and the
 *     subscription cancels at trial end if no card was added
 *     (worker/routes/create-checkout.js).
 *   - Diner Pro trial: 14 days for a first subscription
 *     (worker/routes/create-pro-checkout.js).
 *   - Cancel: "Manage billing or cancel" on the dashboard opens Stripe's
 *     portal (/api/billing-portal).
 *   - Finance originals are deleted after 90 days (FINANCE_FILE_RETENTION_DAYS).
 *
 * Prices are deliberately not repeated here: the page that sells a plan states
 * its price, and a second copy in a legal document is the copy that goes stale.
 *
 * The commercial commitments here were confirmed by the owner on 2026-11-10:
 * no partial-month refunds, 30 days' email notice of a price change, a
 * 12-month liability cap, and Nevada law with Clark County courts. Worth a
 * lawyer's read all the same; there is no arbitration clause.
 */

const ENTITY = "C&H Consulting Services, LLC";

const Section = ({ title, children }) => (
  <section>
    <h2 className="text-2xl font-bold text-foreground mb-3">{title}</h2>
    <div className="space-y-3">{children}</div>
  </section>
);

const Mail = ({ to = "hello@billtap.app" }) => (
  <a href={`mailto:${to}`} className="text-primary hover:underline">{to}</a>
);

const Terms = () => (
  <div className="min-h-screen bg-background px-5 py-16">
    <Seo
      path="/terms"
      title="Terms of Service | BillTap"
      description="The terms for BillTap: free bill splitting for diners, and restaurant subscriptions including trials, billing, renewal and cancellation."
    />
    <div className="max-w-2xl mx-auto">
      <a href="/" className="text-primary text-sm font-medium mb-8 block hover:underline">← Back to BillTap</a>
      <h1 className="text-4xl font-black text-foreground mb-4">Terms of Service</h1>
      <p className="text-muted-foreground text-sm mb-10">Last updated: November 12, 2026</p>
      <div className="space-y-8 text-muted-foreground leading-relaxed">
        <Section title="1. Who we are, and accepting these terms">
          <p>
            BillTap is operated by {ENTITY} (&ldquo;BillTap&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;).
            By using BillTap you agree to these terms. If you use BillTap on behalf of a restaurant or
            other business, you are agreeing for that business and confirm you are allowed to. If you
            do not agree, please do not use the service.
          </p>
        </Section>

        <Section title="2. The service">
          <p>BillTap has two parts:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Bill splitting for diners.</strong> Photograph a receipt, share a code, and each
              person claims what they ordered. Splitting is free. An optional paid plan, Pro, adds
              extra features.
            </li>
            <li>
              <strong>BillTap for Restaurants.</strong> A paid subscription for restaurants: guest
              ratings from a code on the table or counter, an email alert (and a text alert, if the restaurant adds a phone number) to the restaurant when a
              rating is low, a link for every guest to the restaurant&apos;s Google listing, an opt-in
              guest email list, a monthly report and, on some plans, Financial Intelligence, which
              turns financial documents the restaurant uploads into monthly figures.
            </li>
          </ul>
          <p>
            You agree to use BillTap only for lawful purposes and not to misuse it, interfere with it,
            or try to access data that is not yours.
          </p>
        </Section>

        <Section title="3. Accounts">
          <p>
            Guests can join a split or leave a rating without an account. Starting your own split
            history, subscribing to Pro, or running a restaurant on BillTap needs an account, which
            is created the first time you sign in with your email or Google. You are responsible for
            activity on your account and for keeping access to your email secure.
          </p>
        </Section>

        <Section title="4. Restaurant subscriptions">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Plans and prices.</strong> Plans are billed monthly at the price shown on{" "}
              <a href="/restaurants" className="text-primary hover:underline">billtap.app/restaurants</a>{" "}
              and at checkout when you subscribe. Additional rooms or locations are billed per month
              at the price shown when you add them. Prices are in US dollars and exclude any tax we
              are required to collect.
            </li>
            <li>
              <strong>Free trial.</strong> A restaurant&apos;s first subscription starts with a 30-day
              free trial. No card is required to start it. If no payment method has been added when
              the trial ends, the subscription ends and nothing is charged. If a payment method is on
              file, the first monthly charge is taken when the trial ends. The trial is offered once
              per restaurant.
            </li>
            <li>
              <strong>Renewal.</strong> After the trial, a subscription renews automatically each
              month and the payment method on file is charged the then-current price until you
              cancel.
            </li>
            <li>
              <strong>Cancelling.</strong> There is no contract and no cancellation fee. Cancel from
              &ldquo;Manage billing or cancel&rdquo; on your dashboard, or by contacting us at{" "}
              <Mail /> or (702) 844-0938. Cancelling stops future charges; your plan stays active
              until the end of the period you have already paid for.
            </li>
            <li>
              <strong>Refunds.</strong> Charges already taken are not refunded for a partial month,
              except where the law requires it. If you believe you were charged in error, tell us
              and we will put it right.
            </li>
            <li>
              <strong>Price changes.</strong> If we change the price of your plan, we will email the
              account owner at least 30 days before the new price applies. You can cancel before it
              does.
            </li>
            <li>
              <strong>Failed payments.</strong> If a charge fails and is not resolved, the
              subscription may be cancelled and the restaurant&apos;s codes and dashboard may stop
              working until it is resubscribed.
            </li>
          </ul>
        </Section>

        <Section title="5. Pro for diners">
          <p>
            Pro is an optional subscription billed monthly or yearly at the price shown at checkout.
            A first Pro subscription may include a free trial of the length shown at checkout. Pro
            renews automatically until cancelled. Cancel at any time from &ldquo;Manage Pro billing or
            cancel&rdquo; on your profile, or by emailing <Mail />.
          </p>
        </Section>

        <Section title="6. Payments">
          <p>
            Subscription payments are processed by Stripe. Card details are entered on Stripe&apos;s
            pages and are never sent to or stored by BillTap.
          </p>
          <p>
            BillTap does not process, hold or move money between diners, or between diners and a
            restaurant. Diners pay each other through apps such as Venmo, Cash App or Zelle, and pay
            the restaurant the way they always have. Those payments are between the people involved
            and their payment provider, and BillTap is not a party to them.
          </p>
        </Section>

        <Section title="7. Restaurant responsibilities">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Your guests&apos; data.</strong> Ratings, comments and email addresses that guests
              give at your restaurant are collected by BillTap on your behalf. You decide how to use
              your guest list and are responsible for using it lawfully, including sending only email
              that guests agreed to receive and honoring unsubscribe requests. BillTap does not send
              marketing to your guests.
            </li>
            <li>
              <strong>Reviews.</strong> Every guest is offered the same link to your public review
              listing, whatever they rated. You agree not to use BillTap to hide that link from
              unhappy guests or to offer anything in exchange for a review.
            </li>
            <li>
              <strong>Financial documents.</strong> You confirm you have the right to upload the
              documents you give us. Figures are extracted with the help of AI and shown to you as a
              draft; nothing counts until you confirm it. Financial Intelligence is a reporting tool
              and not accounting, tax, legal or financial advice. Original files are deleted 90 days
              after upload; the figures you confirmed are kept while your account is open.
            </li>
          </ul>
        </Section>

        <Section title="8. Receipt scanning and AI">
          <p>
            Receipts and financial documents are read by an AI model. It can misread an item, a price
            or a total. Check the result before relying on it: the person splitting a bill should
            confirm the items and total, and a restaurant should confirm extracted figures.
          </p>
        </Section>

        <Section title="9. Privacy">
          <p>
            Our <a href="/privacy" className="text-primary hover:underline">Privacy Policy</a> explains
            what we collect, how long we keep it, and how to have it deleted. It is part of these
            terms.
          </p>
        </Section>

        <Section title="10. Intellectual property">
          <p>
            BillTap, its software and its content are owned by {ENTITY}. You may not copy, modify or
            distribute them without permission. What you upload stays yours; you give us permission to
            store and process it only to provide the service to you.
          </p>
        </Section>

        <Section title="11. Ending or suspending service">
          <p>
            You can stop using BillTap and delete your account at any time. We may suspend or end
            access for an account that breaks these terms, puts other users at risk, or has an unpaid
            subscription. If we end a paid subscription for a reason other than a breach of these
            terms, we will refund the unused part of the period you have paid for.
          </p>
        </Section>

        <Section title="12. Disclaimers and limitation of liability">
          <p>
            BillTap is provided &ldquo;as is&rdquo;. We do not promise that it will be uninterrupted or
            error-free, that every alert will arrive in time to act on, or that using it will produce
            any particular rating, review or revenue result.
          </p>
          <p>
            To the extent the law allows, we are not liable for indirect, incidental or consequential
            damages, and our total liability for any claim relating to the service is limited to the
            amount you paid us in the 12 months before the claim arose. Nothing in these terms limits
            liability that cannot be limited by law.
          </p>
        </Section>

        <Section title="13. Governing law and disputes">
          <p>
            These terms are governed by the laws of the State of Nevada, without regard to its
            conflict-of-law rules. Any dispute relating to BillTap or these terms will be brought
            in the state or federal courts located in Clark County, Nevada, and you and we agree to
            the jurisdiction of those courts. Please contact us first: most problems are settled
            with one email or phone call.
          </p>
        </Section>

        <Section title="14. Changes to these terms">
          <p>
            We may update these terms. The date at the top shows the latest version, and for changes
            that materially affect a paid subscription we will email the account owner before they
            take effect. Continuing to use BillTap after a change means you accept it.
          </p>
        </Section>

        <Section title="15. Contact">
          <p>
            {ENTITY}. Email <Mail /> or call (702) 844-0938.
          </p>
        </Section>
      </div>
    </div>
  </div>
);

export default Terms;
