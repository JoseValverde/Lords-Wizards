import { counterLabel, MONSTERS, movePoints, strengthLabel, UNIT_TYPES, unitType, type Castle, type Hex, type Legend, type Player, type PlayerId, type Race, type Unit, type UnitId } from '@lw/engine';
import { useState } from 'react';
import { ALIGNMENT_COLORS, CounterFace, UNOWNED_COLOR, unitName } from '../Counter.tsx';
import { describeHex, placeAt } from '../mapData.ts';

const RACE_NAMES: Record<Race, string> = {
  leader: 'Líderes',
  man: 'Hombres',
  elf: 'Elfos',
  orc: 'Orcos',
  dwarf: 'Enanos',
  creature: 'Criaturas especiales',
  dragon: 'Dragones',
  none: 'Otras',
};

interface StackInspectorProps {
  readonly hex: Hex;
  /** Fichas del hex, de abajo arriba. */
  readonly units: readonly Unit[];
  readonly selected: readonly UnitId[];
  readonly players: readonly Player[];
  readonly onToggle: (unitId: UnitId) => void;
  readonly onSelectAll: (all: boolean) => void;
  readonly onRemove: (unitId: UnitId) => void;
  readonly onAdd: (owner: PlayerId | null, kind: string) => void;
  readonly onClose: () => void;
  readonly castle: Castle | null;
  /** Leyenda en este hex, boca abajo o descubierta. */
  readonly legend: Legend | null;
  readonly onRevealLegend: () => void;
  readonly onTakeItem: (playerId: PlayerId) => void;
  readonly onRemoveLegend: () => void;
  /** Quién controla la ciudad o el pueblo de este hex, si lo es (regla 17). */
  readonly controller: PlayerId | null;
  readonly onSetControl: (owner: PlayerId | null) => void;
  /** Jugadores que pueden atacar este hex; vacío si nadie puede. */
  readonly attackers: readonly Player[];
  readonly onAttack: (attacker: PlayerId) => void;
}

