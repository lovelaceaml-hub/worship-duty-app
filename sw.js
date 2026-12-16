/* Service worker: offline copies of the app files, and push notifications.
   RELEASE is set by scripts/build.mjs. Each release keeps its own cache, and
   files carrying that release's ?v= stamp never change, so they are served
   straight from the cache. Unbuilt source (RELEASE 'DEV') is never cached.
   A new release is stored whole before it takes over: the worker follows
   every ?v= stamped address from index.html through the styles and modules
   (the build stamps each one), so even the first visit, and the first open
   after a release, leave a complete offline copy. The old release's copy is
   deleted only after that. */
const RELEASE = 'DEV';
const CACHE = 'wds-' + RELEASE;
const PREFETCH_LIMIT = 6;
const SCOPE = new URL('./', self.location);
const SHELL = SCOPE.href;

/* Addresses this release's files name: "styles/base.css?v=r1",
   "./store.js?v=r1", "../presider/index.js?v=r1". Those starting with ./ or
   ../ are module imports, relative to the file; the rest are relative to the
   app. */
function stampedIn(text, base) {
  const out = new Set();
  const pattern = new RegExp('[\\w./-]+\\?v=' + RELEASE + '\\b', 'g');
  for (const match of text.matchAll(pattern)) {
    const address = match[0];
    out.add(new URL(address, /^\.\.?\//.test(address) ? base : SHELL).href);
  }
  return out;
}

async function storeRelease() {
  const cache = await caches.open(CACHE);
  const queue = [SHELL].concat(['manifest.json', 'icon.svg'].map(file => new URL(file, SHELL).href));
  const seen = new Set(queue);
  while (queue.length) {
    const batch = queue.splice(0, PREFETCH_LIMIT);
    const results = await Promise.allSettled(batch.map(async url => {
      const response = await fetch(url, { cache: 'no-cache' }).catch(() => null);
      // All of the release or nothing: a partial copy must never take over.
      if (!response || !response.ok) throw new Error('A file of the release did not load: ' + url);
      let named = new Set();
      if (/\.(js|css)\?|\/$|\.html$/.test(url)) {
        const text = await response.clone().text();
        named = stampedIn(text, url);
        // A deploy between this worker and its page serves the next release's page.
        if (url === SHELL && !named.size) throw new Error('The app page belongs to another release.');
      }
      await cache.put(url, response);
      return named;
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    results.forEach(result => result.value.forEach(next => {
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }));
  }

  // Hosting can serve a new deploy's files even at old stamped addresses.
  // Check again after copying so a deploy during install cannot activate a
  // cache containing files from different releases.
  const marker = await fetch(new URL('release.json', SCOPE), { cache: 'no-store' });
  if (!marker.ok || (await marker.json())?.release !== RELEASE) {
    throw new Error('The release changed while its files were being stored.');
  }
}

self.addEventListener('install', event => {
  if (RELEASE === 'DEV') { self.skipWaiting(); return; }
  // A failed copy leaves the last release in charge, with its own copy; the
  // half-stored one is dropped, and the next visit tries again.
  event.waitUntil(storeRelease().then(() => self.skipWaiting(), async error => {
    await caches.delete(CACHE);
    throw error;
  }));
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('wds-') && name !== CACHE).map(name => caches.delete(name)));
  await self.clients.claim();
})()));

/* Push messages from the server are data-only, so this shows each one once. */
try {
  importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js');
  firebase.initializeApp({
    apiKey: 'AIzaSyAdOJ8cETHUqcyEbBSPbV6FnVn76ASB504',
    authDomain: 'lv-zion-duties.firebaseapp.com',
    projectId: 'lv-zion-duties',
    storageBucket: 'lv-zion-duties.firebasestorage.app',
    messagingSenderId: '246214644879',
    appId: '1:246214644879:web:2e5ee80c532b57872c8cfa'
  });
  firebase.messaging().onBackgroundMessage(payload => {
    const data = (payload && payload.data) || {};
    self.registration.showNotification(data.title || 'Worship duty update', { body: data.body || '', icon: 'icon.svg' });
    // The app icon's number: the count the server sends, else a plain mark until the app opens.
    if (self.navigator.setAppBadge) (data.badge != null && data.badge !== '' ? self.navigator.setAppBadge(Number(data.badge) || 0) : self.navigator.setAppBadge()).catch(() => {});
  });
} catch (_error) {
  // Offline: the cached app still opens.
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(windows => windows.length ? windows[0].focus() : self.clients.openWindow('./')));
});

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  return await cache.match(request) || fetch(request);
}

/* A navigation uses the freshest page online and the complete release's
   shell offline. Query strings do not need their own cached pages. */
async function appPage(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const hit = await (await caches.open(CACHE)).match(SHELL);
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (RELEASE === 'DEV' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.href.startsWith(SHELL)) return;
  const file = url.pathname.slice(SCOPE.pathname.length);
  if (request.mode === 'navigate' && (file === '' || file === 'index.html')) {
    event.respondWith(appPage(request));
  } else if (url.search === '?v=' + RELEASE || file === 'manifest.json' || file === 'icon.svg') {
    event.respondWith(fromCache(request));
  }
});
