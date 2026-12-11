import {
  fleetSides,
  hexKey,
  isTransportFleet,
  isWarFleet,
  passengersOf,
  transportTarget,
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
import { ALIGNMENT_COLORS } from '../Counter.tsx';
import { UnitChecklist } from './UnitChecklist.tsx';
import { refereeBlock } from '../Gate.tsx';

type Run = (command: Command, success: (events: readonly GameEvent[]) => string) => readonly GameEvent[] | null;
type PlaceName = (h: Hex, preposition?: 'a' | 'de' | 'en') => string;

interface NavalPanelProps {
  readonly state: GameState;
  readonly players: readonly Player[];
  readonly placeName: PlaceName;
  readonly run: Run;
  /** A quién le toca: el panel se pone en su jugador al cambiar de turno. */
  readonly activeId: string | null;
  readonly onOpenRule: (id: string) => void;
}

const fichas = (n: number) => (n === 1 ? '1 ficha' : `${n} fichas`);
const fleets = (n: number, word: string) => (n === 1 ? `1 ${word}` : `${n} ${word}s`);

/**
 * Combate naval del Avanzado (regla 6): las flotas de guerra de un jugador junto a flotas enemigas de su mismo hex, y las
 * fichas que le faltan por quitar a una flota de transporte herida.
 */
export function NavalPanel({ state, players, placeName, run, activeId, onOpenRule }: NavalPanelProps) {
  const [chosen, setChosen] = useState<string>(activeId ?? players[0]?.id ?? '');
  useEffect(() => {
    if (activeId) setChosen(activeId);
  }, [activeId]);
  const player = players.find((p) => p.id === chosen) ?? players[0];
  if (!state.advanced || !player) return null;

  const all = Object.values(state.units);
  const mine = all.filter((u) => u.owner === player.id && isWarFleet(u) && u.carrier === undefined);
  // Hexes con flotas de guerra del jugador y alguna flota enemiga.
  const hexes = new Map<string, Hex>();
  for (const fleet of mine) {
    if (all.some((u) => u.owner !== null && u.owner !== player.id && unitType(u.kind)?.symbol === 'fleet' && u.carrier === undefined && u.hex.q === fleet.hex.q && u.hex.r === fleet.hex.r)) hexes.set(hexKey(fleet.hex), fleet.hex);
  }
  const hurt = all.filter((u) => u.owner === player.id && isTransportFleet(u) && (u.pendingLoss ?? 0) > 0);
  if (hexes.size === 0 && hurt.length === 0 && mine.length === 0) return null;

  return (
    <section className="panel economy" aria-labelledby="naval-title" data-help="naval">
      <div className="panel__head">
        <h2 id="naval-title" className="panel__title">
          Flotas de guerra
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
        {player.name} tiene {fleets(mine.length, 'flota')} de guerra. En su turno, de combate, ataca a las flotas enemigas de su mismo hex (con un 1 destruye una de guerra; contra los transportes, el dado son las fichas que se pierden).{' '}
        <button type="button" className="rule-chip" onClick={() => onOpenRule('nav')}>
          Regla 6
        </button>
      </p>
      {hexes.size === 0 && hurt.length === 0 && <p className="panel__hint">No hay flotas enemigas en el hex de ninguna de ellas.</p>}
      {[...hexes.values()].map((hex) => (
        <Battle key={hexKey(hex)} state={state} player={player} hex={hex} run={run} placeName={placeName} />
      ))}
      {hurt.map((fleet) => (
        <Losses key={fleet.id} state={state} player={player} fleet={fleet} run={run} placeName={placeName} />
      ))}
    </section>
  );
}

interface BattleProps {
  readonly state: GameState;
  readonly player: Player;
  readonly hex: Hex;
  readonly run: Run;
  readonly placeName: PlaceName;
}

function Battle({ state, player, hex, run, placeName }: BattleProps) {
  const own = Object.values(state.units).filter((u) => u.owner === player.id && isWarFleet(u) && u.carrier === undefined && u.hex.q === hex.q && u.hex.r === hex.r);
  const ready = own.filter((u) => u.fleetTurn !== state.turn);
  const [picked, setPicked] = useState<UnitId[] | null>(null);
  const [target, setTarget] = useState<UnitId>('');
  const chosen = (picked ?? ready.map((u) => u.id)).filter((id) => ready.some((u) => u.id === id));
  const sides = fleetSides(state, player.id, hex, chosen);
  const problem = typeof sides === 'string' ? sides : null;
  const transports = typeof sides === 'string' ? [] : sides.enemyTransports;
  const needsTarget = typeof sides !== 'string' && sides.attackers.length > sides.enemyWar.length && transports.length > 1;
  const aim = target !== '' && transports.some((u) => u.id === target) ? target : transports[0]?.id;
  const checked = typeof sides === 'string' ? null : transportTarget(sides, needsTarget ? aim : undefined);
  const block = refereeBlock(state, { type: 'fleetBattle', playerId: player.id }) ?? problem ?? (typeof checked === 'string' ? checked : null);

  return (
    <div className="economy__section">
      <h3 className="add-unit__title">{placeName(hex, 'en')}</h3>
      {typeof sides !== 'string' && (
        <p className="panel__hint">
          Enemigas: {fleets(sides.enemyWar.length, 'flota')} de guerra y {fleets(sides.enemyTransports.length, 'flota')} de transporte
          {sides.enemyTransports.length > 0 ? ` (${sides.enemyTransports.map((t) => fichas(passengersOf(state, t.id).length)).join(', ')})` : ''}. Las flotas de guerra enemigas se atacan antes que sus transportes.
        </p>
      )}
      <UnitChecklist
        units={own}
        checked={chosen}
        onToggle={(id) => setPicked((now) => ((now ?? ready.map((u) => u.id)).includes(id) ? (now ?? ready.map((u) => u.id)).filter((x) => x !== id) : [...(now ?? ready.map((u) => u.id)), id]))}
        colorOf={() => ALIGNMENT_COLORS[player.alignment]}
        placeName={placeName}
        showPlace={false}
      />
      {own.length > ready.length && <p className="panel__hint">{fleets(own.length - ready.length, 'flota')} ya ha combatido este turno.</p>}
      {needsTarget && (
        <label className="field">
          Transporte que atacan las que sobran
          <select value={aim ?? ''} onChange={(e) => setTarget(e.target.value)}>
            {transports.map((t, i) => (
              <option key={t.id} value={t.id}>
                Transporte {i + 1} · {fichas(passengersOf(state, t.id).length)}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="button button--primary"
        disabled={block !== null}
        title={block ?? 'Tira los dados del combate naval'}
        onClick={() =>
          run({ type: 'fleetBattle', playerId: player.id, hex, fleetIds: chosen, ...(needsTarget && aim ? { target: aim } : {}) }, (events) => {
            const e = events.find((x) => x.type === 'FleetsFought');
            return e?.type === 'FleetsFought' ? `Combate naval ${placeName(hex, 'en')}: dados ${e.rolls.join(', ')}${e.counter.length > 0 ? ` y respuesta ${e.counter.join(', ')}` : ''}.` : '';
          })
        }
      >
        Atacar con {fleets(chosen.length, 'flota')} de guerra
      </button>
      {block && <p className="panel__hint">{block}</p>}
    </div>
  );
}

function Losses({ state, player, fleet, run, placeName }: { readonly state: GameState; readonly player: Player; readonly fleet: Unit; readonly run: Run; readonly placeName: PlaceName }) {
  const loss = fleet.pendingLoss ?? 0;
  const carried = passengersOf(state, fleet.id);
  const [picked, setPicked] = useState<UnitId[]>([]);
  const ids = picked.filter((id) => carried.some((u) => u.id === id));
  return (
    <div className="economy__section">
      <h3 className="add-unit__title">Transporte herido {placeName(fleet.hex, 'en')}</h3>
      <p className="panel__hint">
        {player.name} pierde {fichas(loss)} de las {carried.length} que lleva la flota: elige cuáles.
      </p>
      <UnitChecklist
        units={carried}
        checked={ids}
        onToggle={(id) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))}
        colorOf={() => ALIGNMENT_COLORS[player.alignment]}
        placeName={placeName}
        showPlace={false}
      />
      <button
        type="button"
        className="button button--primary"
        disabled={ids.length === 0 || ids.length > loss}
        onClick={() => {
          run({ type: 'removeUnits', unitIds: ids }, () => `${player.name} pierde ${fichas(ids.length)} de la flota de transporte.`);
          setPicked([]);
        }}
      >
        Quitar {ids.length} de {loss}
      </button>
    </div>
  );
}
