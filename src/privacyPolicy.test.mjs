/**
 * The privacy policy has to describe what the code actually does (independent
 * audit, section C). Each assertion pairs a fact in the code with the sentence
 * in src/pages/Privacy.jsx that discloses it, so one cannot change alone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const policy = read('src/pages/Privacy.jsx');

test('Global Privacy Control: honoured in code, and said so in the policy', () => {
  assert.match(read('public/analytics.js'), /navigator\.globalPrivacyControl === true/);
  assert.match(policy, /Global Privacy Control/);
});

test('Do Not Sell or Share: one key in the module and the tag loader, offered on the policy', () => {
  const lib = read('src/lib/privacyChoices.js');
  const key = lib.match(/OPT_OUT_KEY = "([^"]+)"/)?.[1];
  assert.ok(key, 'src/lib/privacyChoices.js no longer names its storage key');
  // analytics.js is a plain script and spells the key out; a rename on one
  // side alone would leave the button working and the tags still loading.
  assert.ok(read('public/analytics.js').includes(`getItem('${key}') === '1'`),
    'public/analytics.js does not read the opt-out the privacy page writes');
  assert.match(policy, /id="privacy-choices"/);
  assert.match(policy, /Do not sell or share my personal information/);
  assert.match(policy, /Right to Opt-Out of Sale or Sharing/);
  assert.ok(!/No opt-out is required/.test(policy),
    'the policy says no opt-out is needed while the Pixel shares page views with Meta');
  // Every public footer links to the choice.
  for (const f of ['src/components/MarketingChrome.jsx', 'src/pages/FrontPage.jsx', 'src/pages/restaurants/ClosingSection.jsx']) {
    assert.match(read(f), /to="\/privacy#privacy-choices"/, `${f} has no "Your Privacy Choices" link`);
  }
});

test('Turnstile: used in code, and Cloudflare named for it in the policy', () => {
  assert.match(read('worker/lib/turnstile.js'), /challenges\.cloudflare\.com/);
  assert.match(policy, /Cloudflare Turnstile/);
});

test('every provider the Worker sends personal data to is named', () => {
  const sources = [
    ['worker/routes/scan-receipt.js', /generativelanguage\.googleapis\.com/, /Google/],
    ['worker/lib/claude.js', /anthropic/i, /Anthropic/],
    ['worker/lib/email.js', /postmarkapp\.com/, /Postmark/],
    ['worker/lib/email.js', /api\.resend\.com/, /Resend/],
    ['worker/lib/email.js', /api\.twilio\.com/, /Twilio/],
    // Sends only two currency codes, but it is still a third party our server calls.
    ['worker/routes/fn/groups.js', /api\.frankfurter\.app/, /Frankfurter/],
  ];
  for (const [file, inCode, inPolicy] of sources) {
    assert.match(read(file), inCode, `${file} no longer calls this provider; update the test and the policy`);
    assert.match(policy, inPolicy, `${file} sends data to a provider the privacy policy does not name`);
  }
});

test('group reminders: the policy says members are emailed only when they ask, and never says they are never contacted', () => {
  assert.doesNotMatch(policy, /never contacted by us/, 'members can now opt in to reminder emails');
  assert.match(policy, /Group reminder emails/);
  assert.match(policy, /typed in by the group member it belongs to/);
  assert.match(policy, /Never shown to anyone else in the group/);
  assert.match(read('worker/routes/fn/group-reminders.js'), /sendEmail/);
});
