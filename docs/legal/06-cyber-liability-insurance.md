# Cyber Liability Insurance — buying checklist (internal)

You don't write this document; you **buy a policy** and keep its Certificate of Insurance (COI) on file. Restaurants, franchise groups, and Stripe/partners may ask for the COI, and the MSA (§7) promises coverage of at least $[1M].

## Why BillTap needs it
You handle payment flows (via Stripe), guest contact info, receipt images, and send SMS/email on restaurants' behalf. A breach, an AI mis-charge, or a TCPA text complaint could mean notification costs, regulatory fines, and customer claims.

## Coverage to ask for
| Coverage | Type | Suggested limit (early-stage SaaS) |
|---|---|---|
| Data breach response (forensics, notification, credit monitoring, PR, legal) | First-party | $1M |
| Business interruption / system failure | First-party | $250k–$1M |
| Cyber extortion / ransomware | First-party | $500k–$1M |
| Funds transfer / social engineering fraud | First-party | $100k–$250k (often sublimited) |
| Network security & privacy liability | Third-party | $1M |
| Regulatory defense & fines (CCPA, state AGs, GDPR) | Third-party | $1M (sublimit) |
| PCI-DSS fines & assessments | Third-party | $100k–$250k |
| Media liability (content, reviews pages) | Third-party | $1M |
| **Tech E&O** (bad split math, outage harms a restaurant) | Third-party | $1M — **bundle with cyber** |

Also consider: General Liability ($1M/$2M) and, later, D&O.

## Policy details to check
- Covers **subprocessor/vendor breaches** (Supabase, Cloudflare, Stripe, AI providers).
- **TCPA / wrongful-collection** exclusion — many policies exclude it; ask for carve-back or separate coverage since you send SMS.
- Retention (deductible) $2.5k–$10k; retroactive date = company start.
- Claims-made basis; consent-to-settle terms; war/state-actor exclusion wording.
- Ability to add customers as **additional insureds** and issue COIs quickly.

## What underwriters will ask (have these ready)
MFA on email, GitHub, Supabase, Cloudflare, Stripe; backups; no stored card data (Stripe handles PCI); encryption; incident response plan; security contact (security@billtap.app); revenue and record counts.

## Where to get quotes
Startup-focused brokers/carriers such as Vouch, Embroker, Coalition, At-Bay, Corvus, or The Hartford/Chubb through an independent broker. Expect roughly $1.5k–$5k/yr for a $1M cyber + tech E&O bundle at early-stage revenue (quotes vary widely).

## After you buy
- Save COI to `[shared drive]/legal/insurance/`.
- Fill the `$[1,000,000]` placeholder in MSA §7 with the actual limit.
- Calendar the renewal date.
