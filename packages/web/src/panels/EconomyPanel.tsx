import {
  attritionPercent,
  attritionPool,
  castleAt,
  castleEntryProblem,
  controlledPlaces,
  controlSuggestions,
  counterLabel,
  hexKey,
  hiringCities,
  hiringCitiesFor,
  incomeOf,
  isDragon,
  isLeader,
  magicItem,
  MAX_HIRE_COUNT,
  regularUnitsFor,
  searchGrounds,
  searchIsLive,
  SEARCH_GROUND_NAMES,
  SPECIAL_FINDS,
  specialCost,
  specialsFor,
  strengthLabel,
  garrisonAt,
  rebelsAt,
  taxMultiplier,
  taxOutcomeText,
  taxProblem,
  territoryProblem,
  turnInfo,
  unitType,
  type Command,
  type GameEvent,
  type GameState,
  type Hex,
  type MapTerrain,
  type Player,
  type Unit,
  type UnitId,
} from '@lw/engine';
import { useEffect, useState } from 'react';
import { ALIGNMENT_COLORS, unitName } from '../Counter.tsx';
import { UnitChecklist } from './UnitChecklist.tsx';
import { Gate, manualBlock, refereeBlock } from '../Gate.tsx';
import { FIRST_TURN_WINDOW } from '../RuleWindows.tsx';

type Run = (command: Command, success: (events: readonly GameEvent[]) => string) => readonly GameEvent[] | null;
type PlaceName = (h: Hex, preposition?: 'a' | 'de' | 'en') => string;

interface EconomyPanelProps {
  readonly state: GameState;
  readonly map: MapTerrain;
  readonly players: readonly Player[];
  readonly placeName: PlaceName;
  readonly run: Run;
  /** A quién le toca: el panel se pone en su jugador al cambiar de turno. */
  readonly activeId: string | null;
  /** Abre la batalla de una rebelión en la ciudad de ese hex (Avanzado, regla 2b). */
  readonly onRebellion: (hex: Hex) => void;
  /** Apunta el control inicial del estreno, para partidas guardadas antes de que existiera. */
  readonly onClaimEstreno: () => void;
  readonly onOpenRule: (id: string) => void;
}

const fichas = (n: number) => (n === 1 ? '1 ficha' : `${n} fichas`);

/**
 * Economía del turno (reglas 13, 14, 17 y 18), en modo consejo: la mesa hace
 * las cuentas y tira, y cada jugador elige. Cada paso es una orden normal.
 */
export function EconomyPanel({ state, map, players, placeName, run, activeId, onRebellion, onClaimEstreno, onOpenRule }: EconomyPanelProps) {
  const [chosen, setChosen] = useState<string>(activeId ?? players[0]?.id ?? '');
  // Al cambiar de jugador de turno, la economía se pone en él: es quien cobra, contrata y sufre la atrición.
  useEffect(() => {
    if (activeId) setChosen(activeId);
  }, [activeId]);
  const player = players.find((p) => p.id === chosen) ?? players[0];
  if (!player) return null;
  const info = turnInfo(state.turn);
  const income = incomeOf(state, player.id);
  const noControl = Object.keys(state.control).length === 0;

  return (
    <section className="panel economy" aria-labelledby="economy-title" data-help="economy">
      <div className="panel__head">
        <h2 id="economy-title" className="panel__title">
          Economía
        </h2>
        <label className="field field--inline economy__player">
          <span className="visually-hidden">Jugador</span>
          <select value={player.id} onChange={(e) => setChosen(e.target.value)} aria-label="Jugador">
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="panel__lead">
        {player.gold} GT · {income.total} GT al mes
        {info.endsMonth ? ' · este turno cierra el mes' : ''}
      </p>

      {info.attrition && (
        <Gate problem={refereeBlock(state, { type: 'rollAttrition', playerId: player.id })}>
          <Attrition key={`a-${player.id}-${state.turn}`} state={state} player={player} run={run} placeName={placeName} />
        </Gate>
      )}
      {state.advanced && info.endsMonth && (
        <Gate problem={refereeBlock(state, { type: 'taxCity', playerId: player.id })}>
          <Taxes state={state} player={player} run={run} placeName={placeName} onRebellion={onRebellion} onOpenRule={onOpenRule} />
        </Gate>
      )}
      {info.endsMonth && (
        <Gate problem={refereeBlock(state, { type: 'collectIncome', playerId: player.id })}>
          <Income key={`i-${player.id}-${state.turn}`} state={state} player={player} run={run} />
        </Gate>
      )}

      {state.turn === 1 && state.phase === 'move' && (
        <p className="panel__hint">
          Primer turno: se contrata antes de mover, en cualquier ciudad de tu imperio. Desde el turno 2, solo en la fase de contratación (regla 18).{' '}
          <button type="button" className="rule-chip" onClick={() => onOpenRule(FIRST_TURN_WINDOW)}>
            Qué se permite
          </button>
        </p>
      )}
      <Gate problem={refereeBlock(state, { type: 'hireUnits', playerId: player.id })}>
        <Hire state={state} player={player} run={run} />
        <Specials state={state} map={map} player={player} run={run} placeName={placeName} />
      </Gate>
      <Control state={state} players={players} noControl={noControl} run={run} placeName={placeName} onClaimEstreno={onClaimEstreno} />

      <div className="log__rules combat__rules">
        {['13', '13a', '14', '17', '18', ...(state.advanced ? ['tax', 'reb'] : [])].map((id) => (
          <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id)}>
            {id === 'tax' ? 'Impuestos' : id === 'reb' ? 'Rebelión' : `Regla ${id}`}
          </button>
        ))}
      </div>
    </section>
  );
}

