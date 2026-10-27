import { describe, expect, it } from 'vitest';
import { battleOdds, canAttackFrom, possibleAttackers, rebellionBattle } from '../src/battle.ts';
import { turnInfo } from '../src/calendar.ts';
import { incomeOf } from '../src/economy.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { phasesFor } from '../src/flow.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { hexKey, type Hex } from '../src/hex.ts';
import { mapTerrainFromFile, blockedFor, type TerrainFile } from '../src/movement.ts';
import { placeById } from '../src/places.ts';
import { garrisonAt, isRebelHeld, rebelPlacement, rebelsAt, rebelUnits, taxMultiplier, taxOutcome, taxOutcomeText, taxProblem, taxRow, taxableCities } from '../src/taxes.ts';
import { WORLD } from '../src/world.ts';
import { ids } from './helpers.ts';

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

const DELVOR = placeById('delvor').hex;
const NEURG = placeById('neurg').hex;
const VILLAGE = placeById('pueblo-c').hex;
const VALUE = placeById('delvor').value;

/** Orden controla Delvor (valor 6) en el Avanzado, en el turno 2, que acaba el mes. */
function month(seed: string, ...extra: Command[]): Game {
  return run(
    createGame(seed),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }, { hex: NEURG, owner: 'orden' }, { hex: VILLAGE, owner: 'orden' }] },
    { type: 'setAdvanced', on: true },
    { type: 'advanceTurn' },
    ...extra,
  );
}

const tax = (stated: 2 | 3, hex: Hex = DELVOR): Extract<Command, { type: 'taxCity' }> => ({ type: 'taxCity', playerId: 'orden', hex, stated });
const taxed = (game: Game): Extract<GameEvent, { type: 'CityTaxed' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'CityTaxed');
  if (!e || e.type !== 'CityTaxed') throw new Error('Falta el cobro de impuestos');
  return e;
};

/** Prueba semillas hasta que el impuesto dé lo que se pide: los dados salen del dado de la partida. */
function until(stated: 2 | 3, accept: (e: Extract<GameEvent, { type: 'CityTaxed' }>) => boolean, extra: Command[] = []): Game {
  for (let i = 0; i < 400; i++) {
    const game = month(`impuestos-${stated}-${i}`, ...extra);
    const result = dispatch(game, tax(stated));
    if (!result.ok) throw new Error(result.error);
    if (accept(taxed(result.game))) return result.game;
  }
  throw new Error('Ninguna semilla dio ese resultado');
}

describe('la tabla de impuestos y rebeliones (hoja de tablas)', () => {
  it('es la de la hoja: doble y triple, con sus asteriscos', () => {
    expect(taxRow(2).map(taxOutcomeText)).toEqual(['x2', 'x2', 'x2*', 'x1*', 'x1*', 'x1*']);
    expect(taxRow(3).map(taxOutcomeText)).toEqual(['x3', 'x3*', 'x1*', 'x1*', 'x1*', 'x0*']);
    expect(taxOutcome(3, 6)).toEqual({ times: 0, rebellion: true });
    expect(() => taxOutcome(2, 7)).toThrow();
  });

  it('las fichas rebeldes son las defensas de ciudad más grandes posibles', () => {
    expect(rebelUnits(5)).toEqual(['city-defense-4', 'city-defense-1']);
    expect(rebelUnits(30)).toEqual([...Array(7).fill('city-defense-4'), 'city-defense-2']);
    expect(rebelUnits(0)).toEqual([]);
  });

  it('las fases del turno llevan los impuestos, solo en el Avanzado y al acabar el mes', () => {
    expect(phasesFor(2)).toEqual(['move', 'legends', 'combat', 'hire']);
    expect(phasesFor(2, true)).toEqual(['move', 'legends', 'combat', 'tax', 'hire']);
    expect(phasesFor(1, true)).toEqual(['move', 'legends', 'combat', 'hire']);
    expect(phasesFor(6, true)).toEqual(['move', 'legends', 'combat', 'attrition', 'tax', 'hire']);
  });
});

