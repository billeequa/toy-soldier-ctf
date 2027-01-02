// Menu motion. The game switches screens by toggling `hidden`, and that stays
// immediate: these helpers only keep what just left on screen while it moves out.
const EASE = 'cubic-bezier(.22, .8, .3, 1)';
const LEAVE_MS = 200;
const ENTER_MS = 360;
const CONFIRM_MS = 200;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = el => el.getClientRects().length > 0;
// Rects are in screen pixels, while styles on a zoomed card are not.
const zoomOf = el => el.currentCSSZoom ?? 1;

let finish = null;
/** End a slide that is still running, before the screen changes some other way. */
export const settleContent = () => finish?.();

/**
 * Run `change`, then slide the parts it hid out of `card` and the parts it showed in.
 * @param {number} direction 1 moves forward (leaves to the left), -1 moves back.
 * @param {HTMLElement} [anchor] stays on screen and glides to its new position.
 */
export function slideContent(card, parts, direction, change, anchor) {
  finish?.();
  if (!shown(card) || still()) { change(); return; }
  const zoom = zoomOf(card);
  const before = card.getBoundingClientRect();
  const anchorBefore = anchor?.getBoundingClientRect();
  const visible = new Map(parts.filter(shown).map(el =>
    [el, { rect: el.getBoundingClientRect(), display: getComputedStyle(el).display }]));
  change();
  if (!shown(card)) return;
  card.scrollTop = 0;
  const after = card.getBoundingClientRect();
  const leaving = [...visible.keys()].filter(el => !shown(el));
  const entering = parts.filter(el => !visible.has(el) && shown(el));
  if (!leaving.length && !entering.length) return;

  const animations = [], touched = [];
  const style = (el, values) => { touched.push([el, Object.keys(values)]); Object.assign(el.style, values); };
  const play = (el, frames, options) => animations.push(el.animate(frames, { easing: EASE, fill: 'backwards', ...options }));

  // Measure everything before the card is resized.
  const widths = entering.map(el => el.getBoundingClientRect().width / zoom);
  const anchorAfter = anchor?.getBoundingClientRect();
  entering.forEach((el, i) => {
    style(el, { width: widths[i] + 'px' });
    play(el, [{ opacity: 0, transform: `translateX(${direction * 64}px)` }, { opacity: 1, transform: 'none' }],
      { duration: ENTER_MS - 100, delay: 100 });
  });
  for (const el of leaving) {
    const { rect, display } = visible.get(el);
    el.classList.add('leaving');
    el.inert = true;
    el.style.setProperty('--leaving-display', display);
    style(el, {
      position: 'absolute', margin: '0', width: rect.width / zoom + 'px',
      left: (rect.left - before.left) / zoom - card.clientLeft + 'px',
      top: (rect.top - before.top) / zoom - card.clientTop + 'px',
    });
    play(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${direction * -64}px)` }],
      { duration: LEAVE_MS, fill: 'both' });
  }
  play(card, [
    { width: before.width / zoom + 'px', height: before.height / zoom + 'px' },
    { width: after.width / zoom + 'px', height: after.height / zoom + 'px' },
  ], { duration: ENTER_MS });
  if (anchor && shown(anchor)) {
    const shift = ((anchorBefore.left - before.left) - (anchorAfter.left - after.left)) / zoom;
    if (Math.abs(shift) > 1) play(anchor, [{ transform: `translateX(${shift}px)` }, { transform: 'none' }], { duration: ENTER_MS });
  }
  card.classList.add('is-moving');

  const done = finish = () => {
    if (finish === done) finish = null;
    for (const animation of animations) animation.cancel();
    for (const [el, names] of touched) for (const name of names) el.style[name] = '';
    for (const el of leaving) {
      el.classList.remove('leaving');
      el.inert = false;
      el.style.removeProperty('--leaving-display');
    }
    card.classList.remove('is-moving');
  };
  // Timed rather than event driven, so slow frames cannot leave the menu locked mid-move.
  setTimeout(() => { if (finish === done) done(); }, ENTER_MS + 90);
}

/** Slide in one tab's panel from the side its tab is on. */
export function slideIn(panel, direction) {
  if (!panel || still() || !shown(panel)) return;
  panel.animate([{ opacity: 0, transform: `translateX(${direction * 40}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 280, easing: EASE });
}

let pendingChoice = 0;
/** Light up the chosen card for a moment, then continue unless something else moved on first. */
export function confirmChoice(button, next) {
  const choice = ++pendingChoice;
  if (still()) { next(); return; }
  button.animate([
    { transform: 'scale(1)', filter: 'brightness(1)' },
    { transform: 'scale(1.03)', filter: 'brightness(1.45)', offset: .45 },
    { transform: 'scale(1)', filter: 'brightness(1)' },
  ], { duration: CONFIRM_MS + 80, easing: 'ease-out' });
  setTimeout(() => { if (choice === pendingChoice) next(); }, CONFIRM_MS);
}
export function cancelChoice() { pendingChoice++; }

/**
 * Animate every full-screen overlay as `hidden` comes and goes. When one replaces
 * another, the backdrop holds still and only the cards trade places.
 */
export function animateOverlays(overlays, home) {
  const wasHidden = new Map(overlays.map(el => [el, el.classList.contains('hidden')]));
  const exits = new Map();

  function stop(el) {
    clearTimeout(exits.get(el));
    exits.delete(el);
    el.classList.remove('leaving', 'opening', 'overlay-swap', 'overlay-back');
    el.inert = false;
  }
  const observer = new MutationObserver(() => {
    const opened = [], closed = [];
    for (const el of overlays) {
      const hidden = el.classList.contains('hidden');
      if (hidden === wasHidden.get(el)) continue;
      wasHidden.set(el, hidden);
      (hidden ? closed : opened).push(el);
    }
    if (!opened.length && !closed.length) return;
    for (const el of [...opened, ...closed]) stop(el);
    if (still()) return;
    const swap = opened.length > 0 && closed.length > 0;
    const back = opened.includes(home);
    for (const el of [...opened, ...closed]) {
      el.classList.toggle('overlay-swap', swap);
      el.classList.toggle('overlay-back', swap && back);
      el.classList.add(closed.includes(el) ? 'leaving' : 'opening');
      el.inert = closed.includes(el);
      // Timed rather than event driven, so a dropped animation cannot strand a screen.
      exits.set(el, setTimeout(() => stop(el), swap || opened.includes(el) ? 350 : 180));
    }
  });
  // Only the screens themselves: the HUD beside them changes classes all the time.
  for (const el of overlays) observer.observe(el, { attributes: true, attributeFilter: ['class'] });
}
