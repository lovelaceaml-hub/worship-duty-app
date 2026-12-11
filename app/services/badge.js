/* The number on the app icon (Badging API, where the phone or computer has
   it): how many things wait for this member. It comes from the same place
   as Little's colour (services/alerts.js). A list of alerts counts each one;
   the single current alert counts 1, or 0 when it is "none". */

export function badgeCount(alerts) {
  if (Array.isArray(alerts)) return alerts.filter(alert => alert && alert.kind && alert.kind !== 'none').length;
  return alerts && alerts.kind && alerts.kind !== 'none' ? 1 : 0;
}

let shown = -1;

/* `alerts` undefined leaves the badge as it is (the app is still opening or
   offline); null clears it (signed out). Calls only when the number changes. */
export function syncBadge(alerts, nav = typeof navigator === 'undefined' ? null : navigator) {
  if (alerts === undefined || !nav || typeof nav.setAppBadge !== 'function') return;
  const count = alerts === null ? 0 : badgeCount(alerts);
  if (count === shown) return;
  shown = count;
  const done = count ? nav.setAppBadge(count) : (nav.clearAppBadge ? nav.clearAppBadge() : nav.setAppBadge(0));
  if (done && typeof done.catch === 'function') done.catch(() => {});
}
