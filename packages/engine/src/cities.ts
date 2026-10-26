/**
 * Ciudades (reglas 9, 10, 11 y 22): quién está dentro del castillo, las
 * defensas que aparecen al atacar una ciudad con leyenda, y el monstruo o el
 * líder local que defiende con ellas.
 *
 * Son cálculos puros sobre el estado. Dentro y fuera del castillo, y el
 * ataque a una ciudad, van como órdenes del motor (setCastle, attackCity).
 */

import { hexEquals, type Hex } from './hex.ts';
import { MONSTERS } from './legends.ts';
import type { Place } from './places.ts';
import { rollDie, type RngState } from './rng.ts';
import type { Castle, GameState, Legend, PlayerId, Unit } from './state.ts';
import { CASTLE } from './terrain.ts';
import { monsterKind, unitType } from './units.ts';

// --- Castillos (regla 9) ------------------------------------------------------

export const castleAt = (state: GameState, hex: Hex): Castle | undefined => Object.values(state.castles).find((c) => hexEquals(c.hex, hex));

/** Fichas de combate: las que cuentan para las cinco del castillo. Los líderes entran aparte (regla 9a). */
export const isCastleCombatUnit = (u: Pick<Unit, 'kind'>): boolean => {
  const type = unitType(u.kind);
  return type !== undefined && type.race !== 'leader' && type.symbol !== 'fleet';
};

/** Las fichas que hay dentro del castillo de un hex. */
export const castleInsiders = (state: GameState, hex: Hex): Unit[] => Object.values(state.units).filter((u) => u.inCastle && hexEquals(u.hex, hex));

/** Quién controla el castillo: quien tiene fichas dentro; si no hay nadie, su dueño de siempre (regla 9c). */
export function castleController(state: GameState, castle: Castle): PlayerId | null {
  return castleInsiders(state, castle.hex).find((u) => u.owner !== null)?.owner ?? castle.owner;
}

/**
 * Por qué una ficha no puede meterse en el castillo de un hex, o null si
 * puede: no hay castillo, lo controla otro jugador, la ficha no entra (una
 * flota) o ya están las cinco de combate (reglas 9, 9a y 9c).
 * `extra` son las fichas de combate que se meten a la vez y aún no cuentan.
 */
export function castleEntryProblem(state: GameState, hex: Hex, owner: PlayerId | null, kind: string, extra = 0): string | null {
  if (!castleAt(state, hex)) return 'No hay ningún castillo en ese hex.';
  if (owner === null) return 'Solo las fichas de un jugador entran en un castillo.';
  const type = unitType(kind);
  if (!type) return `Tipo de ficha desconocido: "${kind}".`;
  if (type.symbol === 'fleet') return 'Una flota no cabe en un castillo (regla 9a).';
  const inside = castleInsiders(state, hex);
  if (inside.some((u) => u.owner !== null && u.owner !== owner)) return 'El castillo lo controla otro jugador (regla 9c).';
  if (isCastleCombatUnit({ kind }) && inside.filter(isCastleCombatUnit).length + extra >= CASTLE.capacity) {
    return `En el castillo caben ${CASTLE.capacity} fichas de combate (regla 9).`;
  }
  return null;
}

/**
 * Si un jugador puede entrar o pasar por un hex que tiene fichas de otro (regla 9d y 9e): solo si hay un castillo
 * y todas esas fichas están dentro de él. Con una sola ficha del otro en la ciudad, o sin castillo, no.
 */
export function sharableHex(state: GameState, hex: Hex, mover: PlayerId | null): boolean {
  if (!castleAt(state, hex)) return false;
  const others = Object.values(state.units).filter((u) => hexEquals(u.hex, hex) && u.owner !== mover && u.carrier === undefined);
  return others.length > 0 && others.every((u) => u.inCastle === true && u.owner !== null);
}

/** Quién tiene fichas en la ciudad, fuera del castillo, y quién en el castillo (reglas 9c y 9d). */
export function hexHolders(state: GameState, hex: Hex): { readonly city: PlayerId[]; readonly castle: PlayerId[] } {
  const units = Object.values(state.units).filter((u) => hexEquals(u.hex, hex) && u.owner !== null && u.carrier === undefined);
  const owners = (inside: boolean) => [...new Set(units.filter((u) => (u.inCastle === true) === inside).map((u) => u.owner!))];
  return { city: owners(false), castle: owners(true) };
}

// --- Defensas de ciudad (regla 10) --------------------------------------------

