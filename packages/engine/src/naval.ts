/**
 * Flotas de guerra y combate naval (Avanzado, regla 6): las flotas de guerra se construyen en un puerto, no
 * llevan fichas ni caen por la atrición, y combaten con las flotas enemigas de su hex.
 *
 * Son cálculos puros sobre el estado. El combate naval (fleetBattle) va como orden del motor, para que los dados
 * queden en el registro y se rehagan al importar un fichero.
 */

import type { Hex } from './hex.ts';
import { hexEquals } from './hex.ts';
import { rollDice, type RngState } from './rng.ts';
import { isFleet, isPort, passengersOf } from './transport.ts';
import type { GameState, PlayerId, Unit, UnitId } from './state.ts';
import { WORLD } from './world.ts';

export const WAR_FLEET = 'war-fleet';
export const TRANSPORT_FLEET = 'transport-fleet';

/** GT que cuesta construir una flota de guerra (regla 6b). */
export const WAR_FLEET_COST = 20;

export const isWarFleet = (u: Pick<Unit, 'kind'>): boolean => u.kind === WAR_FLEET;
export const isTransportFleet = (u: Pick<Unit, 'kind'>): boolean => u.kind === TRANSPORT_FLEET;

/** Por qué una flota de guerra no se construye en un hex, o null si se puede (Avanzado, regla 6b): solo con el Avanzado y en un puerto. */
export function warFleetHiringProblem(state: GameState, kind: string, hex: Hex): string | null {
  if (kind !== WAR_FLEET) return null;
  if (!state.advanced) return 'Las flotas de guerra son del Avanzado: activa el Avanzado en el panel de fases.';
  if (!isPort(WORLD, hex)) return 'Una flota de guerra se construye en un puerto: una ciudad en la costa o en un río (regla 6b).';
  return null;
}

/** Los bandos de un combate naval en un hex: las flotas de guerra que atacan y las flotas enemigas que hay allí. */
export interface FleetSides {
  readonly attackers: Unit[];
  /** Otras flotas de guerra del atacante en el hex, que no atacan pero pueden caer al responder el enemigo. */
  readonly bystanders: Unit[];
  readonly enemyWar: Unit[];
  readonly enemyTransports: Unit[];
}

const byId = (a: Unit, b: Unit): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Las flotas de un combate naval, o por qué no es posible (regla 6c): hace falta el Avanzado, flotas de guerra
 * propias en el hex, que no hayan atacado este turno, y flotas enemigas con las que combatir. Las de transporte no atacan.
 */
export function fleetSides(state: GameState, playerId: PlayerId, hex: Hex, fleetIds: readonly UnitId[]): FleetSides | string {
  if (!state.advanced) return 'El combate naval es del Avanzado: activa el Avanzado en el panel de fases.';
  const player = state.players[playerId];
  if (!player) return `No hay ningún jugador "${playerId}".`;
  if (fleetIds.length === 0) return 'No hay flotas de guerra que ataquen.';
  if (new Set(fleetIds).size !== fleetIds.length) return 'Una flota aparece dos veces.';
  const attackers: Unit[] = [];
  for (const id of fleetIds) {
    const fleet = state.units[id];
    if (!fleet) return `No hay ninguna ficha "${id}".`;
    if (!isFleet(fleet) || fleet.owner !== playerId) return `${id} no es una flota de ${player.name}.`;
    if (isTransportFleet(fleet)) return 'Una flota de transporte no ataca (regla 6c).';
    if (!hexEquals(fleet.hex, hex)) return 'Las flotas tienen que estar en el hex del combate: se ataca a las flotas de su mismo hex o lado de río (regla 6c.1).';
    if (fleet.fleetTurn === state.turn) return 'Una flota de guerra no ataca más de una vez por turno (regla 6c.1.2).';
    attackers.push(fleet);
  }
  const here = Object.values(state.units).filter((u) => isFleet(u) && hexEquals(u.hex, hex) && u.carrier === undefined);
  const enemies = here.filter((u) => u.owner !== null && u.owner !== playerId);
  if (enemies.length === 0) return 'No hay flotas enemigas en ese hex.';
  const ids = new Set(fleetIds);
  return {
    attackers,
    bystanders: here.filter((u) => u.owner === playerId && isWarFleet(u) && !ids.has(u.id)).sort(byId),
    enemyWar: enemies.filter(isWarFleet).sort(byId),
    enemyTransports: enemies.filter(isTransportFleet).sort(byId),
  };
}

