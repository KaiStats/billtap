/**
 * The page's <Seo> tags, structured data and its stylesheet.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */

import Seo from "@/components/Seo";
import { FAQ, PLANS } from "./content";

export default function PageHead() {
  return (
    <>
      <Seo
        path="/restaurants"
        title="Guest Recovery for Restaurants: Catch Unhappy Guests Before They Leave | BillTap"
        description="A low rating emails your manager the table and what went wrong, often while the guest is still there. No review gating. 30-day free trial, from $149/month."
        // ?v= because Facebook, LinkedIn and Slack cache a preview by image URL.
        // Bump it whenever scripts/build-brand-images.mjs redraws this card.
        image="https://billtap.app/img/og-restaurants.png?v=3"
        schema={[
          {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "BillTap for Restaurants",
            applicationCategory: "BusinessApplication",
            operatingSystem: "Web",
            description: "Guest bill-splitting that captures Google reviews and customer contact info at the moment of payment, with a real-time alert to owners on low ratings.",
            url: "https://billtap.app/restaurants",
            /**
             * The price is per month, and the markup did not say so.
             *
             * ── What a crawler read before ──────────────────────────────────
             *
             * `price: "149"` with no unit is a one-time purchase. Google has
             * no way to know this is a subscription, so a rich result could
             * present BillTap as a $149 product rather than $149/month — which
             * is both wrong and, for an operator comparing it against Podium's
             * monthly pricing, wrong in the direction that loses the click.
             *
             * UnitPriceSpecification with unitCode "MON" (the UN/CEFACT code
             * for month) plus billingDuration/billingIncrement is the
             * standard way to state a recurring charge. `price` is kept on the
             * Offer itself because consumers that ignore priceSpecification
             * still need a number.
             *
             * ── The trial is deliberately not a second $0 price ─────────────
             *
             * A zero-priced UnitPriceSpecification for the 30 days would be
             * defensible markup and a bad idea: it invites a rich result
             * reading "$0", which is a promise this product does not make past
             * two weeks. `eligibleDuration` was previously carrying the trial
             * and that is a misuse — it describes how long the *offer* stays
             * open, not how long it is free. The trial belongs in the offer
             * description, where it cannot be rendered as the price.
             *
             * ── What is NOT here, on purpose ────────────────────────────────
             *
             * No aggregateRating and no review. Schema.org will happily accept
             * both, an audit of this site flagged the absence of ratings, and
             * BillTap has no customers yet — so any number there would be
             * invented. Fabricated review markup is also precisely what earns
             * a Google manual action. It goes in when a real restaurant says a
             * real thing.
             */
            // One Offer per plan, built from the PLANS the page renders, so
            // the markup cannot name a price the pricing block does not.
            offers: PLANS.map((p) => ({
              "@type": "Offer",
              name: p.name,
              price: String(p.price),
              priceCurrency: "USD",
              url: "https://billtap.app/restaurants",
              availability: "https://schema.org/InStock",
              description:
                "$" + p.price + " per month after a 30-day free trial. No card required to start, no contract, cancel anytime.",
              priceSpecification: {
                "@type": "UnitPriceSpecification",
                price: p.price + ".00",
                priceCurrency: "USD",
                unitCode: "MON",
                unitText: "month",
                billingDuration: 1,
                billingIncrement: 1,
              },
              seller: {
                "@type": "Organization",
                name: "BillTap",
                url: "https://billtap.app",
              },
              // Venmo, Cash App and Zelle are US-only rails and the phone
              // number is a US line, so the service genuinely is US-only.
              // Saying so keeps it out of results it cannot serve.
              areaServed: { "@type": "Country", name: "US" },
            })),
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            // Built from the same FAQ constant the page renders, so the markup
            // cannot drift from what a visitor actually reads.
            mainEntity: FAQ.map(({ q, a }) => ({
              "@type": "Question",
              name: q,
              acceptedAnswer: { "@type": "Answer", text: a },
            })),
          },
        ]}
      />
      <style>{`

        /* BillTap 2.0 (Figma 28/30): headings in the app's display face, bold,
           where they were Instrument Serif. One type system across the diner
           app, the owner dashboard and this page. */
        .font-display { font-family: var(--font-display); font-weight: 700; letter-spacing: -0.025em; }
        .font-body    { font-family: 'Inter Tight', system-ui, sans-serif; }
        .font-mono    { font-family: 'JetBrains Mono', ui-monospace, monospace; }

        /*
          Eyebrow / micro-label: the one place we use caps + wide tracking.

          12px on a phone, 10px from the sm breakpoint up. Ten was chosen for a desktop
          canvas and carried straight down: on a 390px screen the hero's label
          — "Guests split the bill free — you get the reviews", the first line
          of copy an owner reads — wrapped onto two lines at a size that is
          hard work in a dim restaurant. Caps and .2em tracking cost legibility
          on top of the size, which is why this is the one label that needs the
          bump rather than a site-wide change.

          Tracking eases slightly with it. At 12px, .2em is enough to break a
          short phrase into something you read letter by letter.
        */
        /*
          BillTap 2.0: the page is paper white like the rest of the app. A part
          that is a photograph — the hero, the image band, the "Perfect for"
          card — keeps the black surface it was designed on, and this is the
          one switch for it: the same tokens every colour on the page reads,
          given their light-on-dark values. Text that sits on a photo never
          has to know which surface it is on.
        */
        .rst-ink {
          background-color: #0b0b0d; color: #f5f5f4;
          --text-primary: #f5f5f4;
          --text-secondary: rgba(245,245,244,.72);
          --text-tertiary: rgba(245,245,244,.62);
          --text-placeholder: rgba(245,245,244,.45);
          --card-fill: rgba(255,255,255,.04);
          --card-edge: rgba(255,255,255,.1);
          --notice-text: #f0b429;
          --error-text: #ff6b6f;
          --money-owed: #3dd68c;
          --info-muted-foreground: 213 94% 72%;
        }
        .rst-eyebrow {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 12px; text-transform: uppercase; letter-spacing: .14em;
        }
        @media (min-width: 640px) {
          .rst-eyebrow { font-size: 10px; letter-spacing: .2em; }
        }

        .rst-grain::after {
          content: ''; position: absolute; inset: 0; pointer-events: none; opacity: .26;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='.5'/%3E%3C/svg%3E");
          mix-blend-mode: overlay;
        }

        /* One grade across every frame so fifteen separate renders read as one shoot. */
        .rst-grade { filter: saturate(.88) contrast(1.06) brightness(.94); }

        .rst-img { opacity: 0; transition: opacity .9s ease, transform 1.2s cubic-bezier(.16,1,.3,1); }
        .rst-img.is-loaded { opacity: var(--to, 1); }

        .rst-card {
          background: linear-gradient(168deg, var(--card-fill), var(--card-fill));
          border: 1px solid var(--card-edge);
          border-radius: 14px;
          transition: border-color .4s ease, transform .5s cubic-bezier(.16,1,.3,1);
        }
        .rst-card:hover { border-color: rgba(240,180,41,.28); }
        .rst-card:hover .rst-zoom { transform: scale(1.045); }

        .rst-cell:hover .rst-img { --to: .5; }

        .rst-rule { height:1px; border:0; background:linear-gradient(90deg,transparent,rgba(240,180,41,.4),transparent); }

        .rst-field {
          width:100%; background-color:var(--card-fill); border:1px solid var(--card-edge);
          border-radius:12px; padding:13px 15px; color:var(--text-primary); font-size:15px;
          transition:border-color .18s ease, background-color .18s ease;
        }
        .rst-field::placeholder { color:var(--text-tertiary); }
        .rst-field:focus { outline:none; border-color:rgba(240,180,41,.6); background-color:rgba(240,180,41,.06); }
        .rst-field:focus-visible { outline:2px solid rgba(240,180,41,.35); outline-offset:2px; }
        select.rst-field {
          appearance:none; -webkit-appearance:none; padding-right:38px; line-height:1.35;
          background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%23f5f5f4' stroke-opacity='.5' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
          background-repeat:no-repeat; background-position:right 14px center;
        }

        /*
          The product rail. Horizontal and snapping on a phone, an ordinary
          grid from 640px up where all three fit side by side.

          scroll-padding matches the section's own gutter so a snapped frame
          lands aligned with the heading above it rather than flush to the
          viewport edge. The scrollbar is hidden because this rail is swiped,
          not dragged, and a scrollbar under the frames reads as chrome — the
          content is still reachable by keyboard and by trackpad.
        */
        .rst-rail { scroll-snap-type: x mandatory; scroll-padding-left: 20px; -webkit-overflow-scrolling: touch; }
        .rst-rail > * { scroll-snap-align: start; flex: 0 0 76%; }
        .rst-rail::-webkit-scrollbar { display: none; }
        .rst-rail { scrollbar-width: none; }
        @media (min-width: 640px) {
          .rst-rail { scroll-snap-type: none; scroll-padding-left: 0; }
          .rst-rail > * { flex: initial; }
        }

        /*
          FAQ disclosure. The marker is drawn here rather than imported as an
          icon because it is two borders and a rotation, and this section is
          otherwise entirely free of JavaScript.

          list-style/::-webkit-details-marker are both cleared: Safari draws
          its own triangle from the shadow DOM and ignores the standard
          property, so removing one without the other leaves a stray triangle
          on exactly the browser most of these owners are holding.
        */
        .rst-faq { border-bottom: 1px solid var(--card-edge); padding-bottom: 14px; }
        .rst-faq > summary {
          cursor: pointer; list-style: none; padding: 12px 0;
          transition: color .2s ease;
        }
        .rst-faq > summary::-webkit-details-marker { display: none; }
        .rst-faq > summary:hover { color: var(--notice-text); }
        .rst-faq > summary:focus-visible { outline: 2px solid rgba(240,180,41,.45); outline-offset: 4px; border-radius: 6px; }
        .rst-faq-mark {
          width: 9px; height: 9px; border-right: 2px solid rgba(240,180,41,.75);
          border-bottom: 2px solid rgba(240,180,41,.75); transform: rotate(45deg);
          transition: transform .25s ease;
        }
        .rst-faq[open] > summary .rst-faq-mark { transform: rotate(-135deg); }
        @media (prefers-reduced-motion: reduce) { .rst-faq-mark { transition: none; } }

        @keyframes rst-kenburns { from { transform: scale(1.04); } to { transform: scale(1.13); } }
        .rst-kb { animation: rst-kenburns 28s ease-in-out infinite alternate; transform-origin: 62% 40%; }

        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior:auto; }
          .rst-kb { animation: none; }
          .rst-img { transition: none; }
        }
      `}</style>
    </>
  );
}
