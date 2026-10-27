import { bargainColumn, bargainText, CASTLE, CRT, CRT_COLUMNS, duelResult, MAX_LEVEL_DIFFERENCE, RIVER_CROSSING_COST, ROAD_COST, taxOutcomeText, taxRow, TERRAIN, TRAIL_COST, type CombatResult, type DuelResult, type LeaderKind, type Terrain } from '@lw/engine';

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

// Una casilla de las tablas de duelo: pérdidas de cada bando con el asterisco donde sube el nivel, o R y L con las columnas.
export function duelCellText(kind: LeaderKind, r: DuelResult): string {
  if (kind === 'wizard' && r.shift !== 0) return `${r.shift > 0 ? 'R' : 'L'}${Math.abs(r.shift)}${r.attackerGains || r.defenderGains ? '*' : ''}`;
  const side = (n: number, star: boolean) => `${n === 0 ? '–' : n}${star ? '*' : ''}`;
  return `${side(r.attackerLoss, r.attackerGains)}/${side(r.defenderLoss, r.defenderGains)}`;
}

const DIFFERENCES = Array.from({ length: MAX_LEVEL_DIFFERENCE * 2 + 1 }, (_, i) => MAX_LEVEL_DIFFERENCE - i);
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** Las tablas de Lord contra Lord y de Wizard contra Wizard: diferencia de niveles por dado. */
export function DuelTable({ kind }: { readonly kind: LeaderKind }) {
  return (
    <div className="table-scroll">
      <table className="game-table">
        <caption className="visually-hidden">{kind === 'lord' ? 'Lord contra Lord' : 'Wizard contra Wizard'}: fichas que pierde cada bando y niveles</caption>
        <thead>
          <tr>
            <th scope="col">Niveles</th>
            {[1, 2, 3, 4, 5, 6].map((die) => (
              <th key={die} scope="col">
                {die}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DIFFERENCES.map((difference) => (
            <tr key={difference}>
              <th scope="row">{signed(difference)}</th>
              {[1, 2, 3, 4, 5, 6].map((die) => (
                <td key={die}>{duelCellText(kind, duelResult(kind, difference, die))}</td>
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

/** La tabla de impuestos y rebeliones: lo que sale por dado al declarar el doble o el triple (Avanzado, regla 1). */
export function TaxTable() {
  return (
    <div className="table-scroll">
      <table className="game-table">
        <caption className="visually-hidden">Tabla de impuestos y rebeliones: lo que se cobra por dado, y el asterisco de la rebelión</caption>
        <thead>
          <tr>
            <th scope="col">Dado</th>
            <th scope="col">Doble</th>
            <th scope="col">Triple</th>
          </tr>
        </thead>
        <tbody>
          {[1, 2, 3, 4, 5, 6].map((die) => (
            <tr key={die}>
              <th scope="row">{die}</th>
              <td>{taxOutcomeText(taxRow(2)[die - 1]!)}</td>
              <td>{taxOutcomeText(taxRow(3)[die - 1]!)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** La tabla de regateo: por dado y nivel del líder, lo que pasa con la ciudad (Avanzado, regla 3). */
export function BargainTable() {
  const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  return (
    <div className="table-scroll">
      <table className="game-table">
        <caption className="visually-hidden">Tabla de regateo: por dado y nivel del líder, j si la ciudad se une o las veces que se paga la fuerza de sus defensas</caption>
        <thead>
          <tr>
            <th scope="col">Dado</th>
            {levels.map((level) => (
              <th key={level} scope="col">
                {level === 12 ? '12+' : level}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[1, 2, 3, 4, 5, 6].map((die) => (
            <tr key={die}>
              <th scope="row">{die}</th>
              {die === 6 ? (
                <td colSpan={12}>No hay trato</td>
              ) : (
                levels.map((level) => <td key={level}>{bargainText(bargainColumn(level)[die - 1]!)}</td>)
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
