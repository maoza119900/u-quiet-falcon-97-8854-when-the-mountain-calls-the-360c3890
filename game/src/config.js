// Every tuning number, name and colour in one place. The map is a fixed
// 56x30 grid of ASCII cells; the renderer draws it on a canvas, so no rule
// below depends on the screen size.

export const GRID = { width: 56, height: 34, cell: 16 };
// The spine row every region keeps clear, so the west and east exits are
// always connected no matter what the seed scatters elsewhere.
export const SPINE_Y = 17;

export const TILES = {
  wall: '#',
  floor: '.',
  water: '~',
  rubble: '%',
  exitEast: '>',
  exitWest: '<',
  trailhead: 'H',
  tablet: 'T',
  relic: '*',
  altar: '&',
};

// The nine regions of the pass, west to east. `theme` picks the region's
// hazard: water pools, rubble, fog (short sight) or cold (a slow drain).
export const REGIONS = [
  { name: '山脚', en: 'Trailhead', theme: 'plain' },
  { name: '松林', en: 'Pinewood', theme: 'plain' },
  { name: '溪谷', en: 'Stream', theme: 'water' },
  { name: '乱石', en: 'Scree', theme: 'rubble' },
  { name: '雾岭', en: 'Fog Ridge', theme: 'fog' },
  { name: '寒泉', en: 'Cold Spring', theme: 'water' },
  { name: '古祠', en: 'Old Shrine', theme: 'plain' },
  { name: '雪线', en: 'Snowline', theme: 'cold' },
  { name: '山巅', en: 'Summit', theme: 'plain' },
];

// The three quests, one per seed. `landmark` is what the true clue names.
export const QUESTS = [
  {
    kind: 'relic',
    name: '找回圣物',
    en: 'Recover the relic',
    targetGlyph: '*',
    landmark: '石龛',
    clue: (regionNo, regionName) => `樵夫说：圣物在第 ${regionNo} 区${regionName}的石龛里，等人取回。`,
    goal: '走到金色圣物 * 上，把它带回山脚起点 H。',
  },
  {
    kind: 'curse',
    name: '破除诅咒',
    en: 'Break the curse',
    targetGlyph: '&',
    landmark: '祭坛',
    clue: (regionNo, regionName) => `老妪说：诅咒的祭坛在第 ${regionNo} 区${regionName}，没有护符别碰它。`,
    goal: '带上护符，走到诅咒祭坛 & 前破咒，再回山脚起点 H。',
  },
  {
    kind: 'beast',
    name: '驱逐野兽',
    en: 'Drive out the beast',
    targetGlyph: 'M',
    landmark: '兽巢',
    clue: (regionNo, regionName) => `猎户说：山君盘踞在第 ${regionNo} 区${regionName}的兽巢里，非利器不能胜。`,
    goal: '击杀第目标区的山君 M，再回山脚起点 H。',
  },
];

// Gear found in the pass. `where` is the region index that holds it;
// the amulet is always placed two regions before the quest's target, so a
// curse run must fetch it before facing the altar.
export const GEAR = {
  torch: { name: '火把', glyph: 'i', blurb: '驱狼、御寒，雾中看得远（f 挥舞驱狼）' },
  sword: { name: '铁剑', glyph: '/', blurb: '攻击 +3' },
  armor: { name: '皮甲', glyph: '[', blurb: '受伤 -1，也御寒' },
  herb: { name: '草药', glyph: '+', blurb: '按 e 吃一株，回 6 血' },
  pick: { name: '登山镐', glyph: 'P', blurb: '能穿过碎石 %' },
  rope: { name: '绳索', glyph: 'o', blurb: '能涉水 ~' },
  amulet: { name: '护符', glyph: 'a', blurb: '破除诅咒必需' },
  horn: { name: '号角', glyph: 'n', blurb: '按 b 吹响，惊走附近野兽' },
};

// Where each piece of gear waits (region index). The amulet is placed by the
// world builder, two regions before the quest target.
export const GEAR_PLACEMENT = {
  torch: 0,
  herb: [1, 4],
  sword: 2,
  rope: 2,
  armor: 3,
  pick: 3,
  horn: 5,
};

// Monsters. `dmg` is what they deal on a hit; the player takes dmg - 1 with
// the 皮甲, never less than 1.
export const MONSTERS = {
  w: { name: '狼', hp: 4, dmg: 2 },
  s: { name: '蛇', hp: 3, dmg: 2 },
  B: { name: '山贼', hp: 6, dmg: 3 },
  W: { name: '雪兽', hp: 8, dmg: 3 },
  M: { name: '山君', hp: 18, dmg: 4 },
};

// Which monsters roam each region (by region index); region 0 is safe.
export const REGION_MONSTERS = {
  1: ['w', 'w'],
  2: ['w', 's', 'w'],
  3: ['s', 'B', 's'],
  4: ['B', 'B'],
  5: ['B', 'W'],
  6: ['B', 'W'],
  7: ['W', 'W'],
  8: ['W', 'W'],
};

export const PLAYER = { maxHp: 20, attack: 2, swordBonus: 3, herbHeal: 6 };
export const COLD_TURNS = 10; // in the Snowline, lose 1 hp every N turns without a torch
export const VIEW_BASE = 8; // sight radius in cells
export const VIEW_FOG = 4; // sight radius in the Fog Ridge without a torch
export const VIEW_TORCH = 10; // sight radius with a torch
export const TORCH_USES = 3; // brandishes of the torch
export const HORN_USES = 2; // blasts of the horn

export const PALETTE = {
  backdrop: '#0d0f14',
  panel: '#171a21',
  panelEdge: '#2a2f3a',
  text: '#e8e4d8',
  muted: '#9aa0ae',
  dim: '#5a606e',
  gold: '#f2c94c',
  red: '#e5534b',
  green: '#7dc383',
  blue: '#6cb3e8',
  cyan: '#4fc3f7',
  orange: '#e8a34c',
  purple: '#b48ce8',
  white: '#ffffff',
};

// Tile colours on the map. Walls are mountain rock; the floor is a dim trail.
export const TILE_COLORS = {
  '#': '#8a7a5c',
  '.': '#4a4a42',
  '~': '#4a90b8',
  '%': '#7a6a4a',
  '>': '#f2c94c',
  '<': '#f2c94c',
  H: '#7dc383',
  T: '#b48ce8',
  '*': '#f2c94c',
  '&': '#b48ce8',
  '@': '#ffffff',
  w: '#e8a34c',
  s: '#7dc383',
  B: '#e5534b',
  W: '#dfe8f2',
  M: '#e5534b',
};

export const FONT = '"DejaVu Sans Mono", "Noto Sans Mono", monospace';
