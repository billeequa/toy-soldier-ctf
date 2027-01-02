import { slideIn } from './Transitions.js';

// Reapply selection after rebuilding inventory cards or receiving a new match.
export function bindTabs(list) {
  const buttons = [...list.querySelectorAll('[role=tab]')];
  const panelId = button => button.getAttribute('aria-controls');
  function select(id = panelId(list.querySelector('[aria-selected=true]'))) {
    for (const button of buttons) {
      const active = panelId(button) === id;
      button.id = panelId(button) + '-tab';
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(panelId(button));
      if (panel) {
        panel.hidden = !active;
        panel.setAttribute('aria-labelledby', button.id);
      }
    }
  }
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => {
      const previous = buttons.findIndex(tab => tab.getAttribute('aria-selected') === 'true');
      select(panelId(button));
      if (i !== previous) slideIn(document.getElementById(panelId(button)), Math.sign(i - previous));
    });
    button.addEventListener('keydown', event => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = buttons[(next + buttons.length) % buttons.length];
      select(panelId(target));
      target.focus();
    });
  });
  select();
  return select;
}
