// Everyday buildings: what a village builds once it knows how, and what each one does.
//
// Each technology unlocks a building. A village looks at what it lacks and
// what it can afford, picks one building at a time, pays for it out of its
// store, and its builders put it up over some months. Work buildings stand out
// at the land they use: the woodcutters' camp in the forest, a quarry or mine
// on its deposit, fields and a windmill on the grass, a pasture for a tamed
// herd, a hunting lodge at the forest edge. The granary and the market stand
// in town by the square.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import type { TechId } from './tech';
import type { Good } from './resources';
import { pastureSpot } from './sites';

export type BuildingId = 'camp' | 'lodge' | 'fields' | 'granary' | 'pasture' | 'quarry' | 'mine' | 'windmill' | 'market';

export interface BuildingType {
  id: BuildingId;
  name: string;
  tech: TechId;
  cost: Partial<Record<Good, number>>;
  /** Builder-months of work. */
  work: number;
  /** One per deposit (quarries and mines) rather than one per village. */
  perDeposit?: boolean;
}

export const BUILDINGS: BuildingType[] = [
  { id: 'camp', name: "woodcutters' camp", tech: 'stoneTools', cost: { wood: 15 }, work: 20 },
  { id: 'lodge', name: 'hunting lodge', tech: 'hunting', cost: { wood: 20 }, work: 20 },
  { id: 'fields', name: 'farm fields', tech: 'farming', cost: { wood: 20 }, work: 30 },
  { id: 'quarry', name: 'quarry', tech: 'masonry', cost: { wood: 20 }, work: 30, perDeposit: true },
  { id: 'mine', name: 'mine', tech: 'mining', cost: { wood: 25, stone: 10 }, work: 45, perDeposit: true },
  { id: 'granary', name: 'granary', tech: 'pottery', cost: { wood: 30, stone: 20 }, work: 40 },
  { id: 'pasture', name: 'pasture', tech: 'husbandry', cost: { wood: 25 }, work: 30 },
  { id: 'windmill', name: 'windmill', tech: 'milling', cost: { wood: 40, stone: 20 }, work: 50 },
  { id: 'market', name: 'market', tech: 'currency', cost: { stone: 40, wood: 20 }, work: 60 },
];
const BY_ID = new Map(BUILDINGS.map((b) => [b.id, b]));
export function buildingType(id: BuildingId): BuildingType {
  return BY_ID.get(id)!;
}

export interface Project {
  id: BuildingId;
  /** For quarries and mines: which deposit. */
  depositId: number;
  progress: number;
}

export interface Works {
  built: Set<BuildingId>;
  /** Deposits with a quarry or mine on them. */
  pits: Set<number>;
  project: Project | null;
}

export class BuildingSystem {
  private byVillage = new Map<number, Works>();

  constructor(private sim: Sim) {}

  of(v: Village): Works {
    let w = this.byVillage.get(v.id);
    if (!w) {
      w = { built: new Set(), pits: new Set(), project: null };
      this.byVillage.set(v.id, w);
    }
    return w;
  }

  has(v: Village, id: BuildingId): boolean {
    return this.of(v).built.has(id);
  }

  /** Is there a quarry or mine on this deposit? */
  worked(v: Village, depositId: number): boolean {
    return this.of(v).pits.has(depositId);
  }

  /** Each month: builders work on the current project; when it's done, it stands. */
  monthly(v: Village): void {
    const w = this.of(v);
    if (!w.project) return;
    w.project.progress += v.population * CONFIG.huts.builderShare * CONFIG.buildings.builderShareOnWorks;
    const t = buildingType(w.project.id);
    if (w.project.progress < t.work) return;
    if (t.perDeposit) w.pits.add(w.project.depositId);
    else w.built.add(t.id);
    // Quarries and mines are many and ordinary: only the others make the Chronicle, and only some of them.
    const firstInNation = !this.sim.villagesOf(v.civId).some((o) => o !== v && this.has(o, t.id));
    if ((t.id === 'windmill' || t.id === 'market' || t.id === 'granary') && firstInNation) this.sim.emit({ kind: 'buildingBuilt', tick: this.sim.tick, villageName: v.name, building: t.name });
    if (t.id === 'pasture') this.sim.animals.tame(v);
    w.project = null;
  }

  /** Once a year: a village with no project picks its next building, if it can pay. */
  yearly(): void {
    for (const id of [...this.byVillage.keys()]) if (!this.sim.village(id)) this.byVillage.delete(id);
    for (const v of this.sim.villages) {
      const w = this.of(v);
      // Pits on spent or lost deposits are abandoned.
      for (const d of [...w.pits]) {
        const dep = this.sim.resources.deposit(d);
        if (!dep || dep.spentTick >= 0 || !this.sim.resources.depositsOf(v).includes(dep)) w.pits.delete(d);
      }
      if (w.project || v.population < CONFIG.buildings.minPeople) continue;
      const next = this.choose(v);
      if (!next) continue;
      const t = buildingType(next.id);
      for (const [g, n] of Object.entries(t.cost)) v.store[g as Good] -= n!;
      w.project = { id: next.id, depositId: next.depositId, progress: 0 };
    }
  }

  private affordable(v: Village, id: BuildingId): boolean {
    return Object.entries(buildingType(id).cost).every(([g, n]) => v.store[g as Good] >= n!);
  }

  /** What this village needs most that it knows how to build and can pay for. */
  private choose(v: Village): { id: BuildingId; depositId: number } | null {
    const sim = this.sim;
    const w = this.of(v);
    const knows = (id: BuildingId) => sim.tech.knows(v.civId, buildingType(id).tech);
    const can = (id: BuildingId) => knows(id) && !w.built.has(id) && this.affordable(v, id);
    const hungry = v.surplus < v.population * 0.1;
    const wants: BuildingId[] = [];
    if (hungry) wants.push('fields', 'pasture', 'windmill', 'lodge', 'granary');
    wants.push('camp');
    // A deposit with nothing on it yet: dig it.
    for (const d of sim.resources.depositsOf(v)) {
      if (w.pits.has(d.id)) continue;
      const kind: BuildingId = d.kind === 'stone' ? 'quarry' : 'mine';
      if (knows(kind) && this.affordable(v, kind)) return { id: kind, depositId: d.id };
    }
    wants.push('fields', 'lodge', 'granary', 'pasture', 'windmill', 'market');
    for (const id of wants) {
      if (id === 'lodge' && sim.animals.hunt(v).hunters === 0) continue;
      if (id === 'pasture' && (!sim.animals.tameable(v) || !pastureSpot(sim, v))) continue;
      if (can(id)) return { id, depositId: 0 };
    }
    return null;
  }

  forgetVillage(id: number): void {
    this.byVillage.delete(id);
  }
}
