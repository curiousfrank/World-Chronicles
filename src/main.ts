// Game loop: wires the simulation, drawing and buttons together.

import './style.css';
import { CONFIG } from './config';
import { Sim, type Village } from './sim/sim';
import { AGE_NAMES, TECHS, tech } from './sim/tech';
import { townSpread } from './sim/town';
import { BUILDINGS, buildingType } from './sim/buildings';
import { civicSpots, fieldTiles, pastureSpot, shipyardSpot } from './sim/sites';
import { Camera3D } from './render3d/camera3d';
import { Renderer3D } from './render3d/renderer3d';
import { Toolbar, speedFactor, type Speed, type Tool } from './ui/toolbar';
import { worldOptions, type MapType } from './sim/world';
import { InfoPanel, type InfoRow } from './ui/infoPanel';
import { ChroniclePanel } from './ui/chroniclePanel';
import { ReportsPanel } from './ui/reportsPanel';
import { commandTrait } from './sim/command';
import { BattleAlerts } from './ui/battleAlerts';
import type { Battle } from './render/battles';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const mainEl = document.getElementById('main')!;
const camera = new Camera3D();
const renderer = new Renderer3D(canvas, camera);
const info = new InfoPanel(mainEl);
const chroniclePanel = new ChroniclePanel(mainEl);
const battleAlerts = new BattleAlerts(mainEl);
const reports = new ReportsPanel(mainEl);
reports.onPickNation = (civId) => {
  const civ = sim.civ(civId);
  const cap = civ ? sim.village(civ.capitalId) : undefined;
  if (!cap) return;
  reports.hide();
  selection = { kind: 'village', id: cap.id };
  updateInfo();
  camera.flyTo(() => ({ x: cap.x + 0.5, y: cap.y + 0.5 }), CONFIG.battles.watchTilePx, CONFIG.battles.flySeconds, canvas.clientWidth, canvas.clientHeight);
};
battleAlerts.onWatch = (b) => watchBattle(b);
chroniclePanel.getText = () => sim.chronicle.asText(`The Chronicle of world ${sim.world.seed}, to year ${sim.year}`);

/** A seed from the address bar (#seed-123 or ?seed=123) or a fresh random one. */
function initialSeed(): number {
  const fromHash = /^#seed-(\d+)$/.exec(location.hash)?.[1];
  const fromQuery = new URLSearchParams(location.search).get('seed');
  const raw = fromHash ?? fromQuery;
  const n = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? n >>> 0 : randomSeed();
}

function randomSeed(): number {
  // UI randomness only: picking a seed is not part of the simulation.
  return Math.floor(Math.random() * 1_000_000);
}

let sim: Sim;
let ticksPerSecond: number = CONFIG.time.normalTicksPerSecond;

/** What the player has clicked on, if anything. */
type Selection = { kind: 'village'; id: number } | { kind: 'chief'; id: number } | { kind: 'hero'; id: number } | null;
let selection: Selection = null;

const toolbar = new Toolbar(document.getElementById('toolbar')!, {
  onRegenerate: () => newWorld(randomSeed()),
  onTool: (tool: Tool) => {
    canvas.classList.toggle('dropping', tool !== 'none');
    if (tool === 'none' || tool === 'drop') renderer.brush = null;
  },
  onChronicleToggle: (visible: boolean) => {
    chroniclePanel.setVisible(visible);
    resize();
  },
  onTurn: (dir: number) => camera.turn(dir),
  onReports: () => (reports.visible ? reports.hide() : reports.show('tech')),
  onSpeed: (speed: Speed) => {
    const k = speedFactor(speed);
    ticksPerSecond = CONFIG.time.normalTicksPerSecond * k;
    renderer.walkSpeed = k === 0 ? 0 : Math.sqrt(k);
  },
  onMapType: (type: string) => {
    worldOptions.type = type as MapType;
    newWorld(randomSeed());
  },
});
info.onClose = () => (selection = null);

function newWorld(seed: number): void {
  sim = new Sim(seed);
  selection = null;
  info.hide();
  battleAlerts.clear();
  toolbar.setSeed(seed);
  toolbar.setYear(0);
  try {
    // Put the seed in the address so a world can be shared or reopened.
    history.replaceState(null, '', `#seed-${seed}`);
  } catch {
    // Some embedded viewers do not allow this; the game works without it.
  }
  camera.fit(sim.world.width, sim.world.height, canvas.clientWidth, canvas.clientHeight);
  // Europe looks right only with north at the top: Britain top left, Africa along the bottom.
  if (sim.world.type === 'europe') camera.setYaw(Math.PI / 2);
  if (toolbar.tool === 'none') toolbar.showHint('Start by clicking Drop People, then click on land.', 0);
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  // Draw at the screen's real pixel density so text and edges stay sharp.
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
}

