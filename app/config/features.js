/* The switches in Manage, Features. Each is saved in app/settings.features
   and applies to every member. `on` is the value when nothing is saved. */
export const FEATURES = [
  { id: 'siteLock', label: 'Site passcode', description: 'Ask for the 4-digit passcode the first time the app opens on a device.', on: true },
  { id: 'notifications', label: 'New duty alerts', description: 'Tell members when a duty is added for them.', on: true },
  { id: 'reminders', label: 'Day-before reminders', description: 'Remind members in the 24 hours before each duty.', on: true },
  { id: 'calendarExport', label: 'Calendar link', description: 'Members can add their duties to their phone calendar.', on: true },
  { id: 'whoElse', label: 'Who else is serving', description: 'Show everyone serving at the same service in My Duty.', on: true },
  { id: 'choirSong', label: 'Choir song', description: 'Show the choir song on each service.', on: true },
  { id: 'songPicker', label: 'Presider song planner', description: 'Presiders get the Presider tab to plan their songs.', on: true },
  { id: 'pastServices', label: 'Past services', description: 'Members can look back at services that already happened.', on: true },
  { id: 'emptyDuties', label: 'Unfilled duties', description: 'Show every duty on the schedule, even ones with no one assigned.', on: false },
  { id: 'conflictWarnings', label: 'Double duty warnings', description: 'Show a mark on the schedule beside a person who has two duties in one service. Leaders always see them in Manage.', on: true },
  { id: 'sheetSync', label: 'Google Sheet import', description: 'Bring schedule changes in from the Google Sheet (checked every 10 minutes).', on: true },
  { id: 'sheetWrite', label: 'Write changes to the Sheet', description: 'Duty changes made in the app go into the Sheet\'s Entry grid, and the import reads that grid. Paste the Sheet\'s link in Manage, Data and check it first.', on: false },
  { id: 'changeRequests', label: 'Change requests', description: 'Members can request a change from My Duty.', on: true },
  { id: 'swaps', label: 'Swaps', description: 'In My Duty, members can ask a teammate to take or trade a duty. Once the teammate accepts, a leader approves it in Manage under Requests.', on: false }
];

export function featureOn(settings, id) {
  const saved = (settings && settings.features) || {};
  if (Object.prototype.hasOwnProperty.call(saved, id)) return saved[id] === true;
  const feature = FEATURES.find(item => item.id === id);
  return feature ? feature.on : true;
}
