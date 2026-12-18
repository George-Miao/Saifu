import assert from 'node:assert/strict'
import test from 'node:test'
import { cents, dollars, money } from '../src/utils/money.ts'

test('decimal inputs accept omitted dollars or cents without shifting the decimal point', () => {
  assert.equal(cents('0'), 0)
  assert.equal(cents('.05'), 5)
  assert.equal(cents('1.'), 100)
  assert.equal(cents('001.2'), 120)
  assert.equal(dollars(5), '0.05')
  assert.equal(dollars(120), '1.20')
})

test('adjacent cents stay distinct up to the last safe cent', () => {
  assert.equal(cents('90071992547409.90'), 9_007_199_254_740_990)
  assert.equal(cents('90071992547409.91'), 9_007_199_254_740_991)
  assert.equal(dollars(9_007_199_254_740_990), '90071992547409.90')
  assert.equal(cents('90071992547409.92'), null)
})

test('invalid amounts are rejected rather than rounded or partially parsed', () => {
  for (const value of ['', '.', '-1', '+1', ' 1', '1.005', '1e2', '1,000', '$5', '3.4.5']) {
    assert.equal(cents(value), null, JSON.stringify(value))
  }
})

test('display amounts omit whole-dollar cents but retain fractional deficits', () => {
  assert.equal(money(123400), '$1,234')
  assert.equal(money(-123450), '-$1,234.50')
})
