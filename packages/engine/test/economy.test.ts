import { describe, expect, it } from 'vitest';
import {
  ATTRITION_PERCENT,
  attritionLoss,
  attritionPercent,
  attritionPool,
  controlSuggestions,
  hiringCities,
  incomeOf,
  regularUnitsFor,
  searchGrounds,
  searchSucceeds,
  specialsFor,
} from '../src/economy.ts';
import type { Command } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, undo, type Game } from '../src/game.ts';
import { fromOffset, toOffset, type Hex } from '../src/hex.ts';
import { mapTerrainFromFile, type MapTerrain, type TerrainFile } from '../src/movement.ts';
import { placeById } from '../src/places.ts';
import { rollDie, seedRng } from '../src/rng.ts';
import { unitType } from '../src/units.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

function rejection(game: Game, command: Command): string {
  const result = dispatch(game, command);
  if (result.ok) throw new Error(`Se esperaba un rechazo de ${command.type}`);
  return result.error;
}

const advance = (game: Game, turns: number): Game => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));

const LAVIDIAN = placeById('lavidian').hex;
const DELVOR = placeById('delvor').hex;

/** Orden en Delvor y Caos en Lavidian, cada uno con sus ciudades y pueblos del estreno. */
function table(seed = 'economia'): Game {
  const empires = [
    { id: 'orden', name: 'Orden', alignment: 'order' as const, empire: 2 },
    { id: 'caos', name: 'Caos', alignment: 'chaos' as const, empire: 1 },
  ];
  let game = createGame(seed);
  for (const side of empires) game = run(game, { type: 'joinPlayer', playerId: side.id, name: side.name, alignment: side.alignment });
  const places = ['delvor', 'neurg', 'westend', 'rosenburg', 'pueblo-c', 'pueblo-d', 'pueblo-f', 'lavidian', 'hell', 'gelken', 'tenmor', 'pueblo-a', 'pueblo-b'];
  return run(game, {
    type: 'setControl',
    places: places.map((id) => ({ hex: placeById(id).hex, owner: placeById(id).empire === 2 ? 'orden' : 'caos' })),
  });
}

const withUnits = (game: Game, owner: string, hex: Hex, ...kinds: string[]): Game =>
  run(game, ...kinds.map((kind): Command => ({ type: 'placeUnit', owner, kind, hex })));

/** Primera semilla cuyo primer dado cumple la condición, para probar tiradas sin depender de la suerte. */
function seedWhere(ok: (die: number) => boolean): string {
  for (let i = 0; i < 500; i++) {
    const seed = `semilla-${i}`;
    if (ok(rollDie(seedRng(seed))[0])) return seed;
  }
  throw new Error('No hay semilla con ese dado');
}

