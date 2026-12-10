// The game's rules and state, with no drawing and no browser in it: a seeded
// pass of nine connected regions, one @ adventurer, one quest per seed, gear
// that gates danger, a pass that changes behind you, and death ending the run.
// step() takes one player action and then moves the monsters, so one keypress
// is one turn. Nothing here touches the DOM, so Node can drive it directly.

import {
  COLD_TURNS,
  GEAR,
  GEAR_PLACEMENT,
  GRID,
  MONSTERS,
  PLAYER,
  QUESTS,
  REGIONS,
  REGION_MONSTERS,
  SPINE_Y,
  TILES,
  TORCH_USES,
  HORN_USES,
  VIEW_BASE,
  VIEW_FOG,
  VIEW_TORCH,
} from './config.js';
import { createRandom, rollInt } from './random.js';

export const EVENT_HIT = 1;
export const EVENT_KILL = 2;
export const EVENT_PICKUP = 4;
export const EVENT_QUEST = 8;
export const EVENT_OVER = 16;
export const EVENT_CHANGED = 32;

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function inBounds(x, y) {
  return x >= 0 && x < GRID.width && y >= 0 && y < GRID.height;
}

function chebyshev(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function manhattan(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** A fresh region: border walls, a clear spine row joining the exits, and the
 *  seed's scatter of pillars, pools and rubble kept off the spine. */
function generateRegion(state, index, regen) {
  const random = createRandom(state.seed * 1009 + index * 131 + regen * 17 + 7);
  const grid = [];
  for (let y = 0; y < GRID.height; y += 1) {
    const row = [];
    for (let x = 0; x < GRID.width; x += 1) {
      row.push(x === 0 || y === 0 || x === GRID.width - 1 || y === GRID.height - 1 ? TILES.wall : TILES.floor);
    }
    grid.push(row);
  }
  // Exits in the border, on the spine row.
  if (index > 0) grid[SPINE_Y][0] = TILES.exitWest;
  if (index < REGIONS.length - 1) grid[SPINE_Y][GRID.width - 1] = TILES.exitEast;
  if (index === 0) grid[SPINE_Y][3] = TILES.trailhead;
  if (index === 1) grid[SPINE_Y][10] = TILES.tablet;

  const theme = REGIONS[index].theme;
  const clearOf = (x, y) => Math.abs(y - SPINE_Y) > 2;
  const scatter = (glyph, count, size) => {
    for (let n = 0; n < count; n += 1) {
      const cx = 4 + rollInt(random, GRID.width - 8);
      const cy = rollInt(random, 2) === 0 ? 2 + rollInt(random, 9) : 19 + rollInt(random, 9);
      for (let k = 0; k < size; k += 1) {
        const x = cx + rollInt(random, 3) - 1;
        const y = cy + rollInt(random, 2);
        if (inBounds(x, y) && clearOf(x, y) && grid[y][x] === TILES.floor) grid[y][x] = glyph;
      }
    }
  };
  // Pillars everywhere; pools in water regions, rubble in the scree.
  for (let n = 0; n < 6 + rollInt(random, 6); n += 1) {
    const x = 3 + rollInt(random, GRID.width - 6);
    const y = rollInt(random, 2) === 0 ? 2 + rollInt(random, 10) : 18 + rollInt(random, 10);
    if (clearOf(x, y) && grid[y][x] === TILES.floor) grid[y][x] = TILES.wall;
  }
  if (theme === 'water') scatter(TILES.water, 2, 6);
  if (theme === 'rubble') scatter(TILES.rubble, 2, 4);

  const region = { index, name: REGIONS[index].name, theme, grid, monsters: [], items: [], visited: false, changed: false, regen };

  // The quest's target waits in its region, on the spine where it can be reached.
  // Once the quest is done it never comes back, even when the pass changes.
  if (index === state.targetRegion && !state.questDone) {
    const tx = 38 + rollInt(random, 10);
    if (state.quest.kind === 'relic') grid[SPINE_Y][tx] = TILES.relic;
    else if (state.quest.kind === 'curse') grid[SPINE_Y][tx] = TILES.altar;
    else {
      region.monsters.push({ kind: 'M', x: tx, y: SPINE_Y, hp: MONSTERS.M.hp, boss: true });
    }
  }

  // Gear waits on the spine, in reach of anyone walking the pass. A changed
  // pass does not hand back gear already carried (herbs excepted).
  const putGear = (kind, atX) => {
    if (kind !== 'herb' && state.player.gear.includes(kind)) return;
    region.items.push({ kind, x: atX, y: SPINE_Y });
  };
  for (const [kind, at] of Object.entries(GEAR_PLACEMENT)) {
    if (kind === 'herb') {
      if (at.includes(index)) putGear('herb', index === 1 ? 20 : 30);
    } else if (at === index) {
      putGear(kind, { torch: 10, sword: 25, rope: 35, armor: 20, pick: 35, horn: 25 }[kind]);
    }
  }
  // The amulet always waits two regions before the quest's target.
  if (index === Math.max(0, state.targetRegion - 2)) putGear('amulet', 30);

  // Monsters roam off the spine, away from the entries.
  for (const kind of REGION_MONSTERS[index] ?? []) {
    for (let tries = 0; tries < 40; tries += 1) {
      const x = 3 + rollInt(random, GRID.width - 6);
      const y = rollInt(random, 2) === 0 ? 2 + rollInt(random, 10) : 18 + rollInt(random, 10);
      if (grid[y][x] !== TILES.floor) continue;
      if (region.monsters.some((m) => m.x === x && m.y === y)) continue;
      if (region.items.some((i) => i.x === x && i.y === y)) continue;
      region.monsters.push({ kind, x, y, hp: MONSTERS[kind].hp, boss: false });
      break;
    }
  }
  return region;
}

/** Sight radius in cells: fog shortens it, a torch lengthens it. */
export function viewRadius(state) {
  const region = state.regions[state.player.region];
  if (state.player.gear.includes('torch')) return VIEW_TORCH;
  if (region.theme === 'fog') return VIEW_FOG;
  return VIEW_BASE;
}

/** Whether the player may step onto (x, y) in the region. */
export function passableForPlayer(state, regionIndex, x, y) {
  const region = state.regions[regionIndex];
  if (!inBounds(x, y)) return false;
  const tile = region.grid[y][x];
  if (tile === TILES.wall) return false;
  if (tile === TILES.water && !state.player.gear.includes('rope')) return false;
  if (tile === TILES.rubble && !state.player.gear.includes('pick')) return false;
  return true;
}

/** Whether a monster may step onto (x, y): monsters keep to open floor. */
export function passableForMonster(state, regionIndex, x, y) {
  const region = state.regions[regionIndex];
  if (!inBounds(x, y)) return false;
  const tile = region.grid[y][x];
  return tile === TILES.floor || tile === TILES.exitEast || tile === TILES.exitWest || tile === TILES.trailhead || tile === TILES.tablet;
}

export function monsterAt(state, regionIndex, x, y) {
  return state.regions[regionIndex].monsters.find((m) => m.x === x && m.y === y && m.hp > 0) ?? null;
}

export function itemAt(state, regionIndex, x, y) {
  return state.regions[regionIndex].items.find((i) => i.x === x && i.y === y) ?? null;
}

/** Where the quest's target is: a tile, or the boss monster. */
export function questTargetPos(state) {
  const region = state.regions[state.targetRegion];
  if (state.quest.kind === 'beast') {
    const boss = region.monsters.find((m) => m.boss);
    return boss ? { x: boss.x, y: boss.y, monster: boss } : null;
  }
  const glyph = state.quest.targetGlyph;
  for (let y = 0; y < GRID.height; y += 1) {
    for (let x = 0; x < GRID.width; x += 1) {
      if (region.grid[y][x] === glyph) return { x, y };
    }
  }
  return null;
}

export function createWorld(seed) {
  const questKind = ((seed % 3) + 3) % 3;
  const quest = QUESTS[questKind];
  const targetRegion = 3 + (((seed % 6) + 6) % 6); // regions 4..9 (1-based), index 3..8
  const state = {
    seed,
    quest,
    questKind,
    targetRegion,
    regions: [],
    player: {
      region: 0, x: 2, y: SPINE_Y, hp: PLAYER.maxHp, maxHp: PLAYER.maxHp,
      gear: [], torchUses: 0, hornUses: 0, herbs: 0,
    },
    turns: 0,
    kills: 0,
    coldTimer: 0,
    questDone: false,
    outcome: null, // 'win' | 'dead'
    over: false,
    log: [],
    // The one random stream for play (wandering, fleeing): seeded, so the
    // same seed and the same keys always play the same run.
    random: createRandom(seed * 31 + 11),
  };
  for (let index = 0; index < REGIONS.length; index += 1) {
    state.regions.push(generateRegion(state, index, 0));
  }
  state.regions[0].visited = true;
  logLine(state, `种子 ${seed}：${quest.name}。${quest.clue(targetRegion + 1, REGIONS[targetRegion].name)}`);
  logLine(state, '你站在山脚起点 H。按方向键 / WASD 走一格，撞向敌人就是攻击。');
  return { state, reset, step };

  function logLine(s, message) {
    s.log.push(message);
    if (s.log.length > 200) s.log.splice(0, s.log.length - 200);
  }

  function reset() {
    const fresh = createWorld(seed);
    // Keep the same object identity for the renderer's reference.
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, fresh.state);
  }

  function endRun(outcome, message) {
    state.outcome = outcome;
    state.over = true;
    logLine(state, message);
  }

  function hurtPlayer(amount, cause) {
    state.player.hp -= amount;
    if (state.player.hp <= 0) {
      state.player.hp = 0;
      endRun('dead', `你死了。${cause}——山道到此为止。按 r 再走一趟。`);
      return true;
    }
    return false;
  }

  function attackMonster(monster) {
    const bonus = state.player.gear.includes('sword') ? PLAYER.swordBonus : 0;
    const dmg = PLAYER.attack + bonus;
    monster.hp -= dmg;
    logLine(state, `你击中${MONSTERS[monster.kind].name}，造成 ${dmg} 点伤害。`);
    if (monster.hp <= 0) {
      state.kills += 1;
      logLine(state, `${MONSTERS[monster.kind].name}倒下了。`);
      if (monster.boss) {
        state.questDone = true;
        logLine(state, '山君已除，任务完成！回山脚起点 H 复命。');
        return EVENT_KILL | EVENT_QUEST;
      }
      return EVENT_KILL;
    }
    return 0;
  }

  /** Step one fleeing monster away from the player, up to `steps` cells. */
  function flee(monster, steps) {
    const region = state.regions[state.player.region];
    for (let n = 0; n < steps; n += 1) {
      const here = manhattan(monster.x, monster.y, state.player.x, state.player.y);
      const options = DIRS.map(([dx, dy]) => [monster.x + dx, monster.y + dy])
        .filter(([x, y]) => passableForMonster(state, state.player.region, x, y)
          && !monsterAt(state, state.player.region, x, y)
          && !(x === state.player.x && y === state.player.y)
          && manhattan(x, y, state.player.x, state.player.y) > here);
      if (options.length === 0) break;
      const [x, y] = options[Math.floor(state.random() * options.length)];
      monster.x = x;
      monster.y = y;
    }
    void region;
  }

  function enemyPhase() {
    const region = state.regions[state.player.region];
    for (const monster of region.monsters) {
      if (monster.hp <= 0 || state.over) continue;
      if (chebyshev(monster.x, monster.y, state.player.x, state.player.y) <= 1) {
        const raw = MONSTERS[monster.kind].dmg - (state.player.gear.includes('armor') ? 1 : 0);
        const dmg = Math.max(1, raw);
        logLine(state, `${MONSTERS[monster.kind].name}击中你，造成 ${dmg} 点伤害。`);
        if (hurtPlayer(dmg, `${MONSTERS[monster.kind].name}的最后一击`)) return;
        continue;
      }
      if (manhattan(monster.x, monster.y, state.player.x, state.player.y) > 6) {
        if (state.random() < 0.25) {
          const [dx, dy] = DIRS[Math.floor(state.random() * DIRS.length)];
          const nx = monster.x + dx;
          const ny = monster.y + dy;
          if (passableForMonster(state, state.player.region, nx, ny)
            && !monsterAt(state, state.player.region, nx, ny)
            && !(nx === state.player.x && ny === state.player.y)) {
            monster.x = nx;
            monster.y = ny;
          }
        }
        continue;
      }
      // Step toward the player along the axis with the larger gap.
      const dx = state.player.x - monster.x;
      const dy = state.player.y - monster.y;
      const tries = Math.abs(dx) >= Math.abs(dy)
        ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
        : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
      for (const [sx, sy] of tries) {
        const nx = monster.x + sx;
        const ny = monster.y + sy;
        if (passableForMonster(state, state.player.region, nx, ny)
          && !monsterAt(state, state.player.region, nx, ny)
          && !(nx === state.player.x && ny === state.player.y)) {
          monster.x = nx;
          monster.y = ny;
          break;
        }
      }
    }
  }

  function enterRegion(index, fromEast) {
    const region = state.regions[index];
    if (region.visited) {
      // The pass has changed behind you: regenerate the region from a new
      // sub-seed, keeping its name and theme but not its layout.
      const regen = region.regen + 1;
      const fresh = generateRegion(state, index, regen);
      fresh.visited = true;
      fresh.changed = true;
      state.regions[index] = fresh;
      logLine(state, `你回头穿过第 ${index + 1} 区${fresh.name}，发现山道已变了模样。`);
      state.player.region = index;
      placeAtEntry(fromEast);
      return EVENT_CHANGED;
    }
    region.visited = true;
    state.player.region = index;
    placeAtEntry(fromEast);
    logLine(state, `你进入第 ${index + 1} 区：${region.name}。`);
    return 0;
  }

  /** Put the player on the entry cell, shoving any monster off it first. */
  function placeAtEntry(fromEast) {
    const player = state.player;
    player.x = fromEast ? GRID.width - 2 : 1;
    player.y = SPINE_Y;
    const squatter = monsterAt(state, player.region, player.x, player.y);
    if (squatter) {
      for (const [dx, dy] of DIRS) {
        const nx = player.x + dx;
        const ny = player.y + dy;
        if (passableForMonster(state, player.region, nx, ny) && !monsterAt(state, player.region, nx, ny)) {
          squatter.x = nx;
          squatter.y = ny;
          break;
        }
      }
    }
  }

  function pickUp(item) {
    const region = state.regions[state.player.region];
    region.items.splice(region.items.indexOf(item), 1);
    const gear = GEAR[item.kind];
    if (item.kind === 'herb') {
      state.player.herbs += 1;
      logLine(state, `拾取草药一株（共 ${state.player.herbs} 株，按 e 服用）。`);
    } else {
      state.player.gear.push(item.kind);
      if (item.kind === 'torch') state.player.torchUses = TORCH_USES;
      if (item.kind === 'horn') state.player.hornUses = HORN_USES;
      logLine(state, `拾取${gear.name}：${gear.blurb}。`);
    }
    return EVENT_PICKUP;
  }

  function tryMove(dx, dy) {
    const player = state.player;
    const nx = player.x + dx;
    const ny = player.y + dy;
    if (!inBounds(nx, ny)) return 0;
    const region = state.regions[player.region];
    const tile = region.grid[ny][nx];
    if (tile === TILES.wall) return 0;
    if (tile === TILES.water && !player.gear.includes('rope')) {
      logLine(state, '水面挡路：需要绳索才能涉水。');
      return 0;
    }
    if (tile === TILES.rubble && !player.gear.includes('pick')) {
      logLine(state, '碎石挡路：需要登山镐才能通过。');
      return 0;
    }
    const monster = monsterAt(state, player.region, nx, ny);
    if (monster) return attackMonster(monster);
    if (tile === TILES.exitEast) return enterRegion(player.region + 1, false);
    if (tile === TILES.exitWest) return enterRegion(player.region - 1, true);
    if (tile === TILES.altar) {
      if (player.gear.includes('amulet')) {
        region.grid[ny][nx] = TILES.floor;
        state.questDone = true;
        player.x = nx;
        player.y = ny;
        logLine(state, '护符亮起，诅咒破了！任务完成，回山脚起点 H 复命。');
        return EVENT_QUEST;
      }
      logLine(state, '没有护符，诅咒反噬了你（-3 血）。先去找护符。');
      if (hurtPlayer(3, '诅咒的反噬')) return EVENT_HIT | EVENT_OVER;
      return EVENT_HIT;
    }
    player.x = nx;
    player.y = ny;
    let events = 0;
    if (tile === TILES.relic) {
      region.grid[ny][nx] = TILES.floor;
      state.questDone = true;
      logLine(state, '圣物到手！任务完成，回山脚起点 H 复命。');
      events |= EVENT_QUEST;
    }
    if (tile === TILES.tablet) logLine(state, `石碑上刻着：${state.quest.clue(state.targetRegion + 1, REGIONS[state.targetRegion].name)}`);
    if (tile === TILES.trailhead && state.questDone) {
      endRun('win', `你带着${state.quest.name}的成果回到山脚。山在召唤，你应答了。按 r 再走一趟。`);
      return events | EVENT_QUEST | EVENT_OVER;
    }
    const item = itemAt(state, player.region, nx, ny);
    if (item) events |= pickUp(item);
    return events;
  }

  /**
   * One turn. `action` is { type: 'move', dx, dy } | { type: 'wait' } |
   * { type: 'torch' } | { type: 'herb' } | { type: 'horn' }. Returns event flags.
   */
  function step(action) {
    if (state.over) return 0;
    let events = 0;
    const player = state.player;
    if (action.type === 'move') events |= tryMove(action.dx, action.dy);
    else if (action.type === 'torch') {
      if (!player.gear.includes('torch') || player.torchUses <= 0) {
        logLine(state, '没有火把可挥。');
      } else {
        player.torchUses -= 1;
        let scared = 0;
        for (const m of state.regions[player.region].monsters) {
          if (m.hp > 0 && (m.kind === 'w' || m.kind === 's') && chebyshev(m.x, m.y, player.x, player.y) <= 2) {
            flee(m, 2);
            scared += 1;
          }
        }
        logLine(state, scared > 0 ? `你挥舞火把，${scared} 只野兽退开了。（还剩 ${player.torchUses} 次）` : '你挥舞火把，四下无人。（还剩 ' + player.torchUses + ' 次）');
      }
    } else if (action.type === 'herb') {
      if (player.herbs <= 0) logLine(state, '没有草药。');
      else if (player.hp >= player.maxHp) logLine(state, '血已满，不必吃药。');
      else {
        player.herbs -= 1;
        player.hp = Math.min(player.maxHp, player.hp + PLAYER.herbHeal);
        logLine(state, `你服下草药，恢复 ${PLAYER.herbHeal} 血（${player.hp}/${player.maxHp}）。`);
      }
    } else if (action.type === 'horn') {
      if (!player.gear.includes('horn') || player.hornUses <= 0) {
        logLine(state, '没有号角可吹。');
      } else {
        player.hornUses -= 1;
        let scared = 0;
        for (const m of state.regions[player.region].monsters) {
          if (m.hp > 0 && !m.boss && chebyshev(m.x, m.y, player.x, player.y) <= 6) {
            flee(m, 3);
            scared += 1;
          }
        }
        logLine(state, scared > 0 ? `号角声惊走了 ${scared} 只野兽。（还剩 ${player.hornUses} 次）` : '号角响过，四下无人。（还剩 ' + player.hornUses + ' 次）');
      }
    }
    // wait costs a turn too.
    if (!state.over) {
      state.turns += 1;
      enemyPhase();
      const region = state.regions[player.region];
      if (!state.over && region.theme === 'cold' && !player.gear.includes('torch')) {
        state.coldTimer += 1;
        if (state.coldTimer >= COLD_TURNS) {
          state.coldTimer = 0;
          logLine(state, '雪线寒风刺骨，你冻掉 1 血。火把可以御寒。');
          hurtPlayer(1, '雪线的寒风');
        }
      }
    }
    if (state.over) events |= EVENT_OVER;
    return events;
  }
}
