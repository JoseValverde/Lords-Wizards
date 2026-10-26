/**
 * Objetos mágicos en combate (reglas 8i, 21 y hoja MIT).
 *
 * Los efectos que cambian una batalla: niveles de líder, fuerza de las fichas,
 * perdiciones, desplazamientos de columna, bajas por dado, el Bastón de
 * Golpear, el Laúd de las Tormentas, el Cuerno del Pánico y el Sombrero
 * Antimagia. Invocar, controlar, construir y moverse con objetos van aparte.
 *
 * Los objetos son del jugador, no de una ficha: los usa cualquiera de sus
 * líderes que combata y pueda usarlos (regla 20a).
 */

import { neighbors, type Hex } from './hex.ts';
import { canUse, magicItem, type MagicItem } from './legends.ts';
import type { MapTerrain } from './movement.ts';
import { isLeaderUnit, LEADER_KIND_NAMES, leaderKindOf, levelOf, type LeaderKind } from './leaders.ts';
import { rollDie, type RngState } from './rng.ts';
import type { GameState, Legend, LegendId, Player, PlayerId, Unit, UnitId } from './state.ts';
import { UNIT_TYPES, unitType, type UnitType } from './units.ts';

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
  | { readonly type: 'stop' }
  /** Cuerno del Pánico: con un 1 en un dado, las fichas enemigas se retiran de uno a tres hexes (lo anula un Cuerno de la Inspiración). */
  | { readonly type: 'panic' }
  /** Sombrero Antimagia: anula los objetos del enemigo en toda la batalla; actúa solo, sin tirar la eficacia. */
  | { readonly type: 'antimagic' }
  /** Poción de Poder: se bebe una vez y vale como un Anillo de Poder en el próximo duelo; con un 6 baja al líder a nivel 1. */
  | { readonly type: 'potion' }
  /** Anillo del Constructor de Murallas: un castillo provisional para cinco fichas de su dueño al defender; actúa solo. */
  | { readonly type: 'wall' }
  /** Anillo del Constructor de Puentes: los defensores no tienen la ventaja del río frente a la pila de su dueño; actúa solo. */
  | { readonly type: 'bridge' };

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
  'horn:HP': { type: 'panic' },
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
  'robe:HM': { type: 'antimagic' },
  // Anillos y joyas.
  'ring:RWIS': { type: 'level', lord: 3 },
  'ring:RI': { type: 'level', wizard: 2 },
  'ring:CR': { type: 'level', lord: 1, wizard: 1 },
  'ring:NF': bane('dragon-red', 'dragon-green', 'dragon-purple', 'dragon-black'),
  'ring:NNE': bane('dragon-gold', 'dragon-silver'),
  'ring:AR': bane(...ORCS, 'skorre'),
  'ring:BN': bane(...ELVES, 'roc'),
  'ring:NNO': { type: 'mind' },
  'ring:BR': { type: 'bridge' },
  'ring:WR': { type: 'wall' },
  // El Amuleto de Seivad hace lo que la Varita de Bolas de Fuego.
  'ring:AS': { type: 'kill', upTo: 3 },
  // Magia.
  'magic:WOF': { type: 'kill', upTo: 3 },
  'magic:CB': { type: 'level', wizard: 2 },
  'magic:DMS': { type: 'weaken', attack: 4, defense: 4 },
  'magic:SOS': { type: 'mind' },
  // Anillo de Poder.
  'ring-of-power:ROP': { type: 'power' },
  'magic:POP': { type: 'potion' },
};

/** Niveles que suma un Anillo de Poder (hoja MIT). */
export const POWER_LEVELS = 4;

/** El efecto en combate de un objeto, o undefined si no cambia una batalla. */
export const itemEffect = (item: MagicItem): ItemEffect | undefined => EFFECTS[`${item.category}:${item.code}`];

/** Un efecto que se usa en la ronda, con su tirada de eficacia, y no un bono fijo ni algo que actúa solo. */
export const isActiveEffect = (e: ItemEffect): boolean => e.type !== 'level' && e.type !== 'power' && e.type !== 'antimagic' && e.type !== 'bridge' && e.type !== 'wall';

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

