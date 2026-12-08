// Reports: tables comparing every living nation, opened from the toolbar.
//   Tech tree: what each nation knows, what it is learning and how far along it is.
//   Kingdoms: people, soldiers, ships, wealth and stores, side by side.

import { CONFIG } from '../config';
import type { Civ, Sim } from '../sim/sim';
import { AGE_NAMES, TECHS, tech, type TechId } from '../sim/tech';
import { GOODS } from '../sim/resources';
import { CATEGORIES, CATEGORY_NAMES, standings, type Category } from '../sim/rankings';

export type ReportTab = 'tech' | 'kingdoms' | 'rankings';

const TROOP_ORDER = ['spear', 'archer', 'sword', 'pike', 'horse', 'crossbow', 'knight', 'militia'];
const SHORT_AGE = ['Stone', 'Bronze', 'Iron', 'Medieval'];
const TRAIT_WORD: Record<string, string> = { kind: 'Kind', cruel: 'Cruel', wise: 'Wise', foolish: 'Foolish', brave: 'Brave' };

/** A column of the kingdom report: its heading, how to sort it, and how to show it. */
interface Col {
  key: string;
  head: string;
  title?: string;
  value: (r: KRow) => number | string;
  show?: (r: KRow) => string;
  cellTitle?: (r: KRow) => string;
}

