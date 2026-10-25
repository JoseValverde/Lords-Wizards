/**
 * Objetos mágicos en combate (reglas 8i, 21 y hoja MIT).
 *
 * Solo los efectos que cambian una batalla: niveles de líder, fuerza de las
 * fichas, perdiciones, desplazamientos de columna, bajas por dado, el Bastón
 * de Golpear y el Laúd de las Tormentas. Lo demás (invocar, controlar, volar,
 * mover más, castillos, oro…) sigue a mano.
 *
 * Los objetos son del jugador, no de una ficha: los usa cualquiera de sus
 * líderes que combata y pueda usarlos (regla 20a).
 */

import { canUse, magicItem, type MagicItem } from './legends.ts';
import { isLeaderUnit, leaderKindOf, levelOf, type LeaderKind } from './leaders.ts';
import { rollDie, type RngState } from './rng.ts';
import type { GameState, Legend, LegendId, PlayerId, Unit, UnitId } from './state.ts';
import { unitType } from './units.ts';

export type ItemEffect =
  /** Suma niveles al líder de ese tipo, siempre que lo lleve el jugador. Un Lord y un Wizard cuentan por separado. */
  | { readonly type: 'level'; readonly lord?: number; readonly wizard?: number }
  /** Anillo de Poder: suma 4 niveles en el combate propio de su líder (Lord: normal; Wizard: mágico). */
  | { readonly type: 'power' }
  /** Resta a cada ficha enemiga. */
  | { readonly type: 'weaken'; readonly attack?: number; readonly defense?: number }
  /** Suma a cada ficha propia. */
  | { readonly type: 'boost'; readonly attack?: number; readonly defense?: number }
  /** Las fichas enemigas de esos tipos quedan con ataque y defensa 1. */
  | { readonly type: 'bane'; readonly kinds: readonly string[] }
  /** Cada ficha enemiga cae con un dado de 1 a `upTo`; tira quien usa el objeto. Con `everyone`, caen también las propias y los líderes. */
  | { readonly type: 'kill'; readonly upTo: number; readonly everyone?: true }
  /** Desplaza la tabla de combate a favor de quien lo usa. */
  | { readonly type: 'shift'; readonly columns: number }
  /** Con un 1, el líder enemigo de más nivel baja a nivel 1. */
  | { readonly type: 'mind' }
  /** Detiene la batalla en el acto. */
  | { readonly type: 'stop' };

const DRAGONS = ['dragon-gold', 'dragon-silver', 'dragon-red', 'dragon-green', 'dragon-purple', 'dragon-black'];
const ELVES = ['elf-infantry', 'elf-bow', 'elf-light-horse'];
const ORCS = ['orc-light-infantry', 'orc-heavy-infantry', 'orc-bow'];
const DWARVES = ['dwarf-light-infantry', 'dwarf-heavy-infantry'];

const bane = (...kinds: string[]): ItemEffect => ({ type: 'bane', kinds });

/** Efecto en combate de cada objeto, por categoría y código de la MIT. Lo que no sale aquí no cambia una batalla. */
const EFFECTS: Readonly<Record<string, ItemEffect>> = {
  // Espadas.
  'sword:SWI': { type: 'weaken', attack: 2, defense: 2 },
  'sword:SWF': { type: 'weaken', attack: 2, defense: 2 },
  'sword:SWH': { type: 'weaken', attack: 4, defense: 4 },
  'sword:REB': bane('dragon-red'),
  'sword:GRB': bane('dragon-green'),
  'sword:TB': bane('troll'),
  'sword:SKB': bane('skorre'),
  'sword:PB': bane('dragon-purple'),
  'sword:ELB': bane(...ELVES),
  'sword:OB': bane(...ORCS),
  'sword:DB': bane(...DWARVES),
  'sword:GIB': bane('giant'),
  'sword:NB': bane('narque'),
  'sword:BLAB': bane('dragon-black'),
  'sword:GOB': bane('dragon-gold'),
  'sword:SIB': bane('dragon-silver'),
  'sword:ROB': bane('roc'),
  'sword:ENB': bane('ent'),
  // Cuernos y tambores.
  'horn:HI': { type: 'boost', attack: 2 },
  'horn:HBR': { type: 'boost', attack: 2 },
  'horn:HD': { type: 'kill', upTo: 2 },
  'horn:DD': { type: 'kill', upTo: 2 },
  'horn:HF': { type: 'weaken', defense: 2 },
  'horn:HST': { type: 'kill', upTo: 1 },
  'horn:DSTU': { type: 'kill', upTo: 1 },
  'horn:HBL': { type: 'kill', upTo: 3 },
  'horn:HK': { type: 'kill', upTo: 4 },
  'horn:LS': { type: 'stop' },
  'horn:DSTR': { type: 'boost', attack: 2, defense: 2 },
  'horn:DE': { type: 'kill', upTo: 3, everyone: true },
  // Túnicas.
  'robe:SL': { type: 'level', wizard: 2 },
  'robe:SZ': { type: 'level', wizard: 2 },
  'robe:RW': { type: 'level', lord: 2 },
  'robe:RIN': { type: 'level', wizard: 3 },
  'robe:RIC': { type: 'weaken', attack: 2 },
  'robe:RF': { type: 'weaken', defense: 2 },
  'robe:CS': { type: 'shift', columns: 2 },
  'robe:RST': { type: 'shift', columns: 1 },
  'robe:RD': bane(...DRAGONS),
  // Anillos y joyas.
  'ring:RWIS': { type: 'level', lord: 3 },
  'ring:RI': { type: 'level', wizard: 2 },
  'ring:CR': { type: 'level', lord: 1, wizard: 1 },
  'ring:NF': bane('dragon-red', 'dragon-green', 'dragon-purple', 'dragon-black'),
  'ring:NNE': bane('dragon-gold', 'dragon-silver'),
  'ring:AR': bane(...ORCS, 'skorre'),
  'ring:BN': bane(...ELVES, 'roc'),
  'ring:NNO': { type: 'mind' },
  // El Amuleto de Seivad hace lo que la Varita de Bolas de Fuego.
  'ring:AS': { type: 'kill', upTo: 3 },
  // Magia.
  'magic:WOF': { type: 'kill', upTo: 3 },
  'magic:CB': { type: 'level', wizard: 2 },
  'magic:DMS': { type: 'weaken', attack: 4, defense: 4 },
  'magic:SOS': { type: 'mind' },
  // Anillo de Poder.
  'ring-of-power:ROP': { type: 'power' },
};