describe('atrición (regla 14)', () => {
  it('la tabla va del 30 % con un 1 al 5 % con un 6', () => {
    expect(ATTRITION_PERCENT).toEqual([30, 25, 20, 15, 10, 5]);
    expect(attritionPercent(4)).toBe(15);
    expect(() => attritionPercent(7)).toThrow();
  });

  it('reproduce los ejemplos del reglamento', () => {
    // 43 unidades y un 4 (15 %): 6,45, que redondea a 6.
    expect(attritionLoss(43, 4)).toBe(6);
    // 16 unidades y un 25 % (un 2): 4.
    expect(attritionLoss(16, 2)).toBe(4);
  });

  it('redondea normalmente: el medio exacto sube', () => {
    expect(attritionLoss(10, 2)).toBe(3); // 2,5
    expect(attritionLoss(10, 5)).toBe(1); // 1
    expect(attritionLoss(3, 6)).toBe(0); // 0,15
    expect(attritionLoss(0, 1)).toBe(0);
  });

  it('no cuentan los líderes, las unidades especiales, las flotas ni lo recién contratado', () => {
    let game = withUnits(table(), 'caos', LAVIDIAN, 'lord', 'wizard', 'man-light-infantry', 'orc-bow', 'troll', 'dragon-red', 'transport-fleet');
    game = advance(game, 5);
    expect(attritionPool(game.state, 'caos').map((u) => u.kind).sort()).toEqual(['man-light-infantry', 'orc-bow']);
    // Una ficha contratada este turno tampoco cuenta.
    game = run(game, { type: 'adjustGold', playerId: 'caos', amount: 20 }, { type: 'hireUnits', playerId: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN });
    expect(attritionPool(game.state, 'caos')).toHaveLength(2);
    // Y al turno siguiente ya cuenta.
    expect(attritionPool(advance(game, 1).state, 'caos')).toHaveLength(3);
  });

  it('se tira en los turnos 6, 12 y 18, una vez por jugador', () => {
    const game = withUnits(table(), 'caos', LAVIDIAN, 'man-light-infantry', 'man-light-infantry');
    expect(rejection(game, { type: 'rollAttrition', playerId: 'caos' })).toMatch(/no es de atrición/);
    expect(rejection(advance(game, 4), { type: 'rollAttrition', playerId: 'caos' })).toMatch(/no es de atrición/);
    const sixth = advance(game, 5);
    const rolled = run(sixth, { type: 'rollAttrition', playerId: 'caos' });
    expect(rejection(rolled, { type: 'rollAttrition', playerId: 'caos' })).toMatch(/ya ha tirado/);
    expect(rejection(sixth, { type: 'rollAttrition', playerId: 'nadie' })).toMatch(/No hay ningún jugador/);
    // Cada jugador tira por separado, y el turno 12 vuelve a tocar.
    expect(() => run(rolled, { type: 'rollAttrition', playerId: 'orden' })).not.toThrow();
    expect(() => run(advance(rolled, 6), { type: 'rollAttrition', playerId: 'caos' })).not.toThrow();
  });

  it('el dado fija cuántas fichas caen y el jugador elige cuáles', () => {
    const seed = seedWhere((d) => d === 2); // 25 %
    let game = run(
      createGame(seed),
      { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
      ...Array.from({ length: 8 }, (): Command => ({ type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN })),
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: LAVIDIAN },
      ...Array.from({ length: 5 }, (): Command => ({ type: 'advanceTurn' })),
      { type: 'rollAttrition', playerId: 'caos' },
    );
    expect(game.state.attrition.caos).toMatchObject({ turn: 6, die: 2, loss: 2, removed: 0 });

    const infantry = Object.values(game.state.units).filter((u) => u.kind === 'man-light-infantry').map((u) => u.id);
    const lord = Object.values(game.state.units).find((u) => u.kind === 'lord')!.id;
    expect(rejection(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [infantry[0]!] })).toMatch(/tiene que perder 2/);
    expect(rejection(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [infantry[0]!, infantry[0]!] })).toMatch(/dos veces/);
    expect(rejection(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [infantry[0]!, lord] })).toMatch(/ni líderes/);

    const done = run(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [infantry[0]!, infantry[1]!] });
    expect(Object.keys(done.state.units)).toHaveLength(7);
    expect(done.state.attrition.caos!.removed).toBe(2);
    expect(rejection(done, { type: 'applyAttrition', playerId: 'caos', unitIds: [infantry[2]!, infantry[3]!] })).toMatch(/ya ha perdido/);
    // Deshacer quita la tirada, y repetirla da lo mismo.
    const undone = undo(game, 1);
    expect(undone.state.attrition).toEqual({});
    expect(run(undone, { type: 'rollAttrition', playerId: 'caos' }).state.attrition.caos).toEqual(game.state.attrition.caos);
  });

  it('sin tirada previa no se quitan fichas por atrición', () => {
    const game = advance(withUnits(table(), 'caos', LAVIDIAN, 'man-light-infantry'), 5);
    const id = Object.keys(game.state.units)[0]!;
    expect(rejection(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [id] })).toMatch(/aún no ha tirado/);
  });

  it('con pocas tropas el dado puede no quitar nada', () => {
    const seed = seedWhere((d) => d === 6); // 5 %
    const game = run(
      createGame(seed),
      { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN },
      ...Array.from({ length: 5 }, (): Command => ({ type: 'advanceTurn' })),
      { type: 'rollAttrition', playerId: 'caos' },
    );
    expect(game.state.attrition.caos).toMatchObject({ loss: 0, removed: 0 });
    expect(rejection(game, { type: 'applyAttrition', playerId: 'caos', unitIds: [] })).toMatch(/ya ha perdido/);
  });
});

