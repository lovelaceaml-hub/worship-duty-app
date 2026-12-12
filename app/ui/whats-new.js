/* Whether the member has seen What's new for the current version: until
   they open the Tasks page (screens/tasks.js), the Tasks button and
   Little's Recent activity entry carry a dot. Kept on the device under
   wds-whats-new-seen. */
import { readText, writeText } from '../store.js';

/* Change this when the list changes, so the dot shows again. */
const WHATS_NEW_VERSION = '2026-12';
const SEEN_KEY = 'wds-whats-new-seen';

export const whatsNewUnread = () => readText(SEEN_KEY) !== WHATS_NEW_VERSION;

export function markWhatsNewSeen() {
  if (whatsNewUnread()) writeText(SEEN_KEY, WHATS_NEW_VERSION);
}
