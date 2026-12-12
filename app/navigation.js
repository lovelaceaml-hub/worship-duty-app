/* Moving around the app: the tabs, the menu button, the account menu, and
   reloading after an update. */
import { defineActions } from './actions.js';
import { ui } from './store.js';
import { goTo, render, mayLeave } from './render.js';
import { signOut } from './services/session.js';
import { ACCOUNT_VIEWS } from './ui/header.js';
import { transitionView, turn } from './ui/motion.js';

const SCHEDULE_TABS = ['my', 'schedule'];

export function openTab(tab) {
  if (!mayLeave(tab)) return;
  // My Duty and the Schedule share their place in time; moving between
  // them starts again from the next service.
  const across = SCHEDULE_TABS.includes(tab) && SCHEDULE_TABS.includes(ui.tab) && tab !== ui.tab;
  if (across) Object.assign(ui.schedule, { week: '', month: '', date: '', time: '', detail: '', cantPick: '', filters: false });
  transitionView(() => goTo(tab, { asked: true }));
}

defineActions({
  'skip-to-content': { public: true, run: (_el, event) => {
    event.preventDefault(); // Keep an invitation link's fragment intact.
    document.getElementById('view')?.focus();
  } },
  tab: { public: true, run: el => openTab(el.dataset.tab) },
  /* The menu button opens the side menu (ui/header.js) once someone is signed in;
     before that it goes to the schedule. */
  'open-side-menu': { public: true, run: () => { if (!ui.me) openTab('schedule'); } },
  account: {
    allowed: el => !!ACCOUNT_VIEWS[el.dataset.view],
    run: el => {
      // Where the member came from, for Tasks' back (a swipe right).
      if (el.dataset.view === 'tasks' && ui.account !== 'tasks') ui.accountFrom = { tab: ui.tab, account: ui.account };
      goTo('my', { account: el.dataset.view });
      const heading = document.querySelector('#view h2');
      if (heading) heading.focus({ preventScroll: true });
    }
  },
  'account-back': {
    run: () => {
      const from = ui.accountFrom || { tab: 'my', account: '' };
      ui.accountFrom = null;
      goTo(from.tab, from.account ? { account: from.account } : {});
    }
  },
  'sign-out': { public: true, run: () => { if (mayLeave('sign-out')) signOut(); } },
  reload: { public: true, run: () => location.reload() },
  expand: { public: true, run: el => { ui.expanded[el.dataset.key] = !ui.expanded[el.dataset.key]; turn(el.dataset.key); render(); } }
});
