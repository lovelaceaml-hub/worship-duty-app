/* A round button above the tab bar that scrolls the Schedule to its end. It
   shows while the end of the page is more than 120px away. */
const ROOM = 120;
let button = null;
let shown = false;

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
  window.addEventListener('scroll', place, { passive: true });
  window.addEventListener('resize', place);
}

/* Called after every redraw: `on` while the Schedule is the screen. */
export function syncScrollEnd(on) {
  if (!button && !on) return;
  if (!button) make();
  shown = on;
  requestAnimationFrame(place);
}