/** Los objetos del jugador que un líder de estas fichas puede usar y que cumplen una condición. */
function usableHeld(state: GameState, units: readonly Unit[], wanted: (item: MagicItem) => boolean): MagicItem[] {
  const found = new Map<string, MagicItem>();
  for (const unit of units) {
    const kind = isLeaderUnit(unit) && (unit.kind === 'lord' || unit.kind === 'wizard') ? unit.kind : null;
    const player = unit.owner ? state.players[unit.owner] : undefined;
    if (!kind || !player) continue;
    for (const { item, legend } of itemsHeldBy(state, player.id)) {
      if (wanted(item) && canUse(item, { alignment: player.alignment, kind })) found.set(legend.id, item);
    }
  }
  return [...found.values()];
}

/** El Sombrero Antimagia de un bando: lo lleva un líder de esas fichas que puede usarlo (hoja MIT, HM). */
export const antimagicOf = (state: GameState, units: readonly Unit[]): MagicItem | undefined =>
  usableHeld(state, units, (item) => itemEffect(item)?.type === 'antimagic')[0];

/** Si un bando tiene el Cuerno de la Inspiración, que anula el Cuerno del Pánico del enemigo (hoja MIT, HI). */
export const hasInspiration = (state: GameState, units: readonly Unit[]): boolean =>
  usableHeld(state, units, (item) => item.category === 'horn' && item.code === 'HI').length > 0;

/**
 * Si los atacantes llevan un Anillo del Constructor de Puentes (hoja MIT, BR): sus defensores no reciben la ventaja del río.
 * Lo anula un Sombrero Antimagia del bando contrario.
 */
export const bridgeBuilderOf = (state: GameState, attackers: readonly Unit[], defenders: readonly Unit[]): MagicItem | undefined =>
  antimagicOf(state, defenders) ? undefined : usableHeld(state, attackers, (item) => itemEffect(item)?.type === 'bridge')[0];

/** Fichas de un castillo provisional: como mucho cinco (hoja MIT, WR). */
export const WALL_CAPACITY = 5;

/** El Anillo del Constructor de Murallas de los defensores: lo lleva un líder suyo en la batalla; lo anula un Sombrero Antimagia atacante. */
export const wallBuilderOf = (state: GameState, defenders: readonly Unit[], attackers: readonly Unit[]): MagicItem | undefined =>
  antimagicOf(state, attackers) ? undefined : usableHeld(state, defenders, (item) => itemEffect(item)?.type === 'wall')[0];

/**
 * Las fichas que de verdad quedan dentro del castillo provisional: las pedidas que son fichas de combate de los defensores
 * (ni líderes ni flotas), hasta cinco, y solo si hay un Anillo del Constructor de Murallas que lo permita.
 */
export function walledUnits(state: GameState, defenders: readonly Unit[], attackers: readonly Unit[], wanted: readonly UnitId[]): Unit[] {
  if (!wallBuilderOf(state, defenders, attackers)) return [];
  return wanted
    .map((id) => defenders.find((u) => u.id === id))
    .filter((u): u is Unit => u !== undefined && !isLeaderUnit(u) && unitType(u.kind)?.symbol !== 'fleet')
    .slice(0, WALL_CAPACITY);
}

/**
 * Niveles que suman a un líder los objetos de su jugador que puede usar (reglas 20a y 21):
 * en un duelo de ese tipo, y solo si el líder es de ese tipo. Con `foes`, las fichas del bando contrario:
 * si llevan un Sombrero Antimagia, los objetos no suman nada.
 */
export function levelBonus(state: GameState, unit: Unit, kind: LeaderKind, foes: readonly Unit[] = []): LevelBonus {
  const none: LevelBonus = { total: 0, items: [] };
  const player = unit.owner ? state.players[unit.owner] : undefined;
  if (!player || !isLeaderUnit(unit) || leaderKindOf(unit) !== kind) return none;
  if (antimagicOf(state, foes)) return none;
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
  // Una Poción de Poder bebida vale como un Anillo de Poder en el duelo (hoja MIT, POP).
  if (unit.potion) {
    total += POWER_LEVELS;
    items.push('Poción de Poder');
  }
  return { total, items };
}

