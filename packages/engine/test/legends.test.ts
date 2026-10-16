import { describe, expect, it } from 'vitest';
import { dealLegends, identifyItem, shuffle } from '../src/deal.ts';
import type { Command } from '../src/events.ts';
import { readGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, replay, type Game } from '../src/game.ts';
import type { Hex } from '../src/hex.ts';
import { canUse, itemForRoll, LEGEND_POOL, MAGIC_ITEMS, magicItem, MONSTERS } from '../src/legends.ts';
import { seedRng } from '../src/rng.ts';
import type { GameState, Legend } from '../src/state.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.error}`);
    return r.game;
  }, game);
}

function rejection(game: Game, command: Command): string {
  const r = dispatch(game, command);
  if (r.ok) throw new Error(`Se esperaba un rechazo de ${command.type}`);
  return r.error;
}

/** 22 sitios distintos, como las 20 ciudades neutrales y las 2 ruinas del estreno. */
const SPOTS: Hex[] = Array.from({ length: 22 }, (_, i) => ({ q: i, r: 0 }));

const estreno = (seed = 'leyendas'): Game =>
  run(
    createGame(seed),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'placeCastle', hex: { q: 7, r: 27 }, owner: 'orden' },
    { type: 'placeCastle', hex: { q: 8, r: -3 }, owner: 'caos' },
    {
      type: 'setUpLegends',
      deals: [
        { playerId: 'orden', cities: 4 },
        { playerId: 'caos', cities: 4 },
      ],
      spots: SPOTS,
    },
  );

const legendsAt = (state: GameState, at: Legend['place']['at']) => Object.values(state.legends).filter((l) => l.place.at === at);

describe('mezcla de leyendas', () => {
  it('es la de la caja: 20 monstruos, 21 objetos y 10 en blanco', () => {
    const count = (kind: string) => LEGEND_POOL.filter((l) => l.counter.kind === kind).length;
    expect(LEGEND_POOL).toHaveLength(51);
    expect(count('monster')).toBe(20);
    expect(count('item')).toBe(21);
    expect(count('blank')).toBe(10);
    expect(Object.keys(MONSTERS)).toHaveLength(20);
  });

  it('la tabla de objetos tiene seis por categoría y alineamiento, seis de Magia y tres Anillos de Poder', () => {
    expect(MAGIC_ITEMS).toHaveLength(5 * 3 * 6 + 6 + 3);
    expect(new Set(MAGIC_ITEMS.map((i) => i.key)).size).toBe(MAGIC_ITEMS.length);
    expect(itemForRoll('sword', 'order', 1).name).toBe('Espada de Hielo');
    expect(itemForRoll('horn', 'chaos', 6).code).toBe('DE');
    expect(itemForRoll('magic', null, 2).code).toBe('JOE');
    expect(itemForRoll('ring', 'neutral', 3).code).toBe('RWE');
  });

  it('cada objeto lo usa un líder de su alineamiento; los de Magia, cualquier Wizard', () => {
    const sword = { category: 'sword' as const, alignment: 'order' as const };
    expect(canUse(sword, { alignment: 'order', kind: 'lord' })).toBe(true);
    expect(canUse(sword, { alignment: 'chaos', kind: 'lord' })).toBe(false);
    const magic = { category: 'magic' as const, alignment: null };
    expect(canUse(magic, { alignment: 'chaos', kind: 'wizard' })).toBe(true);
    expect(canUse(magic, { alignment: 'chaos', kind: 'lord' })).toBe(false);
  });
});

describe('reparto', () => {
  it('barajar no pierde ni repite nada y depende de la semilla', () => {
    const ids = LEGEND_POOL.map((l) => l.id);
    const [a] = shuffle(ids, seedRng('x'));
    const [b] = shuffle(ids, seedRng('y'));
    expect([...a].sort()).toEqual([...ids].sort());
    expect(a).not.toEqual(b);
  });

  it('a los jugadores solo les quedan objetos, nunca Anillos de Poder', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const r = dealLegends(seedRng(seed), [{ playerId: 'p', cities: 8 }], SPOTS);
      const counters = new Map(LEGEND_POOL.map((l) => [l.id, l.counter]));
      expect(r.dealt.length + r.discarded.length).toBe(8);
      for (const { legendId } of r.dealt) {
        const c = counters.get(legendId)!;
        expect(c.kind).toBe('item');
        expect(c.kind === 'item' && c.category).not.toBe('ring-of-power');
      }
      for (const id of r.discarded) expect(counters.get(id)!.kind).not.toBe('item');
      const all = [...r.dealt.map((d) => d.legendId), ...r.discarded, ...r.placed.map((p) => p.legendId)];
      expect(new Set(all).size).toBe(all.length);
      expect(r.placed).toHaveLength(22);
    }
  });

  it('en la partida deja 22 leyendas boca abajo y el resto en la caja', () => {
    const { state } = estreno();
    expect(Object.keys(state.legends)).toHaveLength(51);
    const onMap = legendsAt(state, 'hex');
    expect(onMap).toHaveLength(22);
    expect(onMap.every((l) => !l.revealed)).toBe(true);
    const held = legendsAt(state, 'player');
    const removed = legendsAt(state, 'removed');
    expect(held.length + removed.length).toBe(8);
    expect(held.every((l) => l.revealed && l.counter.kind === 'item')).toBe(true);
    expect(legendsAt(state, 'reserve')).toHaveLength(51 - 22 - 8);
  });

  it('no se reparte dos veces ni con datos imposibles', () => {
    const game = estreno();
    expect(rejection(game, { type: 'setUpLegends', deals: [], spots: [] })).toMatch(/ya están repartidas/);
    const fresh = run(createGame('x'), { type: 'joinPlayer', playerId: 'p', name: 'P', alignment: 'order' });
    expect(rejection(fresh, { type: 'setUpLegends', deals: [{ playerId: 'nadie', cities: 1 }], spots: [] })).toMatch(/ningún jugador/);
    expect(rejection(fresh, { type: 'setUpLegends', deals: [], spots: [{ q: 0, r: 0 }, { q: 0, r: 0 }] })).toMatch(/dos veces/);
    expect(rejection(fresh, { type: 'setUpLegends', deals: [], spots: Array.from({ length: 52 }, (_, i) => ({ q: i, r: 1 })) })).toMatch(/No hay leyendas/);
  });
});

