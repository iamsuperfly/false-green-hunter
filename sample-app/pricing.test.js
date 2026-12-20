import test from 'node:test';
import assert from 'node:assert/strict';
import {
  discountedTotal,
  shippingCost,
  clampScore,
  isEligible,
} from './pricing.js';

/* -----------------------------------------------------------------
   Existing weak sanity-check (kept as-is)
----------------------------------------------------------------- */
test('pricing functions type and greater-than-zero checks', () => {
  assert.equal(typeof discountedTotal, 'function');
  assert.equal(typeof shippingCost, 'function');
  assert.equal(typeof clampScore, 'function');
  assert.equal(typeof isEligible, 'function');

  const dt = discountedTotal(10, 5);   // 10 × 5 = 50 → no discount
  assert.ok(dt > 0);

  const sc = shippingCost(2);          // weight 2 kg → 7.99
  assert.ok(sc > 0);

  const cs = clampScore(50);
  assert.ok(cs >= 0);

  const ie = isEligible(20, 2000);
  assert.ok(ie);
});

/* -----------------------------------------------------------------
   Strong assertions that kill the surviving mutants
----------------------------------------------------------------- */

/* M01 & M02 – exact-boundary discount (subtotal = 100) */
test('discountedTotal applies 10 % discount when subtotal is exactly 100', () => {
  // price × quantity = 100  →  discounted value must be 90
  const result = discountedTotal(20, 5);   // 20 × 5 = 100
  assert.equal(result, 90);
});

/* M10 – multiplication vs. addition in subtotal calculation */
test('discountedTotal uses multiplication, not addition, for subtotal', () => {
  // 60 × 2 = 120 → discount → 108
  // 60 + 2 = 62  → no discount → 62 (mutant would return this)
  const result = discountedTotal(60, 2);
  assert.equal(result, 108);
});

/* M03 – weight exactly 1 kg returns the cheapest tier */
test('shippingCost returns $4.99 for exactly 1 kg (weightKg <= 1)', () => {
  const cost = shippingCost(1);
  assert.equal(cost, 4.99);
});

/* M04 – weight exactly 5 kg returns the middle tier */
test('shippingCost returns $7.99 for exactly 5 kg (weightKg <= 5)', () => {
  const cost = shippingCost(5);
  assert.equal(cost, 7.99);
});

/* M05 – clampScore does not clamp to 99 when score is 100 */
test('clampScore caps at 100, not 99, for a score of 100', () => {
  const capped = clampScore(100);
  assert.equal(capped, 100);
});

/* M06 – clampScore allows a result of 0 (does not force 1) */
test('clampScore returns 0 for an input of 0 (Math.max(0, …) stays 0)', () => {
  const capped = clampScore(0);
  assert.equal(capped, 0);
});

/* M07 – age exactly 18 is considered eligible */
test('isEligible returns true for age exactly 18 (age >= 18)', () => {
  const eligible = isEligible(18, 2000);
  assert.equal(eligible, true);
});

/* M08 – income exactly 1000 is considered eligible */
test('isEligible returns true for income exactly 1000 (income >= 1000)', () => {
  const eligible = isEligible(20, 1000);
  assert.equal(eligible, true);
});

/* M09 – both conditions must be true (&&), not just one (||) */
test('isEligible requires BOTH age >= 18 AND income >= 1000', () => {
  // age passes, income fails → original should be false, mutant would be true
  const eligible = isEligible(18, 500);
  assert.equal(eligible, false);
});
