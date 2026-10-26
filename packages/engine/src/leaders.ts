/**
 * Líderes (reglas 5, 8f a 8h, 22 y 23g a 23i): niveles, duelos de Lord contra
 * Lord y de Wizard contra Wizard, y cómo se sube de nivel.
 *
 * Son cálculos puros sobre el estado. Los duelos, la experiencia y el estudio
 * van como órdenes del motor (fightLeaders, startStudy, advanceTurn…) para que
 * queden en el registro y se rehagan al importar un fichero.
 *
 * Las dos tablas están transcritas de las hojas LvL y WvW (páginas 78 y 79 del
 * PDF), contrastadas con la imagen y no solo con el OCR, que descuadra la de
 * Lord contra Lord.
 */

import { MONSTERS, type MonsterId } from './legends.ts';
import { placeAt } from './places.ts';
import type { GameState, Unit, UnitId } from './state.ts';
import { unitType } from './units.ts';

export type LeaderKind = 'lord' | 'wizard';

export const LEADER_KIND_NAMES: Readonly<Record<LeaderKind, string>> = { lord: 'Lord', wizard: 'Wizard' };

/** Nivel con el que empieza un líder (reglas 5a.1 y 5b.1). */
export const START_LEVEL = 1;

/** Turnos seguidos de estudio para subir un nivel (regla 5b.1). */
export const STUDY_TURNS = 4;

/** Tope de nivel que acepta la mesa; el reglamento no pone ninguno, la victoria cuenta niveles (regla 16). */
export const MAX_LEVEL = 20;

/** Diferencia de niveles más extrema que traen las tablas. */
export const MAX_LEVEL_DIFFERENCE = 7;

/** Tipo de líder de una ficha: un Lord o un Wizard, o el líder local de una ciudad (regla 22). null si no es un líder. */
export function leaderKindOf(unit: Pick<Unit, 'kind' | 'leaderKind'>): LeaderKind | null {
  if (unit.kind === 'lord' || unit.kind === 'wizard') return unit.kind;
  return unit.leaderKind ?? null;
}

export const isLeaderUnit = (unit: Pick<Unit, 'kind' | 'leaderKind'>): boolean => leaderKindOf(unit) !== null;

/** Si la ficha de un monstruo es el líder local de una ciudad (reglas 10h y 22). */
export const isLeaderMonsterKind = (kind: string): boolean => kind.startsWith('monster-') && MONSTERS[kind.slice('monster-'.length) as MonsterId]?.leader === true;

/** Nivel de un líder; los que no lo llevan apuntado son de nivel 1. */
export const levelOf = (unit: Pick<Unit, 'level'>): number => unit.level ?? START_LEVEL;

// --- Las tablas ---------------------------------------------------------------

export interface DuelResult {
  /** Fichas que pierde el atacante y el defensor, a su elección (el atacante dice primero). */
  readonly attackerLoss: number;
  readonly defenderLoss: number;
  /** El asterisco: ese líder sube un nivel en el acto. */
  readonly attackerGains: boolean;
  readonly defenderGains: boolean;
  /**
   * Solo en Wizard contra Wizard: columnas que se desplaza la tabla de combate de la ronda.
   * Positivo es a la derecha, a favor del atacante; negativo, a la izquierda, a favor del defensor.
   */
  readonly shift: number;
}

// Una casilla de las dos tablas: las pérdidas del atacante y del defensor a cada lado de la barra,
// con asterisco si ese líder sube de nivel; o, en Wizard contra Wizard, R o L y las columnas que desplaza.
function cell(text: string): DuelResult {
  const star = text.includes('*');
  const shifted = /^([RL])(\d)\*?$/.exec(text);
  if (shifted) {
    const columns = Number(shifted[2]);
    // R con asterisco: sube el atacante; L con asterisco: sube el defensor.
    return { attackerLoss: 0, defenderLoss: 0, attackerGains: shifted[1] === 'R' && star, defenderGains: shifted[1] === 'L' && star, shift: shifted[1] === 'R' ? columns : -columns };
  }
  const [left, right] = text.split('/') as [string, string];
  const loss = (side: string) => (side.replace('*', '') === '-' ? 0 : Number(side.replace('*', '')));
  return { attackerLoss: loss(left), defenderLoss: loss(right), attackerGains: left.includes('*'), defenderGains: right.includes('*'), shift: 0 };
}

