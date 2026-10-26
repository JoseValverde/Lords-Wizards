import { canUse, counterLabel, isActiveEffect, itemAction, itemEffect, leaderName, levelOf, magicItem, summonableKinds, unitType, type GameState, type ItemAction, type Legend, type MagicItem, type LegendId, type Player, type PlayerId, type Unit, type UnitId } from '@lw/engine';
import { useState } from 'react';
import { ALIGNMENT_COLORS } from '../Counter.tsx';

interface ItemsPanelProps {
  readonly state: GameState;
  readonly players: readonly Player[];
  /** Objetos en manos de los jugadores. */
  readonly items: readonly Legend[];
  readonly onIdentify: (legendId: LegendId) => void;
  readonly onTransfer: (legendId: LegendId, to: PlayerId) => void;
  /** Invocar con un objeto: el líder que lo usa y los tipos de ficha elegidos (reglas 21c y hoja MIT). */
  readonly onSummon: (legendId: LegendId, leaderId: UnitId, kinds: readonly string[]) => void;
  readonly onBuild: (legendId: LegendId, leaderId: UnitId) => void;
  /** Cobrar el oro del turno de un Anillo de la Riqueza. */
  readonly onWealth: (legendId: LegendId, leaderId: UnitId) => void;
  /** Llamar a los Elementales de una Jarra. */
  readonly onElementals: (legendId: LegendId, leaderId: UnitId) => void;
  /** Un objeto de movimiento para un líder este turno; `mode`, en la Bota de Emyaj. */
  readonly onMoveItem: (legendId: LegendId, leaderId: UnitId, mode?: 'speed' | 'fly') => void;
  readonly onOpenRule: (id: string) => void;
}

/** Quién de los líderes del jugador puede usar el objeto (cada jugador lleva un Lord y un Wizard). */
function usableBy(item: Legend, player: Player): string {
  if (item.counter.kind !== 'item') return '';
  const lord = canUse(item.counter, { alignment: player.alignment, kind: 'lord' });
  const wizard = canUse(item.counter, { alignment: player.alignment, kind: 'wizard' });
  if (lord && wizard) return 'Lo pueden usar su Lord y su Wizard.';
  if (wizard) return 'Solo lo puede usar su Wizard.';
  if (lord) return 'Solo lo puede usar su Lord.';
  return 'Ninguno de sus líderes lo puede usar: sirve para vender, regalar o pagar a un dragón.';
}

/** Qué hace la mesa con el objeto en una batalla. */
function combatHint(item: MagicItem): string {
  const effect = itemEffect(item);
  if (effect?.type === 'antimagic') return 'Actúa solo en una batalla: anula los objetos del enemigo, pero no el combate mágico.';
  if (effect?.type === 'bridge') return 'Actúa solo en una batalla: los defensores no tienen la ventaja del río frente a la pila de su líder.';
  if (effect) return isActiveEffect(effect) ? 'Se usa en el panel de combate, antes de cada ronda.' : 'Suma niveles por sí solo en los duelos de su líder.';
  const action = itemAction(item);
  if (!action) return 'No cambia una batalla ni se usa aquí: se lleva a mano.';
  if (action.type === 'control') return 'Se lee en el panel de combate, antes de la primera ronda.';
  if (action.type === 'summon' || action.type === 'build' || action.type === 'wealth' || action.type === 'jar') return 'Se usa aquí, en la fase de contratación.';
  return 'Se usa aquí, en la fase de movimiento, antes de mover al líder.';
}

const leaderLabel = (u: Unit) => `${leaderName(u)} (nivel ${levelOf(u)})`;

interface ActionBoxProps {
  readonly state: GameState;
  readonly legend: Legend;
  readonly item: MagicItem;
  readonly action: ItemAction;
  readonly player: Player;
  readonly onSummon: ItemsPanelProps['onSummon'];
  readonly onBuild: ItemsPanelProps['onBuild'];
  readonly onWealth: ItemsPanelProps['onWealth'];
  readonly onElementals: ItemsPanelProps['onElementals'];
  readonly onMoveItem: ItemsPanelProps['onMoveItem'];
}