// --- Battles: fly the camera there, then keep following the fight ---
function watchBattle(b: Battle): void {
  const follow = () => {
    const live = renderer.battles.battles.find((x) => x.id === b.id);
    return live ? { x: live.x, y: live.y } : null;
  };
  camera.flyTo(follow, CONFIG.battles.watchTilePx, CONFIG.battles.flySeconds, canvas.clientWidth, canvas.clientHeight);
}

function updateBattleAlerts(): void {
  battleAlerts.update(
    renderer.battles.shown().map((b) => {
      const a = sim.civ(b.civA);
      const d = sim.civ(b.civB);
      return {
        battle: b,
        title: `Battle near ${b.place}`,
        detail: b.fighters > 0 ? `${a?.name ?? '?'} vs ${d?.name ?? '?'}, ${b.fighters} fighting` : `${a?.name ?? '?'} vs ${d?.name ?? '?'}, fighting has stopped`,
        colorA: a?.color ?? '#888',
        colorB: d?.color ?? '#888',
      };
    }),
  );
}

// --- Clicking on things ---
function villageAt(wx: number, wy: number): Village | null {
  let best: Village | null = null;
  let bestD = Infinity;
  for (const v of sim.villages) {
    const d = Math.hypot(v.x + 0.5 - wx, v.y + 0.5 - wy);
    if (d <= townSpread(sim, v) + 0.3 && d < bestD) {
      best = v;
      bestD = d;
    }
  }
  return best;
}

function handleClick(sx: number, sy: number): void {
  // A battle badge wins over everything: fly there.
  const battle = renderer.battleAt(sx, sy);
  if (battle) {
    watchBattle(battle);
    return;
  }
  const p = camera.screenToWorld(sx, sy);
  const r = CONFIG.powers.brushRadius;
  switch (toolbar.tool) {
    case 'drop': {
      const problem = sim.dropBand(Math.floor(p.x), Math.floor(p.y));
      if (problem) toolbar.showHint(problem);
      sim.flushPlayerActions();
      return;
    }
    case 'food': {
      const hit = sim.spawnFood(p.x, p.y, r);
      renderer.effects.food(p.x, p.y, r);
      toolbar.showHint(hit.length ? `Food sent to ${hit.map((v) => v.name).join(', ')}.` : 'No village there. The food went to waste.');
      return;
    }
    case 'drought': {
      sim.drought(p.x, p.y, r);
      renderer.effects.drought(p.x, p.y, r);
      return;
    }
    case 'bandits': {
      const camp = sim.bandits.spawnCamp(p.x, p.y);
      toolbar.showHint(camp ? `Outlaws made camp at ${camp.name}.` : 'Outlaws need dry land to camp on.');
      sim.flushPlayerActions();
      return;
    }
    case 'lightning': {
      const hits = sim.lightning(p.x, p.y, r);
      renderer.effects.lightning(p.x, p.y, r, hits.map((h) => ({ x: h.village.x + 0.5, y: h.village.y + 0.5 })));
      return;
    }
  }
  // Chiefs first: they sit on top of their village.
  const chiefHitTiles = Math.max(0.5, 7 / camera.tilePx);
  for (const [id, spot] of renderer.chiefSpots) {
    if (Math.hypot(spot.x - p.x, spot.y - p.y) <= chiefHitTiles) {
      selection = { kind: 'chief', id };
      updateInfo();
      return;
    }
  }
  for (const [id, spot] of renderer.heroSpots) {
    if (Math.hypot(spot.x - p.x, spot.y - p.y) <= chiefHitTiles) {
      selection = { kind: 'hero', id };
      updateInfo();
      return;
    }
  }
  let v = villageAt(p.x, p.y);
  if (!v) {
    // Clicking on claimed land opens the village that owns it.
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    if (tx >= 0 && ty >= 0 && tx < sim.world.width && ty < sim.world.height) {
      const o = sim.owner[ty * sim.world.width + tx];
      v = o ? sim.village(o) ?? null : null;
    }
  }
  selection = v ? { kind: 'village', id: v.id } : null;
  if (!v) info.hide();
  updateInfo();
}

const TRAIT_WORD: Record<string, string> = { kind: 'Kind', cruel: 'Cruel', wise: 'Wise', foolish: 'Foolish', brave: 'Brave' };