describe('castillos', () => {
  it('se colocan uno por hex', () => {
    const { state } = estreno();
    expect(Object.values(state.castles).map((c) => c.owner)).toEqual(['orden', 'caos']);
    expect(rejection(estreno(), { type: 'placeCastle', hex: { q: 7, r: 27 }, owner: null })).toMatch(/Ya hay un castillo/);
  });
});

describe('leyendas en juego', () => {
  const firstOnMap = (state: GameState, kind: string) => legendsAt(state, 'hex').find((l) => l.counter.kind === kind);

  it('una leyenda se descubre, y si es un objeto alguien se lo queda, lo identifica y lo pasa', () => {
    // Se busca una semilla en la que haya un objeto boca abajo en el mapa.
    const game = ['s1', 's2', 's3', 's4', 's5'].map((s) => estreno(s)).find((g) => firstOnMap(g.state, 'item'))!;
    const item = firstOnMap(game.state, 'item')!;
    expect(rejection(game, { type: 'takeLegendItem', legendId: item.id, playerId: 'orden' })).toMatch(/darle la vuelta/);

    const after = run(
      game,
      { type: 'revealLegend', legendId: item.id },
      { type: 'takeLegendItem', legendId: item.id, playerId: 'orden' },
      { type: 'identifyItem', legendId: item.id },
      { type: 'transferItem', legendId: item.id, to: 'caos' },
    );
    const final = after.state.legends[item.id]!;
    expect(final.place).toEqual({ at: 'player', playerId: 'caos' });
    expect(final.item && magicItem(final.item)?.category).toBe(item.counter.kind === 'item' ? item.counter.category : null);
    expect(rejection(after, { type: 'identifyItem', legendId: item.id })).toMatch(/ya está identificado/);
    expect(rejection(after, { type: 'transferItem', legendId: item.id, to: 'caos' })).toMatch(/ya tiene/);
  });

  it('un monstruo o una leyenda en blanco descubiertos se retiran del mapa', () => {
    const game = estreno();
    const other = legendsAt(game.state, 'hex').find((l) => l.counter.kind !== 'item')!;
    expect(rejection(game, { type: 'removeLegend', legendId: other.id })).toMatch(/darle la vuelta/);
    const after = run(game, { type: 'revealLegend', legendId: other.id }, { type: 'removeLegend', legendId: other.id });
    expect(after.state.legends[other.id]!.place).toEqual({ at: 'removed' });
    expect(rejection(after, { type: 'revealLegend', legendId: other.id })).toMatch(/no está en el mapa/);
  });

  it('dos objetos de Magia nunca son el mismo (regla 21b.1)', () => {
    const { state } = estreno();
    const magicCounter = LEGEND_POOL.find((l) => l.counter.kind === 'item' && l.counter.category === 'magic')!;
    // Cinco de los seis objetos de Magia ya identificados: solo puede salir el que falta.
    const taken = ['WOF', 'JOE', 'CB', 'POP', 'DMS'];
    const legends = Object.fromEntries(
      taken.map((code, i) => [`x${i}`, { id: `x${i}`, counter: magicCounter.counter, place: { at: 'removed' }, revealed: true, item: `magic:${code}` } as Legend]),
    );
    const result = identifyItem({ ...state, legends }, magicCounter.counter);
    expect(result.item).toBe('magic:SOS');
  });
});

describe('ficheros con leyendas', () => {
  it('rechazan un reparto o una identificación retocados', () => {
    const game = estreno();
    const item = legendsAt(game.state, 'player')[0] ?? null;
    const full = item ? run(game, { type: 'identifyItem', legendId: item.id }) : game;
    expect(readGameFile(JSON.parse(JSON.stringify(toGameFile(full, { name: 'x', setupSteps: 0 }))))).toMatchObject({ ok: true });

    const swapped = JSON.parse(JSON.stringify(toGameFile(full, { name: 'x', setupSteps: 0 })));
    const deal = swapped.history.flat().find((e: { type: string }) => e.type === 'LegendsSetUp');
    [deal.placed[0].hex, deal.placed[1].hex] = [deal.placed[1].hex, deal.placed[0].hex];
    expect(readGameFile(swapped)).toMatchObject({ ok: false, error: expect.stringMatching(/se ha modificado/) });

    if (item) {
      const forged = JSON.parse(JSON.stringify(toGameFile(full, { name: 'x', setupSteps: 0 })));
      const identified = forged.history.flat().find((e: { type: string }) => e.type === 'ItemIdentified');
      identified.item = identified.item === 'magic:SOS' ? 'magic:WOF' : 'magic:SOS';
      expect(readGameFile(forged)).toMatchObject({ ok: false });
    }
  });

  it('una partida con leyendas se rehace igual', () => {
    const game = estreno();
    expect(replay(game.history)).toEqual(game.state);
  });
});
