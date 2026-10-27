import { describe, expect, it } from 'vitest';
import { cityDefenders, legendAt } from '../src/cities.ts';
import { bargainColumn, bargainCost, bargainLevel, bargainProblem, bargainResult, bargainText, dealingsAt, knownDefense, TERRITORIES, territoryProblem } from '../src/dealings.ts';
import { hiringCitiesFor, suffersAttrition } from '../src/economy.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { applyEvent, createGame, dispatch, type Game } from '../src/game.ts';
import { neighbors } from '../src/hex.ts';
import { placeById } from '../src/places.ts';
import { unitType } from '../src/units.ts';
import { keyOf, rejection, run, unitsOf, withItems } from './helpers.ts';

const CITY = placeById('staberstar');
const NEXT_TO = neighbors(CITY.hex)[0]!;
const FAR = { q: CITY.hex.q + 6, r: CITY.hex.r + 6 };

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

type Counter = { kind: string; monster?: string };

/** Avanzado, con las leyendas repartidas hasta que la de Staberstar cumple lo que se pide, y un Lord de Orden junto a la ciudad. */
function table(accept: (counter: Counter) => boolean, extra: Command[] = [], seedPrefix = 'trato'): Game {
  for (let i = 0; i < 4000; i++) {
    const game = run(createGame(`${seedPrefix}-${i}`), ...players, { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 4 }, { playerId: 'caos', cities: 4 }], spots: [CITY.hex] });
    const legend = legendAt(game.state, CITY.hex);
    if (!legend || !accept(legend.counter as Counter)) continue;
    return run(
      game,
      { type: 'setAdvanced', on: true },
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEXT_TO },
      { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: NEXT_TO },
      { type: 'adjustGold', playerId: 'orden', amount: 500, reason: 'prueba' },
      ...extra,
    );
  }
  throw new Error('Ninguna semilla dio esa leyenda');
}

const isItem = (c: Counter) => c.kind === 'item';
const isBlank = (c: Counter) => c.kind === 'blank';
const isMonster = (c: Counter) => c.kind === 'monster';
const lord = (game: Game) => unitsOf(game, 'orden', 'lord')[0]!;

const scout = (game: Game, legendId?: string): Command => ({ type: 'scoutCity', playerId: 'orden', unitId: lord(game).id, hex: CITY.hex, ...(legendId ? { legendId } : {}) });
const bargain = (game: Game, accompany: string[] = []): Command => ({ type: 'bargainCity', playerId: 'orden', leaderId: lord(game).id, hex: CITY.hex, ...(accompany.length ? { accompany } : {}) });

/** Prueba semillas (la tirada sale del dado de la partida) hasta que la orden dé lo que se pide. */
function until<T extends GameEvent['type']>(type: T, accept: (accepted: Extract<GameEvent, { type: T }>) => boolean, make: (game: Game) => Command, counter: (c: Counter) => boolean = isItem, extra: Command[] = []): Game {
  for (let i = 0; i < 600; i++) {
    const game = table(counter, extra, `trato-${type}-${i}`);
    const result = dispatch(game, make(game));
    if (!result.ok) throw new Error(result.error);
    const e = result.events.find((x) => x.type === type) as Extract<GameEvent, { type: T }> | undefined;
    if (e && accept(e)) return result.game;
  }
  throw new Error('Ninguna semilla dio ese resultado');
}

const last = <T extends GameEvent['type']>(game: Game, type: T): Extract<GameEvent, { type: T }> => game.history.at(-1)!.find((x) => x.type === type) as Extract<GameEvent, { type: T }>;

