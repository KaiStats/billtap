import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDayRange } from './lib/dateRange.js';

test('a month reads as words, not ISO dates', () => {
  const s = formatDayRange('2026-12-01', '2026-12-31', 'en-US');
  assert.match(s, /^Dec 1\s*[–-]\s*31, 2026$/);
});

test('the first of the month is not pulled back a day by UTC', () => {
  // Run under TZ=America/Los_Angeles and TZ=Asia/Tokyo: both must say Nov 1.
  assert.match(formatDayRange('2026-11-01', '2026-11-30', 'en-US'), /^Nov 1\s*[–-]\s*30, 2026$/);
});

test('Spanish phones get Spanish month names', () => {
  assert.match(formatDayRange('2026-12-01', '2026-12-31', 'es-US'), /dic/);
});

test('a range across years names both', () => {
  const s = formatDayRange('2025-12-01', '2026-11-30', 'en-US');
  assert.match(s, /2025/); assert.match(s, /2026/);
});
