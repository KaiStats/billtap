/** shared/people.js: one person across groups by exact name, with separations and merges the user chose. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntry } from '../shared/group-ledger.js';
import { groupStanding } from '../shared/standing.js';
import { keyFor, pairGroupFor, peopleFrom, personKey } from '../shared/people.js';

function group(id, name, currency, names) {
  return { id, name, currency, members: names.map((n, i) => ({ id: `m_${id}_${i}`, name: n })) };
}
function expense(g, amount, payerIdx) {
  const ids = g.members.map((m) => m.id);
  const r = normalizeEntry({ description: 'x', amount, paid_by: ids[payerIdx], split: { mode: 'equal', members: ids } }, ids);
  return { ...r.entry, status: 'confirmed' };
}
const load = (g, entries, meIdx) => ({ group: g, entries, me: g.members[meIdx].id });

test('personKey ignores case, spacing and accents', () => {
  assert.equal(personKey('  Sámmy  Lee '), 'sammy lee');
  assert.equal(personKey('SAM'), personKey('sam'));
});

test('the same name in two groups is one person; balances stay per currency', () => {
  const flat = group('g1', 'Flat', 'USD', ['Me', 'Sam', 'Ana']);
  const trip = group('g2', 'Lisbon', 'EUR', ['me', 'sam']);
  const loaded = [load(trip, [expense(trip, '40', 1)], 0), load(flat, [expense(flat, '90', 0)], 0)];
  const standings = loaded.map((l) => groupStanding(l));
  const people = peopleFrom(loaded, standings);
  const sam = people.find((p) => p.key === 'sam');
  assert.equal(sam.members.length, 2);
  assert.equal(sam.name, 'Sam', 'the capitalised spelling wins, whichever group came first');
  assert.deepEqual(sam.net, { USD: 3000, EUR: -2000 });
  const ana = people.find((p) => p.key === 'ana');
  assert.deepEqual(ana.net, { USD: 3000 });
  assert.ok(!people.some((p) => p.key === 'me'), 'you are not one of your own people');
});

test('separate and merge are exactly what the person chose', () => {
  const flat = group('g1', 'Flat', 'USD', ['Me', 'Sam']);
  const work = group('g2', 'Work lunch', 'USD', ['Me', 'Sam']);
  const trip = group('g3', 'Trip', 'USD', ['Me', 'Sammy']);
  const loaded = [load(flat, [], 0), load(work, [], 0), load(trip, [], 0)];
  const standings = loaded.map((l) => groupStanding(l));
  const workSam = `g2:${work.members[1].id}`;
  const tripSammy = `g3:${trip.members[1].id}`;
  const people = peopleFrom(loaded, standings, { separate: [workSam], merge: { [tripSammy]: 'sam' } });
  const sam = people.find((p) => p.key === 'sam');
  assert.deepEqual(sam.members.map((m) => m.groupId).sort(), ['g1', 'g3']);
  assert.ok(people.find((p) => p.key === `only:${workSam}`));
  assert.equal(keyFor('g9', { id: 'm_1', name: 'Sam' }), 'sam');
});

test('a group where you have not said who you are adds nobody', () => {
  const flat = group('g1', 'Flat', 'USD', ['Me', 'Sam']);
  const people = peopleFrom([{ group: flat, entries: [], me: null }], [groupStanding({ group: flat, entries: [], me: null })]);
  assert.deepEqual(people, []);
});

test('pairGroupFor finds the two-person group with this person, else none', () => {
  const flat = group('g1', 'Flat', 'USD', ['Me', 'Sam', 'Ana']);
  const pair = group('g2', 'Me & Sam', 'USD', ['Me', 'Sam']);
  const loaded = [load(flat, [], 0), load(pair, [], 0)];
  const people = peopleFrom(loaded, loaded.map((l) => groupStanding(l)));
  assert.equal(pairGroupFor(people.find((p) => p.key === 'sam'), loaded), 'g2');
  assert.equal(pairGroupFor(people.find((p) => p.key === 'ana'), loaded), null);
});
