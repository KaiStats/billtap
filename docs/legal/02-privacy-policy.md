# BillTap Privacy Policy

_Last updated: [DATE]_

This policy explains how [BillTap Inc.] ("BillTap") handles personal information on billtap.app and billtap.app/restaurants.

## 1. Our two roles
- **Controller** for diners using split links directly, hosts, and restaurant account holders.
- **Processor / service provider** for data a restaurant collects from its guests through BillTap (e.g., feedback, ratings, contact details). For that data, the restaurant's privacy policy applies and our [DPA](03-data-processing-agreement.md) governs our handling.

## 2. What we collect
| Category | Examples | From |
|---|---|---|
| Account | name, email, restaurant name, plan | hosts, restaurants |
| Bill data | receipt images, line items, claims, tips, split totals | hosts, restaurants, diners |
| Payment | payment status, last 4, Stripe IDs — **we never see or store full card numbers** | Stripe |
| Feedback & contact | ratings, comments, optional email/phone | diners (via restaurant) |
| Device & usage | IP, browser, pages, error logs | automatically |

## 3. How we use it
Run the Service (parse receipts, create sessions, process payments); send transactional messages and restaurant-requested alerts; prevent fraud and abuse; support and improve the product; comply with law. **We do not sell or share personal information for cross-context behavioral advertising, and AI providers may not train on your data.**

## 4. Subprocessors
| Vendor | Purpose |
|---|---|
| Stripe | payments, subscriptions |
| Supabase | database (US) |
| Cloudflare | hosting, CDN, security |
| Anthropic, Google (Gemini) | AI receipt parsing — no training on inputs |
| Postmark, Resend | transactional email |
| Twilio | SMS (only once a restaurant enables it) |
| Google Analytics | anonymized usage analytics |

We'll update this list before adding a subprocessor that handles restaurant guest data.

## 5. Retention
- Receipt images and split sessions: deleted ~30 days after a session closes (nightly job).
- Account data: until you delete your account.
- Payment and tax records: as long as law requires (typically 7 years), in Stripe and our ledger.
- Logs: up to [90] days.

## 6. Your rights
Depending on where you live (including California/CCPA-CPRA, other US state laws, and GDPR/UK GDPR), you may: access, correct, delete, or port your data; opt out of sale/sharing (we don't sell); limit use of sensitive data (we don't collect it); appeal a denial. We won't discriminate against you for exercising rights.

## 7. How to request deletion (or any other right)

**Account holders (hosts and restaurants) — instant self-serve:**
1. Sign in → **Profile / Settings → Delete account**.
2. Confirm. Your account, email, plan, and demo pages (with their ratings/contacts) are removed and any subscription is cancelled. This is irreversible.

**Everyone else (diners, or if you can't sign in):**
1. Email **privacy@billtap.app** with subject **"Privacy Request – Deletion"** (or Access / Correction).
2. Include: your email or phone used, the restaurant name and approximate date/time, and the last 4 of the card if you paid.
3. We verify identity by matching those details (we may email a confirmation link). Authorized agents need signed permission.
4. We confirm receipt within **10 days** and complete the request within **45 days** (one 45-day extension with notice if needed).
5. If you were a restaurant's guest, we'll also tell that restaurant, or forward your request to them where they control the data.

**What we can't delete:** records we must keep for tax, payment, fraud-prevention, or legal claims — these are restricted to that purpose and deleted when the obligation ends. Stripe keeps its own records under its privacy policy.

**Appeals:** reply to our decision with "Appeal" in the subject; we answer within 45 days. You can also contact your state attorney general or EU/UK data protection authority.

## 8. Security
TLS in transit, encryption at rest, least-privilege access, row-level database security, and responsible disclosure at security@billtap.app. No system is perfectly secure; we'll notify you of breaches as required by law.

## 9. International transfers
Data is stored in the United States. For EU/UK data we rely on Standard Contractual Clauses.

## 10. Children
Not directed to children under 13 (16 in the EU). We delete such data promptly when we learn of it.

## 11. Changes
We'll post updates here with a new date and notify account holders of material changes.

## 12. Contact
privacy@billtap.app · [BillTap Inc.], [ADDRESS]
