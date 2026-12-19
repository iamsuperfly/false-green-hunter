export function discountedTotal(price, quantity) {
  const subtotal = quantity * price;
  if (subtotal >= 100) return subtotal * 0.9;
  return subtotal;
}

export function shippingCost(weightKg) {
  if (weightKg <= 1) return 4.99;
  if (weightKg <= 5) return 7.99;
  return 12.99;
}

export function clampScore(score) {
  return Math.max(0, Math.min(100, score));
}

export function isEligible(age, income) {
  return age >= 18 && income >= 1000;
}
