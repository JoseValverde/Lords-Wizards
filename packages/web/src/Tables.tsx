import { CASTLE, CRT, CRT_COLUMNS, RIVER_CROSSING_COST, ROAD_COST, TERRAIN, TRAIL_COST, type CombatResult, type Terrain } from '@lw/engine';

const cell = (r: CombatResult) => `${r.attacker || '–'}/${r.defender || '–'}`;

/** La tabla de combate tal cual: columnas por diferencia, filas por dado. */
export function CrtTable() {
  return (
    <div className="table-scroll">
      <table className="game-table">
        <caption className="visually-hidden">Tabla de combate: fichas que pierden atacante y defensor</caption>
        <thead>
          <tr>
            <th scope="col">Dado</th>
            {CRT_COLUMNS.map((c) => (
              <th key={c.label} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[1, 2, 3, 4, 5, 6].map((die) => (
            <tr key={die}>
              <th scope="row">{die}</th>
              {CRT.map((column, i) => (
                <td key={i}>{cell(column[die - 1]!)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ROWS: readonly Terrain[] = ['clear', 'woods', 'desert', 'mountain', 'swamp', 'city', 'coast'];

const shiftText = (n: number) => (n === 0 ? '—' : n === 1 ? '1 a la izquierda' : `${n} a la izquierda`);

/** La tabla de terreno: coste de movimiento y ventaja del defensor. */
export function TecTable() {
  return (
    <div className="table-scroll">
      <table className="game-table game-table--left">
        <caption className="visually-hidden">Tabla de efectos del terreno</caption>
        <thead>
          <tr>
            <th scope="col">Terreno</th>
            <th scope="col">MP</th>
            <th scope="col">Defensa</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((t) => {
            const e = TERRAIN[t];
            return (
              <tr key={t}>
                <th scope="row">{e.name}</th>
                <td>{t === 'swamp' ? '3; la caballería no entra' : e.moveCost}</td>
                <td>
                  {e.defensePerUnit > 0 && `+${e.defensePerUnit} por ficha, `}
                  {shiftText(e.columnShift)}
                </td>
              </tr>
            );
          })}
          <tr>
            <th scope="row">Carretera</th>
            <td>{ROAD_COST}</td>
            <td>la del terreno</td>
          </tr>
          <tr>
            <th scope="row">Camino</th>
            <td>{TRAIL_COST}</td>
            <td>la del terreno</td>
          </tr>
          <tr>
            <th scope="row">Río</th>
            <td>+{RIVER_CROSSING_COST} (puente +0)</td>
            <td>1 a la izquierda si todos lo cruzan</td>
          </tr>
          <tr>
            <th scope="row">Castillo</th>
            <td>—</td>
            <td>
              +{CASTLE.defensePerUnit} por ficha, {shiftText(CASTLE.columnShift)}; caben {CASTLE.capacity}
            </td>
          </tr>
          <tr>
            <th scope="row">Mar y lagos</th>
            <td>solo en barco</td>
            <td>—</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