export function StackInspector({
  hex,
  units,
  selected,
  players,
  onToggle,
  onSelectAll,
  onRemove,
  onAdd,
  onClose,
  castle,
  legend,
  onRevealLegend,
  onTakeItem,
  onRemoveLegend,
  controller,
  onSetControl,
  attackers,
  onAttack,
}: StackInspectorProps) {
  const [taker, setTaker] = useState<PlayerId>(players[0]?.id ?? '');
  const placeHere = placeAt(hex);
  const castleOwner = castle ? (players.find((p) => p.id === castle.owner)?.name ?? 'sin dueño') : null;
  const [owner, setOwner] = useState<PlayerId | ''>(players[0]?.id ?? '');
  const [showAll, setShowAll] = useState(false);
  const ownerPlayer = players.find((p) => p.id === owner);
  // Por defecto solo lo que el alineamiento del jugador puede contratar, más líderes y flotas.
  const kinds = UNIT_TYPES.filter(
    (t) => showAll || !ownerPlayer || t.alignments.includes(ownerPlayer.alignment) || t.race === 'leader',
  );
  const [kind, setKind] = useState(kinds[0]?.id ?? '');
  const kindValid = kinds.some((t) => t.id === kind);
  const groups = [...new Set(kinds.map((t) => t.race))];
  const topFirst = [...units].reverse();
  const allSelected = units.length > 0 && units.every((u) => selected.includes(u.id));
  const colorOf = (u: Unit) => {
    const p = players.find((pl) => pl.id === u.owner);
    return p ? ALIGNMENT_COLORS[p.alignment] : UNOWNED_COLOR;
  };

  return (
    <section className="panel panel--inspector" data-help="inspector" aria-labelledby="stack-title">
      <div className="panel__head">
        <h2 id="stack-title" className="panel__title">
          {placeHere ? `${placeHere.name} · ` : ''}Hex {describeHex(hex)}
        </h2>
        <button type="button" className="button button--ghost" onClick={onClose} aria-label="Cerrar el inspector">
          ✕
        </button>
      </div>

      {placeHere && (
        <p className="panel__lead place-line">
          {placeHere.kind === 'city' ? `Ciudad de valor ${placeHere.value}` : placeHere.kind === 'village' ? 'Pueblo de valor 1' : 'Ruinas'}
          {placeHere.capital && ', capital de imperio'}
          {castleOwner && ` · castillo de ${castleOwner}`}
        </p>
      )}
      {!placeHere && castleOwner && <p className="panel__lead place-line">Castillo de {castleOwner}</p>}

      {placeHere && placeHere.kind !== 'ruins' && (
        <label className="field field--inline control-line">
          Lo controla
          <select value={controller ?? ''} onChange={(e) => onSetControl(e.target.value === '' ? null : e.target.value)} aria-label="Quién controla este lugar">
            <option value="">Nadie</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {attackers.length > 0 && (
        <div className="attack-box">
          {attackers.map((p) => (
            <button key={p.id} type="button" className="button button--primary" onClick={() => onAttack(p.id)}>
              {attackers.length === 1 ? 'Atacar este hex' : `Atacar con ${p.name}`}
            </button>
          ))}
        </div>
      )}

      {legend && (
        <div className="legend-box">
          <h3 className="add-unit__title">Leyenda</h3>
          {!legend.revealed ? (
            <>
              <p className="legend-box__text">Boca abajo: nadie sabe qué es. Se descubre al atacar la ciudad o al explorarla.</p>
              <button type="button" className="button button--small" onClick={onRevealLegend}>
                Darle la vuelta
              </button>
            </>
          ) : (
            <>
              <p className="legend-box__text">
                <strong>{counterLabel(legend.counter)}</strong>
                {legend.counter.kind === 'monster' && ` (${MONSTERS[legend.counter.monster].attack}-${MONSTERS[legend.counter.monster].defense})`}
              </p>
              {legend.counter.kind === 'item' ? (
                <div className="transfer">
                  <span>Se lo queda</span>
                  <select value={taker} onChange={(e) => setTaker(e.target.value)} aria-label="Quién se queda el objeto">
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="button button--small" onClick={() => onTakeItem(taker)} disabled={!taker}>
                    Coger
                  </button>
                </div>
              ) : (
                <button type="button" className="button button--small" onClick={onRemoveLegend}>
                  Retirar del mapa
                </button>
              )}
            </>
          )}
        </div>
      )}

      {units.length === 0 ? (
        <p className="panel__lead">No hay fichas en este hex.</p>
      ) : (
        <>
          <div className="stack-list__head">
            <label className="field--check">
              <input type="checkbox" checked={allSelected} onChange={(e) => onSelectAll(e.target.checked)} />
              {units.length === 1 ? '1 ficha' : `${units.length} fichas`}, de arriba abajo
            </label>
          </div>
          <ul className="stack-list">
            {topFirst.map((u) => {
              const t = unitType(u.kind);
              const ownerName = players.find((p) => p.id === u.owner)?.name ?? 'Sin dueño';
              const mp = movePoints(u);
              return (
                <li key={u.id} className="stack-list__row">
                  <input type="checkbox" checked={selected.includes(u.id)} onChange={() => onToggle(u.id)} aria-label={`Marcar ${unitName(u.kind)}`} />
                  <svg width={40} height={40} viewBox="-22 -22 44 44" aria-hidden="true">
                    <CounterFace kind={u.kind} color={colorOf(u)} size={40} />
                  </svg>
                  <span className="stack-list__text">
                    <span className="stack-list__name">{unitName(u.kind)}</span>
                    <span className="stack-list__meta">
                      {t ? strengthLabel(t) : ''} · {ownerName}
                      {mp.move > 0 && (
                        <span className={mp.left === 0 ? 'stack-list__mp stack-list__mp--out' : 'stack-list__mp'}>
                          {' '}
                          · {mp.spent === 0 ? `${mp.move} MP` : `quedan ${String(mp.left).replace('.', ',')} de ${mp.move} MP`}
                        </span>
                      )}
                    </span>
                  </span>
                  <button type="button" className="button button--ghost" onClick={() => onRemove(u.id)} aria-label={`Retirar ${unitName(u.kind)}`} title="Retirar del mapa">
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="panel__hint">Arrastra la pila en el mapa: se mueven las fichas marcadas. Las demás pilas se mueven enteras.</p>
        </>
      )}

      <div className="add-unit">
        <h3 className="add-unit__title">Añadir ficha aquí</h3>
        <label className="field">
          Dueño
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="">Sin dueño</option>
          </select>
        </label>
        <label className="field">
          Tipo
          <select value={kindValid ? kind : ''} onChange={(e) => setKind(e.target.value)}>
            {!kindValid && <option value="">Elige un tipo</option>}
            {groups.map((race) => (
              <optgroup key={race} label={RACE_NAMES[race]}>
                {kinds
                  .filter((t) => t.race === race)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {strengthLabel(t)}
                      {t.cost !== null ? ` · ${t.cost} GT` : ''}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field--check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Ver también los de otros alineamientos
        </label>
        <button type="button" className="button" disabled={!kindValid} onClick={() => onAdd(owner === '' ? null : owner, kind)}>
          Añadir
        </button>
        <p className="panel__hint">Añadir a mano no cobra el coste. Para contratar con sus reglas, usa el panel Economía.</p>
      </div>
    </section>
  );
}
