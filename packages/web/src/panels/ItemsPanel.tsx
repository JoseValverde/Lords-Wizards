import { canUse, counterLabel, isActiveEffect, itemEffect, magicItem, type Legend, type MagicItem, type LegendId, type Player, type PlayerId } from '@lw/engine';
import { useState } from 'react';
import { ALIGNMENT_COLORS } from '../Counter.tsx';

interface ItemsPanelProps {
  readonly players: readonly Player[];
  /** Objetos en manos de los jugadores. */
  readonly items: readonly Legend[];
  readonly onIdentify: (legendId: LegendId) => void;
  readonly onTransfer: (legendId: LegendId, to: PlayerId) => void;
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
  if (!effect) return 'No cambia una batalla: se usa a mano.';
  return isActiveEffect(effect) ? 'Se usa en el panel de combate, antes de cada ronda.' : 'Suma niveles por sí solo en los duelos de su líder.';
}

export function ItemsPanel({ players, items, onIdentify, onTransfer, onOpenRule }: ItemsPanelProps) {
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