describe('ingresos (reglas 17 y 18)', () => {
  it('suman el valor de las ciudades y pueblos que controla (ejemplo 4+4+5+1 de la regla 17)', () => {
    const game = run(createGame('regla-17'), { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'order' }, {
      type: 'setControl',
      places: ['hell', 'neurg', 'gelken', 'pueblo-a'].map((id) => ({ hex: placeById(id).hex, owner: 'a' })),
    });
    const income = incomeOf(game.state, 'a');
    expect(income.total).toBe(14);
    expect(income.places.map((p) => p.value)).toEqual([5, 4, 4, 1]);
  });

  it('cada imperio del estreno da 20 GT al mes', () => {
    const game = table();
    expect(incomeOf(game.state, 'orden').total).toBe(20);
    expect(incomeOf(game.state, 'caos').total).toBe(20);
  });

  it('se cobran al acabar el mes, una vez, y suben el oro', () => {
    let game = table();
    expect(rejection(game, { type: 'collectIncome', playerId: 'orden' })).toMatch(/al acabar el mes/);
    game = advance(game, 1); // turno 2 cierra Bluebird
    game = run(game, { type: 'collectIncome', playerId: 'orden' });
    expect(game.state.players.orden!.gold).toBe(20);
    expect(game.history.at(-1)).toEqual([{ type: 'IncomeCollected', playerId: 'orden', amount: 20, placeIds: expect.any(Array) }]);
    expect(rejection(game, { type: 'collectIncome', playerId: 'orden' })).toMatch(/ya ha cobrado/);
    // El otro jugador cobra aparte, y el mes siguiente se vuelve a cobrar.
    game = run(game, { type: 'collectIncome', playerId: 'caos' });
    game = advance(game, 1);
    expect(rejection(game, { type: 'collectIncome', playerId: 'orden' })).toMatch(/al acabar el mes/);
    game = run(advance(game, 1), { type: 'collectIncome', playerId: 'orden' });
    expect(game.state.players.orden!.gold).toBe(40);
  });

  it('sin ciudades ni pueblos no hay ingresos', () => {
    const game = advance(run(createGame('pobre'), { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'order' }), 1);
    expect(rejection(game, { type: 'collectIncome', playerId: 'a' })).toMatch(/no controla/);
  });

  it('las ruinas no dan ingresos ni se apunta su control', () => {
    const game = table();
    expect(rejection(game, { type: 'setControl', places: [{ hex: placeById('ruinas-oeste').hex, owner: 'orden' }] })).toMatch(/ciudades y pueblos/);
    expect(rejection(game, { type: 'setControl', places: [{ hex: { q: 0, r: 0 }, owner: 'orden' }] })).toMatch(/ciudades y pueblos/);
    expect(rejection(game, { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }] })).toMatch(/Ya estaba/);
    expect(rejection(game, { type: 'setControl', places: [{ hex: DELVOR, owner: 'otro' }] })).toMatch(/No hay ningún jugador/);
  });

  it('perder una ciudad quita su ingreso; dejarla sin dueño también', () => {
    let game = table();
    game = run(game, { type: 'setControl', places: [{ hex: placeById('neurg').hex, owner: 'caos' }, { hex: placeById('westend').hex, owner: null }] });
    expect(incomeOf(game.state, 'orden').total).toBe(20 - 4 - 5);
    expect(incomeOf(game.state, 'caos').total).toBe(20 + 4);
  });

  it('propone el control de las ciudades donde hay fichas de otro', () => {
    let game = table();
    expect(controlSuggestions(game.state)).toEqual([]);
    game = withUnits(game, 'caos', placeById('neurg').hex, 'man-light-infantry');
    const [change] = controlSuggestions(game.state);
    expect(change).toMatchObject({ from: 'orden', to: 'caos' });
    expect(change!.place.id).toBe('neurg');
    // Un lugar libre ocupado también se propone; las ruinas, no.
    game = withUnits(game, 'orden', placeById('staberstar').hex, 'man-light-infantry');
    game = withUnits(game, 'orden', placeById('ruinas-oeste').hex, 'man-light-infantry');
    expect(controlSuggestions(game.state).map((c) => c.place.id).sort()).toEqual(['neurg', 'staberstar']);
  });
});

