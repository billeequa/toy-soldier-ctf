import { HELI_STORES } from '../entities/HelicopterStores.js';

export class HangarLoadout {
  constructor(engine) {
    this.overlay = document.getElementById('hangar-overlay');
    this.options = document.getElementById('hangar-options');
    this.count = document.getElementById('hangar-count');
    this.checkboxes = new Map();

    for (const [id, definition] of Object.entries(HELI_STORES)) {
      const option = document.createElement('label');
      option.className = 'hangar-option';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.addEventListener('change', () => {
        if (input.checked) this.selection.add(id);
        else this.selection.delete(id);
        this._updateOptions();
      });
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = `${definition.name} · ${definition.ammo}`;
      const detail = document.createElement('small');
      detail.textContent = definition.description;
      text.append(title, detail);
      option.append(input, text);
      this.options.append(option);
      this.checkboxes.set(id, input);
    }

    document.getElementById('btn-apply-loadout').addEventListener('click', () => {
      engine.applyHangarLoadout([...this.selection]);
    });
    document.getElementById('btn-close-loadout').addEventListener('click', () => engine.closeHangarLoadout());
  }

  open(helicopter) {
    this.selection = new Set(helicopter.stores.loadout);
    this._updateOptions();
    this.overlay.classList.remove('hidden');
    this.checkboxes.values().next().value.focus();
  }

  close() {
    this.overlay.classList.add('hidden');
  }

  _updateOptions() {
    this.count.textContent = `${this.selection.size}/2 stores selected`;
    for (const [id, input] of this.checkboxes) {
      input.checked = this.selection.has(id);
      input.disabled = this.selection.size >= 2 && !input.checked;
    }
  }
}
