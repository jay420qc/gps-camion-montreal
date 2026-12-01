import test from 'node:test';
import assert from 'node:assert/strict';
import { gpsAccuracyStatus } from './gps-quality.js';

test('marks GPS accuracy up to 10 metres as good', () => {
  assert.deepEqual(gpsAccuracyStatus(10), { quality: 'good', meters: 10 });
});

test('marks GPS accuracy from 11 to 30 metres as fair', () => {
  assert.deepEqual(gpsAccuracyStatus(11), { quality: 'fair', meters: 11 });
  assert.deepEqual(gpsAccuracyStatus(30), { quality: 'fair', meters: 30 });
});

test('marks GPS accuracy over 30 metres as weak', () => {
  assert.deepEqual(gpsAccuracyStatus(31), { quality: 'weak', meters: 31 });
});

test('reports unknown for missing or invalid accuracy', () => {
  for (const accuracy of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    assert.deepEqual(gpsAccuracyStatus(accuracy), { quality: 'unknown', meters: null });
  }
});