describe('contratación (regla 13)', () => {
  it('cobra el coste: ejemplo de la regla 13a, dos de caballería pesada y una de infantería ligera orca por 23 GT', () => {
    let game = run(table(), { type: 'adjustGold', playerId: 'caos', amount: 24 });
    game = run(game, { type: 'hireUnits', playerId: 'caos', kind: 'man-heavy-horse', hex: LAVIDIAN, count: 2 }, { type: 'hireUnits', playerId: 'caos', kind: 'orc-light-infantry', hex: LAVIDIAN });
    expect(game.state.players.caos!.gold).toBe(1);
    expect(Object.values(game.state.units).map((u) => u.kind).sort()).toEqual(['man-heavy-horse', 'man-heavy-horse', 'orc-light-infantry']);
    expect(Object.values(game.state.units).every((u) => u.hiredTurn === 1)).toBe(true);
  });

  it('una orden de varias fichas es un solo paso del historial', () => {
    const game = run(table(), { type: 'adjustGold', playerId: 'orden', amount: 100 });
    const hired = run(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR, count: 3 });
    expect(hired.history.length).toBe(game.history.length + 1);
    expect(hired.state.players.orden!.gold).toBe(88);
  });

  it('solo se contrata lo del propio alineamiento (regla 13c)', () => {
    const game = run(table(), { type: 'adjustGold', playerId: 'orden', amount: 100 }, { type: 'adjustGold', playerId: 'caos', amount: 100 });
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'orc-light-infantry', hex: DELVOR })).toMatch(/no es de su alineamiento/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'caos', kind: 'elf-infantry', hex: LAVIDIAN })).toMatch(/no es de su alineamiento/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'caos', kind: 'dwarf-light-infantry', hex: LAVIDIAN })).toMatch(/no es de su alineamiento/);
    expect(regularUnitsFor('chaos').map((t) => t.id)).toContain('orc-heavy-infantry');
    expect(regularUnitsFor('order').map((t) => t.id)).not.toContain('troll');
  });

  it('solo en ciudades que controla, no en pueblos ni en ciudades ajenas', () => {
    const game = run(table(), { type: 'adjustGold', playerId: 'orden', amount: 100 });
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-bow', hex: LAVIDIAN })).toMatch(/no es de Orden/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-bow', hex: placeById('pueblo-c').hex })).toMatch(/en una ciudad/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-bow', hex: { q: 3, r: 3 } })).toMatch(/en una ciudad/);
    expect(hiringCities(game.state, 'orden').map((p) => p.id).sort()).toEqual(['delvor', 'neurg', 'rosenburg', 'westend']);
  });

  it('exige tener el oro y rechaza lo que no se contrata así', () => {
    const game = run(table(), { type: 'adjustGold', playerId: 'orden', amount: 9 });
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-heavy-horse', hex: DELVOR })).toMatch(/tiene 9 GT y harían falta 10/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'ent', hex: DELVOR })).toMatch(/unidad especial/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'lord', hex: DELVOR })).toMatch(/no se contrata/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-bow', hex: DELVOR, count: 0 })).toMatch(/de 1 a 20/);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'pegaso', hex: DELVOR })).toMatch(/desconocido/);
  });
});

