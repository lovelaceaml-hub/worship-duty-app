'use strict';

/* One way to compare member names on the server: app/nameMap first, then the
   built-in old spellings, repeated until the name stops changing. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { canonicalName, cleanName, usableMemberName } = require('../names.js');

test('a name reaches its current spelling through both maps, in any number of steps', () => {
  assert.equal(canonicalName('  S.  Leah '), 'S. Leah');
  assert.equal(canonicalName('B. Gil'), 'B. Gilbert', 'built-in spellings apply without a name map');
  assert.equal(canonicalName('D. Clio', { 'M. Clio': 'M. Clio K' }), 'M. Clio K', 'a renamed member is found under an older spelling');
  assert.equal(canonicalName('Briseis', { Briseis: 'S. Briseis' }), 'S. Briseis');
  assert.equal(canonicalName('D. Clio', { 'D. Clio': 'S. Clio' }), 'S. Clio', 'the name map wins over the built-in list');
  assert.equal(canonicalName('M. Clio', { 'M. Clio': 'D. Clio' }), 'D. Clio', 'a loop stops at the last new name');
  const sandoval = { 'S. Minerva S': 'S. Minerva Dunmore' };
  assert.equal(canonicalName('S. Minerva S', sandoval), 'S. Minerva Dunmore', 'a rename to a built-in spelling holds');
  assert.equal(canonicalName('S. Minerva Dunmore', sandoval), 'S. Minerva Dunmore', 'and is not changed back');
  assert.equal(canonicalName('constructor'), 'constructor', 'only the list\'s own spellings');
  assert.equal(canonicalName(''), '');
  assert.equal(canonicalName(null), '');
});

test('Sheet names are cleaned and then put in their current spelling', () => {
  assert.equal(cleanName('s Leah\n'), 'S. Leah');
  assert.equal(cleanName('b Gil'), 'B. Gilbert');
  assert.equal(cleanName('Briseis', { Briseis: 'S. Briseis' }), 'S. Briseis');
});

test('a name with a slash cannot be a sign-in name', () => {
  assert.equal(usableMemberName('S. Leah'), true);
  assert.equal(usableMemberName('S. Leah/S. Ruth'), false);
  assert.equal(usableMemberName(''), false);
});
