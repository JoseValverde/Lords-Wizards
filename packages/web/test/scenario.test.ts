import { controlSuggestions, dispatch, hexEquals, hexKey, hiringCities, incomeOf, undoableSteps, type Command, type Game } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { buildLog } from '../src/log.ts';
import { isMapHex, nameOf, PLACES, placeById } from '../src/mapData.ts';
import { setupEstreno } from '../src/scenario.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.error}`);
    return r.game;
  }, game);
}

describe('lugares del mapa', () => {
  const cities = PLACES.filter((p) => p.kind === 'city');

  it('hay 28 ciudades, 10 pueblos y 2 ruinas, todos en hexes del mapa y sin repetir', () => {
    expect(cities).toHaveLength(28);
    expect(PLACES.filter((p) => p.kind === 'village')).toHaveLength(10);
    expect(PLACES.filter((p) => p.kind === 'ruins')).toHaveLength(2);
    expect(PLACES.every((p) => isMapHex(p.hex))).toBe(true);
    expect(new Set(PLACES.map((p) => hexKey(p.hex))).size).toBe(PLACES.length);
  });

  it('cada imperio tiene una capital y suma 20 GT al mes con sus pueblos (regla 23a)', () => {
    for (let empire = 1; empire <= 6; empire++) {
      const own = PLACES.filter((p) => p.empire === empire);
      expect(own.filter((p) => p.capital)).toHaveLength(1);
      expect(own.reduce((n, p) => n + p.value, 0)).toBe(20);
    }
    expect(cities.filter((c) => c.empire === null).map((c) => c.name).sort()).toEqual(['Staberstar', 'Xlmek']);
  });

  it('las capitales del estreno están donde se midieron', () => {
    expect(nameOf(placeById('lavidian').hex)).toBe('Lavidian');
    expect(nameOf(placeById('delvor').hex)).toBe('Delvor');
  });
});

describe('preparación del estreno', () => {
  const game = setupEstreno('prueba-estreno');
  const { state } = game;

  it('pone un castillo en cada capital, de su dueño', () => {
    const castles = Object.values(state.castles);
    expect(castles).toHaveLength(2);
    expect(castles.find((c) => hexEquals(c.hex, placeById('delvor').hex))?.owner).toBe('orden');
    expect(castles.find((c) => hexEquals(c.hex, placeById('lavidian').hex))?.owner).toBe('caos');
  });

  it('reparte cuatro leyendas a cada jugador y deja una boca abajo en cada ciudad neutral y cada ruina', () => {
    const legends = Object.values(state.legends);
    const onMap = legends.filter((l) => l.place.at === 'hex');
    expect(onMap).toHaveLength(22);
    const spots = new Set(onMap.map((l) => (l.place.at === 'hex' ? hexKey(l.place.hex) : '')));
    for (const p of PLACES) {
      const ownedByPlayer = p.empire === 1 || p.empire === 2;
      const expected = p.kind === 'ruins' || (p.kind === 'city' && !ownedByPlayer);
      expect(spots.has(hexKey(p.hex))).toBe(expected);
    }
    const dealt = legends.filter((l) => l.place.at === 'player' || l.place.at === 'removed');
    expect(dealt).toHaveLength(8);
  });

  it('cada bando controla las ciudades y pueblos de su imperio y cobra 20 GT al mes', () => {
    expect(incomeOf(state, 'orden').total).toBe(20);
    expect(incomeOf(state, 'caos').total).toBe(20);
    expect(hiringCities(state, 'orden').map((p) => p.name).sort()).toEqual(['Delvor', 'Neurg', 'Rosenburg', 'Westend']);
    expect(hiringCities(state, 'caos').map((p) => p.name).sort()).toEqual(['Gelken', 'Hell', 'Lavidian', 'Tenmor']);
    // Las ciudades libres y las ruinas no son de nadie.
    expect(state.control[hexKey(placeById('staberstar').hex)]).toBeUndefined();
    expect(Object.keys(state.control)).toHaveLength(13);
    expect(controlSuggestions(state)).toEqual([]);
  });

  it('cada partida nueva reparte distinto', () => {
    const where = (g: Game) =>
      Object.values(g.state.legends)
        .filter((l) => l.place.at === 'hex')
        .map((l) => l.id)
        .join();
    expect(where(setupEstreno('una'))).not.toEqual(where(setupEstreno('otra')));
  });

  it('el registro cuenta la preparación, la leyenda descubierta y el objeto identificado', () => {
    const steps = undoableSteps(game);
    const item = Object.values(state.legends).find((l) => l.place.at === 'hex' && l.counter.kind === 'item');
    const target = item ?? Object.values(state.legends).find((l) => l.place.at === 'hex')!;
    let played = run(game, { type: 'revealLegend', legendId: target.id });
    if (item) played = run(played, { type: 'takeLegendItem', legendId: item.id, playerId: 'orden' }, { type: 'identifyItem', legendId: item.id });
    const log = buildLog(played.history, steps, nameOf);
    const setup = log[log.length - 1]!;
    expect(setup.details.join(' ')).toMatch(/castillo en Delvor \(7, 30\)/);
    expect(setup.details.join(' ')).toMatch(/22 boca abajo/);
    expect(setup.rules).toEqual(expect.arrayContaining(['9', '11']));
    const reveal = log.find((e) => e.text.startsWith('Se descubre la leyenda'))!;
    expect(reveal.text).toMatch(new RegExp(`en ${nameOf(target.place.at === 'hex' ? target.place.hex : { q: 0, r: 0 })}`));
    if (item) {
      expect(log[0]!.text).toMatch(/^Orden identifica su objeto/);
      expect(log[0]!.rules).toEqual(['21', 'mit']);
    }
  });
});