describe('unidades especiales (reglas 13a.1 y 13a.2)', () => {
  const MOUNTAIN_HEX: Hex = { q: 5, r: 5 };

  /** Caos con un Lord en una montaña, con una semilla cuyo primer dado cumple la condición. */
  const chaosLord = (die: (d: number) => boolean, gold = 100): Game =>
    run(
      createGame(seedWhere(die)),
      { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
      { type: 'adjustGold', playerId: 'caos', amount: gold },
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: MOUNTAIN_HEX },
    );

  it('cada unidad se encuentra en su terreno con su dado (UCT)', () => {
    expect(searchSucceeds('ent', 1)).toBe(true);
    expect(searchSucceeds('ent', 2)).toBe(false);
    expect(searchSucceeds('troll', 2)).toBe(true);
    expect(searchSucceeds('dragon-red', 3)).toBe(false);
    expect(searchSucceeds('lord', 1)).toBe(false);
  });

  it('un 1 o un 2 encuentra un troll bajo un puente; con otro número, no', () => {
    const found = run(chaosLord((d) => d <= 2), { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'bridge' });
    expect(found.state.searches.u1).toMatchObject({ kind: 'troll', found: true, hired: false, price: null });
    const missed = run(chaosLord((d) => d >= 3), { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'bridge' });
    expect(missed.state.searches.u1).toMatchObject({ found: false });
    expect(rejection(missed, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/no ha encontrado/);
  });

  it('solo un líder busca, solo lo de su alineamiento y solo en el terreno que toca', () => {
    const game = chaosLord(() => true);
    expect(rejection(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'woods' })).toMatch(/se busca en un hex con puente/);
    expect(rejection(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'ent', ground: 'woods' })).toMatch(/no es de su alineamiento/);
    expect(rejection(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'man-bow', ground: 'woods' })).toMatch(/No es una unidad especial/);
    const withTroops = run(game, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: MOUNTAIN_HEX });
    expect(rejection(withTroops, { type: 'searchSpecial', leaderId: 'u2', kind: 'troll', ground: 'bridge' })).toMatch(/Solo un Lord o un Wizard/);
  });

  it('un líder intenta un solo tipo por fase de contratación, y otro turno puede volver a intentarlo', () => {
    let game = run(chaosLord((d) => d >= 3), { type: 'searchSpecial', leaderId: 'u1', kind: 'skorre', ground: 'mountain' });
    expect(rejection(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'skorre', ground: 'mountain' })).toMatch(/ya ha buscado/);
    expect(rejection(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'dragon-red', ground: 'mountain' })).toMatch(/ya ha buscado/);
    game = advance(game, 1);
    expect(() => run(game, { type: 'searchSpecial', leaderId: 'u1', kind: 'dragon-red', ground: 'mountain' })).not.toThrow();
  });

  it('contrata un troll por 10 GT y aparece en el hex del líder, sin sufrir la atrición de ese turno', () => {
    let game = run(chaosLord((d) => d <= 2), { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'bridge' });
    game = run(game, { type: 'hireSpecial', leaderId: 'u1' });
    const troll = Object.values(game.state.units).find((u) => u.kind === 'troll')!;
    expect(troll).toMatchObject({ owner: 'caos', hex: MOUNTAIN_HEX, hiredTurn: 1 });
    expect(game.state.players.caos!.gold).toBe(90);
    expect(game.state.searches.u1!.hired).toBe(true);
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/no ha encontrado/);
    expect(attritionPool(game.state, 'caos')).toEqual([]);
  });

  it('los ents no cuestan nada y solo salen con un 1 (Orden)', () => {
    const seed = seedWhere((d) => d === 1);
    let game = run(
      createGame(seed),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: MOUNTAIN_HEX },
      { type: 'searchSpecial', leaderId: 'u1', kind: 'ent', ground: 'woods' },
      { type: 'hireSpecial', leaderId: 'u1' },
    );
    expect(Object.values(game.state.units).map((u) => u.kind)).toEqual(['wizard', 'ent']);
    expect(game.state.players.orden!.gold).toBe(0);
    game = advance(game, 1);
    expect(game.state.searches.u1!.hired).toBe(true);
    const lost = seedWhere((d) => d === 2);
    expect(run(run(createGame(lost), { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' }, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: MOUNTAIN_HEX }), { type: 'searchSpecial', leaderId: 'u1', kind: 'ent', ground: 'woods' }).state.searches.u1!.found).toBe(false);
  });

  it('no se contrata sin oro suficiente', () => {
    const game = run(chaosLord((d) => d <= 2, 9), { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'bridge' });
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/tiene 9 GT y trolls piden 10/);
  });

  it('un dragón pide 10 GT por un dado y se paga con oro', () => {
    let game = run(chaosLord((d) => d <= 2), { type: 'searchSpecial', leaderId: 'u1', kind: 'dragon-red', ground: 'mountain' });
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/Tira primero el precio/);
    game = run(game, { type: 'rollDragonPrice', leaderId: 'u1' });
    const price = game.state.searches.u1!.price!;
    expect(price).toBeGreaterThanOrEqual(10);
    expect(price).toBeLessThanOrEqual(60);
    expect(price % 10).toBe(0);
    expect(rejection(game, { type: 'rollDragonPrice', leaderId: 'u1' })).toMatch(/ya ha dicho/);
    game = run(game, { type: 'hireSpecial', leaderId: 'u1' });
    expect(game.state.players.caos!.gold).toBe(100 - price);
    expect(Object.values(game.state.units).some((u) => u.kind === 'dragon-red')).toBe(true);
  });

  it('un dragón no se contrata si no hay oro para su precio, y desaparece al pasar el turno', () => {
    let game = run(chaosLord((d) => d <= 2, 5), { type: 'searchSpecial', leaderId: 'u1', kind: 'dragon-red', ground: 'mountain' }, { type: 'rollDragonPrice', leaderId: 'u1' });
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/piden/);
    game = advance(game, 1);
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1' })).toMatch(/no ha encontrado/);
    expect(rejection(game, { type: 'rollDragonPrice', leaderId: 'u1' })).toMatch(/ningún dragón/);
  });

  it('un dragón también se paga con cualquier objeto mágico, que sale de la partida', () => {
    // Una semilla en la que el reparto dé un objeto a Caos y la búsqueda de dragones verdes salga bien.
    for (let i = 0; i < 500; i++) {
      const dealt = run(
        createGame(`objeto-${i}`),
        { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
        { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: MOUNTAIN_HEX },
        { type: 'setUpLegends', deals: [{ playerId: 'caos', cities: 4 }], spots: [] },
      );
      const item = Object.values(dealt.state.legends).find((l) => l.place.at === 'player');
      const searched = dispatch(dealt, { type: 'searchSpecial', leaderId: 'u1', kind: 'dragon-green', ground: 'woods' });
      if (!item || !searched.ok || !searched.game.state.searches.u1!.found) continue;

      let game = searched.game;
      expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1', item: 'L99' })).toMatch(/no tiene ese objeto/);
      game = run(game, { type: 'hireSpecial', leaderId: 'u1', item: item.id });
      expect(game.state.legends[item.id]!.place).toEqual({ at: 'removed' });
      expect(Object.values(game.state.units).some((u) => u.kind === 'dragon-green')).toBe(true);
      expect(game.state.players.caos!.gold).toBe(0);
      return;
    }
    throw new Error('Ninguna semilla dio un objeto y un dragón');
  });

  it('solo los dragones se pagan con un objeto', () => {
    const game = run(chaosLord((d) => d <= 2), { type: 'searchSpecial', leaderId: 'u1', kind: 'troll', ground: 'bridge' });
    expect(rejection(game, { type: 'hireSpecial', leaderId: 'u1', item: 'x' })).toMatch(/Solo los dragones/);
  });
});

