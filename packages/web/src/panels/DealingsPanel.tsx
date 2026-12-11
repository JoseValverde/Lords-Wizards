import {
  bargainColumn,
  bargainLevel,
  bargainProblem,
  bargainText,
  dealingsAt,
  eyesOf,
  hexKey,
  knownDefense,
  leaderKindOf,
  leaderName,
  legendAt,
  neighbors,
  placeAt,
  scoutProblem,
  unitType,
  type Command,
  type GameEvent,
  type GameState,
  type Hex,
  type Player,
  type Unit,
  type UnitId,
} from '@lw/engine';
import { useEffect, useState } from 'react';
import { refereeBlock } from '../Gate.tsx';

type Run = (command: Command, success: (events: readonly GameEvent[]) => string) => readonly GameEvent[] | null;
type PlaceName = (h: Hex, preposition?: 'a' | 'de' | 'en') => string;

interface DealingsPanelProps {
  readonly state: GameState;
  readonly players: readonly Player[];
  readonly placeName: PlaceName;
  readonly run: Run;
  /** A quién le toca: el panel se pone en su jugador al cambiar de turno. */
  readonly activeId: string | null;
  readonly onOpenRule: (id: string) => void;
}

const unitLabel = (u: Unit): string => (unitType(u.kind)?.race === 'leader' ? `${leaderName(u)}${u.level && u.level > 1 ? ` nivel ${u.level}` : ''}` : (unitType(u.kind)?.name ?? u.kind));

/**
 * Explorar y regatear con las ciudades que aún guardan su leyenda (Avanzado, reglas 3 y 5): las ciudades junto a las
 * fichas del jugador, con lo que se puede hacer en cada una.
 */
export function DealingsPanel({ state, players, placeName, run, activeId, onOpenRule }: DealingsPanelProps) {
  const [chosen, setChosen] = useState<string>(activeId ?? players[0]?.id ?? '');
  useEffect(() => {
    if (activeId) setChosen(activeId);
  }, [activeId]);
  const player = players.find((p) => p.id === chosen) ?? players[0];
  if (!state.advanced || !player) return null;

  // Ciudades con leyenda que tienen alguna ficha del jugador al lado.
  const mine = Object.values(state.units).filter((u) => u.owner === player.id && u.carrier === undefined);
  const cities = Object.values(state.legends)
    .filter((l) => l.place.at === 'hex')
    .map((l) => (l.place.at === 'hex' ? l.place.hex : null))
    .filter((hex): hex is Hex => hex !== null && placeAt(hex)?.kind === 'city')
    .filter((hex) => neighbors(hex).some((n) => mine.some((u) => u.hex.q === n.q && u.hex.r === n.r)));

  return (
    <section className="panel economy" aria-labelledby="dealings-title" data-help="dealings">
      <div className="panel__head">
        <h2 id="dealings-title" className="panel__title">
          Ciudades con leyenda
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
      <p className="panel__hint">
        Junto a una ciudad que aún guarda su leyenda, {player.name} puede explorarla con cualquier ficha (un 1 descubre las defensas y la leyenda) o regatear con un líder en vez de atacarla.{' '}
        <button type="button" className="rule-chip" onClick={() => onOpenRule('sc')}>
          Explorar
        </button>{' '}
        <button type="button" className="rule-chip" onClick={() => onOpenRule('bar')}>
          Regatear
        </button>{' '}
        <button type="button" className="rule-chip" onClick={() => onOpenRule('bt')}>
          Tabla
        </button>
      </p>
      {cities.length === 0 && <p className="panel__hint">No hay ninguna ciudad con leyenda junto a las fichas de {player.name}.</p>}
      {cities.map((hex) => (
        <CityDealings key={hexKey(hex)} state={state} player={player} hex={hex} mine={mine} run={run} placeName={placeName} />
      ))}
    </section>
  );
}

interface CityProps {
  readonly state: GameState;
  readonly player: Player;
  readonly hex: Hex;
  readonly mine: readonly Unit[];
  readonly run: Run;
  readonly placeName: PlaceName;
}

