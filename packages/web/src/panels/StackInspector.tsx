import { counterLabel, isLeaderUnit, leaderName, levelOf, MAX_LEVEL, MONSTERS, movePoints, START_LEVEL, STUDY_TURNS, strengthLabel, UNIT_TYPES, unitType, type Castle, type Hex, type Legend, type Player, type PlayerId, type Race, type Unit, type UnitId } from '@lw/engine';
import { useEffect, useState } from 'react';
import { ALIGNMENT_COLORS, CounterFace, levelBadge, UNOWNED_COLOR, unitName } from '../Counter.tsx';
import { describeHex, placeAt } from '../mapData.ts';
import { Gate } from '../Gate.tsx';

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
  /** Por qué no se pueden poner fichas a mano (modo árbitro), o null. */
  readonly manualProblem?: string | null;
  readonly onClose: () => void;
  /** Castillo del hex; su dueño es quien tiene fichas dentro (regla 9c). */
  readonly castle: Castle | null;
  /** Mete las fichas marcadas en el castillo o las saca (regla 9). */
  readonly onSetCastle: (unitIds: readonly UnitId[], inside: boolean) => void;
  /** Leyenda en este hex, boca abajo o descubierta. */
  readonly legend: Legend | null;
  /** Jugadores que han mirado la leyenda boca abajo en secreto (Avanzado, regla 5a). */
  readonly spies: readonly Player[];
  readonly onRevealLegend: () => void;
  readonly onTakeItem: (playerId: PlayerId) => void;
  readonly onRemoveLegend: () => void;
  /** Quién controla la ciudad o el pueblo de este hex, si lo es (regla 17). */
  readonly controller: PlayerId | null;
  readonly onSetControl: (owner: PlayerId | null) => void;
  /** Jugadores que pueden atacar este hex; vacío si nadie puede. */
  readonly attackers: readonly Player[];
  readonly onAttack: (attacker: PlayerId) => void;
  /** Por qué ese bando no puede atacar ahora (modo árbitro), o null. */
  readonly attackProblem?: (attacker: PlayerId) => string | null;
  /** Por qué la leyenda no se puede descubrir ahora (modo árbitro), o null. */
  readonly legendProblem?: string | null;
  /** Por qué no se puede coger el objeto o retirar la leyenda ahora (modo árbitro), según quién lo coja. */
  readonly takeProblem?: (playerId: PlayerId) => string | null;
  /** Por qué las fichas marcadas no entran ni salen del castillo ahora (modo árbitro). */
  /** Por qué no se corrigen a mano el nivel, las fichas ni el control del lugar (modo árbitro). */
  readonly manualLocks?: { readonly setLevel: string | null; readonly removeUnit: string | null; readonly setControl: string | null };
  readonly castleProblem?: (unitIds: readonly UnitId[]) => string | null;
  /** El jugador al que le toca, para proponerlo como quien coge el objeto. */
  readonly activeId?: PlayerId | null;
  /** Jugadores con fichas en este mismo hex que pueden atacar a otros de dentro: la ciudad contra el castillo (regla 9f). */
  readonly insideAttackers: readonly PlayerId[];
  /** Mar (regla 7c): solo si hay una flota o fichas embarcadas en el hex. */
  readonly sea: {
    readonly port: boolean;
    readonly embark: { readonly ids: readonly UnitId[]; readonly problem: string | null };
    readonly debark: { readonly ids: readonly UnitId[]; readonly problem: string | null };
  } | null;
  readonly onEmbark: (unitIds: readonly UnitId[]) => void;
  readonly onDebark: (unitIds: readonly UnitId[]) => void;
  /** Turno en curso, para contar los turnos de estudio de un Wizard (regla 5b.1). */
  readonly turn: number;
  /** Por qué un Wizard no puede ponerse a estudiar ahora, o null si puede. */
  readonly studyProblem: (unit: Unit) => string | null;
  readonly onStartStudy: (unitId: UnitId) => void;
  readonly onStopStudy: (unitId: UnitId) => void;
  /** Corrige el nivel de un líder a mano. */
  readonly onSetLevel: (unitId: UnitId, level: number) => void;
}

/** Si las fichas de un jugador en el hex están dentro del castillo (y no en la ciudad). */
const castleOf = (units: readonly Unit[], player: PlayerId): boolean => units.some((u) => u.owner === player && u.inCastle === true);