/** Niveles que suma un Anillo de Poder (hoja MIT). */
export const POWER_LEVELS = 4;

/** El efecto en combate de un objeto, o undefined si no cambia una batalla. */
export const itemEffect = (item: MagicItem): ItemEffect | undefined => EFFECTS[`${item.category}:${item.code}`];

/** Un efecto que se usa en la ronda, con su tirada de eficacia, y no un bono fijo. */
export const isActiveEffect = (e: ItemEffect): boolean => e.type !== 'level' && e.type !== 'power';

/** Un objeto de un jugador, ya identificado. */
export interface HeldItem {
  readonly legend: Legend;
  readonly item: MagicItem;
}

/** Los objetos identificados de un jugador. */
export function itemsHeldBy(state: GameState, playerId: PlayerId): HeldItem[] {
  const held: HeldItem[] = [];
  for (const legend of Object.values(state.legends)) {
    if (legend.place.at !== 'player' || legend.place.playerId !== playerId || !legend.item) continue;
    const item = magicItem(legend.item);
    if (item) held.push({ legend, item });
  }
  return held;
}

export interface LevelBonus {
  readonly total: number;
  /** Nombres de los objetos que suman, para explicarlo. */
  readonly items: readonly string[];
}

/**
 * Niveles que suman a un líder los objetos de su jugador que puede usar (reglas 20a y 21):
 * en un duelo de ese tipo, y solo si el líder es de ese tipo.
 */
export function levelBonus(state: GameState, unit: Unit, kind: LeaderKind): LevelBonus {
  const none: LevelBonus = { total: 0, items: [] };
  const player = unit.owner ? state.players[unit.owner] : undefined;
  if (!player || !isLeaderUnit(unit) || leaderKindOf(unit) !== kind) return none;
  let total = 0;
  const items: string[] = [];
  for (const { item } of itemsHeldBy(state, player.id)) {
    const effect = itemEffect(item);
    if (!effect || !canUse(item, { alignment: player.alignment, kind })) continue;
    const levels = effect.type === 'power' ? POWER_LEVELS : effect.type === 'level' ? (effect[kind] ?? 0) : 0;
    if (levels > 0) {
      total += levels;
      items.push(item.name);
    }
  }
  return { total, items };
}

// --- Usar un objeto en una ronda ----------------------------------------------

/** La tirada de eficacia de la hoja MIT: 1 a 3 funciona, 4 y 5 no hace nada, 6 se vuelve contra quien lo usa. */
export type ItemOutcome = 'works' | 'nothing' | 'perverts';

export const itemOutcome = (die: number): ItemOutcome => (die <= 3 ? 'works' : die <= 5 ? 'nothing' : 'perverts');

export const OUTCOME_NAMES: Readonly<Record<ItemOutcome, string>> = {
  works: 'funciona',
  nothing: 'no hace nada',
  perverts: 'se vuelve contra quien lo usa',
};

export type Side = 'attacker' | 'defender';

export const otherSide = (side: Side): Side => (side === 'attacker' ? 'defender' : 'attacker');