function showChief(id: number): void {
  const ch = sim.characters.get(id);
  if (!ch) {
    info.show('Gone', [{ label: 'This person', value: 'is no longer remembered' }]);
    return;
  }
  const civ = sim.civs.find((c) => c.chiefId === id || c.heirIds.includes(id));
  const isChief = civ?.chiefId === id;
  const rows: InfoRow[] = [
    { label: 'Age', value: String(ch.age) },
    { label: 'Trait', value: TRAIT_WORD[ch.trait] },
    { label: 'Dynasty', value: ch.family },
    ...commandRows(ch),
  ];
  if (!ch.alive) rows.unshift({ label: 'Status', value: 'Dead' });
  if (civ) rows.unshift({ label: isChief ? (ch.sex === 'f' ? 'Queen of' : 'King of') : 'Heir of', value: civ.name });
  if (civ && !isChief && ch.age >= CONFIG.chiefs.adultAge) {
    const r = Math.round(ch.renown ?? 0);
    rows.push({ label: 'Renown', value: `${r} of 100${r >= 50 ? ', a name in every village' : r >= 20 ? ', known in the villages' : ''}` });
  }
  const governs = ch.alive ? sim.governors.villageOf(id) : null;
  const heroTown = ch.alive ? sim.lords.townOfHero(id) : null;
  if (heroTown) rows.unshift({ label: 'Hero of', value: heroTown.name, onClick: () => (selection = { kind: 'village', id: heroTown.id }, updateInfo()) });
  // Lords, town heroes and heirs: their ambition, and what they think of the people who matter to them.
  const lordTown = governs ?? heroTown;
  if (ch.alive && (lordTown || (civ && !isChief && ch.age >= CONFIG.chiefs.adultAge))) {
    rows.push({ label: 'Ambition', value: ambitionWord(sim.lords.ambition(ch)) });
    if (ch.captive) rows.unshift({ label: 'Status', value: 'In chains' });
  }
  if (ch.alive && lordTown) {
    const lc = sim.civ(lordTown.civId);
    const king = lc ? sim.characters.get(lc.chiefId) : undefined;
    if (king) rows.push({ label: 'Thinks of king', value: `${tieWord(sim.lords.tie(id, king.id))} (${king.name})` });
    for (const hid of lc?.heirIds ?? []) {
      const h = sim.characters.get(hid);
      if (!h || !h.alive || h.age < CONFIG.chiefs.adultAge) continue;
      rows.push({ label: 'Thinks of heir', value: `${tieWord(sim.lords.tie(id, hid))} (${h.name})`, onClick: () => (selection = { kind: 'chief', id: hid }, updateInfo()) });
    }
    if (lordTown.civId !== -1) rows.push({ label: 'Plotting', value: governs && sim.lords.plotting(governs) ? 'whispers of treason' : 'no rumours' });
  }
  if (governs) {
    const g = sim.governors.of(governs)!;
    rows.unshift({ label: sim.lords.title(governs) === 'lord' ? 'Lord of' : 'Village elder of', value: governs.name, onClick: () => (selection = { kind: 'village', id: governs.id }, updateInfo()) });
    rows.push({ label: 'Rules by', value: GOVERNOR_WORD[ch.trait] });
    if (g.purse >= 1) rows.push({ label: 'Own purse', value: `${Math.floor(g.purse)} coins` });
  }
  if (isChief && ch.alive) {
    const leading = sim.war.soldiers.some((s) => s.charId === id && s.leader === 'chief');
    rows.push({ label: 'In battle', value: BATTLE_WORD[ch.trait] });
    if (leading) rows.unshift({ label: 'Status', value: 'Leading the army' });
  }
  if (isChief && civ) {
    if (ch.epithet) rows.unshift({ label: 'Known as', value: `${ch.name} ${ch.epithet}` });
    rows.push({ label: 'Good name', value: sim.diplomacy.standing(civ.id) });
    const allies = sim.diplomacy.alliesOf(civ.id);
    rows.push({ label: 'Allies', value: allies.length ? allies.map((a) => a.name).join(', ') : 'none' });
    const seen = sim.livingCivs().filter((o) => o.id !== civ.id && sim.metPairs.has(o.id < civ.id ? `${o.id}-${civ.id}` : `${civ.id}-${o.id}`));
    for (const o of seen.slice(0, 6)) rows.push({ label: `${o.name} thinks`, value: tieWord(sim.diplomacy.opinionOf(o.id, civ.id)) });
    const q = civ.consortId !== undefined ? sim.char(civ.consortId) : null;
    rows.push({ label: q ? (q.sex === 'f' ? 'Queen' : 'King') : 'Married to', value: q && q.alive ? `${q.name} ${q.family}, ${q.age}` : 'nobody (widowed)' });
    if (civ.heirIds.length === 0) rows.push({ label: 'Heirs', value: 'none' });
    civ.heirIds.forEach((hid, i) => {
      const h = sim.char(hid);
      rows.push({ label: i === 0 ? 'Heirs' : '', value: `${h.name} ${h.family}, ${h.age}`, onClick: () => (selection = { kind: 'chief', id: hid }, updateInfo()) });
    });
  }
  info.show(`${isChief ? (ch.sex === 'f' ? 'Queen ' : 'King ') : governs ? (sim.lords.title(governs) === 'lord' ? 'Lord ' : 'Village Elder ') : heroTown ? 'Hero ' : ''}${ch.name} ${ch.family}`, rows, '#ffd34d');
}

