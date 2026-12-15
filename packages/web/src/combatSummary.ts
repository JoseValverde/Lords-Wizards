import { isLeaderUnit, leaderName, levelOf, type BattleOdds, type Unit, type UnitId } from '@lw/engine';

export type SummarySide = 'attacker' | 'defender';

/** Cómo queda un bando si se quitan las fichas marcadas: fichas, fuerza y líderes, antes y después. */
export interface SideSummary {
  readonly unitsBefore: number;
  readonly unitsAfter: number;
  readonly strengthBefore: number;
  readonly strengthAfter: number;
  /** Fichas que quedan, agrupadas por tipo, con el número de cada una. */
  readonly remaining: readonly { readonly kind: Unit['kind']; readonly count: number }[];
  /** Líderes con su nivel; `stays` es false si se ha marcado como baja. */
  readonly leaders: readonly { readonly name: string; readonly level: number; readonly stays: boolean }[];
}

/** Desglose de la fuerza de un bando: impreso + objetos + terreno (el terreno solo cuenta en la defensa). */
export interface StrengthParts {
  readonly printed: number;
  readonly items: number;
  readonly terrain: number;
}

export function strengthParts(odds: BattleOdds, side: SummarySide): StrengthParts {
  return side === 'attacker' ? { ...odds.breakdown.attack, terrain: 0 } : odds.breakdown.defense;
}

/** Texto del desglose ("4 impreso + 2 de objetos + 3 de terreno") o null si no hay nada que sumar al valor impreso. */
export function strengthPartsText(parts: StrengthParts): string | null {
  const bits = [`${parts.printed} impresa`];
  if (parts.items !== 0) bits.push(`${parts.items > 0 ? '+' : '−'} ${Math.abs(parts.items)} de objetos`);
  if (parts.terrain !== 0) bits.push(`+ ${parts.terrain} de terreno`);
  return bits.length > 1 ? bits.join(' ') : null;
}

export function summarize(odds: BattleOdds, side: SummarySide, marked: readonly UnitId[]): SideSummary {
  const units: readonly Unit[] = side === 'attacker' ? odds.attackers : odds.defenders;
  const table = side === 'attacker' ? odds.perUnit.attack : odds.perUnit.defense;
  const gone = new Set(marked);
  const left = units.filter((u) => !gone.has(u.id));
  const counts = new Map<Unit['kind'], number>();
  for (const u of left) if (!isLeaderUnit(u)) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
  const sum = (list: readonly Unit[]) => list.reduce((s, u) => s + (table[u.id] ?? 0), 0);
  return {
    unitsBefore: units.length,
    unitsAfter: left.length,
    strengthBefore: sum(units),
    strengthAfter: sum(left),
    remaining: [...counts].map(([kind, count]) => ({ kind, count })),
    leaders: units.filter(isLeaderUnit).map((u) => ({ name: leaderName(u), level: levelOf(u), stays: !gone.has(u.id) })),
  };
}
