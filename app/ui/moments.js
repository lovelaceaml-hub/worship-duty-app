/* Success moments: a small ink Lottie mark over the screen (ui/motion.js
   celebrate, which loads the player only now), Little's cheer, and a light
   tap on phones that have one (Android; iOS ignores it). Never in the way
   of a tap: the mark takes no pointer events.
     request-sent    a change request or a swap was sent
     swap-done       a swap both sides agreed to, or a leader approved
     duty-confirmed  a leader saved duties to the schedule
     streak          the current streak grew (Your serving) */
import { celebrate } from './motion.js';
import { cheer } from './little.js';

export function moment(name) {
  celebrate(name);
  cheer();
  try { navigator.vibrate?.(12); } catch (_error) { /* not allowed here */ }
}