describe('cobrar impuestos extra a una ciudad', () => {
  it('con un buen dado cobra el doble o el triple en los ingresos del mes, y la ciudad vuelve a lo normal al mes siguiente', () => {
    const game = until(2, (e) => e.times === 2 && !e.rebellion);
    expect(taxMultiplier(game.state, DELVOR)).toBe(2);
    expect(incomeOf(game.state, 'orden').total).toBe(VALUE * 2 + placeById('neurg').value + placeById('pueblo-c').value);
    expect(incomeOf(game.state, 'orden', false).total).toBe(VALUE + placeById('neurg').value + placeById('pueblo-c').value);
    const paid = run(game, { type: 'collectIncome', playerId: 'orden' });
    expect(paid.state.players.orden!.gold).toBe(incomeOf(game.state, 'orden').total);
    // Al mes siguiente (turno 4), la ciudad paga lo de siempre.
    const next = run(paid, { type: 'advanceTurn' }, { type: 'advanceTurn' });
    expect(taxMultiplier(next.state, DELVOR)).toBe(1);
    expect(incomeOf(next.state, 'orden').total).toBe(incomeOf(next.state, 'orden', false).total);
    expect(taxProblem(next.state, 'orden', DELVOR, 2)).toBeNull();
  });

  it('el triple con un 1 da tres veces su valor sin rebelión', () => {
    const game = until(3, (e) => e.die === 1);
    expect([taxed(game).times, taxed(game).rebellion, taxMultiplier(game.state, DELVOR)]).toEqual([3, false, 3]);
    expect(rebelsAt(game.state, DELVOR)).toEqual([]);
  });

  it('con una rebelión, los GT son del jugador igualmente y salen las tropas rebeldes: el dado por el valor de la ciudad', () => {
    const game = until(2, (e) => e.times === 2 && e.rebellion);
    const e = taxed(game);
    expect(e.rebelDie).toBeGreaterThanOrEqual(1);
    const rebels = rebelsAt(game.state, DELVOR);
    expect(rebels.map((u) => u.kind).sort()).toEqual(rebelUnits(e.rebelDie! * VALUE).sort());
    expect(rebels.every((u) => u.owner === null && u.rebel === true)).toBe(true);
    // Los GT del impuesto ya son suyos, pero la ciudad en manos de los rebeldes no cuenta para los ingresos (regla 2a).
    expect(isRebelHeld(game.state, DELVOR)).toBe(true);
    expect(incomeOf(game.state, 'orden').total).toBe(placeById('neurg').value + placeById('pueblo-c').value);
  });

  it('con un x0 no se cobra nada de la ciudad y se rebela', () => {
    const game = until(3, (e) => e.times === 0);
    expect(taxed(game).rebellion).toBe(true);
    expect(incomeOf(game.state, 'orden').total).toBe(placeById('neurg').value + placeById('pueblo-c').value);
  });

  it('con un x1* se cobra lo normal y hay rebelión', () => {
    const game = until(2, (e) => e.times === 1);
    expect(taxMultiplier(game.state, DELVOR)).toBe(1);
    expect(rebelsAt(game.state, DELVOR).length).toBeGreaterThan(0);
  });

  it('una ciudad rebelde no sirve para contratar', () => {
    const game = until(2, (e) => e.rebellion);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR })).toMatch(/manos de los rebeldes/);
  });

  it('no deja pasar por el hex de los rebeldes ni parar en él', () => {
    const game = until(2, (e) => e.rebellion);
    const blocked = blockedFor(game.state, mapTerrainFromFile({ version: 1, legend: { c: 'clear' }, rows: [], cities: [], coast: [], rivers: [], roads: [], trails: [], cliffs: [] } satisfies TerrainFile, 'odd-q'), 'orden');
    expect(blocked(DELVOR)).toBe(true);
  });
});