const BATTLE_WORD: Record<string, string> = {
  kind: 'Tends the wounded nearby',
  cruel: 'Strikes harder',
  wise: 'Helps nearby soldiers dodge',
  foolish: 'Gives poor orders',
  brave: 'Fights harder, lifts nearby soldiers',
};
const HERO_NATION_WORD: Record<string, string> = {
  kind: 'People happier',
  cruel: 'Soldiers fiercer, people unhappier',
  wise: 'More food',
  foolish: 'Less food',
  brave: 'Soldiers fight better',
};

function showHero(id: number): void {
  const h = sim.characters.get(id);
  if (!h) {
    info.show('Gone', [{ label: 'This hero', value: 'is no longer remembered' }]);
    return;
  }
  const civ = h.heroOf !== undefined ? sim.civ(h.heroOf) : undefined;
  const fighting = sim.war.soldiers.some((s) => s.charId === id);
  info.show(`${h.name} ${h.family}, hero`, [
    { label: 'Hero of', value: civ?.name ?? '-' },
    { label: 'Status', value: !h.alive ? 'Dead' : fighting ? 'At war' : 'At home' },
    { label: 'Age', value: String(h.age) },
    { label: 'Trait', value: TRAIT_WORD[h.trait] },
    { label: 'Foes felled', value: String(h.kills ?? 0) },
    { label: 'In battle', value: BATTLE_WORD[h.trait] },
    { label: 'For the nation', value: HERO_NATION_WORD[h.trait] },
    ...commandRows(h),
  ], '#ffd34d');
}


/** A leader's command: stars (one to five, from battles led) and their gifts and failings in the field. */
function commandRows(ch: { id: number; command?: string[]; xp?: number }): InfoRow[] {
  const rank = sim.war.generalRank(ch.id);
  const rows: InfoRow[] = [];
  if (!ch.command && !ch.xp) return rows;
  const stars = rank > 0 ? '★'.repeat(rank) + '☆'.repeat(CONFIG.leaders.maxRank - rank) : 'untried';
  const C = CONFIG.command;
  const order = rank + (ch.command ?? []).reduce((n, id) => n + (commandTrait(id as never).fx.orderRanks ?? 0), 0);
  const drills = order >= C.shieldRank ? ', battle order and shield wall' : order >= C.orderRank ? ', battle order' : '';
  rows.push({ label: 'Command', value: stars + drills });
  for (const id of ch.command ?? []) {
    const t = commandTrait(id as never);
    rows.push({ label: t.good ? 'Gift' : 'Failing', value: `${t.name}: ${t.says}` });
  }
  return rows;
}

function updateInfo(): void {
  if (!selection) return;
  if (selection.kind === 'chief') {
    showChief(selection.id);
    return;
  }
  if (selection.kind === 'hero') {
    showHero(selection.id);
    return;
  }
  const v = sim.villages.find((x) => x.id === selection!.id);
  if (!v) {
    info.show('Gone', [{ label: 'This village', value: 'has died out' }]);
    return;
  }
  const civ = sim.civ(v.civId);
  const isCapital = civ?.capitalId === v.id;
  info.show(
    v.name + (isCapital ? ' (capital)' : ''),
    [
      { label: 'Civilization', value: civ ? `${civ.name}, ${sim.villagesOf(civ.id).length} village${sim.villagesOf(civ.id).length > 1 ? 's' : ''}` : '-' },
      chiefRow(v),
      governorRow(v),
      ...townHeroRow(v),
      { label: 'Population', value: String(v.population) },
      { label: 'Food', value: `${Math.floor(v.food)} (${v.surplus >= 0 ? '+' : ''}${v.surplus.toFixed(0)}/yr)` },
      { label: 'Huts', value: `${v.huts} (room for ${sim.housing(v)})` },
      moodRow(v),
      unrestRow(v),
      { label: 'Land', value: `${sim.claims.get(v.id)?.length ?? 0} tiles` },
      ...storeRows(v),
      warRow(v),
      ...heroRows(v),
    ],
    v.color,
  );
}

