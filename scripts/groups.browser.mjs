/**
 * Groups, end to end in a real browser at phone size.
 *
 * The built app (dist/) is served as production serves it, and every
 * /api/fn/* call is answered by the real handlers in worker/routes/functions.js
 * over the in-memory PostgREST in scripts/fake-postgrest.mjs. So what is being
 * driven is the real screen talking to the real Worker logic; only Postgres and
 * the receipt model are stand-ins.
 *
 * Covers the journeys the incumbent's reviews complain about: a family trip
 * where only one person keeps the books and two newborns pay nothing, a receipt
 * read from a photo that already exists, settling up, and a relative opening
 * the view-only link without an account.
 *
 * Set GROUPS_SCREENSHOTS=<dir> to save a screenshot of each step.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { chromiumPath } from './chromium-path.mjs';
import { fakeDb } from './fake-postgrest.mjs';
import { HANDLERS } from '../worker/routes/functions.js';
import { localDate } from '../shared/group-ledger.js';

const DIST = resolve(import.meta.dirname, '../dist');
const SHOTS = process.env.GROUPS_SCREENSHOTS || '';
const PHONE = { width: 390, height: 844 };
const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SCAN = {
  title: 'Safeway',
  items: [
    { name: 'Steaks', price: 24, quantity: 2 },
    { name: 'Diapers', price: 18, quantity: 1, uncertain: true },
    { name: 'Wine', price: 15, quantity: 2 },
  ],
  tax: 6, tip: 0, total: 102,
};

let browser; let base; let server; let db;

before(async () => {
  assert.ok(existsSync(join(DIST, 'index.html')), 'run `npm run build:test` first');
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(DIST, path);
    if (!existsSync(file) || path.endsWith('/')) file = join(DIST, 'index.html');
    try {
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: chromiumPath() });
  db = fakeDb();
});

after(async () => {
  db?.restore();
  await browser?.close();
  server?.close();
});

async function phone({ env = ENV } = {}) {
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/fn/*', async (route) => {
    const req = route.request();
    const name = new URL(req.url()).pathname.split('/').pop();
    const handler = HANDLERS[name];
    if (!handler) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"unknown"}' });
    const body = JSON.parse(req.postData() || '{}');
    try {
      const res = await handler({ env, request: new Request(req.url(), { method: 'POST', headers: await req.allHeaders() }), body });
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: res.status === 304 ? '' : await res.text() });
    } catch (error) {
      return route.fulfill({ status: error.status || 500, contentType: 'application/json', body: JSON.stringify({ error: error.message }) });
    }
  });
  // The rate service is outside; the real handler is exercised in worker/groups.test.mjs.
  await page.route('**/api/fn/getFxRate', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rate: 1.0837, date: '2026-11-17', source: 'ECB' }) }));
  await page.route('**/api/scan-receipt**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SCAN) }));
  return { context, page, errors };
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

test('a family trip: one bookkeeper, two newborns at zero, a scanned photo, settling up, and a view-only link', async () => {
  const { context, page, errors } = await phone();
  try {
    await page.goto(`${base}/home`);
    await page.getByRole('heading', { name: 'Keep shared money simple' }).waitFor();
    await shot(page, '01-groups-empty');

    await page.getByRole('button', { name: 'Start a group' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Tahoe family trip');
    await page.getByRole('button', { name: 'Trip' }).click();
    await page.getByLabel('Your name').fill('Daniela');
    await page.getByLabel('Who else').fill('Marco, Nonna, Baby Leo, Baby Mia');
    await page.getByLabel('Who else').press('Enter');
    await shot(page, '02-create');
    await page.getByRole('button', { name: 'Create group' }).click();

    await page.waitForURL(/\/g\/g_/);
    await page.getByText('You’re all settled up').or(page.getByText("You're all settled up")).waitFor();
    await shot(page, '03-group-new');

    // The rental, by shares: adults 1, the newborns 0.
    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByLabel('What for').fill('Cabin rental');
    await page.getByLabel('Amount', { exact: true }).fill('1500');
    await page.getByRole('button', { name: 'Shares' }).click();
    await page.getByRole('button', { name: 'Fewer shares for Baby Leo' }).click();
    await page.getByRole('button', { name: 'Fewer shares for Baby Leo' }).click();
    await page.getByRole('button', { name: 'Fewer shares for Baby Mia' }).click();
    await page.getByRole('button', { name: 'Fewer shares for Baby Mia' }).click();
    await page.getByText('$500.00').first().waitFor();
    await shot(page, '04-shares');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByText(/You.re owed/).waitFor();
    assert.match(await page.locator('body').innerText(), /You.re owed \$1,000\.00/);

    // Groceries from a photo already in the library, itemized.
    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByRole('button', { name: 'By item' }).click();
    await page.getByLabel('Choose a receipt photo').setInputFiles({ name: 'IMG_2041.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByText('Read 3 items').waitFor();
    assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), '102.00');
    assert.equal(await page.getByLabel('What for').inputValue(), 'Safeway');
    // Nobody under one is splitting the steak and the wine.
    for (const baby of ['Baby Leo', 'Baby Mia']) {
      const chips = page.getByRole('dialog').getByRole('button', { name: baby, exact: true });
      for (let i = await chips.count() - 1; i >= 0; i--) await chips.nth(i).click();
    }
    await shot(page, '05-receipt-items');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    // Balances: the newborns owe nothing. Each person's position is on the
    // Members tab since the premium redesign (Dec 2026); Balances keeps the
    // payments that settle everyone up.
    await page.getByRole('tab', { name: 'Members' }).click();
    const balances = await page.locator('body').innerText();
    assert.doesNotMatch(balances, /Baby (Leo|Mia) owes/);
    // Name, then what they paid and their share (both nothing), then where they stand.
    assert.match(balances, /Baby Leo\s*Paid \$0\.00 · share \$0\.00\s*settled/);
    await shot(page, '06-balances');
    await page.getByRole('tab', { name: 'Balances' }).click();

    // Marco settles up with Daniela.
    await page.getByRole('button', { name: 'Record' }).first().click();
    await page.getByRole('dialog', { name: 'Settle up' }).waitFor();
    await shot(page, '07-settle');
    await page.getByRole('button', { name: /^Record \$/ }).click();
    await page.getByText('Payment recorded').waitFor();

    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Cabin rental').waitFor();
    await shot(page, '08-activity');
    await page.getByRole('tab', { name: 'Insights' }).click();
    await page.getByText('By category').waitFor();
    await shot(page, '09-insights');

    // A relative opens the view link: no account, no key, no edit buttons.
    const groupUrl = page.url();
    const relative = await phone();
    await relative.page.goto(groupUrl);
    await relative.page.getByText('View only').waitFor();
    assert.equal(await relative.page.getByRole('button', { name: 'Add expense' }).count(), 0);
    await relative.page.getByRole('button', { name: 'Nonna' }).click();
    await relative.page.getByText(/You owe/).first().waitFor();
    await shot(relative.page, '10-view-only');

    // Nonna pays from the view link. It is reported, not counted.
    await relative.page.getByRole('button', { name: 'Pay now' }).click();
    await relative.page.getByRole('button', { name: /^I've sent \$/ }).click();
    await relative.page.getByText('Sent for confirmation').waitFor();
    await relative.page.getByText('On its way').waitFor();
    assert.match(await relative.page.locator('body').innerText(), /Waiting for whoever keeps the books/);
    await shot(relative.page, '11-reported');
    await relative.context.close();

    // Daniela sees it waiting and confirms it arrived.
    await page.getByRole('tab', { name: 'Balances' }).click();
    await page.reload();
    await page.getByText('On its way').waitFor();
    await shot(page, '12-confirm');
    const before = await page.getByText(/You.re owed/).first().innerText();
    await page.getByRole('button', { name: 'It arrived' }).click();
    await page.getByText('Confirmed').waitFor();
    await page.waitForFunction((b) => !document.body.innerText.includes(b), before);
    assert.equal(await page.getByText('On its way').count(), 0);

    // Ask the ledger.
    await page.getByRole('tab', { name: 'Ask' }).click();
    await page.getByRole('button', { name: 'What did this trip cost?' }).click();
    await page.getByText(/The trip cost \$1,602\.00, about \$320\.40 a person/).waitFor();
    // Marco and Nonna have both paid by now, so the honest answer is "nobody".
    await page.getByLabel("Ask about this group's money").fill('who owes me the most?');
    await page.getByLabel("Ask about this group's money").press('Enter');
    await page.getByText('Nobody owes you anything right now.').waitFor();
    await page.getByLabel("Ask about this group's money").fill('how much did we spend on groceries?');
    await page.getByLabel("Ask about this group's money").press('Enter');
    await page.getByText(/spent \$102\.00 on groceries/).waitFor();
    await shot(page, '13-ask');

    // The settlement center on the groups list counts this group.
    await page.goto(`${base}/home`);
    await page.getByLabel('Settlement center').waitFor();
    await page.getByText('Tahoe family trip').first().waitFor();
    await shot(page, '14-settlement-center');

    // One app: the old /groups address lands on Home, and the Add button
    // reaches the same expense form as the group screen.
    await page.goto(`${base}/groups`);
    await page.waitForURL(/\/home$/);
    await page.getByRole('heading', { name: 'Your groups' }).waitFor();
    // The centre tab is Add since Kai's 11 Dec tab bar; it opens the same menu.
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: /Add an expense/ }).click();
    await page.waitForURL(/\/g\/g_/);
    await page.getByLabel('What for').waitFor();
    assert.equal(new URL(page.url()).search, '', 'the ?add=1 flag is dropped once used');
    await shot(page, '14b-add-from-anywhere');

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an invitee who is not on the list adds their own name, with no account and no edit rights', async () => {
  const { context, page, errors } = await phone();
  try {
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Reunion 2027', kind: 'trip', members: ['Daniela', 'Marco'] } });
    const { group } = await created.json();
    await page.goto(`${base}/g/${group.id}`);
    await page.getByText('Which one are you?').waitFor();
    await page.getByLabel('Not on the list? Your name').fill('Uncle Sal');
    await page.getByRole('button', { name: 'Add me' }).click();
    await page.getByText('Welcome, Uncle Sal').waitFor();
    await page.getByText(/Uncle Sal · not you\?/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add expense' }).count(), 0, 'joining is not editing');
    await shot(page, '17-joined');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an edit link hands over the key and then removes it from the address bar', async () => {
  const { context, page } = await phone();
  try {
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Apt 4B', kind: 'home', members: ['Sam', 'Riley'] } });
    const { group, edit_key } = await created.json();
    await page.goto(`${base}/g/${group.id}#k=${edit_key}`);
    await page.getByRole('button', { name: 'Add expense' }).first().waitFor();
    assert.equal(new URL(page.url()).hash, '', 'the key does not stay in the URL');

    // A household: rent starts from one tap, repeating monthly.
    await page.getByRole('button', { name: 'Sam' }).click();
    await page.getByRole('button', { name: '+ Rent' }).click();
    assert.equal(await page.getByLabel('What for').inputValue(), 'Rent');
    assert.equal(await page.getByLabel('Repeats').inputValue(), 'month');
    await page.getByLabel('Amount', { exact: true }).fill('2400');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    // A cost in euros, converted at a rate that can be checked.
    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByLabel('What for').fill('Paris hotel');
    await page.getByLabel('Amount', { exact: true }).fill('300');
    await page.getByLabel('Currency').selectOption('EUR');
    await page.getByText('ECB reference rate for 2026-11-17').waitFor();
    assert.equal(await page.getByLabel('Exchange rate').inputValue(), '1.0837');
    await page.getByText('$325.11').waitFor();
    await shot(page, '15-currency');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText(/€300\.00 at 1\.0837/).waitFor();

    await page.getByRole('button', { name: 'Invite people' }).click();
    await page.getByLabel("QR code for the group's view link").waitFor();
    await shot(page, '16-invite');
  } finally {
    await context.close();
  }
});

/**
 * Weekly reminders: the bookkeeper switches them on, a member opts in from the
 * view link with their own address, confirms from the email, and the group
 * says so. Postmark is a stand-in that keeps what it was sent.
 */
const REMINDER_ENV = { ...ENV, ALLOW_OUTBOUND_MESSAGES: 'true', POSTMARK_SERVER_TOKEN: 'pm', POSTMARK_GROUP_REMINDER_STREAM: 'group-reminders' };

test('weekly reminders: switched on by the bookkeeper, opted into by the member, confirmed by tapping, never by loading', async () => {
  const sent = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.postmarkapp.com/')) { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    return inner(url, init);
  };
  const call = async (name, body) => (await HANDLERS[name]({ env: REMINDER_ENV, request: new Request(`${base}/api/fn/${name}`, { method: 'POST' }), body })).json();
  try {
    const { group, edit_key } = await call('createGroup', { name: 'Apt 4B', kind: 'home', members: ['Ana', 'Ben'] });
    const [ana, ben] = group.members.map((m) => m.id);
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Rent', amount: '2000', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } });

    // The bookkeeper turns them on from settings.
    const keeper = await phone({ env: REMINDER_ENV });
    await keeper.page.goto(`${base}/g/${group.id}#k=${edit_key}`);
    await keeper.page.getByRole('button', { name: 'Ana', exact: false }).first().click();
    await keeper.page.getByRole('button', { name: 'People and settings' }).click();
    await keeper.page.getByText('Weekly email reminders').waitFor();
    await keeper.page.getByRole('button', { name: 'On', exact: true }).click();
    await keeper.page.getByLabel('Day').selectOption('1');
    await keeper.page.getByText('Weekly email reminders').scrollIntoViewIfNeeded();
    await shot(keeper.page, '20-reminders-settings');
    await keeper.page.getByRole('button', { name: 'Save', exact: true }).click();
    await keeper.page.getByText('Saved').waitFor();
    assert.deepEqual(db.tables.groups.get(group.id).reminder_policy, { every: 'week', weekday: 1, min_cents: 500 });
    assert.equal(sent.length, 0, 'switching reminders on emails nobody');
    assert.deepEqual(keeper.errors, []);
    await keeper.context.close();

    // Ben, on the view link, opts in.
    const { context, page, errors } = await phone({ env: REMINDER_ENV });
    await page.goto(`${base}/g/${group.id}`);
    await page.getByRole('button', { name: 'Ben' }).click();
    await page.getByText('Get a reminder on Mondays').waitFor();
    await shot(page, '21a-reminders-optin');
    await page.getByLabel('Your email for weekly reminders').fill('ben@example.com');
    await page.getByRole('button', { name: 'Remind me' }).click();
    await page.getByText('Check your inbox').waitFor();
    await page.getByText('b•••@example.com', { exact: false }).waitFor();
    await shot(page, '21-reminders-pending');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].To, 'ben@example.com');

    // Loading the confirmation link does nothing; tapping does.
    const token = /#c=([A-Za-z0-9_-]+)/.exec(sent[0].TextBody)[1];
    await page.goto(`${base}/reminders#c=${token}`);
    await page.getByRole('heading', { name: 'Turn on weekly reminders?' }).waitFor();
    assert.equal(db.tables.group_reminder_subs.get(`${group.id}:${ben}`).confirmed_at, null, 'a mail scanner opening the link confirms nothing');
    assert.equal(new URL(page.url()).hash, '', 'the token is taken out of the address bar');
    await page.getByRole('button', { name: 'Confirm reminders' }).click();
    await page.getByRole('heading', { name: 'Reminders on' }).waitFor();
    await shot(page, '22-reminders-confirmed');
    await page.getByRole('link', { name: 'Open the group' }).click();
    await page.getByText('Weekly reminders are on').waitFor();
    assert.ok(db.tables.group_reminder_subs.get(`${group.id}:${ben}`).confirmed_at);
    assert.ok(!(await page.content()).includes('ben@example.com'), 'the full address is never on the page');
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    globalThis.fetch = inner;
  }
});


test('two people paid one dinner; the export is free; search finds it here and on Home', async () => {
  const { context, page, errors } = await phone();
  try {
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Supper club', kind: 'other', members: ['Ana', 'Ben', 'Cy'] } });
    const { group, edit_key } = await created.json();
    await page.goto(`${base}/g/${group.id}#k=${edit_key}`);
    await page.getByRole('button', { name: 'Ana' }).click();

    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByLabel('What for').fill('Omakase dinner');
    await page.getByLabel('Amount', { exact: true }).fill('300');
    await page.getByLabel('Paid by').selectOption({ label: 'Several people' });
    await page.getByLabel('Ana (you) paid').fill('200');
    await page.getByText('$100.00 left to assign').waitFor();
    // Saving before it adds up is refused with the exact remainder.
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByText('$100.00 still to assign.').waitFor();
    await page.getByLabel('Ben paid').fill('100');
    await page.getByText('Adds up.').waitFor();
    await shot(page, '30-several-payers');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    // $300 split three ways: Ana paid 200 (owes 100) → +100; Ben paid 100 → 0; Cy → −100.
    const stored = await (await HANDLERS.getGroup({ env: ENV, request: new Request(`${base}/api/fn/getGroup`, { method: 'POST' }), body: { group_id: group.id } })).json();
    const dinner = stored.entries.find((e) => e.description === 'Omakase dinner');
    assert.deepEqual(dinner.paid, { [group.members[0].id]: 20000, [group.members[1].id]: 10000 });
    await page.getByRole('tab', { name: 'Balances' }).click();
    await page.getByText(/Cy.*\$100\.00/).first().waitFor();

    // Editing shows both payers back.
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Omakase dinner').click();
    // Tapping an expense opens it in full; Edit opens the form.
    await page.getByRole('region', { name: 'Who paid and who owes' }).getByText('Ben paid').waitFor();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    assert.equal(await page.getByLabel('Ben paid').inputValue(), '100.00');
    await page.keyboard.press('Escape');

    // Search inside the group.
    await page.getByLabel('Search this group').fill('$300');
    await page.getByText('Omakase dinner').waitFor();
    await page.getByLabel('Search this group').fill('karaoke');
    await page.getByText(/Nothing matches/).waitFor();
    await page.getByLabel('Search this group').fill('');

    // A free account can export.
    await page.getByRole('tab', { name: 'Insights' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export to spreadsheet (CSV)' }).click(),
    ]);
    const csv = await readFile(await download.path(), 'utf8');
    assert.match(csv, /Omakase dinner/);

    // And Home finds it across every group.
    await page.goto(`${base}/home`);
    await page.getByLabel('Search all your expenses').fill('omakase');
    await page.getByRole('region', { name: 'Search results' }).getByText('Omakase dinner').waitFor();
    await shot(page, '31-home-search');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('an expense remembers: the scanned photo, every change, and the conversation', async () => {
  const { context, page, errors } = await phone();
  try {
    // The signed photo link points at storage; serve a real image for it.
    await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }));
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Cabin weekend', kind: 'trip', members: ['Ana', 'Ben'] } });
    const { group, edit_key } = await created.json();
    await page.goto(`${base}/g/${group.id}#k=${edit_key}`);
    await page.getByRole('button', { name: 'Ana' }).click();

    // Scan a receipt: the photo is kept with the expense by default.
    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByLabel('What for').fill('Groceries run');
    // The scanner is on every expense now, not only under "By item".
    await page.getByLabel('Choose a receipt photo').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByText('Read 3 items').waitFor();
    await page.getByRole('button', { name: 'Equally' }).click();
    await page.getByLabel('Keep this photo with the expense').waitFor();
    assert.equal(await page.getByLabel('Keep this photo with the expense').isChecked(), true);
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByText('Added, with the receipt photo').waitFor();

    // Change the amount, so there is history.
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Groceries run').first().click();
    await page.getByRole('img', { name: 'Receipt for Groceries run' }).waitFor();
    await page.getByText('Ana added it').waitFor();
    await page.getByText('Ana attached the receipt').waitFor();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const amount = page.getByLabel('Amount', { exact: true });
    const before = await amount.inputValue();
    await amount.fill('120');
    await page.getByRole('button', { name: /Save/ }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });

    await page.getByText('Groceries run').first().click();
    await page.getByText(new RegExp(`Ana changed the amount from \\$${Number(before).toFixed(2).replace('.', '\\.')} to \\$120\\.00$`)).waitFor();

    // A comment, as the member this phone is.
    await page.getByLabel('Write a comment').fill('Includes the firewood, FYI');
    await page.getByRole('button', { name: 'Post comment' }).click();
    await page.getByText('Includes the firewood, FYI').waitFor();
    await shot(page, '32-expense-history');

    // The bookkeeper can delete a comment.
    await page.getByRole('button', { name: 'Delete comment' }).click();
    await page.getByText('Includes the firewood, FYI').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('a locked expense: the bookkeeper locks it, nobody can edit it, the history says who, and unlocking brings Edit back', async () => {
  // World-class spec, "locks first" (Kai, 11 Dec 2026). Migration 0043.
  const { context, page, errors } = await phone();
  try {
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Lake house', kind: 'trip', members: ['Ana', 'Ben'] } });
    const { group, edit_key } = await created.json();
    const [ana, ben] = group.members.map((m) => m.id);
    await HANDLERS.addGroupEntry({ env: ENV, request: new Request(`${base}/api/fn/addGroupEntry`, { method: 'POST' }), body: { group_id: group.id, edit_key, entry: { description: 'Boat rental', amount: '240', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } } });

    await page.goto(`${base}/g/${group.id}#k=${edit_key}`);
    await page.getByRole('button', { name: 'Ana' }).click();
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Boat rental').first().click();

    await page.getByRole('button', { name: 'Lock', exact: true }).click();
    await page.getByText(/^Locked\. Nobody can change or delete it/).waitFor();
    await page.getByText('Ana locked it').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).isDisabled(), true, 'Edit is off while locked');
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).getAttribute('aria-pressed'), 'true');
    await shot(page, '40-locked');

    // The server agrees: an edit sent anyway is refused.
    const refused = await page.evaluate(async ({ id, key, entryId, a, b }) => {
      const res = await fetch('/api/fn/updateGroupEntry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ group_id: id, edit_key: key, entry_id: entryId, entry: { description: 'Boat rental', amount: '999', paid_by: a, split: { mode: 'equal', members: [a, b] } } }) });
      return res.status;
    }, { id: group.id, key: edit_key, entryId: [...(await (await HANDLERS.getGroup({ env: ENV, request: new Request(`${base}/api/fn/getGroup`, { method: 'POST' }), body: { group_id: group.id } })).json()).entries].find((e) => e.description === 'Boat rental').id, a: ana, b: ben });
    assert.equal(refused, 409);

    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByText('Ana unlocked it').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).isDisabled(), false, 'Edit is back');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('the view-only link cannot lock: no Lock button without the edit key', async () => {
  const { context, page } = await phone();
  try {
    const created = await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Camping', kind: 'trip', members: ['Ana', 'Ben'] } });
    const { group, edit_key } = await created.json();
    const [ana, ben] = group.members.map((m) => m.id);
    await HANDLERS.addGroupEntry({ env: ENV, request: new Request(`${base}/api/fn/addGroupEntry`, { method: 'POST' }), body: { group_id: group.id, edit_key, entry: { description: 'Firewood', amount: '30', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } } });
    await page.goto(`${base}/g/${group.id}`);
    await page.getByRole('button', { name: 'Ben' }).click();
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Firewood').first().click();
    await page.getByText('Who paid and who owes', { exact: false }).or(page.getByRole('region', { name: 'Who paid and who owes' })).first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Lock', exact: true }).count(), 0);
  } finally {
    await context.close();
  }
});

test('People: one Sam across two groups, separated on request, and a one-to-one expense', async () => {
  const { context, page, errors } = await phone();
  try {
    const mk = async (name, members) => (await (await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name, kind: 'other', members } })).json());
    const flat = await mk('Flat', ['Kai', 'Sam', 'Ana']);
    const work = await mk('Work lunches', ['Kai', 'sam']);
    const add = (g, desc, amount, payerIdx) => HANDLERS.addGroupEntry({ env: ENV, request: new Request(`${base}/api/fn/addGroupEntry`, { method: 'POST' }), body: { group_id: g.group.id, edit_key: g.edit_key, entry: { description: desc, amount, paid_by: g.group.members[payerIdx].id, split: { mode: 'equal', members: g.group.members.map((m) => m.id) } } } });
    await add(flat, 'Internet', '90', 0); // Sam owes Kai 30
    await add(work, 'Sushi', '50', 1); // Kai owes Sam 25
    for (const g of [flat, work]) {
      await page.goto(`${base}/g/${g.group.id}#k=${g.edit_key}`);
      await page.getByRole('button', { name: 'Kai' }).click();
      await page.getByText(/Kai · not you\?/).waitFor();
    }

    await page.goto(`${base}/people`);
    const sam = page.getByRole('list', { name: 'People' }).getByRole('button', { name: /Sam/ });
    await sam.waitFor();
    // Same currency, so the two groups net: 30 owed to Kai − 25 Kai owes = +5.
    assert.match(await sam.innerText(), /owes you \$5\.00/);
    await shot(page, '33-people');

    await sam.click();
    await page.getByText('In 2 groups with you').waitFor();
    await page.getByRole('button', { name: 'Not the same person' }).first().click();
    await page.keyboard.press('Escape');
    await page.getByRole('list', { name: 'People' }).getByRole('button', { name: /sam/i }).nth(1).waitFor();

    // One-to-one with Ana: no two-person group yet, so one is made and its form opens.
    await page.getByRole('list', { name: 'People' }).getByRole('button', { name: /Ana/ }).click();
    await page.getByRole('button', { name: 'Add an expense with Ana' }).click();
    await page.waitForURL(/\/g\/g_/);
    await page.getByLabel('What for').waitFor();
    await page.getByText('Kai & Ana').first().waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('Spending: your share, not what you fronted; the long view is Pro', async () => {
  const { context, page, errors } = await phone();
  try {
    const g = await (await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Flat', kind: 'home', members: ['Kai', 'Sam', 'Ana'] } })).json();
    const ids = g.group.members.map((m) => m.id);
    // Dated the way the app dates them: the phone's calendar (ExpenseSheet,
    // Group.jsx payments and billToGroup all send occurred_on). Left undated,
    // the Worker falls back to UTC, and after 4pm Pacific these landed on
    // tomorrow and this test failed every evening.
    const today = localDate();
    const add = (description, amount, payer, category) => HANDLERS.addGroupEntry({ env: ENV, request: new Request(`${base}/api/fn/addGroupEntry`, { method: 'POST' }), body: { group_id: g.group.id, edit_key: g.edit_key, entry: { description, amount, paid_by: payer, category, occurred_on: today, split: { mode: 'equal', members: ids } } } });
    await add('Internet', '90', ids[0], 'utilities'); // Kai fronted $90; Kai's share $30
    await add('Groceries', '60', ids[1], 'groceries'); // Sam paid; Kai's share $20
    await HANDLERS.reportGroupPayment({ env: ENV, request: new Request(`${base}/api/fn/reportGroupPayment`, { method: 'POST' }), body: { group_id: g.group.id, edit_key: g.edit_key, payment: { from: ids[0], to: ids[1], amount: '20', occurred_on: today } } });
    await page.goto(`${base}/g/${g.group.id}#k=${g.edit_key}`);
    await page.getByRole('button', { name: 'Kai' }).click();
    await page.getByText(/Kai · not you\?/).waitFor();

    await page.goto(`${base}/spending`);
    const total = page.getByRole('region', { name: 'Total' });
    await total.getByText('$50.00').waitFor();
    assert.match(await total.innerText(), /2 expenses/, 'a payment is not spending');
    const cats = await page.getByRole('region', { name: 'By category' }).innerText();
    assert.match(cats, /Utilities\s*\$30\.00/);
    assert.match(cats, /Groceries\s*\$20\.00/);
    await shot(page, '34-spending');

    await page.getByRole('button', { name: /12 months/ }).click();
    await page.getByText('The long view is part of Pro').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('no signal: the group still opens, an expense waits on the phone and is added once when back online', async () => {
  const { context, page, errors } = await phone();
  try {
    const g = await (await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Mountain cabin', kind: 'trip', members: ['Kai', 'Sam'] } })).json();
    await page.goto(`${base}/g/${g.group.id}#k=${g.edit_key}`);
    await page.getByRole('button', { name: 'Kai' }).click();
    await page.getByText(/Kai · not you\?/).waitFor();

    // Signal drops: the add request never reaches anything.
    const cut = (route) => route.abort('internetdisconnected');
    await page.route('**/api/fn/addGroupEntry', cut);
    await page.route('**/api/fn/getGroup', cut);
    await page.getByRole('button', { name: 'Add expense' }).first().click();
    await page.getByLabel('What for').fill('Firewood');
    await page.getByLabel('Amount', { exact: true }).fill('30');
    await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
    await page.getByText(/No connection\. Saved on this phone/).waitFor();
    await page.getByText('1 change waiting to send.').waitFor();

    // Reopened with no signal: the last copy this phone saw.
    await page.reload();
    await page.getByText(/No connection\. Showing what this phone last saw\./).waitFor();
    await page.getByRole('heading', { name: 'Mountain cabin' }).waitFor();

    // Back online: sent once, and it shows.
    await page.unroute('**/api/fn/addGroupEntry', cut);
    await page.unroute('**/api/fn/getGroup', cut);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByText(/1 change made offline was added/).waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByText('Firewood').first().waitFor();
    const stored = await (await HANDLERS.getGroup({ env: ENV, request: new Request(`${base}/api/fn/getGroup`, { method: 'POST' }), body: { group_id: g.group.id } })).json();
    assert.equal(stored.entries.filter((e) => e.description === 'Firewood').length, 1, 'stored once');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('En español: a phone set to Spanish sees Spanish everywhere, asks in Spanish, and can switch back', async () => {
  const { context, page, errors } = await phone();
  // Like a phone whose owner chose Spanish once; a later choice is kept.
  await context.addInitScript(() => { try { if (!localStorage.getItem('billtap-lang')) localStorage.setItem('billtap-lang', 'es'); } catch { /* ignore */ } });
  try {
    const g = await (await HANDLERS.createGroup({ env: ENV, request: new Request(`${base}/api/fn/createGroup`, { method: 'POST' }), body: { name: 'Casa', kind: 'home', members: ['Kai', 'Sam', 'Ana'] } })).json();
    const add = (desc, amount, payerIdx, category) => HANDLERS.addGroupEntry({ env: ENV, request: new Request(`${base}/api/fn/addGroupEntry`, { method: 'POST' }), body: { group_id: g.group.id, edit_key: g.edit_key, entry: { description: desc, amount, category, paid_by: g.group.members[payerIdx].id, split: { mode: 'equal', members: g.group.members.map((m) => m.id) } } } });
    await add('Renta', '1200', 0, 'rent');
    await add('Tacos', '45', 1, 'dining');

    /** English a Spanish screen must never show (the app's own words, not people's names). */
    const ENGLISH = ['Add expense', 'Settle up', 'You owe', "You're owed", 'Balances', 'Activity', 'Insights', 'Recent activity', 'Your groups', 'Paid by', 'What for', 'Search', 'Spending', 'People', 'Profile', 'Home', 'not you?', 'Everyone is square', '(you)', ' to 20'];
    const noEnglish = async (where) => {
      const text = await page.evaluate(() => document.body.innerText);
      const found = ENGLISH.filter((w) => new RegExp(`(^|[^A-Za-z])${w.replace(/[?']/g, (c) => `\\${c}`)}([^A-Za-z]|$)`).test(text));
      assert.deepEqual(found, [], `English on ${where}: ${found.join(', ')}`);
    };

    await page.goto(`${base}/g/${g.group.id}#k=${g.edit_key}`);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'es');
    await page.getByRole('button', { name: 'Kai' }).click();
    await page.getByText(/Kai · ¿no eres tú\?/).waitFor();
    for (const tab of ['Saldos', 'Actividad', 'Resumen', 'Preguntar']) await page.getByRole('tab', { name: tab }).waitFor();
    await page.getByText('Te deben').first().waitFor();
    await noEnglish('the group');
    await shot(page, '40-es-group');

    // Ask, in Spanish: Sam owes Kai the most ($400 rent share − $15 tacos credit).
    await page.getByRole('tab', { name: 'Preguntar' }).click();
    await page.getByLabel('Pregunta sobre el dinero de este grupo').fill('¿Quién me debe más?');
    await page.getByRole('button', { name: 'Preguntar', exact: true }).last().click();
    await page.getByText(/es quien más te debe/).waitFor();
    await page.getByLabel('Pregunta sobre el dinero de este grupo').fill('¿Cuánto gastamos en comer fuera?');
    await page.getByRole('button', { name: 'Preguntar', exact: true }).last().click();
    await page.getByText(/Casa gastó \$45\.00 en comer fuera\./).waitFor();
    await shot(page, '41-es-ask');

    // The add form.
    await page.getByRole('button', { name: 'Agregar gasto' }).first().click();
    await page.getByLabel('¿De qué?').waitFor();
    await page.getByLabel('Pagó').waitFor();
    await noEnglish('the expense form');
    await shot(page, '42-es-expense');
    await page.keyboard.press('Escape');

    for (const [path, heading] of [['/home', 'Hola'], ['/people', 'Saldar cuentas'], ['/spending', 'Gastos']]) {
      await page.goto(`${base}${path}`);
      await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
      await noEnglish(path);
      await shot(page, `43-es${path.replace('/', '-')}`);
    }
    for (const label of ['Grupos', 'Actividad', 'Agregar', 'Saldos', 'Perfil']) await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: label, exact: true }).waitFor();
    // The skip link sits on every page; it was hard-coded English until 1 Dec 2026.
    assert.equal(await page.locator('a[href="#main-content"]').innerText(), 'Saltar al contenido principal');

    // Back to English from Home, and it sticks.
    await page.goto(`${base}/home`);
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('heading', { name: 'Hi there' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('billtap-lang')), 'en');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
