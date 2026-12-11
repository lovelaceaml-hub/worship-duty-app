/* Marks a freshly shown screen so styles/motion.css can play its entrance.
   The mark comes off once the longest entrance (.5s plus stagger) is over, so
   live redraws of the same screen never replay it. */
let timer = 0;

export function enterView(view) {
  if (!view) return;
  clearTimeout(timer);
  view.removeAttribute('data-enter');
  void view.offsetWidth; // restart the animation on back-to-back changes
  view.setAttribute('data-enter', '');
  timer = setTimeout(() => view.removeAttribute('data-enter'), 900);
}