/** Usar un objeto fuera de una batalla: invocar, construir un castillo o moverse más (hoja MIT). */
function ActionBox({ state, legend, item, action, player, onSummon, onBuild, onWealth, onElementals, onMoveItem }: ActionBoxProps) {
  const leaders = Object.values(state.units).filter(
    (u) => u.owner === player.id && (u.kind === 'lord' || u.kind === 'wizard') && canUse(item, { alignment: player.alignment, kind: u.kind }),
  );
  const [leaderId, setLeaderId] = useState<UnitId>('');
  const [kinds, setKinds] = useState<readonly string[]>([]);
  const [mode, setMode] = useState<'speed' | 'fly'>('fly');
  if (action.type === 'control') return null;
  if (leaders.length === 0) return <span className="items__meta">Ninguno de sus líderes puede usarlo.</span>;
  const chosen = leaders.find((u) => u.id === leaderId) ?? leaders[0]!;
  const usedToday = legend.usedTurn === state.turn;
  if (usedToday) return <span className="items__meta">Ya se ha usado en este turno.</span>;
  const picker = (
    <select value={chosen.id} onChange={(e) => setLeaderId(e.target.value)} aria-label={`Líder que usa ${item.name}`}>
      {leaders.map((u) => (
        <option key={u.id} value={u.id}>
          {leaderLabel(u)}
        </option>
      ))}
    </select>
  );
  if (action.type === 'summon') {
    const options = summonableKinds(action.from, player.alignment);
    const pick = (i: number, kind: string) => setKinds((k) => Array.from({ length: action.count }, (_, j) => (j === i ? kind : (k[j] ?? options[0]?.id ?? ''))));
    const picked = Array.from({ length: action.count }, (_, i) => kinds[i] ?? options[0]?.id ?? '');
    return (
      <span className="items__actions">
        {picker}
        {picked.map((kind, i) => (
          <select key={i} value={kind} onChange={(e) => pick(i, e.target.value)} aria-label={`Ficha ${i + 1} que se invoca`}>
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        ))}
        <button type="button" className="button button--small" onClick={() => onSummon(legend.id, chosen.id, picked)}>
          Invocar {action.count === 1 ? 'una ficha' : `${action.count} fichas`}
        </button>
      </span>
    );
  }
  if (action.type === 'build') {
    return (
      <span className="items__actions">
        {picker}
        <button type="button" className="button button--small" onClick={() => onBuild(legend.id, chosen.id)}>
          Construir un castillo aquí
        </button>
      </span>
    );
  }
  if (action.type === 'wealth') {
    return (
      <span className="items__actions">
        {picker}
        <button type="button" className="button button--small" onClick={() => onWealth(legend.id, chosen.id)}>
          Cobrar {action.gold} GT
        </button>
      </span>
    );
  }
  if (action.type === 'jar') {
    const called = Object.values(state.units).some((u) => u.immune === legend.id);
    return called ? (
      <span className="items__meta">Los Elementales ya están en el mapa.</span>
    ) : (
      <span className="items__actions">
        {picker}
        <button type="button" className="button button--small" onClick={() => onElementals(legend.id, chosen.id)}>
          Llamar a los Elementales (10-14)
        </button>
      </span>
    );
  }
  const movesLike =
    action.type === 'speed'
      ? '20 MP por tierra'
      : action.type === 'sail'
        ? `${action.mp} MP por agua`
        : action.type === 'ship'
          ? `${action.mp} MP por agua con las fichas apiladas`
          : `vuela ${action.mp} MP${action.guard ? ' con una guardia' : ''}`;
  return (
    <span className="items__actions">
      {picker}
      {action.type === 'fly' && action.speed && (
        <select value={mode} onChange={(e) => setMode(e.target.value as 'speed' | 'fly')} aria-label="Cómo usarlo">
          <option value="fly">Volar 10 MP</option>
          <option value="speed">20 MP por tierra</option>
        </select>
      )}
      <button type="button" className="button button--small" onClick={() => onMoveItem(legend.id, chosen.id, action.type === 'fly' && action.speed ? mode : undefined)}>
        Usar este turno ({action.type === 'fly' && action.speed ? (mode === 'fly' ? 'vuela 10 MP' : '20 MP por tierra') : movesLike})
      </button>
    </span>
  );
}

export function ItemsPanel({ state, players, items, onIdentify, onTransfer, onSummon, onBuild, onWealth, onElementals, onMoveItem, onOpenRule }: ItemsPanelProps) {
  const [targets, setTargets] = useState<Record<LegendId, PlayerId>>({});

  return (
    <section className="panel" data-help="items" aria-labelledby="items-title">
      <div className="panel__head">
        <h2 id="items-title" className="panel__title">
          Objetos mágicos
        </h2>
        <button type="button" className="rule-chip" onClick={() => onOpenRule('21')}>
          Regla 21
        </button>
      </div>
      {players.map((player) => {
        const own = items.filter((i) => i.place.at === 'player' && i.place.playerId === player.id);
        return (
          <div key={player.id} className="items__player">
            <h3 className="items__owner">
              <span className="players__chip" style={{ background: ALIGNMENT_COLORS[player.alignment] }} />
              {player.name}
            </h3>
            {own.length === 0 ? (
              <p className="panel__hint items__empty">Sin objetos.</p>
            ) : (
              <ul className="items__list">
                {own.map((legend) => {
                  const known = legend.item ? magicItem(legend.item) : undefined;
                  const others = players.filter((p) => p.id !== player.id);
                  const target = targets[legend.id] ?? others[0]?.id ?? '';
                  return (
                    <li key={legend.id} className="items__row">
                      <span className="items__name">{known ? known.name : counterLabel(legend.counter)}</span>
                      <span className="items__meta">{known ? known.effect : 'Sin identificar: un dado en la tabla de objetos dice cuál es.'}</span>
                      <span className="items__meta">{usableBy(legend, player)}</span>
                      {known && <span className="items__meta">{combatHint(known)}</span>}
                      {known && itemAction(known) && (
                        <ActionBox state={state} legend={legend} item={known} action={itemAction(known)!} player={player} onSummon={onSummon} onBuild={onBuild} onWealth={onWealth} onElementals={onElementals} onMoveItem={onMoveItem} />
                      )}
                      <span className="items__actions">
                        {!known && (
                          <button type="button" className="button button--small" onClick={() => onIdentify(legend.id)}>
                            Identificar
                          </button>
                        )}
                        {others.length > 0 && (
                          <>
                            <select
                              value={target}
                              onChange={(e) => setTargets((t) => ({ ...t, [legend.id]: e.target.value }))}
                              aria-label={`A quién dar ${known ? known.name : counterLabel(legend.counter)}`}
                            >
                              {others.map((p) => (
                                <option key={p.id} value={p.id}>
                                  a {p.name}
                                </option>
                              ))}
                            </select>
                            <button type="button" className="button button--small" onClick={() => target && onTransfer(legend.id, target)}>
                              Dar
                            </button>
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <p className="panel__hint">Los objetos descubiertos están a la vista de todos. Se compran, se venden, se regalan o se prestan como se pacte.</p>
    </section>
  );
}
