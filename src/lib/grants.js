/**
 * The grant list behind /grants and the printed handout
 * (scripts/grants-handout.mjs). Every link was checked against the funder's
 * own site on GRANTS_UPDATED; confirm with the funder before changing a line.
 * `closes` is the last day to apply (YYYY-MM-DD); entries without one are
 * monthly or rolling. A dated entry is hidden the day after it closes.
 */
export const GRANTS_UPDATED = "2026-10-22";

export const OPEN_GRANTS = [
  { name: "Verizon Small Business Digital Ready Grant", amount: "$10,000", who: "Any U.S. for-profit small business; complete 2 free Digital Ready courses first", closes: "2026-12-07", url: "https://digitalready.verizonwireless.com" },
  { name: "Shophand Small Business Boost Grant", amount: "$2,500 + $2,500 in services", who: "Under 50 employees, under $5M revenue. Free to apply", closes: "2026-11-30", url: "https://shophand.com/small-business-boost-grant" },
  { name: "Amber Grant (WomensNet)", amount: "$15,000 monthly; $75K year-end", who: "50%+ woman-owned", when: "Monthly", url: "https://ambergrantsforwomen.com" },
  { name: "Hey Helen Grant", amount: "$10,000", who: "50%+ woman-owned, under $1M revenue. $15 application fee", closes: "2026-10-31", url: "https://visionaries.co/helen-grant" },
  { name: "Galaxy Grant", amount: "$2,500", who: "Women and minority owners. Free to apply", closes: "2026-10-31", url: "https://galaxyofstars.org/galaxy-grants" },
  { name: "Freed Fellowship", amount: "$500 monthly + $2,500 year-end", who: "Any U.S. small business. $19 application fee", when: "Monthly", url: "https://freedfellowship.com" },
  { name: "NASE Growth Grants", amount: "Up to $4,000", who: "NASE members (paid membership)", when: "Reviewed quarterly", url: "https://nase.org" },
];

/**
 * City of Las Vegas and nearby programs. None publishes a deadline, so each
 * shows who to contact instead of a closing date.
 */
export const LAS_VEGAS_PROGRAMS = [
  { name: "City of Las Vegas Business Security Program", amount: "Up to $5,000 back", who: "New or upgraded cameras, lighting and security (pre-approval required)", contact: "lasvegasnevada.gov, Economic & Urban Development", url: "https://lasvegasnevada.gov" },
  { name: "City of Las Vegas Commercial Visual Improvement Program", amount: "Up to $50,000", who: "Storefront and building appearance improvements", contact: "lasvegasnevada.gov", url: "https://lasvegasnevada.gov" },
  { name: "Valley Center Opportunity Zone", amount: "Call for amount", who: "Small businesses in Downtown, East Las Vegas and North Las Vegas", contact: "Latin Chamber: (702) 384-8269" },
];

/** Restaurant grants whose next round is not open yet. */
export const WATCH_GRANTS = [
  { name: "Feed the Soul Business Development", amount: "$15,000 in consulting", who: "Culinary and restaurant owners", status: "Spring 2026 cohort closed; newsletter for the next one", url: "https://feedthesoulfou.org" },
  { name: "Latino Restaurant Association Grant", amount: "TBD", who: "Latino-owned restaurants", status: "\"Available soon,\" dates TBD", url: "https://latinorestaurantassociation.org" },
  { name: "Backing Historic Small Restaurants (AmEx)", amount: "$50,000", who: "Independent restaurants open 25+ years", status: "No 2026–27 dates posted", url: "https://savingplaces.org/historicrestaurants" },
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
