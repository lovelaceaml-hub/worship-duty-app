/* A trade of two duties on the real Firestore engine: Little's file import
   (app/services/planner.js, trades) takes both duties and gives them in one
   save, so the server writes the same assignment document twice in one
   transaction. Every member is made up. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../functions/index.js', import.meta.url));
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { createDepartmentHandlers } = require('./department-handlers');

test('two people trade duties in one save', async t => {
  const app = initializeApp({ projectId: 'demo-wds-trade' }, 'trade');
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const id = '2031-10-11_morning', department = 'Usher Sisters';
  await db.doc('schedule/' + id).set({ date: '2031-10-11', time: '09:00', service: 'Morning', worship: 'Sabbath Day', assignments: { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Naomi' } });
  for (const memberName of ['S. Leah', 'S. Naomi']) {
    const uid = 'member:' + memberName;
    await db.doc('departments/' + department + '/members/' + uid).set({ uid, memberUid: uid, department, departmentId: department, memberName, role: 'member', status: 'active',
      eligibleDuties: ['Usher Door', 'Usher Front'], schedulable: true, revision: 1,
      availability: { recurring: { 'early-morning': 'available', morning: 'available', afternoon: 'available', evening: 'available', commemoration: 'available' }, exceptions: {} } });
  }
  const { saveDepartmentAssignments } = createDepartmentHandlers({ db, now: Date.now });
  const step = (duty, memberName, expectedMemberName) => ({ serviceId: id, duty, memberUid: memberName && 'member:' + memberName, expectedMemberName });
  const result = await saveDepartmentAssignments({
    auth: { uid: 'member:B. Adam', token: { memberId: 'B. Adam', memberName: 'B. Adam', role: 'admin', roles: ['admin'], admin: true, departments: [] } },
    data: { departmentId: department, changes: [
      step('Usher Door', '', 'S. Leah'), step('Usher Front', '', 'S. Naomi'),
      step('Usher Door', 'S. Naomi', ''), step('Usher Door', 'S. Leah', ''),
      step('Usher Front', 'S. Leah', ''), step('Usher Front', 'S. Naomi', '')] }
  });
  assert.deepEqual((await db.doc('schedule/' + id).get()).data().assignments, { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' });
  assert.deepEqual(result.skipped.map(item => item.reason), ['changed', 'changed']);
  const records = (await db.collection('departmentAssignments').get()).docs.map(doc => doc.data()).filter(record => record.serviceId === id);
  assert.deepEqual(records.map(record => record.duty + ' ' + record.memberName).sort(), ['Usher Door S. Naomi', 'Usher Front S. Leah']);
});
