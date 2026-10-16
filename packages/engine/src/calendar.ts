/**
 * Calendario de partida (reglas 2 y 15): 3 años de 9 meses, 2 turnos por mes.
 * Los turnos se cuentan de forma absoluta, del 1 al 54.
 */

export const YEARS = 3;
export const MONTHS_PER_YEAR = 9;
export const TURNS_PER_MONTH = 2;
export const TURNS_PER_YEAR = MONTHS_PER_YEAR * TURNS_PER_MONTH;
export const LAST_TURN = YEARS * TURNS_PER_YEAR;

/** Meses del calendario élfico, con el nombre del reglamento. */
export const MONTH_NAMES = [
  'Bluebird',
  'Cardinal',
  'Dove',
  'Albatross',
  'Crow',
  'Falcon',
  'Eagle',
  'Hawk',
  'Robin',
] as const;

export type MonthName = (typeof MONTH_NAMES)[number];

export interface TurnInfo {
  /** Turno absoluto, de 1 a 54. */
  readonly turn: number;
  /** Año de partida, de 1 a 3. */
  readonly year: number;
  /** Turno dentro del año, de 1 a 18: es la casilla de la pista de turnos. */
  readonly turnOfYear: number;
  /** Mes dentro del año, de 1 a 9. */
  readonly month: number;
  readonly monthName: MonthName;
  /** Último turno del mes: los ingresos se cobran al acabar el mes (regla 17b). */
  readonly endsMonth: boolean;
  /**
   * Hay atrición al final de los turnos 6, 12 y 18 de cada año (regla 15).
   * Pendiente de decidir: la hoja de fases solo la lista hasta el turno 48.
   */
  readonly attrition: boolean;
}

export const isValidTurn = (turn: number): boolean => Number.isInteger(turn) && turn >= 1 && turn <= LAST_TURN;

export function turnInfo(turn: number): TurnInfo {
  if (!isValidTurn(turn)) throw new Error(`Turno fuera de partida: ${turn}`);
  const year = Math.ceil(turn / TURNS_PER_YEAR);
  const turnOfYear = turn - (year - 1) * TURNS_PER_YEAR;
  const month = Math.ceil(turnOfYear / TURNS_PER_MONTH);
  return {
    turn,
    year,
    turnOfYear,
    month,
    monthName: MONTH_NAMES[month - 1] as MonthName,
    endsMonth: turnOfYear % TURNS_PER_MONTH === 0,
    attrition: turnOfYear % 6 === 0,
  };
}
