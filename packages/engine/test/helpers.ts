import type { Alignment } from '../src/state.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { applyEvent, createGame, dispatch, type Game } from '../src/game.ts';
import { MAGIC_ITEMS } from '../src/legends.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';

export function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

export function rejection(game: Game, command: Command): string {
  const result = dispatch(game, command);
  if (result.ok) throw new Error(`Se esperaba un rechazo de ${command.type}`);
  return result.error;
}

export const DELVOR = placeById('delvor').hex;
export const NEAR = { q: DELVOR.q, r: DELVOR.r + 1 };

/** Da a los jugadores objetos ya identificados, sin pasar por el reparto: para probar sus efectos. */
export function withItems(game: Game, ...items: { playerId: string; key: string }[]): Game {
  const ids = items.map((_, i) => `ley${String(i + 1).padStart(2, '0')}`);
  const events: GameEvent[] = [
    { type: 'LegendsSetUp', deals: [], spots: [], dealt: items.map((it, i) => ({ legendId: ids[i]!, playerId: it.playerId })), discarded: [], placed: [], rng: game.state.rng },
    ...items.map((it, i): GameEvent => ({ type: 'ItemIdentified', legendId: ids[i]!, rolls: [1], item: it.key, rng: game.state.rng })),
  ];
  return { history: [...game.history, events], state: events.reduce(applyEvent, game.state) };
}

export const keyOf = (category: string, code: string, alignment: string | null) => MAGIC_ITEMS.find((i) => i.category === category && i.code === code && i.alignment === alignment)!.key;
export const legendOf = (game: Game, key: string) => Object.values(game.state.legends).find((l) => l.item === key)!;
export const unitsOf = (game: Game, owner: string, kind?: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && (kind === undefined || u.kind === kind));
export const ids = (units: readonly Unit[]) => units.map((u) => u.id);

/** Orden (Lord, Wizard e infantería) junto a la ciudad contra otro jugador (Lord, Wizard y cuatro fichas) en Delvor. */
export function battle(seed: string, defender: Alignment = 'chaos'): Game {
  return run(
    createGame(seed),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'rival', name: 'Rival', alignment: defender },
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR },
    { type: 'placeUnit', owner: 'rival', kind: 'lord', hex: DELVOR },
    { type: 'placeUnit', owner: 'rival', kind: 'wizard', hex: DELVOR },
    ...Array.from({ length: 4 }, (): Command => ({ type: 'placeUnit', owner: 'rival', kind: 'man-light-infantry', hex: DELVOR })),
  );
}

/**
 * Una partida con los objetos repartidos y tirados de verdad (con el dado de la partida), para probar ficheros: busca
 * una semilla en la que los jugadores tengan lo que pide `wanted`. Cada jugador recibe ocho leyendas; las demás van a
 * 35 hexes, donde están los Anillos de Poder.
 */
export function realGame(prefix: string, defender: Alignment, wanted: (game: Game) => boolean): Game {
  const spots = Array.from({ length: 35 }, (_, q) => ({ q, r: 0 }));
  for (let i = 0; i < 30000; i++) {
    let game = run(battle(`${prefix}-${i}`, defender), { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 8 }, { playerId: 'rival', cities: 8 }], spots });
    for (const legend of Object.values(game.state.legends)) {
      if (legend.place.at === 'player' && legend.counter.kind === 'item' && !legend.item) game = run(game, { type: 'identifyItem', legendId: legend.id });
    }
    if (wanted(game)) return game;
  }
  throw new Error(`Ninguna semilla de ${prefix} dio lo que se pedía`);
}

/** Un jugador se queda el Anillo de Poder de su alineamiento, que estaba en el mapa, y lo identifica. */
export function takeRing(game: Game, playerId: string, alignment: Alignment): Game {
  const ring = Object.values(game.state.legends).find((l) => l.counter.kind === 'item' && l.counter.category === 'ring-of-power' && l.counter.alignment === alignment)!;
  return run(game, { type: 'revealLegend', legendId: ring.id }, { type: 'takeLegendItem', legendId: ring.id, playerId }, { type: 'identifyItem', legendId: ring.id });
}

export const holds = (game: Game, playerId: string, key: string): boolean => Object.values(game.state.legends).some((l) => l.item === key && l.place.at === 'player' && l.place.playerId === playerId);

