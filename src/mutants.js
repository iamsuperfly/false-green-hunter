export const MUTANTS = [
  { id: 'M01', kind: 'boundary', find: 'subtotal >= 100', replace: 'subtotal > 100' },
  { id: 'M02', kind: 'return falsification', find: 'subtotal * 0.9', replace: 'subtotal * 1.0' },
  { id: 'M03', kind: 'boundary', find: 'weightKg <= 1', replace: 'weightKg < 1' },
  { id: 'M04', kind: 'boundary', find: 'weightKg <= 5', replace: 'weightKg < 5' },
  { id: 'M05', kind: 'boundary', find: 'Math.min(100, score)', replace: 'Math.min(99, score)' },
  { id: 'M06', kind: 'boundary', find: 'Math.max(0,', replace: 'Math.max(1,' },
  { id: 'M07', kind: 'boundary', find: 'age >= 18', replace: 'age > 18' },
  { id: 'M08', kind: 'boundary', find: 'income >= 1000', replace: 'income > 1000' },
  { id: 'M09', kind: 'operator', find: 'age >= 18 && income >= 1000', replace: 'age >= 18 || income >= 1000' },
  { id: 'M10', kind: 'operator', find: 'quantity * price', replace: 'quantity + price' }
].map(m => ({
  id: m.id,
  description: `${m.kind}: ${m.find} -> ${m.replace}`,
  find: m.find,
  replace: m.replace
}));