describe('dónde se busca', () => {
  const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
  const file = (rows: string[], extra: Partial<TerrainFile> = {}): MapTerrain =>
    mapTerrainFromFile(
      { version: 1, legend: { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp' }, rows, cities: [], coast: [], rivers: [], roads: [], trails: [], cliffs: [], ...extra },
      'odd-q',
    );

  it('bosque, montaña, pantano y desierto valen por sí mismos', () => {
    const map = file(['cwmsd']);
    expect(searchGrounds(map, C(0, 0))).toEqual([]);
    expect(searchGrounds(map, C(1, 0))).toEqual(['woods']);
    expect(searchGrounds(map, C(2, 0))).toEqual(['mountain']);
    expect(searchGrounds(map, C(3, 0))).toEqual(['swamp']);
    expect(searchGrounds(map, C(4, 0))).toEqual(['desert']);
  });

  it('un puente es un río con carretera o camino encima', () => {
    const rows = ['cccc', 'cccc'];
    const river = [[1, 0, 2, 0]];
    expect(searchGrounds(file(rows, { rivers: river }), C(1, 0))).toEqual([]);
    expect(searchGrounds(file(rows, { rivers: river, roads: river }), C(1, 0))).toEqual(['bridge']);
    expect(searchGrounds(file(rows, { rivers: river, trails: river }), C(2, 0))).toEqual(['bridge']);
  });

  it('el puente de una ciudad o de un pueblo no sirve (regla 13a.1.5)', () => {
    for (const h of [placeById('delvor').hex, placeById('pueblo-c').hex]) {
      const here = toOffset(h, 'odd-q');
      const next = toOffset({ q: h.q + 1, r: h.r }, 'odd-q');
      const side = [[here.col, here.row, next.col, next.row]];
      const map = mapTerrainFromFile({ version: 1, legend: {}, rows: [], cities: [], coast: [], rivers: side, roads: side, trails: [], cliffs: [] }, 'odd-q');
      expect(searchGrounds(map, h)).toEqual([]);
    }
  });

  it('cada alineamiento ve solo sus especiales en ese terreno', () => {
    expect(specialsFor('order', ['woods']).map((t) => t.id).sort()).toEqual(['dragon-silver', 'ent']);
    expect(specialsFor('chaos', ['mountain']).map((t) => t.id).sort()).toEqual(['dragon-red', 'skorre']);
    expect(specialsFor('order', ['mountain']).map((t) => t.id).sort()).toEqual(['dragon-gold', 'roc']);
    expect(specialsFor('chaos', ['bridge']).map((t) => t.id)).toEqual(['troll']);
    expect(specialsFor('chaos', ['swamp', 'desert']).map((t) => t.id).sort()).toEqual(['dragon-black', 'dragon-purple']);
    expect(specialsFor('neutral', ['mountain']).map((t) => t.id).sort()).toEqual(['giant', 'narque']);
    expect(specialsFor('order', [])).toEqual([]);
  });

  it('todas las unidades especiales del catálogo tienen dónde buscarlas', () => {
    for (const grounds of [['woods'], ['mountain'], ['swamp'], ['desert'], ['bridge']] as const) {
      for (const alignment of ['order', 'neutral', 'chaos'] as const) specialsFor(alignment, grounds);
    }
    const all = ['order', 'neutral', 'chaos'].flatMap((a) => specialsFor(a as 'order', ['woods', 'mountain', 'swamp', 'desert', 'bridge']));
    expect(all.map((t) => t.id).sort()).toEqual(
      ['dragon-black', 'dragon-gold', 'dragon-green', 'dragon-purple', 'dragon-red', 'dragon-silver', 'ent', 'giant', 'narque', 'roc', 'skorre', 'troll'].sort(),
    );
    expect(all.every((t) => unitType(t.id)?.special)).toBe(true);
  });
});

describe('fichero de partida', () => {
  const played = (): Game => {
    const seed = seedWhere((d) => d === 3);
    let game = run(
      createGame(seed),
      { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
      { type: 'setControl', places: [{ hex: LAVIDIAN, owner: 'caos' }] },
      ...Array.from({ length: 6 }, (): Command => ({ type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN })),
      { type: 'advanceTurn' },
      { type: 'collectIncome', playerId: 'caos' },
      { type: 'hireUnits', playerId: 'caos', kind: 'orc-light-infantry', hex: LAVIDIAN, count: 2 },
      ...Array.from({ length: 4 }, (): Command => ({ type: 'advanceTurn' })),
      { type: 'rollAttrition', playerId: 'caos' },
    );
    const ids = Object.values(game.state.units).filter((u) => u.kind === 'man-light-infantry').map((u) => u.id);
    game = run(game, { type: 'applyAttrition', playerId: 'caos', unitIds: ids.slice(0, game.state.attrition.caos!.loss) });
    return game;
  };

  it('guarda y lee la economía entera, y rehace el mismo estado', () => {
    const game = played();
    const text = JSON.stringify(toGameFile(game, { name: 'prueba', setupSteps: 0 }));
    const read = parseGameFile(text);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
  });

  const tampered = (change: (history: any[][]) => void): string => {
    const file = JSON.parse(JSON.stringify(toGameFile(played(), { name: 'prueba', setupSteps: 0 })));
    change(file.history);
    return JSON.stringify(file);
  };
  const find = (history: any[][], type: string) => history.flatMap((entry) => entry).find((e) => e.type === type);

  it('rechaza ingresos retocados', () => {
    const result = parseGameFile(tampered((h) => (find(h, 'IncomeCollected').amount += 10)));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('no sale del dado') });
  });

  it('rechaza una atrición con el dado o las bajas retocadas', () => {
    expect(parseGameFile(tampered((h) => (find(h, 'AttritionRolled').die = 6)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((h) => (find(h, 'AttritionRolled').loss += 1)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((h) => h.push([{ type: 'UnitRemoved', unitId: 'u2', reason: 'atrición' }])))).toMatchObject({ ok: false });
  });

  it('rechaza una baja por atrición que el dado no pidió', () => {
    const survivor = Object.keys(played().state.units)[0]!;
    const result = parseGameFile(tampered((h) => h.push([{ type: 'UnitRemoved', unitId: survivor, reason: 'attrition' }])));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Atrición que no toca') });
  });

  it('rechaza ingresos cobrados dos veces en un turno o fuera de mes', () => {
    const copy = (h: any[][], at: (original: number) => number) => {
      const original = h.findIndex((entry) => entry.some((e) => e.type === 'IncomeCollected'));
      h.splice(at(original), 0, JSON.parse(JSON.stringify(h[original])));
    };
    expect(parseGameFile(tampered((h) => copy(h, (i) => i + 1)))).toMatchObject({ ok: false, error: expect.stringContaining('cobrados dos veces') });
    expect(parseGameFile(tampered((h) => copy(h, (i) => i - 1)))).toMatchObject({ ok: false, error: expect.stringContaining('no cierra el mes') });
  });

  it('rechaza el control de algo que no es una ciudad ni un pueblo', () => {
    const result = parseGameFile(tampered((h) => (find(h, 'PlaceControlled').hex = { q: 0, r: 0 })));
    expect(result.ok).toBe(false);
  });
});
