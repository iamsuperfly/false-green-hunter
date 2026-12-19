export const MUTANTS = [
  {
    id: 'M01',
    description: 'boundary: subtotal >= 100 -> subtotal > 100',
    find: 'subtotal >= 100',
    replace: 'subtotal > 100'
  },
  {
    id: 'M02',
    description: 'return falsification: subtotal * 0.9 -> subtotal * 1.0',
    find: 'subtotal * 0.9',
    replace: 'subtotal * 1.0'
  },
  {
    id: 'M03',
    description: 'boundary: weightKg <= 1 -> weightKg < 1',
    find: 'weightKg <= 1',
    replace: 'weightKg < 1'
  },
  {
    id: 'M04',
    description: 'boundary: weightKg <= 5 -> weightKg < 5',
    find: 'weightKg <= 5',
    replace: 'weightKg < 5'
  },
  {
    id: 'M05',
    description: 'boundary: Math.min(100, score) -> Math.min(99, score)',
    find: 'Math.min(100, score)',
    replace: 'Math.min(99, score)'
  },
  {
    id: 'M06',
    description: 'boundary: Math.max(0, -> Math.max(1,',
    find: 'Math.max(0,',
    replace: 'Math.max(1,'
  },
  {
    id: 'M07',
    description: 'boundary: age >= 18 -> age > 18',
    find: 'age >= 18',
    replace: 'age > 18'
  },
  {
    id: 'M08',
    description: 'boundary: income >= 1000 -> income > 1000',
    find: 'income >= 1000',
    replace: 'income > 1000'
  },
  {
    id: 'M09',
    description: 'operator: age >= 18 && income >= 1000 -> age >= 18 || income >= 1000',
    find: 'age >= 18 && income >= 1000',
    replace: 'age >= 18 || income >= 1000'
  },
  {
    id: 'M10',
    description: 'operator: quantity * price -> quantity + price',
    find: 'quantity * price',
    replace: 'quantity + price'
  }
];
