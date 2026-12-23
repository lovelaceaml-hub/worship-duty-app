// One fresh, memory-only browser session per pane. The bundled SDK is fake.
(() => {
  const { role, scenario, screen, assets } = window.demo;
  const RealDate = Date, epoch = RealDate.parse('2026-07-07T10:00:00-07:00'), start = RealDate.now();
  window.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [Date.now()])); }
    static now() { return epoch + RealDate.now() - start; }
  };
  for (const name of ['localStorage', 'sessionStorage']) {
    const store = new Map();
    Object.defineProperty(window, name, { value: {
      get length() { return store.size; }, key: i => [...store.keys()][i] ?? null,
      getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k), clear: () => store.clear()
    }});
  }
  window.WD_FAKE = true;
  window.FIREBASE_CONFIG = { projectId: 'demo-wds' };
  window.fetch = async url => {
    const path = String(url).split('?')[0];
    if (!Object.hasOwn(assets, path)) throw Error('Offline design review');
    return new Response(assets[path], { headers: { 'Content-Type': 'application/json' } });
  };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.sampleCopy = text; } } });
  Object.defineProperty(navigator, 'share', { value: undefined });
  Object.defineProperty(window, 'Notification', { value: class {
    static permission = 'default';
    static async requestPermission() { return this.permission = 'granted'; }
  }});
  window.open = () => null;
  document.addEventListener('click', e => {
    if (e.target.closest('a[href]:not([href^="#"]),[data-act="calendar-subscribe"]')) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
  window.seedPreview = () => {
    const docs = window.__fixture.docs;
    if (screen !== 'gate') localStorage.setItem('wds-site-unlock', docs['app/settings'].sitePinHash);
    if (!['gate','login'].includes(screen)) localStorage.setItem('fake-auth-member', screen === 'pin' ? 'B. Silas' : role);
    if (screen !== 'welcome') localStorage.setItem('wds-welcome-seen', '{"*":1}');
    localStorage.setItem('wds-schedule-view', screen === 'week' ? 'week' : 'month');
    if (role === 'M. Ruth') {
      docs['schedule/2026-07-11_morning'].assignments.Presider = role;
      docs['setlists/2026-07-11_morning'].presider = role;
    }
    delete docs['schedule/2026-07-18_morning'].assignments['Usher Front'];
    if (scenario === 'empty') {
      for (const k in docs) if (/^(requests|schedule|feedback|songStats|setlists)\//.test(k)) delete docs[k];
    }
    if (scenario === 'error') {
      window.__fakeFail = new Proxy({}, { get: () => 'unavailable' });
      window.__fixture.denied.push('feedback', 'departments/Usher Sisters/members');
    }
    if (scenario === 'busy' || scenario === 'long') {
      const template = Object.values(docs).find(d => d.requesterUid);
      let count = 0;
      for (const [key, service] of Object.entries(docs)) {
        if (!key.startsWith('schedule/') || service.date < '2026-07-12') continue;
        const duty = Object.keys(service.assignments).find(duty => service.assignments[duty] === 'S. Leah');
        if (!duty) continue;
        const svcId = key.slice(9), id = svcId + '_leah';
        docs['requests/' + id] = { ...template, svcId, id, date: service.date, service: service.service, worship: service.worship, duty,
          note: 'I will be traveling with my family.', createdAt: template.createdAt - ++count * 60000 };
      }
      for (let i = 2; i <= 70; i++) docs['feedback/note-' + i] = { ...docs['feedback/note-1'], createdAt: Date.now() - i * 60000, message: 'Sample ' + i + ' · Can we see next week’s changes together?' };
    }
    if (scenario === 'long') {
      const replace = value => JSON.parse(JSON.stringify(value).replaceAll('S. Esther', 'S. Esther-Alexandra-Montgomery MacAllister').replaceAll('S. Naomi', 'S. Naomi-Rosalie-Catherine de la Cruz'));
      window.__fixture.docs = replace(docs);
      window.__fixture.accounts = replace(window.__fixture.accounts);
      window.SONG_SEED.songs[0].title = 'A Long Song Title for a Congregation Singing Together on Sabbath Morning';
    }
  };
})();