interface KRow {
  civ: Civ;
  ruler: string;
  age: number;
  towns: number;
  people: number;
  soldiers: number;
  troops: Record<string, number>;
  warships: number;
  transports: number;
  treasury: number;
  purses: number;
  food: number;
  goods: Record<string, number>;
  enemies: string[];
  status: string;
  spies: { sent: number; caught: number; coins: number; out: number; on: string[] };
  kills: number;
  lost: number;
  lostBattle: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

export class ReportsPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private tabs: Record<ReportTab, HTMLButtonElement>;
  private tab: ReportTab = 'tech';
  private sortKey = 'people';
  private sortDown = true;
  private rankBy: Category | 'power' = 'power';
  private timer = 0;
  private lastHtml = '';
  /** The player clicked a nation's name: show its capital. */
  onPickNation: (civId: number) => void = () => {};
  onClose: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'reports hidden';
    this.el.innerHTML = `
      <div class="reports-card">
        <div class="reports-head">
          <b>Reports</b>
          <span class="reports-tabs">
            <button data-tab="tech">Tech tree</button>
            <button data-tab="kingdoms">Kingdoms</button>
            <button data-tab="rankings">Rankings</button>
          </span>
          <span class="reports-year"></span>
          <button class="reports-close" title="Close (Esc)">×</button>
        </div>
        <div class="reports-body"></div>
      </div>`;
    parent.appendChild(this.el);
    this.body = this.el.querySelector('.reports-body')!;
    this.tabs = {
      tech: this.el.querySelector('[data-tab="tech"]')!,
      kingdoms: this.el.querySelector('[data-tab="kingdoms"]')!,
      rankings: this.el.querySelector('[data-tab="rankings"]')!,
    };
    for (const t of Object.keys(this.tabs) as ReportTab[]) this.tabs[t].addEventListener('click', () => this.show(t));
    this.el.querySelector('.reports-close')!.addEventListener('click', () => this.hide());
    // Clicking the dark backdrop closes it too.
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.hide();
    });
    this.body.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const sort = t.closest('[data-sort]') as HTMLElement | null;
      const rsort = t.closest('[data-rsort]') as HTMLElement | null;
      if (rsort) {
        this.rankBy = rsort.dataset.rsort as Category | 'power';
        this.lastHtml = '';
        this.timer = 99;
        return;
      }
      if (sort) {
        const k = sort.dataset.sort!;
        if (this.sortKey === k) this.sortDown = !this.sortDown;
        else {
          this.sortKey = k;
          this.sortDown = k !== 'name';
        }
        this.lastHtml = '';
        this.timer = 99;
        return;
      }
      const civ = t.closest('[data-civ]') as HTMLElement | null;
      if (civ) this.onPickNation(Number(civ.dataset.civ));
    });
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  show(tab: ReportTab): void {
    this.tab = tab;
    for (const t of Object.keys(this.tabs) as ReportTab[]) this.tabs[t].classList.toggle('active', t === tab);
    this.el.classList.remove('hidden');
    this.lastHtml = '';
    this.timer = 99;
  }

  hide(): void {
    if (!this.visible) return;
    this.el.classList.add('hidden');
    this.onClose();
  }

  /** Refresh the open report a few times a second. */
  update(sim: Sim, dt: number): void {
    if (!this.visible) return;
    this.timer += dt;
    if (this.timer < 0.5) return;
    this.timer = 0;
    (this.el.querySelector('.reports-year') as HTMLElement).textContent = `Year ${sim.year}`;
    const civs = sim.livingCivs();
    const html = civs.length === 0 ? '<p class="reports-empty">No nations yet. Drop some people on the land.</p>' : this.tab === 'tech' ? this.techHtml(sim, civs) : this.tab === 'rankings' ? this.rankingsHtml(sim) : this.kingdomHtml(sim, civs);
    if (html === this.lastHtml) return;
    // Keep the scroll position while the numbers change underneath.
    const sx = this.body.scrollLeft;
    const sy = this.body.scrollTop;
    this.body.innerHTML = html;
    this.body.scrollLeft = sx;
    this.body.scrollTop = sy;
    this.lastHtml = html;
  }

  private nameCell(civ: Civ, sim: Sim): string {
    const rebel = sim.isRebel(civ.id) ? ' <span class="rep-rebel">rebels</span>' : '';
    return `<td class="rep-name"><a data-civ="${civ.id}" title="Show its capital"><i style="background:${civ.color}"></i>${esc(civ.name)}</a>${rebel}</td>`;
  }

  // ------------------------------------------------------------ tech tree

  private techHtml(sim: Sim, civs: Civ[]): string {
    const T = sim.tech;
    const byAge = [0, 1, 2, 3].map((a) => TECHS.filter((t) => t.age === a));
    const rows = civs
      .map((civ) => {
        const r = T.of(civ.id);
        return { civ, r, age: T.age(civ.id), known: r.known.size };
      })
      .sort((a, b) => b.age - a.age || b.known - a.known || a.civ.name.localeCompare(b.civ.name));

    let h = '<table class="rep rep-tech"><thead><tr><th rowspan="2">Nation</th><th rowspan="2">Age</th><th rowspan="2">Learning now</th><th rowspan="2" title="Share of the whole tech tree known">Tree</th><th rowspan="2" title="Progress toward entering the next age">Next age</th>';
    for (let a = 0; a < 4; a++) h += `<th colspan="${byAge[a].length}" class="rep-agehead age${a}">${AGE_NAMES[a]}</th>`;
    h += '</tr><tr>';
    for (let a = 0; a < 4; a++) for (const t of byAge[a]) h += `<th class="rep-techhead age${a}" title="${esc(`${t.name}: ${t.gives}${t.needs.length ? `. Needs ${t.needs.map((n) => tech(n).name).join(', ')}` : ''}${t.needsLand ? `, and ${t.needsLand}` : ''}`)}"><span>${esc(t.name)}</span></th>`;
    h += '</tr></thead><tbody>';

    for (const { civ, r, age, known } of rows) {
      const cur = r.current;
      const curPct = cur ? Math.min(99, Math.floor((r.progress / T.cost(cur)) * 100)) : 0;
      const yearsLeft = cur && r.rate > 0 ? Math.ceil((T.cost(cur) - r.progress) / r.rate) : null;
      const treePct = Math.round((known / TECHS.length) * 100);
      h += '<tr>' + this.nameCell(civ, sim);
      h += `<td class="age${age}">${SHORT_AGE[age]}</td>`;
      h += cur
        ? `<td class="rep-cur" title="${r.rate.toFixed(1)} research points a year${yearsLeft !== null ? `, about ${yearsLeft} more years` : ''}">${esc(tech(cur).name)} ${bar(curPct)}</td>`
        : `<td class="rep-dim">${age < 3 ? 'nothing left this age' : 'all learned'}</td>`;
      h += `<td title="${known} of ${TECHS.length} technologies">${bar(treePct)}</td>`;
      h += `<td>${this.nextAgeCell(sim, civ.id, age)}</td>`;
      for (let a = 0; a < 4; a++)
        for (const t of byAge[a]) {
          if (r.known.has(t.id)) h += `<td class="rep-cell known age${a}" title="${esc(t.name)}: known">✓</td>`;
          else if (t.id === cur) h += `<td class="rep-cell cur" title="${esc(t.name)}: ${curPct}% learned"><b style="height:${curPct}%"></b><span>${curPct}</span></td>`;
          else h += `<td class="rep-cell ${this.openTo(sim, civ, t.id, age) ? 'open' : 'locked'}" title="${esc(t.name)}: ${this.whyNot(sim, civ, t.id, age)}"></td>`;
        }
      h += '</tr>';
    }
    h += '</tbody></table>';
    h += '<p class="rep-key"><span class="rep-cell known age1">✓</span> known <span class="rep-cell cur"><b style="height:50%"></b><span>50</span></span> learning now (%) <span class="rep-cell open"></span> could learn next <span class="rep-cell locked"></span> not yet. Hover a heading or a square for details. Click a nation to see its capital.</p>';
    return h;
  }

  private nextAgeCell(sim: Sim, civId: number, age: number): string {
    if (age >= 3) return '<span class="rep-dim">last age</span>';
    const need = CONFIG.tech.ageTechsNeeded[age];
    const have = [...sim.tech.of(civId).known].filter((id) => tech(id).age === age).length;
    const pct = Math.min(100, Math.round((Math.min(have, need) / need) * 100));
    const cost = sim.tech.nextAgeCost(civId)!;
    const price = Object.entries(cost).map(([g, n]) => `${n} ${g}`).join(', ');
    const ready = have >= need;
    return `<span title="${ready ? `Knows enough; saving up ${price} to enter the ${AGE_NAMES[age + 1]}` : `Knows ${have} of the ${need} ${AGE_NAMES[age]} technologies needed, then must pay ${price}`}">${ready ? '<span class="rep-ready">saving up</span>' : bar(pct)}</span>`;
  }

  private openTo(sim: Sim, civ: Civ, id: TechId, age: number): boolean {
    const t = tech(id);
    const known = sim.tech.of(civ.id).known;
    return t.age <= age && t.needs.every((n) => known.has(n)) && sim.tech.hasLand(civ, id);
  }

  private whyNot(sim: Sim, civ: Civ, id: TechId, age: number): string {
    const t = tech(id);
    const known = sim.tech.of(civ.id).known;
    const missing = t.needs.filter((n) => !known.has(n)).map((n) => tech(n).name);
    const why: string[] = [];
    if (t.age > age) why.push(`needs the ${AGE_NAMES[t.age]}`);
    if (missing.length) why.push(`needs ${missing.join(', ')}`);
    if (!sim.tech.hasLand(civ, id)) why.push(`needs ${t.needsLand ?? 'something on its land'}`);
    return why.length ? why.join('; ') : 'could learn next';
  }

  // ------------------------------------------------------------ rankings

  private rankingsHtml(sim: Sim): string {
    const rows = standings(sim);
    const by = this.rankBy;
    rows.sort((a, b) => a.rank[by] - b.rank[by]);
    const W = CONFIG.rankings.weights;
    const wsum = CATEGORIES.reduce((n, c) => n + W[c], 0);
    const pct = (c: Category) => Math.round((W[c] / wsum) * 100);
    const head = (key: Category | 'power', label: string, title: string) =>
      `<th data-rsort="${key}" class="rep-sort${by === key ? ' rep-sorted' : ''}" title="${esc(title)}">${label}${by === key ? ' ▾' : ''}</th>`;
    let h = '<div class="rep-rankby">Rank by: ';
    for (const k of ['power', ...CATEGORIES] as const) h += `<button data-rsort="${k}" class="${by === k ? 'active' : ''}">${k === 'power' ? 'Overall power' : CATEGORY_NAMES[k]}</button>`;
    h += '</div>';
    h += '<table class="rep rep-rank"><thead><tr><th>#</th><th>Nation</th>';
    h += head('power', 'Overall power', `Weighted: Technology ${pct('tech')}%, Military ${pct('military')}%, Wealth ${pct('wealth')}%, Realm ${pct('realm')}%`);
    h += head('tech', 'Technology', 'Research points in the techs and ages it knows');
    h += head('military', 'Military', 'Soldiers in the field, the levy it could raise and arm, warships, walls, and sellswords its treasury could hire');
    h += head('wealth', 'Wealth & resources', 'Treasury, town purses, goods and food in store at base prices, and 10 years of income');
    h += head('realm', 'Realm', 'People, towns and land');
    h += '</tr></thead><tbody>';
    const detail = (parts: Record<string, number>) => Object.entries(parts).map(([k, v]) => `${k}: ${v}`).join('\n');
    for (const s of rows) {
      h += `<tr><td class="rep-num rep-rankno">${s.rank[by]}</td>` + this.nameCell(s.civ, sim);
      h += `<td title="Overall power ${s.power} (rank ${s.rank.power})">${bar(Math.round(s.power), 'power')}</td>`;
      for (const c of CATEGORIES) {
        h += `<td title="${esc(`${CATEGORY_NAMES[c]}: rank ${s.rank[c]}, score ${s.score[c]} of 100\n${detail(s.parts[c])}`)}">${bar(Math.round(s.score[c]), 'power')}<span class="rep-rk">#${s.rank[c]}</span></td>`;
      }
      h += '</tr>';
    }
    h += '</tbody></table>';
    h += `<p class="rep-key">Each category is scored 0 to 100 against the world's leader in it (the leader scores 100). Overall power weighs them: Technology ${pct('tech')}%, Military ${pct('military')}%, Wealth & resources ${pct('wealth')}%, Realm ${pct('realm')}%. Hover a score to see what went into it. Click a heading or button to rank by it.</p>`;
    return h;
  }

  // ------------------------------------------------------------ kingdoms

  private kingdomRows(sim: Sim, civs: Civ[]): KRow[] {
    return civs.map((civ) => {
      const vs = sim.villagesOf(civ.id);
      const troops: Record<string, number> = {};
      let soldiers = 0;
      for (const s of sim.war.soldiers)
        if (s.civId === civ.id) {
          troops[s.kind] = (troops[s.kind] ?? 0) + 1;
          soldiers++;
        }
      let warships = 0;
      let transports = 0;
      for (const sh of sim.war.navy.ships)
        if (sh.civId === civ.id) {
          if (sh.kind === 'warship') warships++;
          else transports++;
        }
      const goods: Record<string, number> = {};
      for (const g of GOODS) goods[g] = 0;
      let food = 0;
      let purses = 0;
      let people = 0;
      for (const v of vs) {
        people += v.population;
        food += v.food;
        purses += v.coins;
        for (const g of GOODS) goods[g] += (v.store as Record<string, number>)[g] ?? 0;
      }
      const enemies = new Set<string>();
      for (const w of sim.war.wars) {
        if (w.over) continue;
        const other = w.attackerId === civ.id ? w.defenderId : w.defenderId === civ.id ? w.attackerId : -1;
        if (other >= 0) enemies.add(sim.civ(other)?.name ?? '?');
      }
      const ch = sim.characters.get(civ.chiefId);
      return {
        civ,
        ruler: ch && ch.alive ? `${ch.name} the ${TRAIT_WORD[ch.trait] ?? ch.trait}` : 'none',
        age: sim.tech.age(civ.id),
        towns: vs.length,
        people,
        soldiers,
        troops,
        warships,
        transports,
        treasury: civ.treasury,
        purses,
        food,
        goods,
        enemies: [...enemies],
        spies: {
          ...(sim.spies.spent.get(civ.id) ?? { sent: 0, caught: 0, coins: 0 }),
          out: sim.spies.missions.filter((m) => m.civId === civ.id).length,
          on: civs.filter((o) => o !== civ && sim.spies.realmIntel(civ.id, o.id)).map((o) => o.name),
        },
        kills: civ.kills ?? 0,
        lost: (civ.lostInBattle ?? 0) + (civ.lostOther ?? 0),
        lostBattle: civ.lostInBattle ?? 0,
        status: sim.isRebel(civ.id) ? 'rebels' : enemies.size ? 'at war' : 'at peace',
      };
    });
  }

  private kingdomHtml(sim: Sim, civs: Civ[]): string {
    const goodCol = (g: string, head: string): Col => ({ key: g, head, title: `${g} in store, all towns together`, value: (r) => r.goods[g] });
    const cols: Col[] = [
      { key: 'ruler', head: 'Ruler', value: (r) => r.ruler, show: (r) => esc(r.ruler) },
      { key: 'age', head: 'Age', value: (r) => r.age, show: (r) => `<span class="age${r.age}">${SHORT_AGE[r.age]}</span>` },
      { key: 'towns', head: 'Towns', value: (r) => r.towns },
      { key: 'people', head: 'People', value: (r) => r.people },
      {
        key: 'soldiers',
        head: 'Soldiers',
        title: 'Soldiers in the field now (towns raise levies when at war)',
        value: (r) => r.soldiers,
        show: (r) => (r.soldiers ? String(r.soldiers) : '<span class="rep-dim">0</span>'),
        cellTitle: (r) => TROOP_ORDER.filter((k) => r.troops[k]).map((k) => `${r.troops[k]} ${CONFIG.troops.classes[k]?.name ?? k}`).join(', ') || 'none in the field',
      },
      {
        key: 'army',
        head: 'Army make-up',
        value: (r) => r.soldiers,
        show: (r) => (r.soldiers ? troopBar(r.troops, r.soldiers) : '<span class="rep-dim">-</span>'),
        cellTitle: (r) => TROOP_ORDER.filter((k) => r.troops[k]).map((k) => `${r.troops[k]} ${CONFIG.troops.classes[k]?.name ?? k}`).join(', ') || 'none in the field',
      },
      { key: 'kills', head: 'Kills', title: 'Enemy soldiers its soldiers and towers have killed, in all its wars', value: (r) => r.kills, cellTitle: (r) => `${r.kills} enemy soldiers killed` },
      {
        key: 'lost',
        head: 'Troops lost',
        title: 'Its own soldiers who died in its wars: in battle, or of hunger, cold and the march',
        value: (r) => r.lost,
        show: (r) => (r.lost ? `${num(r.lost)}${r.lost - r.lostBattle > 0 ? ` <span class="rep-dim">(${num(r.lost - r.lostBattle)} not in battle)</span>` : ''}` : '<span class="rep-dim">0</span>'),
        cellTitle: (r) => `${r.lostBattle} killed in battle, ${r.lost - r.lostBattle} of hunger and other causes. Kills to losses: ${r.lost ? (r.kills / r.lost).toFixed(2) : '-'}`,
      },
      { key: 'warships', head: 'Warships', value: (r) => r.warships, cellTitle: (r) => `${r.warships} warships, ${r.transports} transports` },
      { key: 'treasury', head: 'Treasury', title: "Coins in the nation's treasury", value: (r) => r.treasury },
      { key: 'purses', head: 'Town coin', title: "Coins in the towns' own purses", value: (r) => r.purses },
      { key: 'food', head: 'Food', title: 'Food in store, all towns together', value: (r) => r.food, cellTitle: (r) => `about ${(r.food / Math.max(1, r.people * CONFIG.economy.foodEatenPerPerson)).toFixed(1)} years for its people` },
      goodCol('wood', 'Wood'),
      goodCol('stone', 'Stone'),
      goodCol('copper', 'Copper'),
      goodCol('iron', 'Iron'),
      goodCol('coal', 'Coal'),
      goodCol('steel', 'Steel'),
      goodCol('horses', 'Horses'),
      goodCol('leather', 'Leather'),
      goodCol('wool', 'Wool'),
      { key: 'gold', head: 'Gold/silver', title: 'Gold and silver in store', value: (r) => r.goods.gold + r.goods.silver },
      {
        key: 'spies',
        head: 'Spies',
        title: 'Spies sent over the years (and how many were caught), and the nations it has fresh reports on',
        value: (r) => r.spies.sent,
        show: (r) => (r.spies.sent ? `${r.spies.sent}${r.spies.caught ? ` <span class="rep-war">(${r.spies.caught} caught)</span>` : ''}${r.spies.on.length ? ` · eyes on ${r.spies.on.length}` : ''}` : '<span class="rep-dim">-</span>'),
        cellTitle: (r) => `${r.spies.sent} spies sent for ${Math.round(r.spies.coins)} coins, ${r.spies.caught} caught. ${r.spies.out} on the road now. Fresh reports on: ${r.spies.on.join(', ') || 'nobody'}.`,
      },
      {
        key: 'status',
        head: 'At war with',
        value: (r) => r.enemies.length,
        show: (r) => (r.enemies.length ? `<span class="rep-war">${esc(r.enemies.join(', '))}</span>` : '<span class="rep-dim">peace</span>'),
      },
    ];
    const rows = this.kingdomRows(sim, civs);
    const col = cols.find((c) => c.key === this.sortKey);
    const key = (r: KRow) => (this.sortKey === 'name' ? r.civ.name : col ? col.value(r) : r.people);
    rows.sort((a, b) => {
      const x = key(a);
      const y = key(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return this.sortDown ? -c : c;
    });
    const arrow = (k: string) => (this.sortKey === k ? (this.sortDown ? ' ▾' : ' ▴') : '');
    let h = '<table class="rep rep-king"><thead><tr>';
    h += `<th data-sort="name" class="rep-sort">Nation${arrow('name')}</th>`;
    for (const c of cols) h += `<th data-sort="${c.key}" class="rep-sort"${c.title ? ` title="${esc(c.title)}"` : ''}>${c.head}${arrow(c.key)}</th>`;
    h += '</tr></thead><tbody>';
    const totals: Record<string, number> = {};
    for (const r of rows) {
      h += '<tr>' + this.nameCell(r.civ, sim);
      for (const c of cols) {
        const v = c.value(r);
        if (typeof v === 'number') totals[c.key] = (totals[c.key] ?? 0) + v;
        const shown = c.show ? c.show(r) : typeof v === 'number' ? num(v) : esc(String(v));
        h += `<td${c.cellTitle ? ` title="${esc(c.cellTitle(r))}"` : ''}${typeof v === 'number' && !c.show ? ' class="rep-num"' : ''}>${shown}</td>`;
      }
      h += '</tr>';
    }
    h += '</tbody><tfoot><tr><td>World</td>';
    for (const c of cols) {
      const sum = ['towns', 'people', 'soldiers', 'warships', 'treasury', 'purses', 'food', 'wood', 'stone', 'copper', 'iron', 'coal', 'steel', 'horses', 'leather', 'wool', 'gold'].includes(c.key);
      h += `<td class="rep-num">${sum ? num(totals[c.key] ?? 0) : ''}</td>`;
    }
    h += '</tr></tfoot></table>';
    h += `<p class="rep-key">Click a heading to sort. Hover a cell for details. Click a nation to see its capital. Army colours: ${TROOP_ORDER.filter((k) => k !== 'militia')
      .map((k) => `<i class="rep-swatch" style="background:${TROOP_COLOURS[k]}"></i>${CONFIG.troops.classes[k]?.name ?? k}`)
      .join(' ')}</p>`;
    return h;
  }
}

const TROOP_COLOURS: Record<string, string> = {
  spear: '#8f9bb3',
  archer: '#6fbf5a',
  sword: '#d9d9d9',
  pike: '#c9a46a',
  horse: '#c7743c',
  crossbow: '#4fa3d9',
  knight: '#e0b341',
  militia: '#7a6a52',
};

function bar(pct: number, kind?: 'power'): string {
  if (kind === 'power') return `<span class="rep-bar rep-power"><b style="width:${pct}%"></b><em>${pct}</em></span>`;
  return `<span class="rep-bar"><b style="width:${pct}%"></b><em>${pct}%</em></span>`;
}

function troopBar(troops: Record<string, number>, total: number): string {
  let h = '<span class="rep-army">';
  for (const k of TROOP_ORDER) if (troops[k]) h += `<b style="width:${(troops[k] / total) * 100}%;background:${TROOP_COLOURS[k]}"></b>`;
  return h + '</span>';
}
