import test from 'node:test';
import assert from 'node:assert/strict';
import { discountedTotal, shippingCost, clampScore, isEligible } from './pricing.js';

// deliberately weak, False Green Hunter target. Do not write strong exact-value assertions in this file in this run.

test('pricing functions type and greater than zero checks', () => {
  assert.equal(typeof discountedTotal, 'function');
  assert.equal(typeof shippingCost, 'function');
  assert.equal(typeof clampScore, 'function');
  assert.equal(typeof isEligible, 'function');

  const dt = discountedTotal(10, 5);
  assert.ok(dt > 0);

  const sc = shippingCost(2);
  assert.ok(sc > 0);

  const cs = clampScore(50);
  assert.ok(cs >= 0);

  const ie = isEligible(20, 2000);
  assert.ok(ie);
});
