/**
 * The grant list behind /grants and the printed handout. Copied from funder
 * pages and roundups (ASBN, Oct 2026; The Funding Table, Jan 2026); confirm
 * with each funder before changing a line. `closes` is the last day to apply
 * (YYYY-MM-DD); entries without one are monthly or rolling. A dated entry is
 * hidden the day after it closes.
 */
export const GRANTS_UPDATED = "2026-10-22";

export const OPEN_GRANTS = [
  { name: "Verizon Small Business Digital Ready Grant", amount: "$10,000", who: "Any U.S. for-profit small business; complete 2 free Digital Ready courses first", closes: "2026-12-07", url: "https://digitalready.verizonwireless.com" },
  { name: "Shophand Small Business Boost Grant", amount: "$2,500 + $2,500 in services", who: "Under 50 employees, under $5M revenue. Free to apply", closes: "2026-11-30", url: "https://shophand.com/small-business-boost-grant" },
  { name: "Amber Grant (WomensNet)", amount: "$10,000 monthly; $50K year-end", who: "50%+ woman-owned. $15 application fee", when: "Monthly", url: "https://ambergrantsforwomen.com" },
  { name: "Hey Helen Grant", amount: "$10,000", who: "50%+ woman-owned, under $1M revenue. $15 application fee", closes: "2026-10-31", url: "https://visionaries.co/helen-grant" },
  { name: "Galaxy Grant", amount: "$2,500", who: "Women and minority owners. Free to apply", closes: "2026-10-31", url: "https://galaxyofstars.org/galaxy-grants" },
  { name: "Freed Fellowship", amount: "$500 monthly + $2,500 year-end", who: "Any U.S. small business. $19 application fee", when: "Monthly", url: "https://freedfellowship.com" },
  { name: "NASE Growth Grants", amount: "Up to $4,000", who: "NASE members (paid membership)", when: "Rolling", url: "https://nase.org" },
];

export const WATCH_GRANTS = [
  { name: "Latino Restaurant Association Grant", amount: "$2,500", who: "51%+ Latino-owned restaurants", url: "https://latinorestaurantassociation.org" },
  { name: "AAPISTRONG Restaurant Fund (Grubhub)", amount: "$10,000", who: "51%+ AAPI-owned, open before 2019, 3 locations max", url: "https://aapistrong.com" },
  { name: "Feed the Soul Business Development", amount: "$15,000 in consulting", who: "51%+ owned by marginalized persons, 2+ years, 5+ staff", url: "https://feedthesoulfou.org" },
  { name: "Backing the B.A.R. (NAACP + Bacardi)", amount: "$10,000", who: "Black-owned bars and restaurants", url: "https://naacp.org" },
  { name: "Backing Historic Small Restaurants (AmEx)", amount: "$50,000", who: "Independent restaurants open 25+ years", url: "https://savingplaces.org/historicrestaurants" },
  { name: "Uber Eats Grants for Growth", amount: "Varies", who: "Independent restaurants on Uber Eats (see the merchant portal)" },
];

/** Grants still open on `today` (YYYY-MM-DD), soonest deadline first. */
export function openGrants(today) {
  return OPEN_GRANTS
    .filter((g) => !g.closes || g.closes >= today)
    .sort((a, b) => (a.closes || "9999").localeCompare(b.closes || "9999"));
}

export function formatClose(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
