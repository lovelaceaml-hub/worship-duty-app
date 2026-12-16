import test from 'node:test';
import assert from 'node:assert/strict';
import { PASTELS, pastelOf, servicePastel } from '../../app/lib/pastel.js';

test('a member keeps the same pastel, whatever the spacing or case', () => {
  assert.ok(PASTELS.includes(pastelOf('B. Adam')));
  assert.equal(pastelOf('B. Adam'), pastelOf(' b. adam '));
  assert.equal(pastelOf(''), '');
});

test('names spread over several pastels', () => {
  const names = ['B. Adam', 'S. Leah', 'S. Grace', 'E. Silvan', 'M. Ruth', 'B. Caleb', 'S. Hannah', 'E. Joseph'];
  assert.ok(new Set(names.map(pastelOf)).size >= 4);
});

test('service times have their own pastel', () => {
  assert.equal(servicePastel({ service: 'Morning' }), 'peach');
  assert.equal(servicePastel({ service: 'Afternoon' }), 'mint');
  assert.equal(servicePastel({ service: 'Evening' }), 'lavender');
  assert.equal(servicePastel({ service: 'Commemoration' }, '19:30'), 'lavender');
  assert.equal(servicePastel({ service: 'Commemoration' }, '09:00'), 'peach');
  assert.equal(servicePastel({ service: 'Commemoration' }), 'sky');
});