/** Filas de la diferencia de niveles, de +7 a −7, y columnas del dado, del 1 al 6. */
const LORD_VS_LORD = [
  ['1/3', '-/3', '-/4', '-/4', '-/5', '-*/6'],
  ['1/2', '1/3', '-/3', '-/3', '-/4', '-*/5'],
  ['1/2*', '1/2', '1/3', '-/3', '-/3', '-*/4'],
  ['1/2*', '1/2', '1/2', '-/2', '-/3', '-*/3'],
  ['1/1*', '2/2', '1/2', '1/2', '-/2', '-*/3'],
  ['2/2*', '1/1', '1/1', '1/2', '1/2', '-*/2'],
  ['2/2*', '1/1*', '2/2', '2/2', '2*/3', '1*/2'],
  ['2/1*', '2/2*', '1/1', '1/1', '2*/2', '1*/2'],
  ['2/1*', '3/2*', '2/2', '2/2', '1*/1', '2*/2'],
  ['2/-*', '2/1', '2/1', '1/1', '1/1', '2*/2'],
  ['3/-*', '2/-', '2/1', '2/1', '2/2', '1*/1'],
  ['3/-*', '3/-', '2/-', '2/1', '2/1', '2*/1'],
  ['4/-*', '3/-', '3/-', '3/1', '2/1', '2*/1'],
  ['5/-*', '4/-', '3/-', '3/-', '3/1', '2/1'],
  ['5/-*', '5/-', '4/-', '4/-', '3/-', '3/1'],
].map((row) => row.map(cell));

const WIZARD_VS_WIZARD = [
  ['R4*', 'R3', 'R2', 'R1', '-/3', '-/2'],
  ['R3*', 'R2', 'R1', '-/3', '-/2', '-/2'],
  ['R2*', 'R2', 'R1', '-/3', '-/2', '-/2*'],
  ['R2*', 'R1', 'R1', '-/2', '-/2', '-/1*'],
  ['R1*', 'R1', '-/2', '-/2', '-/1', '-/1*'],
  ['R1*', '-/2', '-/2', '1/2', '-/1', '-/1*'],
  ['R1*', '-*/1', '1/2', '1/2', '1/1*', '1/1*'],
  ['-*/1', '1*/1', '1/1', '2/2', '1/1*', '1/-*'],
  ['1*/1', '1*/1', '2/1', '2/1', '1/-*', 'L1*'],
  ['1*/-', '1/-', '2/1', '2/-', '2/-', 'L1*'],
  ['1*/-', '1/-', '2/-', '2/-', 'L1', 'L1*'],
  ['1*/-', '2/-', '2/-', 'L1', 'L1', 'L2*'],
  ['2*/-', '2/-', '3/-', 'L1', 'L2', 'L2*'],
  ['2/-', '2/-', '3/-', 'L1', 'L2', 'L3*'],
  ['2/-', '3/-', 'L1', 'L2', 'L3', 'L4*'],
].map((row) => row.map(cell));

/** La diferencia de niveles (atacante menos defensor) se queda en lo que traen las tablas, de −7 a +7. */
export const clampDifference = (difference: number): number => Math.max(-MAX_LEVEL_DIFFERENCE, Math.min(MAX_LEVEL_DIFFERENCE, difference));

export function duelResult(kind: LeaderKind, difference: number, die: number): DuelResult {
  if (!Number.isInteger(difference)) throw new Error(`Diferencia de niveles no válida: ${difference}`);
  if (!Number.isInteger(die) || die < 1 || die > 6) throw new Error(`Dado no válido: ${die}`);
  const row = (kind === 'lord' ? LORD_VS_LORD : WIZARD_VS_WIZARD)[MAX_LEVEL_DIFFERENCE - clampDifference(difference)]!;
  return row[die - 1]!;
}

