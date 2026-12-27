// Checks the bill arithmetic inside index.html. Run with: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function between(start, end) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `index.html no longer has "${start}" followed by "${end}"`);
  return html.slice(from, to);
}

const { compute, ledger } = new Function(
  between('  function num(v)', '  function niceDate') +
  between('  // ---------- calculations', '  // ---------- small helpers') +
  'return { compute: compute, ledger: ledger };'
)();

const entry = (personId, sharing = true, ...amounts) =>
  ({ personId, sharing, items: amounts.map(amount => ({ amount })) });
const bill = (billTotal, discountedTotal, entries, extra) =>
  ({ id: 'b1', date: '2026-01-01', paidBy: '', billTotal, discountedTotal, entries, ...extra });
const pence = result => result.owed.map(o => Math.round(o.total * 100));

test('odd pennies are shared out so the split matches the bill', () => {
  assert.deepStrictEqual(pence(compute(bill('10.00', '', [entry('a'), entry('b'), entry('c')]))), [334, 333, 333]);
});

test('personal items go to the person who ordered them', () => {
  assert.deepStrictEqual(pence(compute(bill('30', '', [entry('a', true, '10'), entry('b'), entry('c', false)]))), [2000, 1000, 0]);
});

test('a discount scales every share', () => {
  assert.deepStrictEqual(pence(compute(bill('40', '20', [entry('a', true, '20'), entry('b')]))), [1500, 500]);
});

test('negative amounts are flagged', () => {
  assert.strictEqual(compute(bill('20', '', [entry('a', true, '-5')])).hasNegative, true);
  assert.strictEqual(compute(bill('20', '', [entry('a', true, '5')])).hasNegative, false);
});

test('random bills always add up to the penny', () => {
  let seed = 1;
  const random = n => (seed = (seed * 16807) % 2147483647) % n;
  for (let i = 0; i < 20000; i++) {
    let personal = 0;
    const entries = Array.from({ length: 1 + random(8) }, (_, n) => {
      const amounts = Array.from({ length: random(3) }, () => random(3000));
      personal += amounts.reduce((sum, a) => sum + a, 0);
      return entry('p' + n, n === 0 || random(3) > 0, ...amounts.map(a => (a / 100).toFixed(2)));
    });
    const total = personal + 1 + random(20000);
    const toPay = random(2) ? total : random(total + 1);
    const b = bill((total / 100).toFixed(2), toPay === total ? '' : (toPay / 100).toFixed(2), entries);
    assert.strictEqual(pence(compute(b)).reduce((sum, p) => sum + p, 0), toPay, JSON.stringify(b));
  }
});

test('the ledger keeps overpayments apart and leaves the payer owing nothing', () => {
  const group = {
    people: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    bills: [bill('30', '', [entry('a'), entry('b'), entry('c')], { paidBy: 'a' })],
    clears: [{ personId: 'b', amounts: { b1: 1500 } }]
  };
  const book = ledger(group);
  assert.deepStrictEqual(['a', 'b', 'c'].map(id => book.lines[id][0].left), [0, -500, 1000]);
  assert.strictEqual(book.bills[0].left, 1000);
  assert.strictEqual(book.bills[0].overpaid, 500);
  assert.strictEqual(book.owedTo.a, 500);
});
