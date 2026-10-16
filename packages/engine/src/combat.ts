/**
 * Tabla de combate (CRT, regla 8) y cálculo de la columna.
 *
 * El combate es por diferencia: a la suma del ataque se le resta la suma de la
 * defensa, y esa diferencia da la columna. El terreno, el castillo y el río la
 * desplazan hacia la izquierda, a favor del defensor; nunca ayudan al
 * atacante. Un dado da la fila: cuántas fichas pierde cada bando, que elige
 * cuáles.
 *
 * Transcrita de la hoja de la tabla (página 82 del PDF), contrastada con la
 * imagen y no solo con el OCR.
 */

export interface CrtColumn {
  /** Diferencia mínima y máxima de la columna; null es sin límite. */
  readonly min: number | null;
  readonly max: number | null;
  readonly label: string;
}

export const CRT_COLUMNS: readonly CrtColumn[] = [
  { min: null, max: -25, label: '−25 o menos' },
  { min: -24, max: -16, label: '−24 a −16' },
  { min: -15, max: -8, label: '−15 a −8' },
  { min: -7, max: -1, label: '−7 a −1' },
  { min: 0, max: 0, label: '0' },
  { min: 1, max: 7, label: '1 a 7' },
  { min: 8, max: 15, label: '8 a 15' },
  { min: 16, max: 24, label: '16 a 24' },
  { min: 25, max: 33, label: '25 a 33' },
  { min: 34, max: 42, label: '34 a 42' },
  { min: 43, max: null, label: '43 o más' },
];

/** Fichas que pierde cada bando. */
export interface CombatResult {
  readonly attacker: number;
  readonly defender: number;
}

/** "3/1": atacante y defensor; "-" es que ese bando no pierde nada. */
const r = (text: string): CombatResult => {
  const [a, d] = text.split('/');
  return { attacker: a === '-' ? 0 : Number(a), defender: d === '-' ? 0 : Number(d) };
};

/** Resultados por columna (de izquierda a derecha) y dado (del 1 al 6). */
export const CRT: readonly (readonly CombatResult[])[] = [
  ['6/-', '5/-', '4/-', '3/-', '2/-', '2/1'],
  ['5/-', '4/-', '3/-', '3/1', '2/1', '2/1'],
  ['4/-', '3/-', '3/-', '3/1', '2/1', '2/1'],
  ['3/-', '2/-', '2/1', '1/1', '1/1', '1/1'],
  ['2/-', '2/1', '1/1', '1/1', '1/2', '-/2'],
  ['1/1', '1/1', '1/1', '1/2', '-/2', '-/3'],
  ['1/2', '1/2', '1/3', '-/3', '-/3', '-/4'],
  ['1/2', '1/2', '1/3', '-/3', '-/4', '-/5'],
  ['1/2', '-/2', '-/3', '-/4', '-/5', '-/6'],
  ['1/3', '-/3', '-/4', '-/5', '-/6', '-/7'],
  ['1/4', '-/5', '-/6', '-/8', '-/9', '-/10'],
].map((column) => column.map(r));

/** Columna de la tabla para una diferencia de fuerzas (ataque menos defensa). */
export function crtColumnIndex(difference: number): number {
  if (!Number.isInteger(difference)) throw new Error(`Diferencia no válida: ${difference}`);
  const index = CRT_COLUMNS.findIndex((c) => (c.min === null || difference >= c.min) && (c.max === null || difference <= c.max));
  return index;
}

/**
 * Desplaza la columna: negativo hacia la izquierda (a favor del defensor),
 * positivo hacia la derecha. No pasa de los extremos de la tabla.
 */
export function shiftColumn(index: number, shift: number): number {
  return Math.min(CRT_COLUMNS.length - 1, Math.max(0, index + shift));
}

export function crtResult(columnIndex: number, die: number): CombatResult {
  const column = CRT[columnIndex];
  if (!column) throw new Error(`Columna fuera de la tabla: ${columnIndex}`);
  const result = column[die - 1];
  if (!Number.isInteger(die) || !result) throw new Error(`Dado no válido: ${die}`);
  return result;
}