describe('la tabla de regateo (hoja de tablas)', () => {
  it('es la de la hoja, nivel a nivel', () => {
    const row = (die: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((level) => bargainText(bargainResult(level, die)));
    expect(row(1)).toEqual(Array(12).fill('j'));
    expect(row(2)).toEqual(['2', '1 1/2', '1 1/2', '1 1/2', '1 1/2', '1 1/2', '1 1/2', '1', '1', '1', '1', '1']);
    expect(row(3)).toEqual(['2', '1 1/2', '1 1/2', '1 1/2', '1 1/2', '1 1/2', '1', '1', '1', '1/2', '1/2', '1/2']);
    expect(row(4)).toEqual(['1 1/2', '1 1/2', '1 1/2', '1', '1', '1', '1', '1/2', '1/2', '1/2', '1/2', '1/4']);
    expect(row(5)).toEqual(['1', '1', '1', '1', '1', '1/2', '1/2', '1/2', '1/2', '1/4', '1/4', '1/4']);
    expect(row(6)).toEqual(Array(12).fill('No hay trato'));
  });

  it('un nivel de más de 12 mira la última columna, y la columna da los seis dados', () => {
    expect(bargainResult(30, 4)).toEqual({ kind: 'pay', times: 0.25 });
    expect(bargainColumn(1).map((r) => r.kind)).toEqual(['join', 'pay', 'pay', 'pay', 'pay', 'nodeal']);
    expect(() => bargainResult(3, 7)).toThrow();
  });

  it('el ejemplo del reglamento: 24 de fuerza y un 1 1/2 son 36 GT; las fracciones se redondean hacia arriba', () => {
    expect(bargainCost(24, 1.5)).toBe(36);
    expect(bargainCost(7, 0.25)).toBe(2);
    expect(bargainCost(5, 0.5)).toBe(3);
  });
});

describe('el nivel de regateo', () => {
  it('suma 7 por la Túnica de la Astucia y 7 por el Anillo del Carisma, hasta 12', () => {
    const base = run(createGame('nivel'), ...players, { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: NEXT_TO });
    const chaosLord = unitsOf(base, 'caos', 'lord')[0]!;
    expect(bargainLevel(base.state, chaosLord).level).toBe(1);
    const guile = withItems(base, { playerId: 'caos', key: keyOf('robe', 'RG', 'chaos') });
    expect(bargainLevel(guile.state, chaosLord)).toMatchObject({ level: 8, base: 1, items: ['Túnica de la Astucia'] });
    const orderBase = run(createGame('nivel-2'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEXT_TO });
    const orderLord = unitsOf(orderBase, 'orden', 'lord')[0]!;
    const charisma = withItems(orderBase, { playerId: 'orden', key: keyOf('ring', 'RC', 'order') });
    expect(bargainLevel(charisma.state, orderLord).level).toBe(8);
    const high = { ...charisma.state, units: { ...charisma.state.units, [orderLord.id]: { ...orderLord, level: 9 } } };
    expect(bargainLevel(high, high.units[orderLord.id]!).level).toBe(12);
  });
});

describe('contratar por territorios (regla 4)', () => {
  it('con el Avanzado, orcos, elfos y enanos solo se contratan en sus ciudades; los hombres, en cualquiera', () => {
    const game = run(createGame('terr'), ...players, { type: 'setAdvanced', on: true });
    const zestrad = placeById('zestrad').hex;
    const delvor = placeById('delvor').hex;
    expect(territoryProblem(game.state, 'orc-heavy-infantry', zestrad)).toBeNull();
    expect(territoryProblem(game.state, 'orc-heavy-infantry', delvor)).toMatch(/Zestrad, Mukten, Bork, Xlmek/);
    expect(territoryProblem(game.state, 'elf-infantry', delvor)).toMatch(/Gesmarth, Staberstar, Tenmor, Asgarth/);
    expect(territoryProblem(game.state, 'dwarf-heavy-infantry', delvor)).toMatch(/Welkton, Adenburg, Illbridge, Egmar/);
    expect(territoryProblem(game.state, 'man-heavy-infantry', delvor)).toBeNull();
    for (const [race, ids] of Object.entries(TERRITORIES)) expect(ids, race).toHaveLength(4);
  });

  it('en el Básico se contrata en cualquier ciudad', () => {
    const game = run(createGame('terr-2'), ...players);
    expect(territoryProblem(game.state, 'orc-heavy-infantry', placeById('delvor').hex)).toBeNull();
  });

  it('la orden de contratar lo hace cumplir y la lista de ciudades lo respeta', () => {
    const zestrad = placeById('zestrad').hex;
    const delvor = placeById('delvor').hex;
    const game = run(createGame('terr-3'), ...players, { type: 'setControl', places: [{ hex: zestrad, owner: 'caos' }, { hex: delvor, owner: 'caos' }] }, { type: 'adjustGold', playerId: 'caos', amount: 100, reason: 'prueba' }, { type: 'setAdvanced', on: true });
    expect(rejection(game, { type: 'hireUnits', playerId: 'caos', kind: 'orc-heavy-infantry', hex: delvor, count: 1 })).toMatch(/solo se contratan en/);
    expect(dispatch(game, { type: 'hireUnits', playerId: 'caos', kind: 'orc-heavy-infantry', hex: zestrad, count: 1 }).ok).toBe(true);
    expect(dispatch(game, { type: 'hireUnits', playerId: 'caos', kind: 'man-heavy-infantry', hex: delvor, count: 1 }).ok).toBe(true);
    expect(hiringCitiesFor(game.state, 'caos', 'orc-heavy-infantry').map((p) => p.id)).toEqual(['zestrad']);
    expect(hiringCitiesFor(game.state, 'caos', 'man-heavy-infantry').map((p) => p.id).sort()).toEqual(['delvor', 'zestrad']);
  });
});

describe('explorar una ciudad (regla 5)', () => {
  it('con un 1 salen las defensas y la leyenda se mira en secreto: sigue boca abajo', () => {
    const game = until('CityScouted', (e) => e.found, (g) => scout(g));
    const e = last(game, 'CityScouted');
    expect(e.die).toBe(1);
    expect(e.defense!.strength).toBe(e.defense!.die * CITY.value);
    expect(cityDefenders(game.state, CITY.hex).length).toBeGreaterThan(0);
    expect(cityDefenders(game.state, CITY.hex).every((u) => u.owner === null)).toBe(true);
    expect(legendAt(game.state, CITY.hex)!.revealed).toBe(false);
    expect(dealingsAt(game.state, CITY.hex).spies).toEqual(['orden']);
    expect(game.state.rng).toEqual(e.rng);
  });

  it('con otro número no se descubre nada', () => {
    const game = until('CityScouted', (e) => !e.found, (g) => scout(g));
    expect(cityDefenders(game.state, CITY.hex)).toHaveLength(0);
    expect(dealingsAt(game.state, CITY.hex).spies).toEqual([]);
    expect(dealingsAt(game.state, CITY.hex).scouted).toEqual({ turn: 1, player: 'orden' });
  });

  it('solo una vez por turno y ciudad, aunque la explore otro, y no si está lejos o en el Básico', () => {
    const game = until('CityScouted', (e) => !e.found, (g) => scout(g));
    expect(rejection(game, scout(game))).toMatch(/ya se ha explorado este turno/);
    const other = run(game, { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: NEXT_TO });
    expect(rejection(other, { type: 'scoutCity', playerId: 'caos', unitId: unitsOf(other, 'caos', 'lord')[0]!.id, hex: CITY.hex })).toMatch(/ya se ha explorado este turno/);
    const next = run(game, { type: 'advanceTurn' });
    expect(dispatch(next, scout(next)).ok).toBe(true);
    const fresh = table(isItem);
    const far = run(fresh, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: FAR });
    expect(rejection(far, { type: 'scoutCity', playerId: 'orden', unitId: unitsOf(far, 'orden', 'lord').find((u) => u.hex.q === FAR.q)!.id, hex: CITY.hex })).toMatch(/junto a/);
    const basic = run(fresh, { type: 'setAdvanced', on: false });
    expect(rejection(basic, scout(basic))).toMatch(/del Avanzado/);
  });

  it('cualquier ficha explora, y el monstruo que sale no ataca al explorador', () => {
    const game = until('CityScouted', (e) => e.found, (g) => ({ type: 'scoutCity', playerId: 'orden', unitId: unitsOf(g, 'orden', 'man-light-infantry')[0]!.id, hex: CITY.hex }), isMonster);
    expect(cityDefenders(game.state, CITY.hex).some((u) => u.kind.startsWith('monster-'))).toBe(true);
    expect(unitsOf(game, 'orden')).toHaveLength(2);
  });

  it('una ciudad explorada no se ataca ese turno, pero sí el siguiente, y el ataque solo descubre la leyenda', () => {
    const game = until('CityScouted', (e) => e.found, (g) => scout(g));
    expect(rejection(game, { type: 'attackCity', hex: CITY.hex, attacker: 'orden' })).toMatch(/se ha explorado este turno/);
    const next = run(game, { type: 'advanceTurn' });
    const defendersBefore = cityDefenders(next.state, CITY.hex).map((u) => u.id);
    const attacked = run(next, { type: 'attackCity', hex: CITY.hex, attacker: 'orden' });
    expect(attacked.history.at(-1)!.map((e) => e.type)).toEqual(['LegendRevealed']);
    expect(cityDefenders(attacked.state, CITY.hex).map((u) => u.id)).toEqual(defendersBefore);
    expect(rejection(attacked, { type: 'attackCity', hex: CITY.hex, attacker: 'orden' })).toMatch(/ya han aparecido/);
  });

  it('la Túnica de los Ojos explora sin tirar, solo para un líder', () => {
    const neutral: Command[] = [{ type: 'joinPlayer', playerId: 'neutral', name: 'Neutral', alignment: 'neutral' }];
    let game: Game | null = null;
    for (let i = 0; i < 4000 && !game; i++) {
      const g = run(createGame(`ojos-${i}`), ...neutral, { type: 'setUpLegends', deals: [{ playerId: 'neutral', cities: 4 }], spots: [CITY.hex] });
      const legend = legendAt(g.state, CITY.hex);
      if (legend && legend.counter.kind !== 'monster') game = g;
    }
    const base = run(game!, { type: 'setAdvanced', on: true }, { type: 'placeUnit', owner: 'neutral', kind: 'lord', hex: NEXT_TO }, { type: 'placeUnit', owner: 'neutral', kind: 'dwarf-light-infantry', hex: NEXT_TO });
    // Una Túnica de los Ojos con el dado de la partida: la leyenda de un objeto que el jugador tiene se vuelve la túnica.
    const held = Object.values(base.state.legends).find((l) => l.place.at === 'player' && l.counter.kind === 'item')!;
    const event: GameEvent = { type: 'ItemIdentified', legendId: held.id, rolls: [1], item: keyOf('robe', 'REY', 'neutral'), rng: base.state.rng };
    const eyes = { history: [...base.history, [event]], state: applyEvent(base.state, event) };
    const leader = unitsOf(eyes, 'neutral', 'lord')[0]!;
    const soldier = unitsOf(eyes, 'neutral', 'dwarf-light-infantry')[0]!;
    const seen = run(eyes, { type: 'scoutCity', playerId: 'neutral', unitId: leader.id, hex: CITY.hex, legendId: held.id });
    const e = last(seen, 'CityScouted');
    expect(e.die).toBeUndefined();
    expect(e.found).toBe(true);
    expect(cityDefenders(seen.state, CITY.hex).length).toBeGreaterThan(0);
    expect(rejection(eyes, { type: 'scoutCity', playerId: 'neutral', unitId: soldier.id, hex: CITY.hex, legendId: held.id })).toMatch(/Túnica de los Ojos/);
  });
});

