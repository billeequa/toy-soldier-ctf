import { drawTerrainMap } from './BattlefieldMap.js';

export function objectiveStatus(point) {
  const owner = point.owner ? point.owner.toUpperCase() : 'NEUTRAL';
  if (point.contested) return `${owner} · CONTESTED`;
  if (point.underAttack) return `${owner} · UNDER ATTACK`;
  if (point.progress > 0 && point.capturingTeam) {
    return `${point.capturingTeam.toUpperCase()} CAPTURING ${Math.floor(point.progress * 100)}%`;
  }
  return owner;
}

export class TacticalDeployment {
  constructor(engine) {
    this.engine = engine;
    this.overlay = document.getElementById('deployment-overlay');
    this.map = document.getElementById('deployment-map');
    this.canvas = document.getElementById('deployment-terrain');
    this.title = document.getElementById('deployment-title');
    this.status = document.getElementById('deployment-status');
    this.tickets = document.getElementById('deployment-tickets');
    this.deploy = document.getElementById('btn-deploy');
    this.deploy.addEventListener('click', () => engine.deployPlayer());
    this.shopBtn = document.getElementById('btn-deploy-shop');
    if (this.shopBtn) this.shopBtn.addEventListener('click', () => engine.toggleShop(true));
    document.getElementById('btn-deploy-watch').addEventListener('click', () => engine.spectator.watchFromMap());
    this.markers = new Map();
  }

  open(state) {
    if (this.terrain !== this.engine.terrain) {
      this.terrain = this.engine.terrain;
      drawTerrainMap(this.canvas, this.terrain);
      for (const button of this.markers.values()) button.remove();
      this.markers.clear();
    }
    this.overlay.classList.remove('hidden');
    this.title.textContent = this.terrain.mapDef.name;
    this.update(state);
    this.markers.get(this.engine.deployment.choice)?.focus();
  }

  close() {
    this.overlay.classList.add('hidden');
  }

  update(state) {
    const { choice, remaining, notice } = this.engine.deployment;
    const tickets = `BLUE ${state.tickets.blue}  ·  RED ${state.tickets.red}`;
    if (this.tickets.textContent !== tickets) this.tickets.textContent = tickets;
    for (const site of [...state.bases, ...state.points]) {
      let button = this.markers.get(site.id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'deployment-marker';
        button.dataset.site = site.id;
        button.innerHTML = '<strong></strong><small></small>';
        button.firstElementChild.textContent = site.id.endsWith('-base') ? site.name : `${site.id} · ${site.name}`;
        button.style.left = `${this._percent(site.position.x)}%`;
        button.style.top = `${this._percent(site.position.z)}%`;
        button.addEventListener('click', () => this.engine.selectDeploymentSite(site.id));
        this.map.append(button);
        this.markers.set(site.id, button);
      }
      const status = site.id.endsWith('-base') ? (site.eligible ? 'FRIENDLY SPAWN' : 'ENEMY BASE') : objectiveStatus(site);
      if (button.lastElementChild.textContent !== status) button.lastElementChild.textContent = status;
      button.dataset.team = site.owner || 'neutral';
      button.dataset.contested = site.contested || site.underAttack || false;
      button.disabled = !site.eligible;
      button.setAttribute('aria-pressed', String(choice === site.id));
    }
    const ready = remaining <= 0;
    this.deploy.disabled = !ready;
    const label = ready ? 'Deploy' : `Deploy in ${Math.ceil(remaining)}s`;
    if (this.deploy.textContent !== label) this.deploy.textContent = label;
    if (this.status.textContent !== notice) this.status.textContent = notice;
  }

  _percent(coordinate) {
    return (coordinate / this.terrain.halfSize + 1) * 50;
  }

}
