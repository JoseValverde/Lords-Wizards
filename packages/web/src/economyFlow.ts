import { attritionPool, incomeOf, turnInfo, type GameState } from '@lw/engine';

/**
 * Lo que falta por hacer de la economía en el turno en curso, jugador a
 * jugador: la atrición (regla 14) y los ingresos del mes (reglas 17 y 18).
 * Contratar nunca es obligatorio, así que no figura.
 */
export function pendingEconomy(state: GameState): string[] {
  const info = turnInfo(state.turn);
  const pending: string[] = [];
  for (const id of state.playerOrder) {
    const player = state.players[id];
    if (!player) continue;
    if (info.attrition) {
      const record = state.attrition[id];
      if (record?.turn !== state.turn) {
        const count = attritionPool(state, id).length;
        if (count > 0) pending.push(`${player.name} tiene que tirar la atrición (${count} ${count === 1 ? 'ficha cuenta' : 'fichas cuentan'}).`);
      } else if (record.removed < record.loss) {
        const left = record.loss - record.removed;
        pending.push(`${player.name} tiene que perder ${left} ${left === 1 ? 'ficha' : 'fichas'} por la atrición.`);
      }
    }
    if (info.endsMonth && state.incomeTurn[id] !== state.turn) {
      const income = incomeOf(state, id).total;
      if (income > 0) pending.push(`${player.name} puede cobrar ${income} GT de ingresos.`);
    }
  }
  return pending;
}