describe('regatear con una ciudad (regla 3)', () => {
  it('con un 1 la ciudad se une: sus defensas son del jugador, el líder entra y se queda la leyenda', () => {
    const game = until('CityBargained', (e) => e.outcome === 'join', (g) => bargain(g, [unitsOf(g, 'orden', 'man-light-infantry')[0]!.id]));
    const e = last(game, 'CityBargained');
    expect(e.die).toBe(1);
    expect(e.defenseDie! * CITY.value).toBe(e.strength);
    const mine = unitsOf(game, 'orden').filter((u) => unitType(u.kind)?.symbol === 'city-defense');
    expect(mine.reduce((n, u) => n + unitType(u.kind)!.attack, 0)).toBe(e.strength);
    expect(mine.every((u) => u.hex.q === CITY.hex.q && u.hex.r === CITY.hex.r)).toBe(true);
    expect(unitsOf(game, 'orden', 'lord')[0]!.hex).toEqual(CITY.hex);
    expect(unitsOf(game, 'orden', 'man-light-infantry')[0]!.hex).toEqual(CITY.hex);
    expect(game.state.control[`${CITY.hex.q},${CITY.hex.r}`]).toBe('orden');
    expect(legendAt(game.state, CITY.hex)).toBeUndefined();
    expect(game.history.at(-1)!.some((x) => x.type === 'LegendItemTaken' && x.playerId === 'orden')).toBe(true);
  });

  it('con un número se le paga la fuerza de sus defensas por lo que dice la tabla: las defensas desaparecen y el oro baja', () => {
    const game = until('CityBargained', (e) => e.outcome === 'pay', (g) => bargain(g));
    const e = last(game, 'CityBargained');
    expect(e.cost).toBe(bargainCost(e.strength, e.times!));
    expect(game.state.players.orden!.gold).toBe(500 - e.cost!);
    expect(cityDefenders(game.state, CITY.hex)).toHaveLength(0);
    expect(unitsOf(game, 'orden').some((u) => unitType(u.kind)?.symbol === 'city-defense')).toBe(false);
    expect(unitsOf(game, 'orden', 'lord')[0]!.hex).toEqual(CITY.hex);
    expect(game.state.control[`${CITY.hex.q},${CITY.hex.r}`]).toBe('orden');
  });

  it('con un 6 no hay trato: ni con esa ciudad otra vez, pero otro jugador puede probar', () => {
    const game = until('CityBargained', (e) => e.outcome === 'nodeal', (g) => bargain(g));
    expect(dealingsAt(game.state, CITY.hex).noDeal).toEqual(['orden']);
    expect(legendAt(game.state, CITY.hex)).toBeDefined();
    const later = run(game, { type: 'advanceTurn' }, { type: 'advanceTurn' });
    expect(rejection(later, bargain(later))).toMatch(/sin trato/);
    expect(bargainProblem(later.state, 'caos', lord(later).id, CITY.hex)).not.toMatch(/sin trato/);
  });

  it('con un monstruo no hay trato nunca, y no se sabe que lo hay', () => {
    const game = until('CityBargained', () => true, (g) => bargain(g), isMonster);
    const e = last(game, 'CityBargained');
    expect(e.outcome).toBe('nodeal');
    expect(legendAt(game.state, CITY.hex)!.revealed).toBe(false);
    expect(cityDefenders(game.state, CITY.hex)).toHaveLength(0);
  });

  it('si no hay con qué pagar, el trato no se cierra, y el regateo cuenta igual', () => {
    const game = until('CityBargained', (e) => e.outcome === 'broke', (g) => bargain(g), isItem, [{ type: 'adjustGold', playerId: 'orden', amount: -500, reason: 'prueba' }]);
    expect(game.state.players.orden!.gold).toBe(0);
    expect(legendAt(game.state, CITY.hex)).toBeDefined();
    expect(lord(game).hex).toEqual(NEXT_TO);
    expect(dealingsAt(game.state, CITY.hex).noDeal).toEqual([]);
    expect(rejection(game, bargain(game))).toMatch(/una vez por turno|este turno/);
  });

  it('un líder regatea una vez por turno, y no con la misma ciudad el turno siguiente', () => {
    const game = until('CityBargained', (e) => e.outcome === 'broke', (g) => bargain(g), isBlank, [{ type: 'adjustGold', playerId: 'orden', amount: -500, reason: 'prueba' }]);
    expect(rejection(game, bargain(game))).toMatch(/una vez por turno|este turno/);
    const next = run(game, { type: 'advanceTurn' });
    expect(rejection(next, bargain(next))).toMatch(/turno siguiente/);
    const after = run(next, { type: 'advanceTurn' });
    expect(dispatch(after, bargain(after)).ok).toBe(true);
  });

  it('no se regatea y se ataca el mismo turno, ni se explora y se regatea', () => {
    const fresh = table(isItem);
    const attacked = run(fresh, { type: 'attackCity', hex: CITY.hex, attacker: 'orden' });
    expect(rejection(attacked, bargain(attacked))).toMatch(/ya se ha atacado este turno/);
    const bargained = until('CityBargained', (e) => e.outcome === 'nodeal', (g) => bargain(g));
    expect(rejection(bargained, { type: 'attackCity', hex: CITY.hex, attacker: 'orden' })).toMatch(/regateado con/i);
    const scouted = until('CityScouted', () => true, (g) => scout(g));
    expect(rejection(scouted, bargain(scouted))).toMatch(/ya se ha explorado este turno/);
  });

  it('una ciudad explorada se regatea con la fuerza que se vio, no con otra tirada', () => {
    const scouted = until('CityScouted', (e) => e.found, (g) => scout(g));
    const strength = knownDefense(scouted.state, CITY.hex).strength;
    expect(strength).toBeGreaterThan(0);
    const next = run(scouted, { type: 'advanceTurn' });
    // Con otro dado en la tabla, la fuerza sale de las fichas que ya están.
    for (let i = 0; i < 40; i++) {
      const g = run(next, { type: 'adjustGold', playerId: 'orden', amount: i + 1, reason: 'prueba' });
      const result = dispatch(g, bargain(g));
      if (!result.ok) throw new Error(result.error);
      const e = result.events.find((x) => x.type === 'CityBargained')!;
      if (e.type !== 'CityBargained') continue;
      expect(e.strength).toBe(strength);
      expect(e.defenseDie).toBeUndefined();
      break;
    }
  });

  it('el líder tiene que estar junto a la ciudad, ser un líder del jugador y llevar solo fichas suyas del mismo hex', () => {
    const game = table(isItem);
    const soldier = unitsOf(game, 'orden', 'man-light-infantry')[0]!;
    expect(rejection(game, { type: 'bargainCity', playerId: 'orden', leaderId: soldier.id, hex: CITY.hex })).toMatch(/Solo un líder/);
    expect(rejection(game, { type: 'bargainCity', playerId: 'caos', leaderId: lord(game).id, hex: CITY.hex })).toMatch(/no es un líder de/);
    const far = run(game, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: FAR });
    expect(rejection(far, { type: 'bargainCity', playerId: 'orden', leaderId: unitsOf(far, 'orden', 'wizard')[0]!.id, hex: CITY.hex })).toMatch(/junto a/);
    const stray = run(game, { type: 'placeUnit', owner: 'orden', kind: 'man-bow', hex: FAR });
    expect(rejection(stray, bargain(stray, [unitsOf(stray, 'orden', 'man-bow')[0]!.id]))).toMatch(/no está con el líder/);
    expect(rejection(game, bargain(game, [lord(game).id]))).toMatch(/entra solo/);
  });

  it('las defensas de una ciudad que se une sufren la atrición de su nuevo dueño', () => {
    const game = until('CityBargained', (e) => e.outcome === 'join', (g) => bargain(g));
    const mine = unitsOf(game, 'orden').filter((u) => unitType(u.kind)?.symbol === 'city-defense');
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((u) => suffersAttrition(u, game.state.turn + 2))).toBe(true);
    expect(suffersAttrition({ ...mine[0]!, owner: null }, game.state.turn)).toBe(false);
  });
});