interface SectionProps {
  readonly state: GameState;
  readonly player: Player;
  readonly run: Run;
}

/** Atrición: tirar el dado y que el jugador elija qué fichas pierde (regla 14). */
function Attrition({ state, player, run, placeName }: SectionProps & { readonly placeName: PlaceName }) {
  const record = state.attrition[player.id];
  const rolled = record?.turn === state.turn ? record : undefined;
  const pool = attritionPool(state, player.id);
  const [picked, setPicked] = useState<UnitId[]>([]);
  const toggle = (id: UnitId) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const color = ALIGNMENT_COLORS[player.alignment];

  return (
    <div className="economy__section">
      <h3 className="add-unit__title">Atrición</h3>
      {!rolled && (
        <>
          <p className="panel__hint">
            Va después del combate y antes de cobrar y contratar. A {player.name} le cuentan {fichas(pool.length)}: sin líderes, unidades especiales, flotas ni lo recién contratado.
          </p>
          <button
            type="button"
            className="button button--primary"
            onClick={() =>
              run({ type: 'rollAttrition', playerId: player.id }, (events) => {
                const e = events[0];
                return e?.type === 'AttritionRolled'
                  ? `Atrición de ${player.name}: ${e.die}, el ${attritionPercent(e.die)} %. ${e.loss === 0 ? 'No pierde ninguna ficha' : `Pierde ${fichas(e.loss)}`}.`
                  : '';
              })
            }
          >
            Tirar la atrición de {player.name}
          </button>
        </>
      )}
      {rolled && (
        <p className="economy__result">
          Dado <strong>{rolled.die}</strong>: el {attritionPercent(rolled.die)} %.{' '}
          {rolled.loss === 0 ? 'No pierde ninguna ficha.' : rolled.removed >= rolled.loss ? `Perdió ${fichas(rolled.loss)}.` : `Pierde ${fichas(rolled.loss)}; elige cuáles.`}
        </p>
      )}
      {rolled && rolled.removed < rolled.loss && (
        <>
          <UnitChecklist units={pool} checked={picked} onToggle={toggle} colorOf={() => color} placeName={placeName} />
          <button
            type="button"
            className="button button--primary"
            disabled={picked.length !== rolled.loss}
            onClick={() => run({ type: 'applyAttrition', playerId: player.id, unitIds: picked }, () => `${player.name} pierde ${fichas(picked.length)} por la atrición.`)}
          >
            Quitar {picked.length} de {rolled.loss}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Impuestos extra del Avanzado (reglas 1 y 2): a cada ciudad propia, el doble o el triple con una tirada; con un asterisco se
 * rebela y salen rebeldes. Van después de la atrición y antes de cobrar los ingresos.
 */
function Taxes({ state, player, run, placeName, onRebellion, onOpenRule }: SectionProps & { readonly placeName: PlaceName; readonly onRebellion: (hex: Hex) => void; readonly onOpenRule: (id: string) => void }) {
  const cities = controlledPlaces(state, player.id).filter((p) => p.kind === 'city');
  const collected = state.incomeTurn[player.id] === state.turn;
  return (
    <div className="economy__section">
      <h3 className="add-unit__title">Impuestos (Avanzado)</h3>
      <p className="panel__hint">
        Después de la atrición y antes de cobrar los ingresos: declara el doble o el triple a una ciudad y tira. Con un asterisco se rebela. Una vez por ciudad y mes.{' '}
        <button type="button" className="rule-chip" onClick={() => onOpenRule('tt')}>
          Tabla
        </button>
      </p>
      {cities.length === 0 && <p className="panel__hint">{player.name} no controla ninguna ciudad.</p>}
      <ul className="items__list">
        {cities.map((place) => {
          const record = state.taxes[hexKey(place.hex)];
          const done = record && record.turn === state.turn ? record : undefined;
          const rebels = rebelsAt(state, place.hex);
          const garrison = garrisonAt(state, place.hex);
          const times = taxMultiplier(state, place.hex);
          const buttons = ([2, 3] as const).map((stated) => {
            const problem = taxProblem(state, player.id, place.hex, stated);
            return (
              <button
                key={stated}
                type="button"
                className="button button--small"
                disabled={problem !== null}
                title={problem ?? `Cobrar ${stated === 2 ? 'el doble' : 'el triple'} de ${place.name}`}
                onClick={() =>
                  run({ type: 'taxCity', playerId: player.id, hex: place.hex, stated }, (events) => {
                    const e = events.find((x) => x.type === 'CityTaxed');
                    return e?.type === 'CityTaxed'
                      ? `${place.name}: ${stated === 2 ? 'doble' : 'triple'}, sale un ${e.die} (${taxOutcomeText({ times: e.times, rebellion: e.rebellion })})${e.rebellion ? '. ¡Se rebela!' : '.'}`
                      : '';
                  })
                }
              >
                {stated === 2 ? 'Doble' : 'Triple'}
              </button>
            );
          });
          return (
            <li key={place.id} className="items__row">
              <span className="items__name">
                {place.name} · {place.value} GT
              </span>
              {rebels.length > 0 ? (
                <span className="items__meta">
                  Rebeldes: {fichas(rebels.length)}. {garrison.length > 0 ? `Guarnición: ${fichas(garrison.length)}.` : 'Sin guarnición: la han tomado y no paga hasta recuperarla.'}
                </span>
              ) : done ? (
                <span className="items__meta">
                  Ya cobrada: {done.times === 0 ? 'nada' : `${place.value * times} GT`} ({taxOutcomeText({ times: done.times, rebellion: done.rebellion })}).
                </span>
              ) : (
                <span className="items__actions">{collected ? <span className="items__meta">Ingresos ya cobrados.</span> : buttons}</span>
              )}
              {rebels.length > 0 && garrison.length > 0 && (
                <span className="items__actions">
                  <button type="button" className="button button--small button--primary" onClick={() => onRebellion(place.hex)}>
                    Resolver la rebelión {placeName(place.hex, 'en')}
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Ingresos del mes: la suma de las ciudades y pueblos que controla (reglas 17 y 18). */
function Income({ state, player, run }: SectionProps) {
  const income = incomeOf(state, player.id);
  const collected = state.incomeTurn[player.id] === state.turn;
  const attritionPending = turnInfo(state.turn).attrition && !(state.attrition[player.id]?.turn === state.turn && state.attrition[player.id]!.removed >= state.attrition[player.id]!.loss);
  return (
    <div className="economy__section">
      <h3 className="add-unit__title">Ingresos</h3>
      {income.places.length === 0 ? (
        <p className="panel__hint">{player.name} no controla ninguna ciudad ni pueblo.</p>
      ) : (
        <p className="economy__list">{income.places.map((p) => `${p.name} ${p.value}`).join(' · ')}</p>
      )}
      {attritionPending && income.total > 0 && !collected && <p className="panel__hint">Se cobra después de la atrición.</p>}
      <button
        type="button"
        className="button button--primary"
        disabled={collected || income.total === 0}
        onClick={() => run({ type: 'collectIncome', playerId: player.id }, () => `${player.name} cobra ${income.total} GT.`)}
      >
        {collected ? 'Ingresos cobrados' : `Cobrar ${income.total} GT`}
      </button>
    </div>
  );
}

/** Contratar tropas corrientes en una ciudad propia (regla 13). */
function Hire({ state, player, run }: SectionProps) {
  // La flota de guerra es del Avanzado (regla 6b).
  const options = regularUnitsFor(player.alignment).filter((t) => t.id !== 'war-fleet' || state.advanced);
  const [cityKey, setCityKey] = useState('');
  const [kind, setKind] = useState('');
  const [count, setCount] = useState(1);
  const [castle, setCastle] = useState(false);
  const type = options.find((t) => t.id === kind) ?? options[0];
  // En el Avanzado, orcos, elfos y enanos solo se contratan en sus ciudades (regla 4).
  const owned = hiringCities(state, player.id);
  const cities = type ? hiringCitiesFor(state, player.id, type.id) : owned;
  const city = cities.find((c) => hexKey(c.hex) === cityKey) ?? cities[0];
  const territory = type && owned.length > 0 && cities.length === 0 ? territoryProblem(state, type.id, owned[0]!.hex) : null;
  const validCount = Number.isInteger(count) && count >= 1 && count <= MAX_HIRE_COUNT;
  const total = (type?.cost ?? 0) * (validCount ? count : 0);
  const afford = total <= player.gold;
  // Las tropas contratadas pueden entrar en el castillo de la ciudad si caben cinco (regla 13b).
  const hasCastle = city ? castleAt(state, city.hex) !== undefined : false;
  const castleProblem = castle && hasCastle && type && validCount ? castleEntryProblem(state, city!.hex, player.id, type.id, count - 1) : null;

  return (
    <details className="economy__section" open>
      <summary className="add-unit__title">Contratar tropas</summary>
      {owned.length === 0 || !type ? (
        <p className="panel__hint">{player.name} no controla ninguna ciudad: las tropas se contratan en ciudades propias.</p>
      ) : (
        <div className="economy__form">
          <label className="field">
            Tropa
            <select value={type.id} onChange={(e) => setKind(e.target.value)}>
              {options.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {strengthLabel(t)} · {t.cost} GT
                </option>
              ))}
            </select>
          </label>
          {territory && <p className="combat__problem">{territory}</p>}
          <label className="field">
            Ciudad
            <select value={city ? hexKey(city.hex) : ''} onChange={(e) => setCityKey(e.target.value)} disabled={cities.length === 0}>
              {cities.map((c) => (
                <option key={c.id} value={hexKey(c.hex)}>
                  {c.name} ({c.value}){c.capital ? ' · capital' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field field--inline">
            Cuántas
            <input type="number" min={1} max={MAX_HIRE_COUNT} step={1} value={count} onChange={(e) => setCount(Math.floor(Number(e.target.value)))} />
          </label>
          {hasCastle && (
            <label className="field--check">
              <input type="checkbox" checked={castle} onChange={(e) => setCastle(e.target.checked)} />
              Meterlas en el castillo
            </label>
          )}
          {castleProblem && <p className="combat__problem">{castleProblem}</p>}
          <p className={afford ? 'panel__hint' : 'combat__problem'}>
            {validCount ? `${count} × ${type.cost} = ${total} GT` : `De 1 a ${MAX_HIRE_COUNT} fichas`}
            {validCount && (afford ? `; quedarían ${player.gold - total}.` : `; ${player.name} solo tiene ${player.gold}.`)}
          </p>
          <button
            type="button"
            className="button button--primary"
            disabled={!city || !validCount || !afford || castleProblem !== null}
            onClick={() =>
              city &&
              run(
                { type: 'hireUnits', playerId: player.id, kind: type.id, hex: city.hex, count, ...(castle && hasCastle ? { inCastle: true } : {}) },
                () => `${player.name} contrata ${count === 1 ? '1' : `${count} ×`} ${type.name.toLowerCase()} en ${city.name} por ${total} GT.`,
              )
            }
          >
            Contratar
          </button>
        </div>
      )}
    </details>
  );
}

/** Unidades especiales: el líder las busca en el terreno donde está y las contrata allí (reglas 13a.1 y 13a.2). */
function Specials({ state, map, player, run, placeName }: SectionProps & { readonly map: MapTerrain; readonly placeName: PlaceName }) {
  const leaders = Object.values(state.units)
    .filter((u) => u.owner === player.id && isLeader(u))
    .sort((a, b) => b.z - a.z);
  return (
    <details className="economy__section">
      <summary className="add-unit__title">Unidades especiales</summary>
      {leaders.length === 0 ? (
        <p className="panel__hint">Hace falta un Lord o un Wizard en el terreno adecuado.</p>
      ) : (
        <ul className="economy__leaders">
          {leaders.map((leader) => (
            <LeaderSearch key={leader.id} state={state} map={map} player={player} leader={leader} run={run} placeName={placeName} />
          ))}
        </ul>
      )}
      <p className="panel__hint">Un líder intenta un solo tipo por turno. Lo encontrado se contrata en el mismo turno o se pierde.</p>
    </details>
  );
}

function LeaderSearch({ state, map, player, leader, run, placeName }: SectionProps & { readonly map: MapTerrain; readonly leader: Unit; readonly placeName: PlaceName }) {
  const search = state.searches[leader.id];
  const thisTurn = search?.turn === state.turn ? search : undefined;
  const grounds = searchGrounds(map, leader.hex);
  const options = specialsFor(player.alignment, grounds);
  const items = Object.values(state.legends).filter((l) => l.place.at === 'player' && l.place.playerId === player.id && l.counter.kind === 'item');
  const [item, setItem] = useState('');
  const type = thisTurn ? unitType(thisTurn.kind) : undefined;
  const live = searchIsLive(search, state.turn);
  const itemName = (id: string) => {
    const l = state.legends[id];
    return l ? (l.item ? (magicItem(l.item)?.name ?? counterLabel(l.counter)) : counterLabel(l.counter)) : id;
  };
  const chosenItem = items.some((l) => l.id === item) ? item : (items[0]?.id ?? '');

  return (
    <li className="economy__leader">
      <p className="economy__leader-name">
        <strong>{unitName(leader.kind)}</strong> {placeName(leader.hex, 'en')}
        {grounds.length > 0 && <span className="economy__ground"> · {grounds.map((g) => SEARCH_GROUND_NAMES[g].replace(/ \(.*\)/, '')).join(' y ')}</span>}
      </p>

      {thisTurn && type && (
        <p className="economy__result">
          Buscó {type.name.toLowerCase()}: dado <strong>{thisTurn.die}</strong>, {thisTurn.found ? (thisTurn.hired ? 'y lo contrató.' : 'lo ha encontrado.') : 'no hay nada. No puede buscar más hoy.'}
        </p>
      )}

      {!thisTurn &&
        (options.length === 0 ? (
          <p className="panel__hint">Aquí no se encuentra nada para {player.name}: busca en bosque, montaña, pantano, desierto o bajo un puente fuera de ciudades.</p>
        ) : (
          <div className="combat__choice">
            {options.map((t) => {
              const find = SPECIAL_FINDS[t.id]!;
              return (
                <button
                  key={t.id}
                  type="button"
                  className="button button--small"
                  title={`Sale con ${find.max === 1 ? 'un 1' : 'un 1 o un 2'}`}
                  onClick={() =>
                    run({ type: 'searchSpecial', leaderId: leader.id, kind: t.id, ground: find.ground }, (events) => {
                      const e = events[0];
                      return e?.type === 'SpecialSought' ? `${unitName(leader.kind)} busca ${t.name.toLowerCase()}: ${e.die}, ${e.found ? 'lo encuentra' : 'no hay nada'}.` : '';
                    })
                  }
                >
                  Buscar {t.name.toLowerCase()} ({find.max === 1 ? '1' : '1-2'})
                </button>
              );
            })}
          </div>
        ))}

      {live && thisTurn && type && (
        <div className="economy__form">
          {isDragon(type) ? (
            <>
              {thisTurn.price === null ? (
                <button
                  type="button"
                  className="button button--small"
                  onClick={() =>
                    run({ type: 'rollDragonPrice', leaderId: leader.id }, (events) => {
                      const e = events[0];
                      return e?.type === 'DragonPriceRolled' ? `El dragón pide ${e.die * 10} GT (un ${e.die}).` : '';
                    })
                  }
                >
                  Tirar el precio (10 GT por el dado)
                </button>
              ) : (
                <button
                  type="button"
                  className="button button--primary"
                  disabled={thisTurn.price > player.gold}
                  onClick={() => run({ type: 'hireSpecial', leaderId: leader.id }, () => `${player.name} contrata ${type.name.toLowerCase()} por ${thisTurn.price} GT.`)}
                >
                  Pagar {thisTurn.price} GT
                </button>
              )}
              {items.length > 0 && (
                <div className="transfer">
                  <span>o con</span>
                  <select value={chosenItem} onChange={(e) => setItem(e.target.value)} aria-label="Objeto mágico con que pagar">
                    {items.map((l) => (
                      <option key={l.id} value={l.id}>
                        {itemName(l.id)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="button button--small"
                    onClick={() => run({ type: 'hireSpecial', leaderId: leader.id, item: chosenItem }, () => `${player.name} paga ${itemName(chosenItem)} y contrata ${type.name.toLowerCase()}.`)}
                  >
                    Dar el objeto
                  </button>
                </div>
              )}
              {thisTurn.price !== null && thisTurn.price > player.gold && <p className="combat__problem">{player.name} tiene {player.gold} GT: no llega.</p>}
            </>
          ) : (
            <button
              type="button"
              className="button button--primary"
              disabled={specialCost(type) > player.gold}
              onClick={() => run({ type: 'hireSpecial', leaderId: leader.id }, () => `${player.name} contrata ${type.name.toLowerCase()}${specialCost(type) ? ` por ${specialCost(type)} GT` : ''}.`)}
            >
              Contratar {type.name.toLowerCase()} {specialCost(type) ? `por ${specialCost(type)} GT` : '(gratis)'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Quién controla cada ciudad y pueblo: lo que da los ingresos (regla 17). */
function Control({
  state,
  players,
  noControl,
  run,
  placeName,
  onClaimEstreno,
}: {
  readonly state: GameState;
  readonly players: readonly Player[];
  readonly noControl: boolean;
  readonly run: Run;
  readonly placeName: PlaceName;
  readonly onClaimEstreno: () => void;
}) {
  const suggestions = controlSuggestions(state);
  const name = (id: string | null) => (id ? (players.find((p) => p.id === id)?.name ?? id) : 'nadie');
  const lock = manualBlock(state, 'setControl');
  if (suggestions.length === 0 && !noControl) return null;
  return (
    <div className="economy__section">
      <h3 className="add-unit__title">Control de ciudades</h3>
      {lock && <p className="gate__why gate__why--inline">{lock}</p>}
      {noControl && (
        <>
          <p className="panel__hint">Esta partida no tiene apuntado quién controla cada ciudad y pueblo, y sin eso no hay ingresos.</p>
          <button type="button" className="button" disabled={lock !== null} title={lock ?? ''} onClick={onClaimEstreno}>
            Apuntar los imperios del estreno
          </button>
        </>
      )}
      {suggestions.length > 0 && (
        <>
          <ul className="economy__control">
            {suggestions.map((s) => (
              <li key={s.place.id}>
                <span>
                  {name(s.to)} tiene fichas {placeName(s.place.hex, 'en')}, que figura como de {name(s.from)}.
                </span>
                <button
                  type="button"
                  className="button button--small"
                  disabled={lock !== null}
                  title={lock ?? ''}
                  onClick={() => run({ type: 'setControl', places: [{ hex: s.place.hex, owner: s.to }] }, () => `${s.place.name} pasa a ${name(s.to)}.`)}
                >
                  Pasa a {name(s.to)}
                </button>
              </li>
            ))}
          </ul>
          {suggestions.length > 1 && (
            <button
              type="button"
              className="button button--small"
              disabled={lock !== null}
              title={lock ?? ''}
              onClick={() => run({ type: 'setControl', places: suggestions.map((s) => ({ hex: s.place.hex, owner: s.to })) }, () => `${suggestions.length} lugares cambian de manos.`)}
            >
              Apuntarlas todas
            </button>
          )}
        </>
      )}
    </div>
  );
}