/** Las ciudades que aún guardan su leyenda están sin conquistar: no se atraviesan ni se ocupan. */
export const legendAt = (state: GameState, hex: Hex): Legend | undefined =>
  Object.values(state.legends).find((l) => l.place.at === 'hex' && hexEquals(l.place.hex, hex));

/** Fichas sin dueño de un hex: las defensas de ciudad y el monstruo de la leyenda. */
export const cityDefenders = (state: GameState, hex: Hex): Unit[] => Object.values(state.units).filter((u) => u.owner === null && hexEquals(u.hex, hex));

/** Fuerza de las defensas: el dado por el valor de la ciudad (regla 10a). */
export const cityDefenseStrength = (die: number, place: Pick<Place, 'value'>): number => die * place.value;

/**
 * Fichas de defensa que suman esa fuerza, siempre las mayores posibles: de 4,
 * de 2 y de 1 (reglas 10a.1 y 10a.2). Con 30: siete de 4 y una de 2.
 */
export function cityDefenseUnits(strength: number): string[] {
  const fours = Math.floor(strength / 4);
  const twos = Math.floor((strength % 4) / 2);
  const ones = strength % 2;
  return [...Array<string>(fours).fill('city-defense-4'), ...Array<string>(twos).fill('city-defense-2'), ...Array<string>(ones).fill('city-defense-1')];
}

export interface CityDefenseRoll {
  readonly die: number;
  readonly strength: number;
  /** Fichas de defensa que aparecen: de 4, de 2 y de 1. */
  readonly units: readonly string[];
  /** Ficha del monstruo de la leyenda, si lo es; null si es un objeto o está en blanco. */
  readonly monster: string | null;
  /** Si el monstruo es un líder local: los dos dados, el tipo (1-3 Lord, 4-6 Wizard) y el nivel (reglas 10h y 22). */
  readonly leader: { readonly kind: 'lord' | 'wizard'; readonly level: number; readonly rolls: readonly [number, number] } | null;
  readonly rng: RngState;
}

/**
 * Lo que sale al declarar el ataque a una ciudad con leyenda: el dado de las
 * defensas y, si la leyenda es un líder local, los dos dados de su tipo y su
 * nivel. Se usa para decidir la orden y para comprobar un fichero.
 */
export function rollCityDefense(state: GameState, place: Pick<Place, 'value'>, legend: Legend): CityDefenseRoll {
  const [die, afterDie] = rollDie(state.rng);
  const strength = cityDefenseStrength(die, place);
  const monster = legend.counter.kind === 'monster' ? legend.counter.monster : null;
  let rng = afterDie;
  let leader: CityDefenseRoll['leader'] = null;
  if (monster !== null && MONSTERS[monster].leader) {
    const [kindRoll, afterKind] = rollDie(rng);
    const [levelRoll, afterLevel] = rollDie(afterKind);
    rng = afterLevel;
    leader = { kind: kindRoll <= 3 ? 'lord' : 'wizard', level: levelRoll, rolls: [kindRoll, levelRoll] };
  }
  return { die, strength, units: cityDefenseUnits(strength), monster: monster === null ? null : monsterKind(monster), leader, rng };
}

/**
 * Por qué unas bajas de las defensas de ciudad no valen, o null si valen (regla 10d): caen primero las más
 * débiles, así que no se puede perder una defensa de 4 si queda una de 2 o de 1 en pie, ni una de 2 si queda una de 1.
 */
export function cityDefenseLossProblem(defenders: readonly Unit[], lost: readonly Unit[]): string | null {
  const strength = (u: Unit): number => unitType(u.kind)?.defense ?? 0;
  const isDefense = (u: Unit): boolean => unitType(u.kind)?.symbol === 'city-defense';
  const lostIds = new Set(lost.map((u) => u.id));
  const kept = defenders.filter((u) => isDefense(u) && !lostIds.has(u.id));
  const strongest = Math.max(0, ...lost.filter(isDefense).map(strength));
  if (kept.some((u) => strength(u) < strongest)) return 'Las defensas de la ciudad caen de las más débiles a las más fuertes (regla 10d): quedan defensas más flojas en pie.';
  return null;
}

/** Las bajas que pide la regla 10d: las defensas más débiles primero. */
export function weakestDefenses(defenders: readonly Unit[], count: number): Unit[] {
  return defenders
    .filter((u) => unitType(u.kind)?.symbol === 'city-defense')
    .sort((a, b) => (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0) || a.z - b.z)
    .slice(0, count);
}