/** The village store, who is gathering, and the deposits it works. */
function storeRows(v: Village): { label: string; value: string }[] {
  const st = v.store;
  const parts = [`wood ${Math.floor(st.wood)}`, `stone ${Math.floor(st.stone)}`];
  for (const k of ['iron', 'copper', 'coal', 'steel', 'silver', 'gold', 'wool', 'leather', 'horses'] as const) if (st[k] >= 1) parts.push(`${k} ${Math.floor(st[k])}`);
  const crew = sim.resources.crew(v);
  let diggers = 0;
  for (const n of crew.sites.values()) diggers += n;
  const deps = sim.resources.depositsOf(v).map((d) => `${d.kind} ${Math.round((d.amount / d.start) * 100)}% left`);
  const civ = sim.civ(v.civId);
  const traders = sim.trade.caravans.filter((c) => c.kind === 'trade' && (c.fromId === v.id || c.toId === v.id) && sim.village(c.leg === 'out' ? c.fromId : c.toId) === v).length;
  return [
    ...knowledgeRows(v),
    { label: 'Purse', value: `${Math.floor(v.coins)} coins` },
    { label: 'Nation', value: civ ? `${sim.isRebel(civ.id) ? `rebels against ${sim.civ(civ.rebelOf ?? -1)?.name ?? 'their old kingdom'}, unrecognised for ${Math.ceil(((civ.rebelUntil ?? 0) - sim.tick) / 12)} more months; ` : ''}treasury ${Math.floor(civ.treasury)}, taxed ${Math.round(sim.trade.taxRate(civ) * 100)}% a year` : '-' },
    { label: 'Traders out', value: String(traders) },
    { label: 'Store', value: parts.join(', ') },
    { label: 'Gathering', value: `${crew.wood} woodcutters, ${diggers} in quarries and mines` },
    { label: 'Deposits', value: deps.length > 0 ? deps.join(', ') : 'none known' },
    loyaltyRow(v),
    armouryRow(v),
    buildingsRow(v),
    ...plannerRows(v),
    pastureRow(v),
    groundsRow(v),
  ];
}

/** Arms made and put by for the levy, and how fast the workshops make more. */
function armouryRow(v: Village): { label: string; value: string } {
  const kit = sim.war.kit(v);
  const st = sim.war.stashOf(v);
  const sum = (p: number[]) => p[1] + p[2] + p[3];
  const have: [string, number, number][] = [
    ['spears', kit.spear, 0],
    ['pikes', kit.pike, 0],
    ['bows', kit.archer, 0],
    ['crossbows', kit.crossbow, 0],
    ['blades', sum(st.weapon), 0],
    ['armour', sum(st.armour), 0],
    ['jerkins', st.jerkins, 0],
    ['mounts', kit.horse + kit.knight, 0],
  ];
  const r = sim.war.armsRate(v);
  const rates: [string, number][] = [['spears', r.spear], ['pikes', r.pike], ['bows', r.bow], ['crossbows', r.crossbow], ['blades', r.blade], ['armour', r.armour], ['jerkins', r.jerkin]];
  const parts = have.filter(([, n]) => n >= 1).map(([name, n]) => `${Math.floor(n)} ${name}`);
  const making = rates.filter(([, n]) => n > 0).map(([name, n]) => `${n.toFixed(1)} ${name}`);
  return { label: 'Arms', value: `${parts.length ? parts.join(', ') : 'none made yet'}; makes a month: ${making.join(', ')}` };
}

/** How happy the townsfolk are, and the biggest reasons either way. */
function moodRow(v: Village): { label: string; value: string } {
  const why = [...(v.moodWhy ?? [])].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 6);
  const word = v.mood >= 70 ? 'happy' : v.mood >= 50 ? 'content' : v.mood >= 35 ? 'unhappy' : 'miserable';
  return { label: 'Happiness', value: `${Math.round(v.mood)} of 100, ${word}${why.length ? ` (${why.map(([r, n]) => `${r} ${n > 0 ? '+' : ''}${Math.round(n)}`).join(', ')})` : ''}` };
}