/** El Anillo de Poder identificado de un jugador que su líder puede usar (hoja MIT), o undefined. */
export function ringOfPowerFor(state: GameState, unit: Unit): MagicItem | undefined {
  const player = unit.owner ? state.players[unit.owner] : undefined;
  if (!player || (unit.kind !== 'lord' && unit.kind !== 'wizard')) return undefined;
  const kind = unit.kind;
  if (unit.potion) return magicItem('magic:POP');
  return itemsHeldBy(state, player.id).find(({ item }) => item.category === 'ring-of-power' && canUse(item, { alignment: player.alignment, kind }))?.item;
}

/**
 * Por qué unos líderes no pueden contar como líder del otro tipo con su Anillo de Poder en un duelo de `kind`
 * (hoja MIT), o null si pueden: el Lord cuenta como Wizard de nivel 3 en el duelo de Wizards, y el Wizard como Lord
 * de nivel 3 en el de Lords. Solo un líder por jugador, que lleve el anillo, y no si el enemigo tiene un Sombrero Antimagia.
 */
export function ringProblem(state: GameState, kind: LeaderKind, ids: readonly UnitId[], attackers: readonly Unit[], defenders: readonly Unit[]): string | null {
  const everyone = [...attackers, ...defenders];
  const owners = new Set<string>();
  for (const id of ids) {
    const unit = everyone.find((u) => u.id === id);
    if (!unit) return 'El líder que usa el Anillo de Poder tiene que estar en la batalla.';
    if (unit.kind !== 'lord' && unit.kind !== 'wizard') return 'Solo un Lord o un Wizard usa el Anillo de Poder.';
    if (unit.kind === kind) return `Un ${LEADER_KIND_NAMES[kind]} ya cuenta como ${LEADER_KIND_NAMES[kind]} en este duelo: el Anillo de Poder sirve para contar como el otro tipo.`;
    if (!ringOfPowerFor(state, unit)) return 'Ese jugador no tiene un Anillo de Poder identificado que su líder pueda usar.';
    if (owners.has(unit.owner!)) return 'Solo un líder de cada jugador usa el Anillo de Poder.';
    owners.add(unit.owner!);
    const hat = antimagicOf(state, attackers.includes(unit) ? defenders : attackers);
    if (hat) return `${hat.name} del enemigo anula el Anillo de Poder en esta batalla.`;
  }
  return null;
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
  /** El dado del Cuerno del Pánico: con un 1, las fichas a las que apunta se retiran. */
  readonly panic?: number;
  /** El Cuerno del Pánico no hace nada porque el bando al que apunta tiene un Cuerno de la Inspiración. */
  readonly negated?: true;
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
  return units.filter((u) => !isMonster(u) && u.immune === undefined && (effect.everyone || !isLeaderUnit(u)));
}

/** El líder de más nivel de un bando, al que apunta el Bastón de Golpear. */
export function bestLeader(units: readonly Unit[]): Unit | undefined {
  return units.filter(isLeaderUnit).sort((a, b) => levelOf(b) - levelOf(a) || b.z - a.z)[0];
}

/**
 * Las tiradas de usar un objeto: primero el dado de eficacia y, si funciona o se pervierte, un dado por
 * cada ficha afectada. `victims` son las fichas por las que se tira si funciona (las enemigas) y las por
 * las que se tira si se pervierte (las propias). Con `everyone`, se tira por todas en cualquier caso.
 * El Cuerno del Pánico tira un solo dado por el bando al que apunta, salvo que ese bando lo anule (`inspired`).
 */
export function rollItemUse(
  rng: RngState,
  effect: ItemEffect,
  victims: { readonly enemy: readonly UnitId[]; readonly own: readonly UnitId[] },
  inspired: { readonly enemy: boolean; readonly own: boolean } = { enemy: false, own: false },
): ItemDice {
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
  if (outcome !== 'nothing' && effect.type === 'panic') {
    if (outcome === 'works' ? inspired.enemy : inspired.own) return { die, outcome, rolls, negated: true, rng: next };
    const [panic, after] = rollDie(next);
    return { die, outcome, rolls, panic, rng: after };
  }
  return { die, outcome, rolls, rng: next };
}

