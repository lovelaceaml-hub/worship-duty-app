/* A duty given or taken in Manage, with Undo: "Gave Usher Front to
   B. Caleb · Undo". Undo puts the person who had it back (or leaves it empty
   again) through the same save as the change, planner.js saveDuty. */
import { nameOf } from '../store.js';
import { dutyName, departmentOf } from '../config/duties.js';
import { saveDuty, dutyProblem } from '../services/planner.js';
import { profileNamed } from '../services/rosters.js';
import { withUndo } from './undo.js';

export function saveDutyWithUndo(service, duty, profile) {
  const holder = (service.assignments || {})[duty] || '';
  const label = profile
    ? 'Gave ' + dutyName(duty) + ' to ' + nameOf(profile.memberName)
    : 'Took ' + nameOf(holder) + ' off ' + dutyName(duty);
  const back = holder ? profileNamed(departmentOf(duty).name, holder) : null;
  // Someone who is not on the department's list any more cannot be put back.
  if (holder && !back) return saveDuty(service, duty, profile);
  // A failed save is said once, in the Retry toast, with its reason.
  return withUndo(label, () => saveDuty(service, duty, profile, { quiet: true }), () => saveDuty(service, duty, back, { quiet: true }),
    { failed: () => dutyProblem() || dutyName(duty) + ' was not saved.' });
}