/** Unrest, riots and risings; agitators and secret police. */
function unrestRow(v: Village): { label: string; value: string } {
  const u = Math.round(sim.unrest.of(v));
  const C = CONFIG.unrest;
  const word = u >= C.riseFrom ? 'on the edge of an uprising' : u >= C.riotFrom ? 'rioting' : u >= 25 ? 'restless, holding back taxes and men' : u > 5 ? 'grumbling' : 'calm';
  const police = sim.unrest.police(v);
  const extra = [police ? `secret police (level ${police})` : '', sim.unrest.agitatorsIn(v).length ? 'rumours of foreign agents' : ''].filter(Boolean);
  return { label: 'Unrest', value: `${u} of 100, ${word}${extra.length ? `; ${extra.join(', ')}` : ''}` };
}

/** How loyal the village is to its capital, and why. */
function loyaltyRow(v: Village): { label: string; value: string } {
  const civ = sim.civ(v.civId);
  if (!civ || civ.capitalId === v.id) return { label: 'Loyalty', value: 'the seat of the crown' };
  const l = Math.round(sim.loyalty.of(v));
  const t = sim.loyalty.target(v);
  const word = l >= 70 ? 'loyal' : l >= 45 ? 'content' : l >= 20 ? 'restless: holding back taxes and men' : 'on the brink of revolt';
  const trend = t.value > l + 3 ? ', warming' : t.value < l - 3 ? ', cooling' : '';
  return { label: 'Loyalty', value: `${l} of 100, ${word}${trend}${t.reasons.length ? ` (${t.reasons.join(', ')})` : ''}` };
}

/** The herds a village keeps, and whether its people have wool for clothes. */
function pastureRow(v: Village): { label: string; value: string } {
  const kept = sim.animals.tamedOf(v).map((h) => `${Math.round(h.count)} ${h.kind}`);
  const clothes = v.clothed >= 0.95 ? 'everyone has wool clothes' : v.clothed > 0.05 ? `${Math.round(v.clothed * 100)}% have wool clothes` : 'no wool for clothes';
  return { label: 'Herds kept', value: `${kept.length ? kept.join(', ') : 'none'}; ${clothes}` };
}

/** What the village has built, and what it is building now. */
function buildingsRow(v: Village): { label: string; value: string } {
  const w = sim.buildings.of(v);
  const names = BUILDINGS.filter((b) => w.built.has(b.id)).map((b) => {
    const l = w.levels.get(b.id) ?? 1;
    return l > 1 ? `${b.name} (size ${l})` : b.name;
  });
  let quarries = 0;
  let mines = 0;
  for (const id of w.pits) (sim.resources.deposit(id)?.kind === 'stone' ? quarries++ : mines++);
  if (quarries) names.push(quarries === 1 ? 'a quarry' : `${quarries} quarries`);
  if (mines) names.push(mines === 1 ? 'a mine' : `${mines} mines`);
  let text = names.length ? names.join(', ') : 'none yet';
  for (const p of w.projects) {
    const t = buildingType(p.id);
    const pct = Math.min(99, Math.floor((p.progress / sim.buildings.workAt(t.id, p.level)) * 100));
    text += p.level > 1 ? `; enlarging the ${t.name} to size ${p.level} (${pct}%)` : `; building a ${t.name} (${pct}%)`;
  }
  // Buildings short of workers.
  const short = BUILDINGS.filter((b) => w.built.has(b.id) && sim.buildings.manned(v, b.id) < 1).map((b) => b.name);
  if (short.length) text += `; short of workers: ${short.join(', ')}`;
  return { label: 'Buildings', value: text };
}

/** The builders' yard, the people at work in the buildings, and what the town is saving for. */
function plannerRows(v: Village): { label: string; value: string }[] {
  const b = sim.buildings;
  const GOAL: Record<string, string> = { repairs: 'mending houses', walls: 'a palisade', stoneWalls: 'stone walls', yard: "a bigger builders' yard", settlers: 'settlers', age: 'the next age' };
  const goals = sim.planner.goals(v).map((g) => `${GOAL[g.purpose]} (${Object.entries(g.need).map(([k, n]) => `${Math.round(n!)} ${k}`).join(', ')})`);
  return [
    { label: "Builders' yard", value: `size ${b.yardLevel(v)}, ${Math.min(b.occupied(v), b.yardLevel(v))} of ${b.yardLevel(v)} busy` },
    { label: 'Building workers', value: `${b.staffed(v)} of ${Math.round(v.population)} people` },
    { label: 'Saving for', value: goals.length ? goals.join('; ') : 'nothing' + (sim.planner.threatened(v) ? ' (feels threatened)' : '') },
  ];
}