export function StackInspector({
  hex,
  units,
  selected,
  players,
  onToggle,
  onSelectAll,
  onRemove,
  onAdd,
  manualProblem = null,
  onClose,
  castle,
  onSetCastle,
  legend,
  spies,
  onRevealLegend,
  onTakeItem,
  onRemoveLegend,
  controller,
  onSetControl,
  attackers,
  onAttack,
  attackProblem = () => null,
  legendProblem = null,
  takeProblem = () => null,
  castleProblem = () => null,
  manualLocks = { setLevel: null, removeUnit: null, setControl: null },
  activeId = null,
  insideAttackers,
  sea,
  onEmbark,
  onDebark,
  turn,
  studyProblem,
  onStartStudy,
  onStopStudy,
  onSetLevel,
}: StackInspectorProps) {
  const [chosenTaker, setTaker] = useState<PlayerId | null>(null);
  const taker = chosenTaker ?? activeId ?? players[0]?.id ?? '';
  const [peek, setPeek] = useState<PlayerId | null>(null);
  // Lo que se mira en secreto se tapa al cambiar de hex.
  useEffect(() => setPeek(null), [hex.q, hex.r]);
  const placeHere = placeAt(hex);
  const castleOwner = castle ? (players.find((p) => p.id === castle.owner)?.name ?? 'sin dueño') : null;
  const [owner, setOwner] = useState<PlayerId | ''>(players[0]?.id ?? '');
  const [showAll, setShowAll] = useState(false);
  const ownerPlayer = players.find((p) => p.id === owner);
  // Por defecto solo lo que el alineamiento del jugador puede contratar, más líderes y flotas.
  const kinds = UNIT_TYPES.filter(
    (t) => showAll || !ownerPlayer || t.alignments.includes(ownerPlayer.alignment) || t.race === 'leader',
  );
  const [kind, setKind] = useState((kinds.find((t) => t.race !== 'leader') ?? kinds[0])?.id ?? '');
  const kindValid = kinds.some((t) => t.id === kind);
  const groups = [...new Set(kinds.map((t) => t.race))];
  const topFirst = [...units].reverse();
  const inside = units.filter((u) => u.inCastle);
  const insideCombat = inside.filter((u) => unitType(u.kind)?.race !== 'leader').length;
  const marked = units.filter((u) => selected.includes(u.id));
  const canEnter = marked.filter((u) => !u.inCastle && unitType(u.kind)?.symbol !== 'fleet');
  const canLeave = marked.filter((u) => u.inCastle);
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
          <select value={controller ?? ''} disabled={manualLocks.setControl !== null} title={manualLocks.setControl ?? ''} onChange={(e) => onSetControl(e.target.value === '' ? null : e.target.value)} aria-label="Quién controla este lugar">
            <option value="">Nadie</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {castle && units.length > 0 && (
        <div className="castle-box">
          <p className="panel__hint castle-box__text">
            Dentro del castillo: {insideCombat} de 5 fichas de combate{inside.length > insideCombat ? ' y los líderes' : ''}. Cada una suma 1 a su defensa y no se retira.
          </p>
          <div className="combat__choice">
            <button type="button" className="button button--small" disabled={canEnter.length === 0 || castleProblem(canEnter.map((u) => u.id)) !== null} title={castleProblem(canEnter.map((u) => u.id)) ?? ''} onClick={() => onSetCastle(canEnter.map((u) => u.id), true)}>
              Meter las marcadas
            </button>
            <button type="button" className="button button--small" disabled={canLeave.length === 0 || castleProblem(canLeave.map((u) => u.id)) !== null} title={castleProblem(canLeave.map((u) => u.id)) ?? ''} onClick={() => onSetCastle(canLeave.map((u) => u.id), false)}>
              Sacar las marcadas
            </button>
          </div>
          {(canEnter.length > 0 || canLeave.length > 0) && castleProblem([...canEnter, ...canLeave].map((u) => u.id)) && <p className="gate__why gate__why--inline">{castleProblem([...canEnter, ...canLeave].map((u) => u.id))}</p>}
        </div>
      )}

      {sea && (
        <div className="castle-box">
          <p className="panel__hint castle-box__text">
            {sea.port ? 'Puerto: aquí se embarca y se desembarca, al empezar el turno. Embarcar cuesta 1 GT por ficha y gasta todo el movimiento de las fichas y de la flota.' : 'Esto no es un puerto: solo se embarca y se desembarca en una ciudad de la costa o de un río.'}
          </p>
          <div className="combat__choice">
            <button type="button" className="button button--small" disabled={sea.embark.problem !== null} title={sea.embark.problem ?? ''} onClick={() => onEmbark(sea.embark.ids)}>
              Embarcar las marcadas
            </button>
            <button type="button" className="button button--small" disabled={sea.debark.problem !== null} title={sea.debark.problem ?? ''} onClick={() => onDebark(sea.debark.ids)}>
              Desembarcar las marcadas
            </button>
          </div>
        </div>
      )}

      {attackers.length > 0 && (
        <div className="attack-box">
          {attackers.map((p) => (
            <button key={p.id} type="button" className="button button--primary" disabled={attackProblem(p.id) !== null} title={attackProblem(p.id) ?? ''} onClick={() => onAttack(p.id)}>
              {insideAttackers.includes(p.id) ? `Atacar ${castleOf(units, p.id) ? 'la ciudad desde el castillo' : 'el castillo desde la ciudad'} con ${p.name}` : attackers.length === 1 ? (units.length === 0 ? 'Atacar esta ciudad' : 'Atacar este hex') : `Atacar con ${p.name}`}
            </button>
          ))}
          {attackers.some((p) => attackProblem(p.id) !== null) && <p className="gate__why gate__why--inline">{attackProblem(attackers[0]!.id)}</p>}
        </div>
      )}

      {legend && (
        <div className="legend-box">
          <h3 className="add-unit__title">Leyenda</h3>
          {!legend.revealed ? (
            <>
              <p className="legend-box__text">Boca abajo: nadie sabe qué es. Se descubre al atacar la ciudad o al explorarla.</p>
              {spies.length > 0 && (
                <div className="legend-box__spy">
                  <p className="legend-box__text">Han mirado por debajo de la ficha: {spies.map((p) => p.name).join(', ')}.</p>
                  {spies.map((p) => (
                    <button key={p.id} type="button" className="button button--small" onClick={() => setPeek((now) => (now === p.id ? null : p.id))}>
                      {peek === p.id ? 'Tapar' : `Mirar (${p.name})`}
                    </button>
                  ))}
                  {peek !== null && (
                    <p className="legend-box__text">
                      <strong>{counterLabel(legend.counter)}</strong>
                      {legend.counter.kind === 'monster' && ` (${MONSTERS[legend.counter.monster].attack}-${MONSTERS[legend.counter.monster].defense})`}
                    </p>
                  )}
                </div>
              )}
              <button type="button" className="button button--small" disabled={legendProblem !== null} title={legendProblem ?? ''} onClick={onRevealLegend}>
                Darle la vuelta
              </button>
              {legendProblem && <p className="gate__why gate__why--inline">{legendProblem}</p>}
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
                  <button type="button" className="button button--small" onClick={() => onTakeItem(taker)} disabled={!taker || takeProblem(taker) !== null} title={(taker && takeProblem(taker)) || ''}>
                    Coger
                  </button>
                  {taker && takeProblem(taker) && <p className="gate__why gate__why--inline">{takeProblem(taker)}</p>}
                </div>
              ) : (
                <>
                  <button type="button" className="button button--small" onClick={onRemoveLegend} disabled={takeProblem('') !== null} title={takeProblem('') ?? ''}>
                    Retirar del mapa
                  </button>
                  {takeProblem('') && <p className="gate__why gate__why--inline">{takeProblem('')}</p>}
                </>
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
                    <CounterFace kind={u.kind} color={colorOf(u)} size={40} level={levelBadge(u)} />
                  </svg>
                  <span className="stack-list__text">
                    <span className="stack-list__name">{isLeaderUnit(u) && u.owner === null ? leaderName(u) : unitName(u.kind)}</span>
                    <span className="stack-list__meta">
                      {t ? strengthLabel(t) : ''} · {ownerName}
                      {isLeaderUnit(u) && <span className="stack-list__level"> · nivel {levelOf(u)}</span>}
                      {u.studySince !== undefined && <span className="stack-list__level"> · estudiando, turno {Math.min(STUDY_TURNS, turn - u.studySince + 1)} de {STUDY_TURNS}</span>}
                      {u.inCastle && <span className="stack-list__castle"> · en el castillo</span>}
                      {u.carrier !== undefined && <span className="stack-list__castle"> · embarcada</span>}
                      {u.controlled !== undefined && <span className="stack-list__castle"> · arrebatada con un pergamino: se quita al acabar el combate</span>}
                      {u.immune !== undefined && <span className="stack-list__castle"> · no cae en combate normal, solo en el mágico</span>}
                      {u.guardOf !== undefined && <span className="stack-list__castle"> · guardia del líder: se va al acabar el turno</span>}
                      {u.potion && <span className="stack-list__castle"> · ha bebido la Poción de Poder</span>}
                      {u.moveBoost !== undefined && <span className="stack-list__castle"> · {u.moveBoost.mode === 'air' ? 'vuela' : u.moveBoost.mode === 'sea' ? 'viaja por agua' : 'va más rápido'} este turno</span>}
                      {unitType(u.kind)?.symbol === 'fleet' && units.some((p) => p.carrier === u.id) && <span className="stack-list__castle"> · lleva {units.filter((p) => p.carrier === u.id).length}</span>}
                      {mp.move > 0 && (
                        <span className={mp.left === 0 ? 'stack-list__mp stack-list__mp--out' : 'stack-list__mp'}>
                          {' '}
                          · {mp.spent === 0 ? `${mp.move} MP` : `quedan ${String(mp.left).replace('.', ',')} de ${mp.move} MP`}
                        </span>
                      )}
                    </span>
                    {isLeaderUnit(u) && (
                      <span className="stack-list__leader">
                        {u.kind === 'wizard' &&
                          (u.studySince !== undefined ? (
                            <button type="button" className="button button--small" onClick={() => onStopStudy(u.id)}>
                              Dejar de estudiar
                            </button>
                          ) : (
                            <button type="button" className="button button--small" disabled={studyProblem(u) !== null} title={studyProblem(u) ?? `Cuatro turnos seguidos aquí, sin moverse ni combatir, suben un nivel`} onClick={() => onStartStudy(u.id)}>
                              Estudiar
                            </button>
                          ))}
                        <button type="button" className="button button--small" disabled={levelOf(u) <= START_LEVEL || manualLocks.setLevel !== null} onClick={() => onSetLevel(u.id, levelOf(u) - 1)} aria-label={`Bajar a mano el nivel de ${unitName(u.kind)}`} title={manualLocks.setLevel ?? 'Corregir el nivel a mano'}>
                          −
                        </button>
                        <button type="button" className="button button--small" disabled={levelOf(u) >= MAX_LEVEL || manualLocks.setLevel !== null} onClick={() => onSetLevel(u.id, levelOf(u) + 1)} aria-label={`Subir a mano el nivel de ${unitName(u.kind)}`} title={manualLocks.setLevel ?? 'Corregir el nivel a mano'}>
                          +
                        </button>
                      </span>
                    )}
                  </span>
                  <button type="button" className="button button--ghost" disabled={manualLocks.removeUnit !== null} onClick={() => onRemove(u.id)} aria-label={`Retirar ${unitName(u.kind)}`} title={manualLocks.removeUnit ?? 'Retirar del mapa'}>
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="panel__hint">Arrastra la pila en el mapa: se mueven las fichas marcadas. Las demás pilas se mueven enteras.</p>
        </>
      )}

      <details className="add-unit">
        <summary className="add-unit__title">Poner una ficha a mano</summary>
        <p className="panel__hint">
          Para preparar o corregir la mesa: la ficha aparece aquí <strong>sin pagar nada</strong> y sin mirar fase ni reglas. Contratar tropas de verdad es en la solapa Economía; los Lords y los Wizards no se contratan, cada jugador empieza con los suyos (regla 5).
        </p>
        <Gate problem={manualProblem}>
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
                      {t.race === 'leader' ? ' · no se contrata' : t.cost !== null ? ` · ${t.cost} GT` : ''}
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
          Poner sin coste
        </button>
        </Gate>
      </details>
    </section>
  );
}
