/* Requests and cover asks have the same Firestore read scope. Keep the
   subscriptions, duplicate removal and cleanup in one place. */
import { fb } from '../firebase.js';
import { session } from '../store.js';

/* While viewing as someone the underlying Firebase uid is still the
   administrator's. It must never supply a personal inbox in that view. */
export const personalUid = () => session.member?.viewOnly ? '' : session.user?.uid || '';

function readScope(member) {
  // Match rolesOf, adminAccount, leaderAccount and ledBy in firestore.rules.
  const roles = Array.isArray(member.roles) && member.roles.length ? member.roles : [member.role];
  const admin = member.admin === true || roles.includes('admin') || roles.includes('administrator');
  const leader = member.departmentLeader === true || roles.includes('departmentLeader') || roles.includes('leader');
  const departments = !admin && leader && Array.isArray(member.departments)
    ? [...new Set(member.departments.filter(name => typeof name === 'string' && name))] : [];
  return { admin, departments };
}

export function memberList(collectionName, personalFields, { reset, receive, failed }) {
  let current = null;
  return function watch(enabled = true) {
    const member = enabled && session.status === 'verified' && fb.db ? session.member : null;
    const scope = member && readScope(member);
    const uid = personalUid();
    const key = member && JSON.stringify([uid, member.memberName, member.roleVersion, scope]);
    if (current && key === current.key && !current.failed) return;
    const previous = current;
    current = null;
    previous?.stop.forEach(stop => stop());
    reset();
    if (!member) return;
    const group = current = { key, stop: [], failed: false };
    const collection = fb.collection(fb.db, collectionName);
    const sources = [];
    if (scope.admin) {
      // This already includes every personal document.
      sources.push({ query: collection, wide: true });
    } else {
      for (let from = 0; from < scope.departments.length; from += 10) {
        sources.push({ query: fb.query(collection, fb.where('department', 'in', scope.departments.slice(from, from + 10))), wide: true });
      }
      if (uid) for (const field of personalFields) {
        sources.push({ query: fb.query(collection, fb.where(field, '==', uid)), wide: false });
      }
    }
    const lists = new Map();
    function publish() {
      const all = new Map();
      for (const list of lists.values()) for (const record of list) all.set(record.id, record);
      receive(all, !group.failed && lists.size === sources.length);
    }
    if (!sources.length) publish();
    sources.forEach(source => {
      group.stop.push(fb.onSnapshot(source.query, snapshot => {
        if (current !== group) return;
        lists.set(source, snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })));
        publish();
      }, error => {
        if (current !== group) return;
        group.failed = true;
        lists.delete(source);
        publish();
        failed(error, source.wide);
      }));
    });
  };
}
