// End-of-match awards and team leaderboards for all game modes (solo & multiplayer).

function effectiveScore(s) {
  return (s.score || 0) > 0 ? s.score : (s.kills || 0) * 100;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function pickLeader(soldiers, valueFn, minVal, winnerTeam) {
  let best = null;
  let bestVal = minVal - 1e-9;
  for (const s of soldiers) {
    const val = valueFn(s);
    if (val < minVal) continue;
    if (
      val > bestVal ||
      (val === bestVal && best && (
        (s.team === winnerTeam && best.team !== winnerTeam) ||
        effectiveScore(s) > effectiveScore(best)
      ))
    ) {
      best = s;
      bestVal = val;
    }
  }
  return best ? { soldier: best, value: bestVal } : null;
}

/**
 * Compute structured match summary, earned awards, and ranked Blue/Red leaderboards.
 * Pure function (no DOM access) so it works identically in headless tests and browser UI.
 */
export function computeMatchSummary(engine, winnerTeam) {
  const soldiers = Array.isArray(engine?.soldiers) ? engine.soldiers : [];
  const sortSoldiers = (list) => [...list].sort((a, b) =>
    effectiveScore(b) - effectiveScore(a) ||
    (b.kills || 0) - (a.kills || 0) ||
    (a.deaths || 0) - (b.deaths || 0)
  );

  const overall = sortSoldiers(soldiers);
  const toRow = (s, idx) => ({
    rank: idx + 1,
    id: s.id,
    name: s.name,
    team: s.team,
    isPlayer: Boolean(s.isPlayer),
    kills: s.kills || 0,
    deaths: s.deaths || 0,
    vehicles: (s.vehiclesDestroyed || 0) + (s.dronesDestroyed || 0),
    score: effectiveScore(s),
    points: s.points || 0,
    alive: Boolean(s.alive),
    eliminated: Boolean(s.eliminated),
  });

  const blueRows = sortSoldiers(soldiers.filter(s => s.team === 'blue')).map(toRow);
  const redRows = sortSoldiers(soldiers.filter(s => s.team === 'red')).map(toRow);

  const teamTotals = (rows) => ({
    kills: rows.reduce((sum, r) => sum + r.kills, 0),
    deaths: rows.reduce((sum, r) => sum + r.deaths, 0),
    vehicles: rows.reduce((sum, r) => sum + r.vehicles, 0),
    score: rows.reduce((sum, r) => sum + r.score, 0),
  });

  const player = engine?.player || soldiers.find(s => s.isPlayer) || null;
  const playerOverallIdx = player ? overall.indexOf(player) : -1;

  // Candidate awards in priority order; only earned feats are included (up to 6).
  const awards = [];
  const pushAward = (id, icon, title, hit, statText) => {
    if (!hit) return;
    awards.push({
      id,
      icon,
      title,
      winner: {
        id: hit.soldier.id,
        name: hit.soldier.name,
        team: hit.soldier.team,
        isPlayer: Boolean(hit.soldier.isPlayer),
      },
      statText,
    });
  };

  // 1. Match MVP (highest score)
  const mvp = pickLeader(soldiers, s => effectiveScore(s), 1, winnerTeam);
  if (mvp) {
    pushAward('mvp', '★', 'Match MVP', mvp,
      `${mvp.value.toLocaleString()} Score · ${mvp.soldier.kills || 0}K / ${mvp.soldier.deaths || 0}D`);
  }

  // 2. Objective Hero (CTF flags / Conquest captures)
  const obj = pickLeader(soldiers, s => s.objectivesCaptured || 0, 1, winnerTeam);
  if (obj) {
    const modeId = engine?.config?.modeId || '';
    const unit = modeId === 'ctf' ? (obj.value === 1 ? 'Flag Capture' : 'Flag Captures')
      : (obj.value === 1 ? 'Objective Captured' : 'Objectives Captured');
    pushAward('objective', '⚑', 'Objective Hero', obj, `${obj.value} ${unit}`);
  }

  // 3. Tank Buster / Armor Breaker
  const tankBuster = pickLeader(soldiers, s => s.tanksDestroyed || 0, 1, winnerTeam);
  if (tankBuster) {
    pushAward('tank_buster', '⛨', 'Tank Buster', tankBuster,
      `${tankBuster.value} ${tankBuster.value === 1 ? 'Tank' : 'Tanks'} Destroyed`);
  } else {
    const vehBuster = pickLeader(soldiers, s => s.vehiclesDestroyed || 0, 1, winnerTeam);
    if (vehBuster) {
      pushAward('tank_buster', '⛨', 'Armor Breaker', vehBuster,
        `${vehBuster.value} ${vehBuster.value === 1 ? 'Vehicle' : 'Vehicles'} Destroyed`);
    }
  }

  // 4. Cold Steel (Bayonet Kills)
  const bayonet = pickLeader(soldiers, s => s.bayonetKills || 0, 1, winnerTeam);
  if (bayonet) {
    pushAward('bayonet', '⚔', 'Cold Steel', bayonet,
      `${bayonet.value} ${bayonet.value === 1 ? 'Bayonet Kill' : 'Bayonet Kills'}`);
  }

  // 5. Ace Pilot (Air Kills) or Air Superiority (Helis Destroyed)
  const air = pickLeader(soldiers, s => s.airKills || 0, 2, winnerTeam);
  if (air) {
    pushAward('ace_pilot', '✦', 'Ace Pilot', air, `${air.value} Air Kills`);
  } else {
    const heliKill = pickLeader(soldiers, s => s.helisDestroyed || 0, 1, winnerTeam);
    if (heliKill) {
      pushAward('ace_pilot', '✦', 'Air Superiority', heliKill,
        `${heliKill.value} ${heliKill.value === 1 ? 'Heli' : 'Helis'} Shot Down`);
    }
  }

  // 6. Steel Rain (Artillery Kills)
  const arty = pickLeader(soldiers, s => s.artilleryKills || 0, 1, winnerTeam);
  if (arty) {
    pushAward('artillery', '✹', 'Steel Rain', arty,
      `${arty.value} ${arty.value === 1 ? 'Artillery Kill' : 'Artillery Kills'}`);
  }

  // 7. Sky Sweeper (Drone Intercepts)
  const drones = pickLeader(soldiers, s => s.dronesDestroyed || 0, 1, winnerTeam);
  if (drones) {
    pushAward('drone_hunter', '◎', 'Sky Sweeper', drones,
      `${drones.value} ${drones.value === 1 ? 'Drone' : 'Drones'} Downed`);
  }

  // 8. Deadeye (Headshots) / Sharpshooter (Sniper Kills)
  const headshots = pickLeader(soldiers, s => s.headshotKills || 0, 1, winnerTeam);
  if (headshots) {
    pushAward('deadeye', '⌖', 'Deadeye', headshots,
      `${headshots.value} ${headshots.value === 1 ? 'Headshot' : 'Headshots'}`);
  } else {
    const sniper = pickLeader(soldiers, s => s.sniperKills || 0, 2, winnerTeam);
    if (sniper) {
      pushAward('deadeye', '⌖', 'Sharpshooter', sniper, `${sniper.value} Sniper Kills`);
    }
  }

  // 9. Unstoppable (Best Kill Streak)
  const streak = pickLeader(soldiers, s => s.bestStreak || 0, 3, winnerTeam);
  if (streak) {
    pushAward('streak', '⚡', 'Unstoppable', streak, `${streak.value} Kill Streak`);
  }

  // 10. Iron Survivor (Best K/D with >= 2 kills)
  const survivor = pickLeader(
    soldiers.filter(s => (s.kills || 0) >= 2),
    s => (s.kills || 0) / Math.max(1, s.deaths || 0),
    1.5,
    winnerTeam
  );
  if (survivor) {
    const k = survivor.soldier.kills || 0;
    const d = survivor.soldier.deaths || 0;
    pushAward('survivor', '✚', 'Iron Survivor', survivor,
      d === 0 ? `${k} Kills · Undefeated` : `${(k / d).toFixed(1)} K/D (${k}K / ${d}D)`);
  }

  // 11. Heavy Hitter (Most Damage Dealt)
  const heavy = pickLeader(soldiers, s => s.damageDealt || 0, 250, winnerTeam);
  if (heavy) {
    pushAward('damage', '▲', 'Heavy Hitter', heavy, `${Math.round(heavy.value).toLocaleString()} Damage`);
  }

  const topAwards = awards.slice(0, 6);

  return {
    winnerTeam,
    modeName: engine?.mode?.name || engine?.config?.modeId || 'Match',
    mapName: engine?.terrain?.mapDef?.name || engine?.config?.mapId || '',
    durationText: formatDuration(engine?.elapsed || 0),
    player: player ? {
      name: player.name,
      team: player.team,
      rank: playerOverallIdx >= 0 ? playerOverallIdx + 1 : null,
      totalPlayers: overall.length,
      kills: player.kills || 0,
      deaths: player.deaths || 0,
      vehicles: (player.vehiclesDestroyed || 0) + (player.dronesDestroyed || 0),
      score: effectiveScore(player),
    } : null,
    awards: topAwards,
    teams: {
      blue: { rows: blueRows, totals: teamTotals(blueRows) },
      red: { rows: redRows, totals: teamTotals(redRows) },
    },
  };
}

/**
 * Populate the end-of-match overlay DOM with awards and Blue/Red leaderboards.
 */
export function renderMatchSummary(els, engine, winnerTeam) {
  const summary = computeMatchSummary(engine, winnerTeam);
  const { subEl, titleEl, statsEl, awardsEl, blueHeadEl, redHeadEl, blueBodyEl, redBodyEl } = els;

  if (subEl) {
    const parts = [summary.modeName.toUpperCase()];
    if (summary.mapName) parts.push(summary.mapName.toUpperCase());
    parts.push(summary.durationText);
    subEl.textContent = parts.join(' · ');
  }
  if (titleEl) {
    titleEl.textContent = `${winnerTeam.toUpperCase()} TEAM WINS!`;
    titleEl.style.color = winnerTeam === 'blue' ? '#60a5fa' : '#f87171';
  }
  if (statsEl) {
    const p = summary.player;
    statsEl.textContent = p
      ? `Rank #${p.rank} of ${p.totalPlayers}  ·  ${p.kills} Kills  ·  ${p.deaths} Deaths  ·  ${p.vehicles} Veh/Drones  ·  ${p.score.toLocaleString()} Score`
      : '';
  }

  if (awardsEl) {
    awardsEl.innerHTML = '';
    if (summary.awards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'victory-awards-empty';
      empty.textContent = 'No individual citations awarded this round.';
      awardsEl.appendChild(empty);
    } else {
      for (const award of summary.awards) {
        const card = document.createElement('div');
        card.className = `award-card team-${award.winner.team}${award.winner.isPlayer ? ' is-player' : ''}`;

        const icon = document.createElement('div');
        icon.className = 'award-icon';
        icon.textContent = award.icon;

        const body = document.createElement('div');
        body.className = 'award-body';

        const title = document.createElement('div');
        title.className = 'award-title';
        title.textContent = award.title;

        const winner = document.createElement('div');
        winner.className = `award-winner ${award.winner.team === 'blue' ? 'blue-text' : 'red-text'}`;
        winner.textContent = award.winner.name;

        const stat = document.createElement('div');
        stat.className = 'award-stat';
        stat.textContent = award.statText;

        body.append(title, winner, stat);
        card.append(icon, body);
        awardsEl.appendChild(card);
      }
    }
  }

  const fillTeam = (headEl, tbody, label, data) => {
    if (headEl) {
      const shown = Math.min(10, data.rows.length);
      const topTag = data.rows.length > 10 ? ` (TOP ${shown})` : '';
      headEl.textContent = `${label}${topTag} · ${data.totals.kills} KILLS · ${data.totals.score.toLocaleString()} PTS`;
    }
    if (!tbody) return;
    tbody.innerHTML = '';
    for (const row of data.rows.slice(0, 10)) {
      const tr = document.createElement('tr');
      if (row.isPlayer) tr.className = 'is-player';
      const cells = [
        `#${row.rank}`,
        row.name,
        String(row.kills),
        String(row.deaths),
        String(row.vehicles),
        row.score.toLocaleString(),
      ];
      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  };

  fillTeam(blueHeadEl, blueBodyEl, 'BLUE TEAM', summary.teams.blue);
  fillTeam(redHeadEl, redBodyEl, 'RED TEAM', summary.teams.red);
  return summary;
}
