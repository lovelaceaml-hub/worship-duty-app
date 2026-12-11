/* A round button above the tab bar that scrolls the Schedule to its end. It
   shows while the end of the page is more than 120px away, and not on a
   service's own page. While the page scrolls it fades out (is-scrolling),
   so it never sits over the cards being read, and comes back once the page
   has been still for a moment. Reduced motion drops the fade, not the hiding. */
const ROOM = 120;
const STILL_MS = 700;
let button = null;
let shown = false;
let settle = 0;

function scrolling() {
  if (!button || button.hidden) return;
  button.classList.add('is-scrolling');
  clearTimeout(settle);
  settle = setTimeout(() => { if (button) button.classList.remove('is-scrolling'); }, STILL_MS);
}

function place() {
  if (!button) return;
  const page = document.documentElement;
  const left = page.scrollHeight - (window.scrollY + window.innerHeight);
  const show = shown && left > ROOM;
  if (button.hidden === !show) return;
  button.hidden = !show;
}

function make() {
  button = document.createElement('button');
  button.type = 'button';
  button.className = 'scroll-end';
  button.hidden = true;
  button.setAttribute('aria-label', 'Scroll to the end');
  button.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 4v11M5 10.5l5 5 5-5"/></svg>';
  button.addEventListener('click', () => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: still ? 'auto' : 'smooth' });
  });
  document.body.appendChild(button);
  window.addEventListener('scroll', () => { place(); scrolling(); }, { passive: true });
  window.addEventListener('resize', place);
}

/* Called after every redraw: `on` while the Schedule's list is the screen. */
export function syncScrollEnd(on) {
  if (!button && !on) return;
  if (!button) make();
  shown = on;
  requestAnimationFrame(place);
}