describe('qué ciudades se pueden cobrar', () => {
  it('hace falta el Avanzado, el final del mes, una ciudad propia, una vez por mes y antes de cobrar los ingresos', () => {
    const basic = run(createGame('basico'), { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' }, { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }] }, { type: 'advanceTurn' });
    expect(rejection(basic, tax(2))).toMatch(/del Avanzado/);
    const first = run(basic, { type: 'setAdvanced', on: true });
    expect(turnInfo(first.state.turn).endsMonth).toBe(true);
    // Primer turno del mes: no es el final.
    const early = run(createGame('pronto'), { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' }, { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }] }, { type: 'setAdvanced', on: true });
    expect(rejection(early, tax(2))).toMatch(/al acabar el mes/);
    const game = month('rechazos');
    expect(rejection(game, tax(2, VILLAGE))).toMatch(/pueblo/);
    expect(rejection(game, tax(2, placeById('lavidian').hex))).toMatch(/no es de Orden/);
    expect(rejection(game, { ...tax(2), stated: 4 as never })).toMatch(/doble o el triple/);
    expect(rejection(game, { ...tax(2), playerId: 'nadie' })).toMatch(/ningún jugador/);
    expect(taxableCities(game.state, 'orden').map(hexKey).sort()).toEqual([hexKey(DELVOR), hexKey(NEURG)].sort());
    const done = until(2, (e) => !e.rebellion);
    expect(rejection(done, tax(2))).toMatch(/ya se le han cobrado/);
    // Con los ingresos cobrados ya no se pueden cobrar más impuestos.
    const paid = run(month('cobrados'), { type: 'collectIncome', playerId: 'orden' });
    expect(rejection(paid, tax(2))).toMatch(/ingresos de este mes/);
    // Una ciudad en manos de los rebeldes tampoco paga.
    const rebels = until(2, (e) => e.rebellion);
    expect(taxProblem(rebels.state, 'orden', DELVOR, 2)).toMatch(/ya se le han cobrado|rebeldes/);
  });

  it('en árbitro se cobra en la fase de impuestos, después de la atrición y antes de contratar', () => {
    const referee = run(month('arbitro'), { type: 'setMode', mode: 'referee' });
    expect(rejection(referee, tax(2))).toMatch(/fase de impuestos|los impuestos tienen su fase/);
    const there = run(referee, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(there.state.phase).toBe('tax');
    expect(dispatch(there, tax(2)).ok).toBe(true);
    // Otro jugador no cobra en el turno de Orden.
    expect(rejection(there, { ...tax(2), playerId: 'caos' })).toMatch(/Es el turno de Orden|no es de Caos/);
  });
});

describe('el Avanzado se activa y se quita', () => {
  it('es un interruptor que queda en el registro', () => {
    const base = createGame('interruptor');
    expect(base.state.advanced).toBe(false);
    const on = run(base, { type: 'setAdvanced', on: true });
    expect(on.state.advanced).toBe(true);
    expect(rejection(on, { type: 'setAdvanced', on: true })).toMatch(/ya está activado/);
    expect(run(on, { type: 'setAdvanced', on: false }).state.advanced).toBe(false);
  });
});

describe('dónde aparecen los rebeldes (regla 2a)', () => {
  it('con castillo y sin fichas, la ficha más fuerte se pone bajo el castillo y las demás fuera', () => {
    const game = run(month('castillo'), { type: 'placeCastle', hex: DELVOR, owner: 'orden' });
    const kinds = rebelUnits(18);
    const placed = rebelPlacement(game.state, DELVOR, kinds);
    expect(placed.map((p) => p.inCastle)).toEqual(kinds.map((_, i) => i === 0));
    // Con una sola ficha, se queda en la ciudad.
    expect(rebelPlacement(game.state, DELVOR, ['city-defense-4'])).toEqual([{ kind: 'city-defense-4', inCastle: false }]);
    // Con guarnición, todas fuera: la batalla es en la ciudad.
    const garrisoned = run(game, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: DELVOR });
    expect(rebelPlacement(garrisoned.state, DELVOR, kinds).every((p) => !p.inCastle)).toBe(true);
  });

  it('una rebelión de verdad pone la ficha rebelde bajo el castillo', () => {
    const base = [{ type: 'placeCastle', hex: DELVOR, owner: 'orden' } satisfies Command];
    const game = until(2, (e) => e.rebellion && e.rebelDie! * VALUE >= 8, base);
    const rebels = rebelsAt(game.state, DELVOR);
    expect(rebels.filter((u) => u.inCastle)).toHaveLength(1);
    expect(rebels.find((u) => u.inCastle)!.kind).toBe('city-defense-4');
  });
});

describe('la guarnición contra los rebeldes (regla 2b)', () => {
  /** Orden con una guarnición en Delvor se rebela: rebeldes y guarnición en el mismo hex. */
  function revolt(extra: Command[]): Game {
    return until(2, (e) => e.rebellion && e.rebelDie! * VALUE >= 4, extra);
  }
  const garrison = (n: number, kind = 'man-heavy-infantry'): Command[] => Array.from({ length: n }, (): Command => ({ type: 'placeUnit', owner: 'orden', kind, hex: DELVOR }));

  it('los dos bandos se atacan desde el mismo hex y atacan los que tienen la mayor diferencia, la guarnición si empatan', () => {
    const game = revolt(garrison(4));
    const fight = rebellionBattle(game.state, WORLD, DELVOR)!;
    expect(fight.owner).toBe('orden');
    expect(fight.garrison).toHaveLength(4);
    expect(fight.rebels.length).toBeGreaterThan(0);
    const expected = fight.garrisonDifference >= fight.rebelDifference ? 'orden' : null;
    if (!fight.optional) expect(fight.attacker).toBe(expected);
    for (const u of [...fight.garrison, ...fight.rebels]) expect(canAttackFrom(game.state, WORLD, u, DELVOR)).toBe(true);
    expect(possibleAttackers(game.state, WORLD, DELVOR, null).map((u) => u.id).sort()).toEqual(ids(fight.rebels).sort());
    expect(possibleAttackers(game.state, WORLD, DELVOR, 'orden').map((u) => u.id).sort()).toEqual(ids(fight.garrison).sort());
  });

  it('el terreno de la ciudad no cuenta, y con toda la guarnición en el castillo, los rebeldes tienen la ventaja de la ciudad', () => {
    const game = revolt([{ type: 'placeCastle', hex: DELVOR, owner: 'orden' }, ...garrison(3)]);
    const mine = ids(garrisonAt(game.state, DELVOR));
    const open = battleOdds(game.state, WORLD, mine, DELVOR);
    expect(open.position).toBe('open');
    expect(open.reasons.some((r) => /Rebelión: la guarnición ataca a los rebeldes/.test(r))).toBe(true);
    const inside = run(game, { type: 'setCastle', unitIds: mine, inside: true });
    const castled = battleOdds(inside.state, WORLD, mine, DELVOR);
    expect(castled.position).toBe('city');
    expect(castled.reasons.join(' ')).toMatch(/toda la guarnición está en el castillo/);
    // Los rebeldes que atacan a la guarnición del castillo se enfrentan a +1 y dos columnas.
    const rebelAttack = battleOdds(inside.state, WORLD, ids(rebelsAt(inside.state, DELVOR)), DELVOR, { against: 'orden' });
    expect(rebelAttack.position).toBe('castle');
    expect(rebelAttack.shift).toBe(2);
  });

  it('se libra con las órdenes de siempre: la ronda, las bajas y la ciudad se recupera al acabar con los rebeldes', () => {
    let game = revolt(garrison(12));
    const fight = rebellionBattle(game.state, WORLD, DELVOR)!;
    for (let round = 1; round <= 12 && rebelsAt(game.state, DELVOR).length > 0; round++) {
      const sides = rebellionBattle(game.state, WORLD, DELVOR)!;
      if (sides.garrison.length === 0) break;
      game = run(game, {
        type: 'rollRound',
        attacker: sides.attacker,
        attackerIds: ids(sides.odds.attackers),
        defenderIds: ids(sides.odds.defenders),
        round,
      });
      // Se quitan las bajas de golpe: las fichas más débiles de cada lado.
      const roll = game.state.lastRoll!.values[0]!;
      const losses = sides.odds.results[roll - 1]!;
      const weakest = (units: readonly { id: string; kind: string }[], n: number) => units.slice(0, Math.min(n, units.length)).map((u) => u.id);
      const lost = [...weakest(sides.odds.attackers, losses.attacker), ...weakest(sides.odds.defenders, losses.defender)];
      if (lost.length > 0) game = run(game, { type: 'removeUnits', unitIds: lost });
    }
    // Si los rebeldes han caído, la ciudad vuelve a dar ingresos; si ha caído la guarnición, siguen en ella.
    if (rebelsAt(game.state, DELVOR).length === 0) expect(incomeOf(game.state, 'orden').total).toBeGreaterThanOrEqual(placeById('neurg').value + VALUE);
    expect(fight.owner).toBe('orden');
  });

  it('en árbitro la batalla se libra en la fase de impuestos y no se sale de ella sin resolverla', () => {
    const game = revolt(garrison(4));
    const referee = run(game, { type: 'setMode', mode: 'referee' });
    // Ya estamos en el movimiento del turno 2: la rebelión salió fuera de fase; se pasa hasta la de impuestos.
    const there = run(referee, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(there.state.phase).toBe('tax');
    const fight = rebellionBattle(there.state, WORLD, DELVOR)!;
    const command: Command = { type: 'rollRound', attacker: fight.attacker, attackerIds: ids(fight.odds.attackers), defenderIds: ids(fight.odds.defenders), round: 1 };
    if (!fight.optional) {
      expect(rejection(there, { type: 'nextPhase' })).toMatch(/rebelión por resolver/);
      expect(rejection(there, { type: 'endTurn' })).toMatch(/rebelión por resolver/);
    }
    expect(dispatch(there, command).ok).toBe(true);
    // Fuera de la fase de impuestos, una ronda contra rebeldes se rechaza igual que cualquier ronda fuera de combate.
    expect(rejection(referee, command)).toMatch(/fase de combate/);
  });
});

describe('ficheros con impuestos y rebeliones', () => {
  it('se guardan y se rehacen, y un dado de la tabla retocado se rechaza', () => {
    const game = until(2, (e) => e.rebellion);
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 'x', setupSteps: 1 })));
    const read = parseGameFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
    const e = file.history.flat().find((x: any) => x.type === 'CityTaxed');
    const forgedDie = JSON.parse(JSON.stringify(file));
    const f1 = forgedDie.history.flat().find((x: any) => x.type === 'CityTaxed');
    f1.die = f1.die === 6 ? 1 : f1.die + 1;
    expect(parseGameFile(JSON.stringify(forgedDie))).toMatchObject({ ok: false });
    const forgedRebels = JSON.parse(JSON.stringify(file));
    const f2 = forgedRebels.history.flat().find((x: any) => x.type === 'CityTaxed');
    f2.rebelDie = f2.rebelDie === 6 ? 1 : f2.rebelDie + 1;
    expect(parseGameFile(JSON.stringify(forgedRebels))).toMatchObject({ ok: false });
    expect(e.stated).toBe(2);
    // Sin rebelión, un dado de rebeldes de más tampoco vale.
    const calm = until(2, (x) => !x.rebellion);
    const calmFile = JSON.parse(JSON.stringify(toGameFile(calm, { name: 'x', setupSteps: 1 })));
    calmFile.history.flat().find((x: any) => x.type === 'CityTaxed').rebelDie = 3;
    expect(parseGameFile(JSON.stringify(calmFile))).toMatchObject({ ok: false });
  });
});
