/* Who may change songs: the service's assigned Presider, song editors and
   administrators (permissions.js canEditSongs). Song history, and song lists
   for dates with no Presider duty, are for song editors and administrators. */
import { data } from '../store.js';
import { serviceId } from '../lib/services.js';
import { canEditSongsFor } from '../services/access.js';

function scheduledService(list) {
  const id = list.id || serviceId({ date: list.date, service: list.serviceLabel || list.service });
  return data.services.find(item => serviceId(item) === id);
}

/* Whether this member may change a list. A list counted as sung is history:
   it stays as it was sung, so the song counts stay right (song editors
   correct a song's history in History). */
export function canEdit(setlistOrService) {
  if (setlistOrService && setlistOrService.status === 'sung') return false;
  if (!setlistOrService) return false;
  const service = scheduledService(setlistOrService);
  return canEditSongsFor({ presider: service?.assignments?.Presider || '' });
}

export function canManageSongs() {
  return canEditSongsFor({});
}
