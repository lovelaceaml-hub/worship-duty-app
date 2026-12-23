/* Swaps with a named teammate, outside the browser: the steps a swap shows,
   its id, and who can be asked, which must be the planner's rule and the
   same answer the server gives (functions/swaps.js). Made-up members. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { swapStatus, isWaiting, swapId, swapOptions } from '../../app/lib/swaps.js';
import { DEPARTMENTS } from '../../app/config/duties.js';

const require = createRequire(import.meta.url);
const server = require('../../functions/swaps.js');

const SISTERS = ['Usher Door', 'Usher Front', 'Usher Back'];
const sister = (name, extra = {}) => Object.assign({
  memberUid: 'uid-' + name, departmentId: 'Usher Sisters', memberName: name, status: 'active', schedulable: true,
  eligibleDuties: SISTERS, availability: { recurring: {}, exceptions: {} }, role: 'member'
}, extra);
const sat = { date: '2026-10-03', time: '10:00', service: 'Morning', worship: 'Sabbath Day',
  assignments: { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Naomi', Presider: 'B. Adam' } };
const next = { date: '2026-10-10', time: '10:00', service: 'Morning', worship: 'Sabbath Day',
  assignments: { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Ruth' } };
const profiles = [sister('S. Leah'), sister('S. Naomi'), sister('S. Ruth'),
  sister('S. Esther', { availability: { recurring: {}, exceptions: { '2026-10-03': { morning: 'unavailable' } } } }),
  sister('S. Joy', { schedulable: false }), sister('S. Mary', { eligibleDuties: ['Usher Back'] })];
const NOW = new Date('2026-10-01T10:00:00-07:00');
const dutiesOf = duty => DEPARTMENTS.find(department => department.duties.includes(duty)).duties;

test('who can take the duty, and what can come back, by the planner\'s rule', () => {
  const options = swapOptions({ requester: profiles[0], service: sat, duty: 'Usher Door', profiles, services: [sat, next], dutiesOf });
  assert.deepEqual(options.map(item => [item.memberName, item.oneWay, item.returns.map(back => back.serviceId + ' ' + back.duty)]), [
    // S. Naomi already ushers on the 3rd, so only a trade of that duty works.
    ['S. Naomi', false, ['2026-10-03_morning Usher Front']],
    ['S. Ruth', true, ['2026-10-10_morning Usher Front']]
  ]);
});

test('the app and the server give the same teammates and returns', () => {
  const id = service => service.date + '_' + service.service.toLowerCase();
  const app = swapOptions({ requester: profiles[0], service: sat, duty: 'Usher Door', profiles, services: [sat, next], dutiesOf });
  const fromServer = server.swapOptions({ departmentId: 'Usher Sisters', requester: profiles[0], service: { id: id(sat), data: sat }, duty: 'Usher Door',
    profiles, services: [sat, next].map(service => ({ id: id(service), data: service })), at: NOW.getTime() });
  assert.deepEqual(app, fromServer);
});

test('a swap waits for the teammate, then the leader; past once its service starts', () => {
  const services = [sat];
  const swap = status => ({ status, svcId: '2026-10-03_morning', date: '2026-10-03', service: 'Morning' });
  assert.equal(swapStatus(swap('pending'), services, NOW), 'pending');
  assert.equal(swapStatus(swap('accepted'), services, NOW), 'accepted');
  assert.equal(isWaiting(swap('accepted'), services, NOW), true);
  for (const status of ['approved', 'declined', 'partner-declined', 'withdrawn']) assert.equal(isWaiting(swap(status), services, NOW), false, status);
  const later = new Date('2026-10-03T10:30:00-07:00');
  assert.equal(swapStatus(swap('pending'), services, later), 'past');
  assert.equal(swapStatus(swap('approved'), services, later), 'approved');
  // A service that was moved: its own date and label still count.
  assert.equal(swapStatus(swap('pending'), [], later), 'past');
});

test('a swap id is the change request id of the same duty, marked as a swap', () => {
  assert.equal(swapId('2026-10-03_morning', 'Usher #1', 5), 'swap_2026-10-03_morning_usher-1_5');
});

test('a trade closes at the earlier service, including when the return service moved', () => {
  const swap = { status: 'accepted', svcId: '2026-10-10_morning', date: next.date, service: next.service,
    returnSvcId: '2026-10-03_morning', returnDate: sat.date, returnService: sat.service, returnDuty: 'Usher Door' };
  const start = new Date('2026-10-03T10:00:00-07:00');
  assert.equal(swapStatus(swap, [sat, next], new Date(start - 1)), 'accepted');
  assert.equal(swapStatus(swap, [sat, next], start), 'past');
  assert.equal(isWaiting(swap, [next], start), false);
  assert.equal(isWaiting(swap, [{ ...sat, time: '11:00' }, next], start), true);
  assert.equal(swapStatus({ ...swap, status: 'approved' }, [sat, next], start), 'approved');
  assert.equal(isWaiting({ ...swap, returnDuty: '' }, [sat, next], start), true);
});