function CityDealings({ state, player, hex, mine, run, placeName }: CityProps) {
  const place = placeAt(hex)!;
  const legend = legendAt(state, hex)!;
  const dealt = dealingsAt(state, hex);
  const known = knownDefense(state, hex);
  const beside = mine.filter((u) => neighbors(hex).some((n) => n.q === u.hex.q && n.r === u.hex.r));
  const leaders = beside.filter((u) => leaderKindOf(u) !== null);
  const [scoutId, setScoutId] = useState<UnitId>('');
  const [leaderId, setLeaderId] = useState<UnitId>('');
  const [escort, setEscort] = useState(true);
  const scout = beside.find((u) => u.id === scoutId) ?? beside[0];
  const leader = leaders.find((u) => u.id === leaderId) ?? leaders[0];
  const eyes = scout ? eyesOf(state, player.id, scout) : undefined;
  const scoutBlock = refereeBlock(state, { type: 'scoutCity', playerId: player.id }) ?? (scout ? scoutProblem(state, player.id, scout.id, hex) : 'No hay fichas junto a la ciudad.');
  const bargainBlock = refereeBlock(state, { type: 'bargainCity', playerId: player.id }) ?? (leader ? bargainProblem(state, player.id, leader.id, hex) : `${player.name} no tiene ningún líder junto a la ciudad.`);
  const level = leader ? bargainLevel(state, leader) : null;
  const together = leader ? beside.filter((u) => u.hex.q === leader.hex.q && u.hex.r === leader.hex.r && u.id !== leader.id) : [];
  const spy = dealt.spies.includes(player.id);

  const status: string[] = [];
  if (known.units.length > 0) status.push(`Defensas a la vista: ${known.strength} de fuerza`);
  if (spy) status.push(`${player.name} ha mirado la leyenda en secreto`);
  if (dealt.noDeal.includes(player.id)) status.push('sin trato para este jugador');
  if (dealt.scouted?.turn === state.turn) status.push('explorada este turno');
  if (legend.revealed) status.push(`leyenda boca arriba`);

  return (
    <div className="economy__section">
      <h3 className="add-unit__title">
        {place.name} · {place.value} GT
      </h3>
      {status.length > 0 && <p className="panel__hint">{status.join(' · ')}.</p>}

      <div className="economy__form">
        <label className="field">
          Explorar con
          <select value={scout?.id ?? ''} onChange={(e) => setScoutId(e.target.value)}>
            {beside.map((u) => (
              <option key={u.id} value={u.id}>
                {unitLabel(u)} ({u.hex.q},{u.hex.r})
              </option>
            ))}
          </select>
        </label>
        <div className="items__actions">
          <button
            type="button"
            className="button button--small"
            disabled={scoutBlock !== null}
            title={scoutBlock ?? 'Tira un dado: con un 1 salen las defensas y se mira la leyenda'}
            onClick={() =>
              scout &&
              run({ type: 'scoutCity', playerId: player.id, unitId: scout.id, hex }, (events) => {
                const e = events.find((x) => x.type === 'CityScouted');
                if (e?.type !== 'CityScouted') return '';
                return e.found ? `Exploración ${placeName(hex, 'de')}: sale un ${e.die ?? 1}. Salen las defensas (${e.defense?.strength ?? known.strength}) y se mira la leyenda.` : `Exploración ${placeName(hex, 'de')}: sale un ${e.die}, no se descubre nada.`;
              })
            }
          >
            Explorar (hace falta un 1)
          </button>
          {eyes && scout && (
            <button
              type="button"
              className="button button--small"
              disabled={scoutProblem(state, player.id, scout.id, hex, eyes.legend.id) !== null}
              title={scoutProblem(state, player.id, scout.id, hex, eyes.legend.id) ?? 'La Túnica de los Ojos explora sin tirar'}
              onClick={() => run({ type: 'scoutCity', playerId: player.id, unitId: scout.id, hex, legendId: eyes.legend.id }, () => `Túnica de los Ojos: ${placeName(hex, 'de')} se explora sin tirar.`)}
            >
              Con la Túnica de los Ojos
            </button>
          )}
        </div>
        {scoutBlock && <p className="panel__hint">{scoutBlock}</p>}
      </div>

      <div className="economy__form">
        <label className="field">
          Regatear con
          <select value={leader?.id ?? ''} onChange={(e) => setLeaderId(e.target.value)}>
            {leaders.map((u) => (
              <option key={u.id} value={u.id}>
                {unitLabel(u)} ({u.hex.q},{u.hex.r})
              </option>
            ))}
          </select>
        </label>
        {level && (
          <p className="panel__hint">
            Nivel de regateo {level.level}
            {level.items.length > 0 ? ` (${level.base} más ${level.items.join(' y ')})` : ''}. Con cada dado:{' '}
            {bargainColumn(level.level)
              .map((r, i) => `${i + 1}: ${bargainText(r)}`)
              .join(' · ')}
            .
          </p>
        )}
        {together.length > 0 && (
          <label className="field--check">
            <input type="checkbox" checked={escort} onChange={(e) => setEscort(e.target.checked)} />
            {together.length === 1 ? 'Entra con el líder la otra ficha de su hex' : `Entran con el líder las otras ${together.length} fichas de su hex`}
          </label>
        )}
        <div className="items__actions">
          <button
            type="button"
            className="button button--small button--primary"
            disabled={bargainBlock !== null}
            title={bargainBlock ?? 'Se tira la fuerza de las defensas y el dado de regateo'}
            onClick={() =>
              leader &&
              run({ type: 'bargainCity', playerId: player.id, leaderId: leader.id, hex, ...(escort && together.length > 0 ? { accompany: together.map((u) => u.id) } : {}) }, (events) => {
                const e = events.find((x) => x.type === 'CityBargained');
                if (e?.type !== 'CityBargained') return '';
                const where = placeName(hex, 'de');
                if (e.outcome === 'join') return `${where} se une: las defensas son de ${player.name}.`;
                if (e.outcome === 'pay') return `${where}: paga ${e.cost} GT y entra.`;
                if (e.outcome === 'broke') return `${where}: pedían ${e.cost} GT y no los tiene.`;
                return `${where}: no hay trato.`;
              })
            }
          >
            Regatear
          </button>
        </div>
        {bargainBlock && <p className="panel__hint">{bargainBlock}</p>}
      </div>
    </div>
  );
}