/** What the nation knows and is learning. */
function knowledgeRows(v: Village): { label: string; value: string }[] {
  const civ = sim.civ(v.civId);
  if (!civ) return [];
  const r = sim.tech.of(civ.id);
  const learning = r.current ? `${tech(r.current).name} (${Math.min(99, Math.floor((r.progress / sim.tech.cost(r.current)) * 100))}%)` : 'nothing left to learn';
  return [
    { label: 'Age', value: `${AGE_NAMES[sim.tech.age(civ.id)]}, ${r.known.size} of ${TECHS.length} technologies` },
    { label: 'Learning', value: learning },
  ];
}

const GOVERNOR_WORD: Record<string, string> = {
  kind: 'Keeps the people content',
  cruel: 'Works people hard, pockets taxes',
  wise: 'Runs things well',
  foolish: 'Wastes food and coin',
  brave: 'Keeps good order',
};

function governorRow(v: Village): InfoRow {
  const civ = sim.civ(v.civId);
  if (civ?.capitalId === v.id) return { label: 'Ruled by', value: 'the king and queen in person' };
  const p = sim.governors.person(v);
  const title = sim.lords.title(v) === 'lord' ? 'Lord' : 'Village Elder';
  if (!p) return { label: title, value: 'none yet' };
  return { label: title, value: `${p.name} the ${TRAIT_WORD[p.trait]}, ${regardWord(sim.lords.regard(v))}`, onClick: () => (selection = { kind: 'chief', id: p.id }, updateInfo()) };
}

/** How a lord stands with the crown, in a word (what the king's court would say of them). */
function regardWord(r: number): string {
  return r >= 75 ? 'devoted to the crown' : r >= 55 ? 'loyal' : r >= 40 ? 'lukewarm' : r >= 25 ? 'resentful' : 'hostile to the crown';
}

/** What someone thinks of another, in a word. */
function tieWord(n: number): string {
  return n >= 50 ? 'devoted' : n >= 20 ? 'friendly' : n > -20 ? 'indifferent' : n > -50 ? 'cold' : 'hostile';
}

function ambitionWord(a: number): string {
  return a >= 0.75 ? 'burning ambition' : a >= 0.55 ? 'ambitious' : a >= 0.35 ? 'content with their lot' : 'no ambition';
}

/** The town's own hero, if it has one. */
function townHeroRow(v: Village): InfoRow[] {
  const h = sim.lords.heroOf(v);
  if (!h) return [];
  return [{ label: 'Town hero', value: `${h.name} ${h.family}, ${h.age}, renown ${Math.round(h.renown ?? 0)}`, onClick: () => (selection = { kind: 'chief', id: h.id }, updateInfo()) }];
}

function groundsRow(v: Village): { label: string; value: string } {
  const gs = sim.animals.groundsOf(v);
  if (gs.length === 0) return { label: 'Animal grounds', value: 'none on its land' };
  const word: Record<string, string> = { horse: 'horses', cattle: 'cattle', sheep: 'sheep', pig: 'pigs' };
  return { label: 'Animal grounds', value: gs.map((h) => `${word[h.kind]} (${Math.round(h.count)} head, ${h.tamedBy ? 'kept' : 'wild'})`).join(', ') };
}

function warRow(v: Village): InfoRow {
  const enemies = sim.war.enemiesOf(v.civId);
  const soldiers = sim.war.soldiers.filter((s) => s.civId === v.civId).length;
  if (enemies.length === 0) return { label: 'War', value: 'at peace' };
  const names = enemies.map((e) => sim.civ(e)?.name ?? '?').join(' and ');
  if (sim.war.disheartened(v.civId)) return { label: 'War', value: `with ${names} (${soldiers} soldiers, lost heart)` };
  return { label: 'War', value: `with ${names} (${soldiers} soldiers)` };
}

function heroRows(v: Village): InfoRow[] {
  const civ = sim.civ(v.civId);
  if (!civ || civ.heroIds.length === 0) return [{ label: 'Heroes', value: 'none yet' }];
  return civ.heroIds.map((hid, i) => {
    const h = sim.char(hid);
    return { label: i === 0 ? 'Heroes' : '', value: `${h.name} ${TRAIT_WORD[h.trait].toLowerCase()}, ${h.kills ?? 0} felled`, onClick: () => (selection = { kind: 'hero', id: hid }, updateInfo()) };
  });
}

