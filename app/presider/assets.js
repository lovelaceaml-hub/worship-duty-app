/* Schedule, search, import review and the planner can all request the same
   catalog. Share each in-flight load. A retry only replaces failed tags. */
const loads = new Map();

function asset(url, stylesheet = false) {
  if (!loads.has(url)) {
    const tag = stylesheet
      ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url })
      : Object.assign(document.createElement('script'), { src: url });
    const loading = new Promise((resolve, reject) => {
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error('Could not load ' + url));
      document.head.appendChild(tag);
    }).catch(error => {
      tag.remove();
      loads.delete(url);
      throw error;
    });
    loads.set(url, loading);
  }
  return loads.get(url);
}

export function loadSongSeed() {
  return window.SONG_SEED?.songs?.length ? Promise.resolve() : asset('song-seed.js?v=DEV');
}

export function loadPlannerAssets() {
  return Promise.all([loadSongSeed(), asset('styles/presider.css?v=DEV', true), asset('song-lib.js?v=DEV')]);
}