/**
 * La flota de transporte que atacan las flotas de guerra que sobran tras las enemigas (regla 6c): la única que hay, o la que
 * se elige. Null si no hace falta, o un texto si falta elegirla o no vale.
 */
export function transportTarget(sides: FleetSides, target: UnitId | undefined): Unit | null | string {
  const reaches = sides.attackers.length > sides.enemyWar.length && sides.enemyTransports.length > 0;
  if (target !== undefined) {
    const found = sides.enemyTransports.find((u) => u.id === target);
    return found ?? 'Esa flota de transporte no está en el hex o es propia.';
  }
  if (!reaches) return null;
  if (sides.enemyTransports.length > 1) return 'Hay varias flotas de transporte: elige cuál atacas.';
  return sides.enemyTransports[0] ?? null;
}

/** Los dados de un combate naval: uno por flota que ataca y uno por flota de guerra enemiga que responde. */
export interface FleetRoll {
  readonly rolls: readonly number[];
  readonly counter: readonly number[];
  readonly rng: RngState;
}

export function rollFleets(state: GameState, sides: FleetSides): FleetRoll {
  const [values, rng] = rollDice(state.rng, sides.attackers.length + sides.enemyWar.length);
  return { rolls: values.slice(0, sides.attackers.length), counter: values.slice(sides.attackers.length), rng };
}

/** Lo que resulta de unos dados: qué flotas de guerra caen y qué pasa con la flota de transporte atacada (regla 6c). */
export interface FleetOutcome {
  /** Contra qué tira cada flota que ataca: otra flota de guerra, o las fichas de una flota de transporte. */
  readonly against: readonly ('fleet' | 'transport')[];
  /** Flotas de guerra enemigas destruidas (con un 1). */
  readonly enemyLost: readonly UnitId[];
  /** Flotas de guerra propias destruidas por la respuesta del enemigo. */
  readonly ownLost: readonly UnitId[];
  /** Fichas de transporte que pierde la flota atacada: la suma de los dados contra transportes. */
  readonly loss: number;
  readonly target: UnitId | null;
  /** Se hunde la flota y todo lo que lleva, porque el golpe es de más fichas de las que lleva. */
  readonly sunk: boolean;
}

export function fleetOutcome(sides: FleetSides, targetFleet: Unit | null, roll: Pick<FleetRoll, 'rolls' | 'counter'>): FleetOutcome {
  let enemyLeft = sides.enemyWar.length;
  const enemyLost: UnitId[] = [];
  const against: ('fleet' | 'transport')[] = [];
  let loss = 0;
  sides.attackers.forEach((_, i) => {
    const die = roll.rolls[i] ?? 0;
    if (enemyLeft > 0) {
      against.push('fleet');
      if (die === 1) {
        enemyLost.push(sides.enemyWar[enemyLost.length]!.id);
        enemyLeft--;
      }
    } else {
      against.push('transport');
      loss += die;
    }
  });
  // La respuesta es simultánea: las flotas enemigas tiran aunque caigan en este mismo combate.
  const mine = [...sides.attackers, ...sides.bystanders];
  const ownLost: UnitId[] = [];
  for (const die of roll.counter) if (die === 1 && ownLost.length < mine.length) ownLost.push(mine[ownLost.length]!.id);
  return { against, enemyLost, ownLost, loss, target: loss > 0 && targetFleet ? targetFleet.id : null, sunk: false };
}

/** El resultado completo sobre el estado: añade si se hunde la flota atacada, según las fichas que lleva. */
export function fleetResult(state: GameState, sides: FleetSides, targetFleet: Unit | null, roll: Pick<FleetRoll, 'rolls' | 'counter'>): FleetOutcome {
  const partial = fleetOutcome(sides, targetFleet, roll);
  if (partial.target === null) return partial;
  return { ...partial, sunk: partial.loss >= passengersOf(state, partial.target).length };
}