/**
 * Rehace los dados de un uso ya hecho con las mismas fichas, para comprobar un fichero. `panic` dice si el uso
 * lleva el dado del Cuerno del Pánico.
 */
export function replayItemUse(
  rng: RngState,
  rolled: readonly ItemRoll[],
  panic = false,
): { die: number; outcome: ItemOutcome; rolls: ItemRoll[]; panic?: number; rng: RngState } {
  const [die, afterDie] = rollDie(rng);
  let next = afterDie;
  const rolls = rolled.map((r) => {
    const [d, after] = rollDie(next);
    next = after;
    return { unitId: r.unitId, die: d };
  });
  if (!panic) return { die, outcome: itemOutcome(die), rolls, rng: next };
  const [dice, after] = rollDie(next);
  return { die, outcome: itemOutcome(die), rolls, panic: dice, rng: after };
}

/** Fichas que caen por un uso: las que sacan hasta `upTo` en su dado. */
export function itemEliminated(effect: ItemEffect, rolls: readonly ItemRoll[]): UnitId[] {
  if (effect.type !== 'kill') return [];
  return rolls.filter((r) => r.die <= effect.upTo).map((r) => r.unitId);
}

/**
 * Por qué un líder no puede usar un objeto ahora, o null si puede. `foes` son las fichas del bando contrario:
 * si llevan un Sombrero Antimagia, ningún objeto funciona.
 */
export function itemUseProblem(state: GameState, legendId: LegendId, leader: Unit | undefined, foes: readonly Unit[] = []): string | null {
  const legend = state.legends[legendId];
  if (!legend || legend.place.at !== 'player') return 'Ese objeto no lo tiene ningún jugador.';
  if (!legend.item) return 'Primero hay que identificar el objeto.';
  const item = magicItem(legend.item);
  const effect = item ? itemEffect(item) : undefined;
  if (!item || !effect) return 'Ese objeto no cambia una batalla: se usa a mano.';
  if (effect.type === 'antimagic' || effect.type === 'bridge' || effect.type === 'wall') return `${item.name} actúa solo mientras su líder esté en la batalla: no hay que usarlo.`;
  if (!isActiveEffect(effect)) return `${item.name} suma niveles por sí solo: no hay que usarlo.`;
  if (!leader || !leader.owner || (leader.kind !== 'lord' && leader.kind !== 'wizard')) return 'Solo un Lord o un Wizard usa objetos mágicos.';
  if (leader.owner !== legend.place.playerId) return 'El líder y el objeto tienen que ser del mismo jugador.';
  const player = state.players[leader.owner];
  if (!player || !canUse(item, { alignment: player.alignment, kind: leader.kind })) return `${item.name} no lo puede usar un ${leader.kind === 'lord' ? 'Lord' : 'Wizard'} de ese alineamiento (regla 20a).`;
  const hat = antimagicOf(state, foes);
  if (hat) return `${hat.name} del enemigo anula los objetos mágicos de esta batalla (hoja MIT).`;
  return null;
}


// --- Usar un objeto fuera de una batalla (reglas 21c y 21d) ----------------------

/** De dónde salen las fichas que se invocan: hombres, del alineamiento del líder, o de cualquier tipo. */
export type SummonFrom = 'men' | 'alignment' | 'any';

/**
 * Lo que hace un objeto fuera de una batalla. `once`: un pergamino, que se quema al leerlo (hoja MIT). Invocar, construir y
 * controlar tiran la eficacia; moverse más, volar o viajar por mar no (valen todo el turno del líder).
 */
