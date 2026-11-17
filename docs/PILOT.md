# Restaurant pilot

Plan step 4.4. A controlled pilot with 3 to 5 restaurants, run by the owner.
The rule: **write the success criteria down before the first venue goes live**,
so the pilot is judged against what was predicted, not explained afterwards.

## Before it starts

- [ ] Real-phone run of the whole journey (plan step 3.1): scan a receipt,
      claim, pay by Venmo, by Cash App and by Zelle, come back, host
      confirms. iPhone and Android. For Cash App, check that
      `cash.app/$tag/amount` opens the app with the amount filled in; for
      Venmo, that the note arrives. Fix anything found before a restaurant
      sees it.
- [ ] Spending limits set at Google AI, Anthropic and Twilio (step 1.1).
- [ ] `BACKUP_ENCRYPTION_KEY` set and one restore rehearsed (steps 2.7, 2.9).
- [ ] Sentry alert rules on the four cron monitors (step 2.2).
- [ ] Decide the offer: the standard 30-day trial, or a longer pilot term.
      Write it down and give every venue the same one.

## Choosing venues

Three to five, deliberately different, so one result does not stand for all:

| | Venue | Service style | Covers / week | Owner contact | Start date |
|---|---|---|---|---|---|
| 1 | | table / counter | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |

Prefer venues where a manager is on the floor during service: guest recovery
only works if someone can walk to the table.

## Success criteria (fill in before day 1)

Measured over the first 30 days at each venue. Where to read each one is in
brackets.

| Measure | Target | Venue 1 | Venue 2 | Venue 3 | Venue 4 | Venue 5 |
|---|---|---|---|---|---|---|
| Ratings collected per week | ___ | | | | | |
| Median time to pick up a low-rating alert (dashboard "Last 30 days") | under ___ min | | | | | |
| Low ratings picked up at all | over ___% | | | | | |
| Recovery rate (dashboard) | over ___% | | | | | |
| Splits started at the venue that someone joined (`metrics.split_funnel`) | over ___% | | | | | |
| Owner still opening the dashboard in week 4 | yes / no | | | | | |
| Converts to paid at trial end (`metrics.restaurant_funnel`, then Stripe) | ___ of 5 | | | | | |

## Weekly check-in (15 minutes, same day each week)

1. Open their dashboard together: the "Last 30 days" section.
2. One question: *"Was there a moment this week BillTap helped, or got in
   the way?"* Write the answer down verbatim.
3. Any alert that was not picked up: why? (Phone off, no one on the floor,
   alert went to the wrong person.)
4. One change to try next week, at most.

| Week | Venue | What they said | Unpicked alerts and why | Change agreed |
|---|---|---|---|---|
| 1 | | | | |

## After 30 days

- Fill in the criteria table. Mark each target hit or missed. Do not move a
  target after the fact.
- For each venue that did not convert: the one-sentence reason, in their words.
- Decide: widen the pilot, change the product, or change the offer. One of the
  three, not all.
