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
    this.markers = new Map();
  }

  open(state) {
    if (this.terrain !== this.engine.terrain) {
      this.terrain = this.engine.terrain;
      this._drawTerrain();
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

  _drawTerrain() {
    const ctx = this.canvas.getContext('2d');
    const size = this.canvas.width;
    const image = ctx.createImageData(size, size);
    const extent = this.terrain.halfSize;
    const water = this.terrain.getWaterLevel();
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const x = (col / size * 2 - 1) * extent;
        const z = (row / size * 2 - 1) * extent;
        const height = this.terrain.getHeight(x, z);
        const shade = Math.max(0, Math.min(30, height * 1.3)) + (height % 4 < 0.38 ? 8 : 0);
        const i = 4 * (row * size + col);
        image.data[i] = water !== null && height < water ? 24 : 37 + shade;
        image.data[i + 1] = water !== null && height < water ? 80 : 62 + shade;
        image.data[i + 2] = water !== null && height < water ? 112 : 56 + shade;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
}