/** Los seis resultados de una diferencia de niveles, del dado 1 al 6. */
export const duelRow = (kind: LeaderKind, difference: number): readonly DuelResult[] => [1, 2, 3, 4, 5, 6].map((die) => duelResult(kind, difference, die));

// --- Quién se enfrenta -------------------------------------------------------

/** Niveles que suman los objetos a un líder; sin objetos, nada. */
export type LevelBonusOf = (unit: Unit) => { readonly total: number; readonly items: readonly string[] };

const NO_BONUS: LevelBonusOf = () => ({ total: 0, items: [] });

export interface DuelSide {
  /** El líder de ese tipo de nivel más alto (regla 8f); null si en ese bando no hay ninguno. */
  readonly leader: Unit | null;
  /** Su nivel con lo que suman sus objetos; un bando sin líder de ese tipo cuenta como 0 (reglas 8f y 8g). */
  readonly level: number;
  /** Niveles de más que dan los objetos, y cuáles son. */
  readonly bonus: number;
  readonly bonusItems: readonly string[];
  /** Todos los líderes del bando, de cualquier tipo. */
  readonly leaders: readonly Unit[];
  /** El líder cuenta como del otro tipo por su Anillo de Poder (hoja MIT): de nivel 3 y sin subir de nivel. */
  readonly byRing: boolean;
}

/** Nivel con el que cuenta un líder que usa su Anillo de Poder como líder del otro tipo (hoja MIT). */
export const POWER_RING_LEVEL = 3;

/** Opciones de un duelo: quién usa el Anillo de Poder para contar como líder del otro tipo, y quién no combate en él. */
export interface DuelOptions {
  /** Líderes que usan su Anillo de Poder: en este duelo cuentan como del otro tipo, con nivel 3. */
  readonly ring?: ReadonlySet<UnitId>;
  /** Líderes que ya no cuentan como de su tipo en esta batalla porque usaron el anillo para ser del otro. */
  readonly benched?: ReadonlySet<UnitId>;
}

export interface Duel {
  readonly kind: LeaderKind;
  readonly attacker: DuelSide;
  readonly defender: DuelSide;
  /** Nivel del atacante menos nivel del defensor, tal como se lee en la tabla (de −7 a +7). */
  readonly difference: number;
  /** Los niveles que suben si sale un asterisco: hace falta un líder de ese tipo y uno enfrente, de cualquiera (regla 8h). */
  readonly attackerCanGain: boolean;
  readonly defenderCanGain: boolean;
  /** Por qué no hay duelo de este tipo, o null si lo hay. */
  readonly problem: string | null;
}

function side(kind: LeaderKind, units: readonly Unit[], bonusOf: LevelBonusOf, options: DuelOptions): DuelSide {
  const leaders = units.filter(isLeaderUnit);
  // De los líderes de su tipo, el de nivel más alto contando sus objetos; con empate, el de arriba de la pila.
  // Quien usa el Anillo de Poder cuenta como del otro tipo con nivel 3, y deja de contar en el suyo.
  const ranked = leaders
    .flatMap((u) => {
      if (options.ring?.has(u.id)) return leaderKindOf(u) !== kind ? [{ unit: u, base: POWER_RING_LEVEL, bonus: { total: 0, items: [] as readonly string[] }, byRing: true }] : [];
      if (options.benched?.has(u.id) || leaderKindOf(u) !== kind) return [];
      return [{ unit: u, base: levelOf(u), bonus: bonusOf(u), byRing: false }];
    })
    .sort((a, b) => b.base + b.bonus.total - (a.base + a.bonus.total) || b.unit.z - a.unit.z);
  const best = ranked[0];
  return {
    leader: best?.unit ?? null,
    level: best ? best.base + best.bonus.total : 0,
    bonus: best?.bonus.total ?? 0,
    bonusItems: best?.bonus.items ?? [],
    leaders,
    byRing: best?.byRing ?? false,
  };
}

/**
 * El duelo de líderes de una batalla (reglas 8f y 8g): los niveles de los dos
 * bandos y qué fila de la tabla toca. Un Lord contra unidades sin líder, o con
 * un Wizard, usa su nivel como diferencia; un Wizard contra un Lord, igual.
 */
