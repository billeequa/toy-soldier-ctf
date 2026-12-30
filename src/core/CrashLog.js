// No remote telemetry. The bundled launcher alone accepts local log writes.
export function installCrashLog(canvas) {
  const local = location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('localLog');
  const recent = [];
  let lastTick = -1, recorded = false;

  function sample(game) {
    const p = game?.player;
    return {
      time: new Date().toISOString(), map: game?.selectedMapId, mode: game?.selectedModeId,
      tick: game?.tick, actors: game?.soldiers?.length, paused: game?.paused,
      position: p?.position?.toArray().map(n => +n.toFixed(2)),
      weapon: p?.activeWeaponId, shots: p?.shotSerial, crouched: p?.isCrouching,
      sliding: p?.slideTimer > 0, firing: game?.input?.isMouseDown(0), blocked: game?.muzzleBlocked,
      reloading: p?.reloadTimer > 0, vehicle: p?.vehicle?.type, drone: p?.activeDrone?.kind,
      size: [canvas.width, canvas.height], calls: game?.renderer?.info.render.calls,
      geometries: game?.renderer?.info.memory.geometries, textures: game?.renderer?.info.memory.textures,
    };
  }

  function write(kind, content) {
    return fetch('/local-log/' + kind, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: content, keepalive: true, mode: 'same-origin',
    }).then(response => { if (!response.ok) throw Error('Local log unavailable'); });
  }

  if (local) setInterval(() => {
    const game = window.__TOY_SOLDIER_ENGINE__;
    if (!game?.running || game.paused || game.matchEnded || game.tick === lastTick) return;
    lastTick = game.tick;
    recent.push(sample(game));
    if (recent.length > 5) recent.shift();
    write('session', JSON.stringify({ recent }, null, 2)).catch(() => {});
  }, 3000);

  function record(reason) {
    if (recorded || !reason) return;
    recorded = true;
    const error = String(reason.stack || reason).slice(0, 3000)
      .replace(/(?:file|https?|wss?):\/\/[^\s)]+\//g, '');
    const content = JSON.stringify({ error, current: sample(window.__TOY_SOLDIER_ENGINE__), recent }, null, 2);
    const download = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
      link.download = 'crash.log';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    if (local) write('crash', content).catch(download);
    else if (location.protocol === 'file:') download();
    else console.error(content);
  }
  window.addEventListener('error', event => record(event.error || event.message));
  window.addEventListener('unhandledrejection', event => record(event.reason));
  canvas.addEventListener('webglcontextlost', () => record('WebGL context lost'));
}