/** A quién favorece un objeto usado por `user`: a él si funciona, al otro bando si se pervierte, a nadie si no hace nada. */
export function favoredSide(user: Side, outcome: ItemOutcome): Side | null {
  return outcome === 'works' ? user : outcome === 'perverts' ? otherSide(user) : null;
}

/** Una tirada de un dado por unidad, en orden. */
export interface ItemRoll {
  readonly unitId: UnitId;
  readonly die: number;
}

export interface ItemDice {
  readonly die: number;
  readonly outcome: ItemOutcome;
  readonly rolls: readonly ItemRoll[];
  readonly rng: RngState;
}

/** Fichas que no se pueden quitar con magia: los monstruos (hoja MIT). */
const isMonster = (u: Unit): boolean => unitType(u.kind)?.symbol === 'monster';

/**
 * Las fichas por las que se tira con un efecto de bajas: las del bando enemigo (o las del propio, si se
 * pervierte). Los monstruos no caen por magia; los líderes, solo con el Tambor del Terremoto.
 */
export function killVictims(effect: ItemEffect, units: readonly Unit[]): Unit[] {
  if (effect.type !== 'kill') return [];
  return units.filter((u) => !isMonster(u) && (effect.everyone || !isLeaderUnit(u)));
}

/** El líder de más nivel de un bando, al que apunta el Bastón de Golpear. */
export function bestLeader(units: readonly Unit[]): Unit | undefined {
  return units.filter(isLeaderUnit).sort((a, b) => levelOf(b) - levelOf(a) || b.z - a.z)[0];
}

/**
 * Las tiradas de usar un objeto: primero el dado de eficacia y, si funciona o se pervierte, un dado por
 * cada ficha afectada. `victims` son las fichas por las que se tira si funciona (las enemigas) y las por
 * las que se tira si se pervierte (las propias). Con `everyone`, se tira por todas en cualquier caso.
 */
export function rollItemUse(rng: RngState, effect: ItemEffect, victims: { readonly enemy: readonly UnitId[]; readonly own: readonly UnitId[] }): ItemDice {
  const [die, afterDie] = rollDie(rng);
  const outcome = itemOutcome(die);
  let next = afterDie;
  const rolls: ItemRoll[] = [];
  if (outcome !== 'nothing' && (effect.type === 'kill' || effect.type === 'mind')) {
    const targets = effect.type === 'kill' && effect.everyone ? [...victims.enemy, ...victims.own] : outcome === 'works' ? victims.enemy : victims.own;
    for (const unitId of targets) {
      const [d, after] = rollDie(next);
      rolls.push({ unitId, die: d });
      next = after;
    }
  }
  return { die, outcome, rolls, rng: next };
}

/** Rehace los dados de un uso ya hecho con las mismas fichas, para comprobar un fichero. */
export function replayItemUse(rng: RngState, rolled: readonly ItemRoll[]): { die: number; outcome: ItemOutcome; rolls: ItemRoll[]; rng: RngState } {
  const [die, afterDie] = rollDie(rng);
  let next = afterDie;
  const rolls = rolled.map((r) => {
    const [d, after] = rollDie(next);
    next = after;
    return { unitId: r.unitId, die: d };
  });
  return { die, outcome: itemOutcome(die), rolls, rng: next };
}

/** Fichas que caen por un uso: las que sacan hasta `upTo` en su dado. */
export function itemEliminated(effect: ItemEffect, rolls: readonly ItemRoll[]): UnitId[] {
  if (effect.type !== 'kill') return [];
  return rolls.filter((r) => r.die <= effect.upTo).map((r) => r.unitId);
}

/** Por qué un líder no puede usar un objeto ahora, o null si puede. */
export function itemUseProblem(state: GameState, legendId: LegendId, leader: Unit | undefined): string | null {
  const legend = state.legends[legendId];
  if (!legend || legend.place.at !== 'player') return 'Ese objeto no lo tiene ningún jugador.';
  if (!legend.item) return 'Primero hay que identificar el objeto.';
  const item = magicItem(legend.item);
  const effect = item ? itemEffect(item) : undefined;
  if (!item || !effect) return 'Ese objeto no cambia una batalla: se usa a mano.';
  if (!isActiveEffect(effect)) return `${item.name} suma niveles por sí solo: no hay que usarlo.`;
  if (!leader || !leader.owner || (leader.kind !== 'lord' && leader.kind !== 'wizard')) return 'Solo un Lord o un Wizard usa objetos mágicos.';
  if (leader.owner !== legend.place.playerId) return 'El líder y el objeto tienen que ser del mismo jugador.';
  const player = state.players[leader.owner];
  if (!player || !canUse(item, { alignment: player.alignment, kind: leader.kind })) return `${item.name} no lo puede usar un ${leader.kind === 'lord' ? 'Lord' : 'Wizard'} de ese alineamiento (regla 20a).`;
  return null;
}