export function duelBetween(kind: LeaderKind, attackers: readonly Unit[], defenders: readonly Unit[], bonusOf: LevelBonusOf = NO_BONUS, options: DuelOptions = {}): Duel {
  const attacker = side(kind, attackers, bonusOf, options);
  const defender = side(kind, defenders, bonusOf, options);
  const none = attacker.leader === null && defender.leader === null;
  return {
    kind,
    attacker,
    defender,
    difference: clampDifference(attacker.level - defender.level),
    attackerCanGain: attacker.leader !== null && !attacker.byRing && defender.leaders.length > 0,
    defenderCanGain: defender.leader !== null && !defender.byRing && attacker.leaders.length > 0,
    problem: none ? `No hay ningún ${LEADER_KIND_NAMES[kind]} en la batalla.` : null,
  };
}

/** Los duelos de una batalla, en orden: primero Lord contra Lord y luego Wizard contra Wizard (regla 8f). */
export const DUEL_ORDER: readonly LeaderKind[] = ['lord', 'wizard'];

/** Los duelos que aún faltan en una batalla: los de los tipos de líder que hay en ella y no se han hecho todavía. */
export const pendingDuels = (done: readonly LeaderKind[], attackers: readonly Unit[], defenders: readonly Unit[], benched: ReadonlySet<UnitId> = new Set()): LeaderKind[] =>
  DUEL_ORDER.filter((kind) => !done.includes(kind) && duelBetween(kind, attackers, defenders, undefined, { benched }).problem === null);

/** Niveles que suben con un resultado: solo si hay líder de ese tipo y un líder enfrente (regla 8h). */
export function duelGains(duel: Duel, result: DuelResult): UnitId[] {
  const gains: UnitId[] = [];
  if (result.attackerGains && duel.attackerCanGain) gains.push(duel.attacker.leader!.id);
  if (result.defenderGains && duel.defenderCanGain) gains.push(duel.defender.leader!.id);
  return gains;
}

// --- Subir de nivel -----------------------------------------------------------

/** Un Lord sube un nivel al acabar cada seis turnos, tres meses (reglas 5a.1 y 23h): al cerrar la atrición. */
export const lordsGainExperience = (state: GameState): Unit[] =>
  Object.values(state.units).filter((u) => u.kind === 'lord' && u.owner !== null && u.expTurn !== state.turn);

/** Dónde puede estudiar un Wizard: una ciudad o unas ruinas (regla 5b.1). */
export function studyProblem(state: GameState, unit: Unit): string | null {
  if (unit.kind !== 'wizard' || unit.owner === null) return 'Solo un Wizard estudia magia (regla 5b.1).';
  if (unit.studySince !== undefined) return 'Este Wizard ya está estudiando.';
  const place = placeAt(unit.hex);
  if (!place || (place.kind !== 'city' && place.kind !== 'ruins')) return 'Se estudia en una ciudad o en unas ruinas (regla 5b.1).';
  if (unit.mpSpent > 0) return 'El Wizard ya se ha movido en este turno: estudia desde el principio del turno, sin moverse.';
  return null;
}

/** Wizards que completan hoy su cuarto turno de estudio. */
export const wizardsFinishingStudy = (state: GameState): Unit[] =>
  Object.values(state.units).filter((u) => u.kind === 'wizard' && u.studySince !== undefined && state.turn - u.studySince + 1 >= STUDY_TURNS);

/** Turnos de estudio que lleva un Wizard, contando el actual. */
export const studyTurns = (state: GameState, unit: Pick<Unit, 'studySince'>): number => (unit.studySince === undefined ? 0 : state.turn - unit.studySince + 1);

/** Nombre corto de un líder para las frases: "Lord", "Wizard", y los locales como "líder local". */
export function leaderName(unit: Pick<Unit, 'kind' | 'leaderKind'>): string {
  const kind = leaderKindOf(unit);
  if (kind === null) return unitType(unit.kind)?.name ?? unit.kind;
  return unit.kind === 'lord' || unit.kind === 'wizard' ? LEADER_KIND_NAMES[kind] : `${LEADER_KIND_NAMES[kind]} local`;
}