export type ItemAction =
  | { readonly type: 'summon'; readonly count: number; readonly from: SummonFrom; readonly once?: true }
  | { readonly type: 'build'; readonly once: true }
  | { readonly type: 'control'; readonly kinds: readonly string[]; readonly once: true }
  /** El líder se mueve 20 MP en vez de 10. */
  | { readonly type: 'speed' }
  /** El líder vuela `mp` MP; en la Bota de Emyaj, además, puede moverse 20 por tierra (`speed`); las Túnicas de las Águilas y de los Halcones le dan una guardia (`guard`). */
  | { readonly type: 'fly'; readonly mp: number; readonly speed?: true; readonly guard?: 'eagle-guard' | 'hawk-guard' }
  /** El líder viaja `mp` MP por agua, saliendo de un puerto, el mar, un lago, la costa o un río (Anillo de las Olas). */
  | { readonly type: 'sail'; readonly mp: number }
  /** Como `sail`, pero con todas las fichas apiladas con el líder, gratis (Túnica de los Barcos). */
  | { readonly type: 'ship'; readonly mp: number }
  /** Su dueño recibe `gold` GT más cada turno (Anillo de la Riqueza). */
  | { readonly type: 'wealth'; readonly gold: number }
  /** Los Elementales de la Jarra: una ficha 10-14 con el líder que no cae en combate normal. */
  | { readonly type: 'jar' };

/** Un pergamino de control: los tipos de ficha que arrebata (hoja MIT). */
const controlOf = (...kinds: string[]): ItemAction => ({ type: 'control', kinds, once: true });

const ACTIONS: Readonly<Record<string, ItemAction>> = {
  // Invocar.
  'horn:HSU': { type: 'summon', count: 1, from: 'men' },
  'horn:DSU': { type: 'summon', count: 1, from: 'men' },
  'horn:K': { type: 'summon', count: 1, from: 'alignment' },
  'scroll:SUS': { type: 'summon', count: 2, from: 'any', once: true },
  'ring:RD': { type: 'summon', count: 2, from: 'any' },
  // Construir.
  'scroll:SCB': { type: 'build', once: true },
  // Controlar: el tipo de ficha y, si los hay, los monstruos de leyenda de ese tipo.
  'scroll:SKC': controlOf('skorre'),
  'scroll:DC': controlOf(...DWARVES),
  'scroll:ROC': controlOf('roc'),
  'scroll:TC': controlOf('troll', 'monster-E'),
  'scroll:GIC': controlOf('giant', 'monster-G'),
  'scroll:ENC': controlOf('ent'),
  'scroll:REC': controlOf('dragon-red', 'monster-A', 'monster-B'),
  'scroll:ELC': controlOf(...ELVES),
  'scroll:GOC': controlOf('dragon-gold'),
  'scroll:GRC': controlOf('dragon-green', 'monster-T'),
  'scroll:OC': controlOf(...ORCS),
  'scroll:SIC': controlOf('dragon-silver'),
  'scroll:PC': controlOf('dragon-purple', 'monster-J', 'monster-P'),
  'scroll:NC': controlOf('narque'),
  'scroll:BLAC': controlOf('dragon-black'),
  // Moverse más, volar y viajar por mar.
  'horn:FS': { type: 'speed' },
  'robe:SS': { type: 'speed' },
  'ring:RS': { type: 'speed' },
  'robe:BE': { type: 'fly', mp: 10, speed: true },
  'horn:HH': { type: 'fly', mp: 10 },
  'ring:RWIN': { type: 'fly', mp: 12 },
  'robe:REA': { type: 'fly', mp: 16, guard: 'eagle-guard' },
  'robe:RH': { type: 'fly', mp: 16, guard: 'hawk-guard' },
  'robe:RSH': { type: 'ship', mp: 16 },
  'ring:RWA': { type: 'sail', mp: 16 },
  // Más oro.
  'ring:RWE': { type: 'wealth', gold: 10 },
  'magic:JOE': { type: 'jar' },
};

/** Lo que hace un objeto fuera de una batalla, o undefined si no hace nada de esto. */
export const itemAction = (item: MagicItem): ItemAction | undefined => ACTIONS[`${item.category}:${item.code}`];

/** MP de un líder con un objeto de velocidad (hoja MIT): 20 en vez de 10. */
export const SPEED_MP = 20;