describe('las fases del árbitro', () => {
  it('se explora al acabar el movimiento y se regatea en la fase de leyendas, solo quien juega', () => {
    const game = run(table(isItem), { type: 'setMode', mode: 'referee' });
    expect(game.state.phase).toBe('move');
    expect(dispatch(game, scout(game)).ok).toBe(true);
    expect(rejection(game, bargain(game))).toMatch(/fase de leyendas/);
    const legends = run(game, { type: 'nextPhase' });
    expect(legends.state.phase).toBe('legends');
    expect(dispatch(legends, bargain(legends)).ok).toBe(true);
    const combat = run(legends, { type: 'nextPhase' });
    expect(rejection(combat, scout(combat))).toMatch(/al acabar el movimiento/);
    expect(rejection(combat, bargain(combat))).toMatch(/fase de leyendas/);
  });
});

describe('el fichero de la partida', () => {
  function roundTrip(game: Game) {
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 't', setupSteps: 0 })));
    return { file, read: parseGameFile(JSON.stringify(file)) };
  }

  it('rehace explorar y regatear', () => {
    const scouted = until('CityScouted', (e) => e.found, (g) => scout(g));
    const joined = until('CityBargained', (e) => e.outcome === 'join', (g) => bargain(g, [unitsOf(g, 'orden', 'man-light-infantry')[0]!.id]));
    const paid = until('CityBargained', (e) => e.outcome === 'pay', (g) => bargain(g));
    for (const game of [scouted, joined, paid]) {
      const { read } = roundTrip(game);
      expect(read.ok).toBe(true);
      if (read.ok) expect(JSON.stringify(read.game.state)).toBe(JSON.stringify(game.state));
    }
  });

  it('rechaza un regateo o una exploración con el dado retocado, o con un resultado que no sale de la tabla', () => {
    const joined = until('CityBargained', (e) => e.outcome === 'join', (g) => bargain(g));
    const scouted = until('CityScouted', (e) => e.found, (g) => scout(g));
    const forge = (game: Game, change: (e: GameEvent) => GameEvent) => {
      const { file } = roundTrip(game);
      file.history[file.history.length - 1] = file.history[file.history.length - 1].map(change);
      return parseGameFile(JSON.stringify(file));
    };
    expect(forge(joined, (e) => (e.type === 'CityBargained' ? { ...e, die: 2 } : e)).ok).toBe(false);
    expect(forge(joined, (e) => (e.type === 'CityBargained' ? { ...e, outcome: 'pay', times: 1, cost: 1 } : e)).ok).toBe(false);
    expect(forge(joined, (e) => (e.type === 'CityBargained' ? { ...e, level: 12 } : e)).ok).toBe(false);
    expect(forge(scouted, (e) => (e.type === 'CityScouted' ? { ...e, die: 2, found: true } : e)).ok).toBe(false);
    expect(forge(scouted, (e) => {
      if (e.type !== 'CityScouted') return e;
      const { die: _die, ...withoutDie } = e;
      return withoutDie;
    }).ok).toBe(false);
  });

  it('las ciudades que se unen y las que no, y lo que se explora, son lo mismo tras cargar', () => {
    const game = until('CityBargained', (e) => e.outcome === 'nodeal', (g) => bargain(g));
    const read = roundTrip(game).read;
    expect(read.ok && read.game.state.dealings).toEqual(game.state.dealings);
  });
});