function chiefRow(v: Village): InfoRow {
  const ch = sim.chiefOf(v);
  if (!ch) return { label: 'Ruler', value: 'none' };
  return { label: ch.sex === 'f' ? 'Queen' : 'King', value: `${ch.name} the ${TRAIT_WORD[ch.trait]}`, onClick: () => (selection = { kind: 'chief', id: ch.id }, updateInfo()) };
}

// --- Pan by dragging, zoom with the mouse wheel ---
// A press that barely moves counts as a click.
let dragging = false;
/** Dragging with the right (or middle) mouse button turns the view instead. */
let turning = false;
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  turning = e.button === 1 || e.button === 2;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
const BRUSH_COLORS: Partial<Record<Tool, string>> = { food: '#ffd65a', drought: '#ff9a3c', lightning: '#cfe6ff' };
canvas.addEventListener('pointermove', (e) => {
  const color = BRUSH_COLORS[toolbar.tool];
  if (color) {
    const rect = canvas.getBoundingClientRect();
    const p = camera.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    renderer.brush = { x: p.x, y: p.y, r: CONFIG.powers.brushRadius, color };
  }
  if (!dragging) return;
  if (turning) {
    camera.turnBy((e.clientX - lastX) * 0.008);
    camera.tiltBy((e.clientY - lastY) * CONFIG.camera.tiltPerPixel);
  }
  else camera.panByPixels(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  dragging = false;
  if (!turning && Math.hypot(e.clientX - downX, e.clientY - downY) < 5) {
    const rect = canvas.getBoundingClientRect();
    handleClick(e.clientX - rect.left, e.clientY - rect.top);
  }
});
canvas.addEventListener('pointercancel', () => (dragging = false));
canvas.addEventListener('pointerleave', () => (renderer.brush = null));
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? CONFIG.view.zoomStep : 1 / CONFIG.view.zoomStep;
    camera.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
  },
  { passive: false },
);

// Arrow keys or WASD move the map while held; Q and E turn it.
const PAN_KEYS: Record<string, [number, number]> = {
  arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
};
const held = new Set<string>();
window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => held.clear());

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (PAN_KEYS[k] && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    held.add(k);
  }
  if (k === 'q' && !e.repeat) camera.turn(-1);
  if (k === 'e' && !e.repeat) camera.turn(1);
  if (e.key === 'Escape' && reports.visible) reports.hide();
  else if (e.key === 'Escape' && toolbar.tool !== 'none') toolbar.setTool('none');
  if (k === 'r' && !e.repeat && !e.ctrlKey && !e.metaKey) (reports.visible ? reports.hide() : reports.show('tech'));
  if (e.key === ' ') {
    e.preventDefault();
    toolbar.setSpeed(toolbar.speed === 'pause' ? 'x1' : 'pause');
  }
});

window.addEventListener('resize', resize);
resize();
newWorld(initialSeed());

// --- Game loop: fixed simulation ticks, drawing every frame ---
let lastTime = performance.now();
let tickAccumulator = 0;
let infoTimer = 0;

function frame(now: number): void {
  const dt = Math.min(0.25, (now - lastTime) / 1000);
  lastTime = now;
  tickAccumulator += dt * ticksPerSecond;
  while (tickAccumulator >= 1) {
    sim.step();
    tickAccumulator -= 1;
  }
  toolbar.setYear(sim.year);
  let kx = 0;
  let ky = 0;
  for (const k of held) {
    const d = PAN_KEYS[k];
    if (d) {
      kx += d[0];
      ky += d[1];
    }
  }
  if (kx || ky) {
    const speed = CONFIG.view.keyPanPxPerSecond * dt;
    camera.panByPixels(-kx * speed, -ky * speed);
  }
  camera.update(dt, canvas.clientWidth, canvas.clientHeight);
  renderer.tickFraction = ticksPerSecond > 0 ? Math.min(1, tickAccumulator) : 1;
  renderer.draw(sim, dt);
  chroniclePanel.update(sim.chronicle.entries);
  reports.update(sim, dt);
  infoTimer += dt;
  if (infoTimer > 0.25) {
    infoTimer = 0;
    updateInfo();
    updateBattleAlerts();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for testing from the browser console.
(window as unknown as { game: unknown }).game = { get sim() { return sim; }, camera, renderer, sites: { fieldTiles, pastureSpot, civicSpots, shipyardSpot }, CONFIG };