/** Por qué una ficha no se puede invocar con un objeto de ese tipo, o null si se puede. */
export function summonProblem(kind: string, from: SummonFrom, alignment: GameState['players'][string]['alignment']): string | null {
  const type: UnitType | undefined = unitType(kind);
  if (!type) return `Tipo de ficha desconocido: "${kind}".`;
  if (type.alignments.length === 0 || type.race === 'leader') return `${type.name} no se invoca.`;
  if (type.symbol === 'fleet') return 'Una flota no se invoca: aparecería en tierra.';
  if (from === 'men' && type.race !== 'man') return `${type.name} no es una unidad de hombres: este objeto invoca una ficha de hombres.`;
  if (from !== 'any' && !type.alignments.includes(alignment)) return `${type.name} no es de tu alineamiento: este objeto invoca fichas de tu alineamiento.`;
  return null;
}

/** Los tipos de ficha que se pueden invocar con un objeto, para elegir. */
export const summonableKinds = (from: SummonFrom, alignment: GameState['players'][string]['alignment']): UnitType[] =>
  UNIT_TYPES.filter((t) => summonProblem(t.id, from, alignment) === null);

/**
 * Si una ficha es del tipo que arrebata un pergamino de control, y se puede controlar: los monstruos de leyenda que no
 * son dragones, trolls o gigantes no se controlan, ni tampoco los líderes ni las defensas de ciudad (hoja MIT).
 */
export const controllableBy = (action: Extract<ItemAction, { type: 'control' }>, unit: Pick<Unit, 'kind' | 'controlled'>): boolean => unit.controlled === undefined && action.kinds.includes(unit.kind);

/** Un objeto que da a un líder un movimiento nuevo: cuántos MP y cómo (hoja MIT). */
export function moveBoostOf(action: ItemAction, mode?: 'speed' | 'fly'): { readonly mp: number; readonly mode: 'land' | 'air' | 'sea' } | null {
  if (action.type === 'speed') return { mp: SPEED_MP, mode: 'land' };
  if (action.type === 'sail' || action.type === 'ship') return { mp: action.mp, mode: 'sea' };
  if (action.type === 'fly') {
    if (action.speed && mode === 'speed') return { mp: SPEED_MP, mode: 'land' };
    return { mp: action.mp, mode: 'air' };
  }
  return null;
}

/** Un objeto de un jugador que hace algo fuera de una batalla, y el líder que lo usa. */
export interface ActionContext {
  readonly legend: Legend;
  readonly item: MagicItem;
  readonly action: ItemAction;
  readonly leader: Unit;
  readonly player: Player;
}

/**
 * El objeto y el líder de una orden de usar un objeto fuera de una batalla, o por qué no valen: el objeto tiene que ser de un
 * jugador, estar identificado y hacer una de las cosas pedidas; el líder, un Lord o un Wizard suyo que lo pueda usar (regla 20a).
 */
export function actionContext(state: GameState, legendId: LegendId, leaderId: UnitId, wanted: readonly ItemAction['type'][]): ActionContext | string {
  const legend = state.legends[legendId];
  if (!legend || legend.place.at !== 'player') return 'Ese objeto no lo tiene ningún jugador.';
  if (!legend.item) return 'Primero hay que identificar el objeto.';
  const item = magicItem(legend.item);
  const action = item ? itemAction(item) : undefined;
  if (!item || !action || !wanted.includes(action.type)) return `${item?.name ?? 'Ese objeto'} no sirve para eso.`;
  const leader = state.units[leaderId];
  if (!leader || !leader.owner || (leader.kind !== 'lord' && leader.kind !== 'wizard')) return 'Solo un Lord o un Wizard usa objetos mágicos.';
  if (leader.owner !== legend.place.playerId) return 'El líder y el objeto tienen que ser del mismo jugador.';
  const player = state.players[leader.owner];
  if (!player || !canUse(item, { alignment: player.alignment, kind: leader.kind })) return `${item.name} no lo puede usar un ${leader.kind === 'lord' ? 'Lord' : 'Wizard'} de ese alineamiento (regla 20a).`;
  return { legend, item, action, leader, player };
}

/** Si un hex vale para salir de él por agua con el Anillo de las Olas: un puerto, el mar, un lago, la costa o un río (hoja MIT). */
export function isWaterStart(map: MapTerrain, hex: Hex): boolean {
  const terrain = map.terrainAt(hex);
  if (terrain === 'sea' || terrain === 'lake' || map.isCoast(hex)) return true;
  return neighbors(hex).some((n) => map.side(hex, n).river);
}
