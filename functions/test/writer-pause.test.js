'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { hashPin } = require('../member-auth.js');
const { loadIndex } = require('./load-index.js');

const pausePath = 'app/writerPause';
const adminName = 'Fictional Leader';
const auth = { uid: 'member:' + adminName, token: { memberId: adminName, memberName: adminName, roleVersion: 1 } };
const writeBlocked = { code: 'failed-precondition', details: { reason: 'writer-paused' } };
const newDocs = () => ({
  ['accounts/' + adminName]: { memberName: adminName, active: true, roles: ['admin'], departments: ['Worship'], roleVersion: 1 },
  'app/settings': { features: { sheetSync: true } },
  'app/members': { list: [adminName] }
});

test('paused callables preserve sign-in and reads but reject writes, including manual Sheet sync', async () => {
  const docs = newDocs();
  const syntheticPin = '472961';
  docs['accounts/' + adminName].pinHash = await hashPin(syntheticPin);
  let sheetReads = 0;
  const { functions, restore } = loadIndex(docs, {fetch: async () => {
    sheetReads++;
    return {ok: false, status: 503};
  }});
  const invoke = (name, data = {}) => functions[name].run({ auth, data });
  try {
    await assert.rejects(invoke('syncSheetNow'), { details: { reason: 'sheet-problem' } });
    docs[pausePath] = { paused: true };
    for (const name of ['assignDepartmentDuty', 'saveMemberAvailability', 'syncSheetNow', 'addServiceYear', 'plannerAssistant']) {
      await assert.rejects(invoke(name), writeBlocked);
    }
    assert.equal(sheetReads, 1);
    const login = await functions.verifyMemberPin.run({
      data: { selectedMemberId: adminName, selectedMemberName: adminName, pin: syntheticPin }
    });
    assert.ok(login.token);
    assert.equal((await invoke('listDepartmentRoster', { departmentId: 'Worship' })).ok, true);
    await assert.rejects(invoke('checkSheet'), { details: { reason: 'sheet-not-set' } });
    docs[pausePath] = { paused: false };
    await assert.rejects(invoke('syncSheetNow'), { details: { reason: 'sheet-problem' } });
    assert.equal(sheetReads, 2);
  } finally {
    restore();
  }
});

test('paused job and trigger handlers have no side effects and schedule projection resumes when reopened', async () => {
  const docs = newDocs();
  let sheetReads = 0;
  const { functions, sent, restore } = loadIndex(docs, {fetch: async () => {
    sheetReads++;
    return {ok: false, status: 503};
  }});
  const service = { date: '2026-12-19', service: 'Morning', time: '10:00', worship: 'Sabbath Day', assignments: { Presider: adminName } };
  const event = {
    data: { before: { exists: false }, after: { exists: true, data: () => service } },
    params: { id: '2026-12-19_morning' }
  };
  docs['schedule/' + event.params.id] = service;
  docs['departments/Worship/members/fictional'] = { memberName: adminName };
  try {
    docs[pausePath] = { paused: true };
    const snapshot = structuredClone(docs);
    for (const name of ['coverAskTimeouts', 'dutyReminders', 'scheduledSheetSync', 'yearlyServices', 'servingMembers', 'songHistoryRecorder']) {
      await functions[name].run({});
    }
    await functions.onScheduleWrite.run(event);
    assert.deepEqual(docs, snapshot);
    assert.deepEqual(sent, []);
    assert.equal(sheetReads, 0);
    delete docs[pausePath];
    await functions.onScheduleWrite.run(event);
    assert.ok(Object.keys(docs).some(path => path.startsWith('departmentAssignments/')));
  } finally {
    restore();
  }
});
