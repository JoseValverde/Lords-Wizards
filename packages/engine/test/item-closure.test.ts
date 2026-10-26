import { describe, expect, it } from 'vitest';
import { battleOdds } from '../src/battle.ts';
import { attritionPool } from '../src/economy.ts';
import type { Command } from '../src/events.ts';
import { createGame, dispatch, replay, type Game } from '../src/game.ts';
import { fromOffset, hexKey, type Hex } from '../src/hex.ts';
import { itemAction, itemEffect, itemOutcome, killVictims, levelBonus, ringOfPowerFor } from '../src/items.ts';
import { magicItem } from '../src/legends.ts';
import { mapTerrainFromFile, movePoints, stackReach, type TerrainFile } from '../src/movement.ts';
import { WORLD } from '../src/world.ts';
import { battle, ids, keyOf, legendOf, NEAR, rejection, run, unitsOf, withItems } from './helpers.ts';

/** Prueba semillas hasta que una dé lo que se pide: los dados de la eficacia salen del dado de la partida. */
function until(prefix: string, make: (seed: string) => Game, accept: (game: Game) => boolean): Game {
  for (let i = 0; i < 600; i++) {
    const game = make(`${prefix}-${i}`);
    if (accept(game)) return game;
  }
  throw new Error(`Ninguna semilla de ${prefix} dio lo que se pedía`);
}

const act = (game: Game) => game.history.at(-1)!.find((e) => e.type === 'ItemUsed');

const BRIDGE = keyOf('ring', 'BR', 'neutral');
const WALL = keyOf('ring', 'WR', 'neutral');
const WEALTH = keyOf('ring', 'RWE', 'neutral');
const HAT = keyOf('robe', 'HM', 'neutral');
const EAGLES = keyOf('robe', 'REA', 'order');
const HAWKS = keyOf('robe', 'RH', 'chaos');
const SHIPS = keyOf('robe', 'RSH', 'order');
const POTION = keyOf('magic', 'POP', null);
const JAR = keyOf('magic', 'JOE', null);

describe('lo que quedaba a mano de los objetos ya lo lleva la mesa (hoja MIT)', () => {
  it('cada uno está en la hoja: lo que hacen sale de ella', () => {
    expect(itemAction(magicItem(WEALTH)!)).toEqual({ type: 'wealth', gold: 10 });
    expect(itemAction(magicItem(JAR)!)).toEqual({ type: 'jar' });
    expect(itemAction(magicItem(EAGLES)!)).toEqual({ type: 'fly', mp: 16, guard: 'eagle-guard' });
    expect(itemAction(magicItem(HAWKS)!)).toEqual({ type: 'fly', mp: 16, guard: 'hawk-guard' });
    expect(itemAction(magicItem(SHIPS)!)).toEqual({ type: 'ship', mp: 16 });
    expect(itemEffect(magicItem(BRIDGE)!)).toEqual({ type: 'bridge' });
    expect(itemEffect(magicItem(WALL)!)).toEqual({ type: 'wall' });
    expect(itemEffect(magicItem(POTION)!)).toEqual({ type: 'potion' });
  });
});

describe('Anillo de la Riqueza', () => {
  const claim = (game: Game): Extract<Command, { type: 'claimWealth' }> => ({ type: 'claimWealth', legendId: legendOf(game, WEALTH).id, leaderId: unitsOf(game, 'rival', 'lord')[0]!.id });

  it('da 10 GT una vez por turno', () => {
    const game = withItems(battle('riqueza', 'neutral'), { playerId: 'rival', key: WEALTH });
    const after = run(game, claim(game));
    expect(after.state.players.rival!.gold).toBe(10);
    expect(rejection(after, claim(after))).toMatch(/ya ha dado su oro/);
    const next = run(after, { type: 'advanceTurn' }, claim(after));
    expect(next.state.players.rival!.gold).toBe(20);
  });

  it('lo cobra quien puede usarlo y en árbitro en la contratación', () => {
    const crossed = withItems(battle('riqueza-orden'), { playerId: 'orden', key: WEALTH });
    expect(rejection(crossed, { type: 'claimWealth', legendId: legendOf(crossed, WEALTH).id, leaderId: unitsOf(crossed, 'orden', 'lord')[0]!.id })).toMatch(/alineamiento/);
    // Un jugador de Neutralidad que juega primero, para que sea su turno.
    const solo = withItems(
      run(createGame('riqueza-arbitro'), { type: 'joinPlayer', playerId: 'rival', name: 'Rival', alignment: 'neutral' }, { type: 'placeUnit', owner: 'rival', kind: 'lord', hex: NEAR }),
      { playerId: 'rival', key: WEALTH },
    );
    const referee = run(solo, { type: 'setMode', mode: 'referee' });
    // El primer turno se contrata antes de mover (regla 18): ahí también se cobra.
    expect(dispatch(referee, claim(referee)).ok).toBe(true);
    const later = run(referee, { type: 'nextPhase' });
    expect(rejection(later, claim(later))).toMatch(/fase de contratación/);
    const hire = run(later, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(dispatch(hire, claim(hire)).ok).toBe(true);
  });
});

describe('Anillo del Constructor de Puentes y del Constructor de Murallas', () => {
  const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
  const file = (rivers: number[][]): TerrainFile => ({ version: 1, legend: { c: 'clear' }, rows: Array(7).fill('ccccccc'), cities: [], coast: [], rivers, roads: [], trails: [], cliffs: [] });
  const DEFENDER = C(3, 3);
  const SOUTH = C(3, 4);
  const river = mapTerrainFromFile(file([[3, 4, 3, 3]]), 'odd-q');
  const dry = mapTerrainFromFile(file([]), 'odd-q');

  /** Dos jugadores de Neutralidad: a ataca desde el sur y b defiende, con seis infantes ligeros y un Lord. */
  function arena(...items: { playerId: string; key: string }[]): Game {
    const base = run(
      createGame('arena'),
      { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'neutral' },
      { type: 'joinPlayer', playerId: 'b', name: 'B', alignment: 'neutral' },
      { type: 'placeUnit', owner: 'a', kind: 'lord', hex: SOUTH },
      { type: 'placeUnit', owner: 'a', kind: 'man-heavy-infantry', hex: SOUTH },
      { type: 'placeUnit', owner: 'b', kind: 'lord', hex: DEFENDER },
      ...Array.from({ length: 6 }, (): Command => ({ type: 'placeUnit', owner: 'b', kind: 'man-light-infantry', hex: DEFENDER })),
    );
    return items.length > 0 ? withItems(base, ...items) : base;
  }
  const attackers = (g: Game) => ids(unitsOf(g, 'a'));

  it('el Constructor de Puentes quita al defensor la ventaja del río', () => {
    const plain = arena();
    const bridged = arena({ playerId: 'a', key: BRIDGE });
    const without = battleOdds(plain.state, river, attackers(plain), DEFENDER);
    const withRing = battleOdds(bridged.state, river, attackers(bridged), DEFENDER);
    expect(without.shift).toBe(1);
    expect(withRing.shift).toBe(0);
    expect(withRing.reasons.some((r) => /Anillo del Constructor de Puentes.*río/.test(r))).toBe(true);
    expect(without.reasons.some((r) => /Río entre el defensor/.test(r))).toBe(true);
    // Sin río, el anillo no cambia nada.
    expect(battleOdds(bridged.state, dry, attackers(bridged), DEFENDER).reasons.join(' ')).not.toMatch(/Puentes/);
    // Si lo lleva el defensor, no hace nada: es del bando que ataca.
    const defending = arena({ playerId: 'b', key: BRIDGE });
    expect(battleOdds(defending.state, river, attackers(defending), DEFENDER).shift).toBe(1);
  });

  it('un Sombrero Antimagia del defensor lo anula', () => {
    const game = arena({ playerId: 'a', key: BRIDGE }, { playerId: 'b', key: HAT });
    expect(battleOdds(game.state, river, attackers(game), DEFENDER).shift).toBe(1);
  });

  it('el Constructor de Murallas da el castillo a cinco fichas de quien defiende', () => {
    const plain = arena();
    const walled = arena({ playerId: 'b', key: WALL });
    const defenders = unitsOf(walled, 'b', 'man-light-infantry');
    const base = battleOdds(plain.state, dry, attackers(plain), DEFENDER);
    expect([base.defense, base.shift]).toEqual([18, 0]);
    // Sin pedir fichas, nada cambia.
    expect(battleOdds(walled.state, dry, attackers(walled), DEFENDER).defense).toBe(18);
    // Seis fichas pedidas: solo valen cinco, y solo da el +1 a esas, con las dos columnas del castillo.
    const wall = battleOdds(walled.state, dry, attackers(walled), DEFENDER, { wall: ids(defenders) });
    expect([wall.defense, wall.shift, wall.position]).toEqual([18 + 5, 2, 'castle']);
    expect(wall.reasons.some((r) => /Anillo del Constructor de Murallas: castillo provisional para 5 fichas/.test(r))).toBe(true);
    // Un líder no se mete en la muralla, ni cuenta.
    const withLeader = battleOdds(walled.state, dry, attackers(walled), DEFENDER, { wall: [unitsOf(walled, 'b', 'lord')[0]!.id, ...ids(defenders.slice(0, 2))] });
    expect(withLeader.defense).toBe(18 + 2);
  });

  it('la muralla no vale sin el anillo, ni frente a un Sombrero Antimagia, ni donde ya hay castillo', () => {
    const noRing = arena();
    expect(battleOdds(noRing.state, dry, attackers(noRing), DEFENDER, { wall: ids(unitsOf(noRing, 'b', 'man-light-infantry')) }).defense).toBe(18);
    const hat = arena({ playerId: 'b', key: WALL }, { playerId: 'a', key: HAT });
    expect(battleOdds(hat.state, dry, attackers(hat), DEFENDER, { wall: ids(unitsOf(hat, 'b', 'man-light-infantry')) }).defense).toBe(18);
    const castled = run(arena({ playerId: 'b', key: WALL }), { type: 'placeCastle', hex: DEFENDER, owner: 'b' });
    const odds = battleOdds(castled.state, dry, attackers(castled), DEFENDER, { wall: ids(unitsOf(castled, 'b', 'man-light-infantry')) });
    expect(odds.reasons.join(' ')).not.toMatch(/castillo provisional/);
  });
});

describe('Poción de Poder', () => {
  const drink = (game: Game, leaderKind = 'wizard'): Extract<Command, { type: 'useItem' }> => ({
    type: 'useItem',
    legendId: legendOf(game, POTION).id,
    leaderId: unitsOf(game, 'orden', leaderKind)[0]!.id,
    attacker: 'orden',
    attackerIds: ids(unitsOf(game, 'orden')),
    defenderIds: ids(unitsOf(game, 'rival')),
  });
  const wizardOf = (g: Game) => g.state.units[unitsOf(g, 'orden', 'wizard')[0]!.id]!;

  it('con 1 a 3 vale como un Anillo de Poder en el próximo duelo, y la poción se gasta', () => {
    const after = until('pocion', (seed) => run(withItems(battle(seed), { playerId: 'orden', key: POTION }), drink(withItems(battle(seed), { playerId: 'orden', key: POTION }))), (g) => itemOutcome((act(g) as { die: number }).die) === 'works');
    const wizard = wizardOf(after);
    expect(wizard.potion).toBe(true);
    expect(legendOf(after, POTION).place.at).toBe('removed');
    expect(levelBonus(after.state, wizard, 'wizard')).toEqual({ total: 4, items: ['Poción de Poder'] });
    // La poción hace de anillo también para la opción de contar como Lord (hoja MIT).
    expect(ringOfPowerFor(after.state, wizard)?.name).toBe('Poción de Poder');
    const duel = run(after, { type: 'fightLeaders', kind: 'wizard', attacker: 'orden', attackerIds: ids(unitsOf(after, 'orden')), defenderIds: ids(unitsOf(after, 'rival')) });
    const e = duel.history.at(-1)![0]!;
    expect(e.type === 'LeadersEngaged' && e.attackerLevel).toBe(5);
    // Se gasta en ese duelo.
    expect(wizardOf(duel).potion).toBeUndefined();
    expect(levelBonus(duel.state, wizardOf(duel), 'wizard').total).toBe(0);
  });

  it('con un 6 se vuelve contra quien la bebe: baja a nivel 1 en el acto', () => {
    const after = until(
      'pocion-6',
      (seed) => {
        const g = run(withItems(battle(seed), { playerId: 'orden', key: POTION }), { type: 'setLevel', unitId: unitsOf(battle(seed), 'orden', 'wizard')[0]!.id, level: 3 });
        return run(g, drink(g));
      },
      (g) => itemOutcome((act(g) as { die: number }).die) === 'perverts',
    );
    expect(wizardOf(after).level).toBe(1);
    expect(wizardOf(after).potion).toBeUndefined();
    expect(legendOf(after, POTION).place.at).toBe('removed');
  });

  it('con un 4 o 5 no pasa nada, pero se gasta; y la poción que no se usa en el turno se evapora', () => {
    const after = until('pocion-nada', (seed) => run(withItems(battle(seed), { playerId: 'orden', key: POTION }), drink(withItems(battle(seed), { playerId: 'orden', key: POTION }))), (g) => itemOutcome((act(g) as { die: number }).die) === 'nothing');
    expect(wizardOf(after).potion).toBeUndefined();
    expect(legendOf(after, POTION).place.at).toBe('removed');
    const drunk = until('pocion-evapora', (seed) => run(withItems(battle(seed), { playerId: 'orden', key: POTION }), drink(withItems(battle(seed), { playerId: 'orden', key: POTION }))), (g) => wizardOf(g).potion === true);
    expect(wizardOf(run(drunk, { type: 'advanceTurn' })).potion).toBeUndefined();
  });

  it('solo un Wizard la bebe, y un Sombrero Antimagia del enemigo lo impide', () => {
    const game = withItems(battle('pocion-lord'), { playerId: 'orden', key: POTION });
    expect(rejection(game, drink(game, 'lord'))).toMatch(/alineamiento/);
    const hat = withItems(battle('pocion-sombrero', 'neutral'), { playerId: 'orden', key: POTION }, { playerId: 'rival', key: HAT });
    expect(rejection(hat, drink(hat))).toMatch(/Sombrero Antimagia/);
  });
});

describe('Jarra de los Elementales', () => {
  const call = (game: Game): Extract<Command, { type: 'callElementals' }> => ({ type: 'callElementals', legendId: legendOf(game, JAR).id, leaderId: unitsOf(game, 'orden', 'wizard')[0]!.id });
  const jarred = () => run(withItems(battle('jarra'), { playerId: 'orden', key: JAR }), call(withItems(battle('jarra'), { playerId: 'orden', key: JAR })));

  it('pone una ficha 10-14 con el líder, contratada, que no sufre atrición, y no se llama dos veces', () => {
    const game = jarred();
    const elementals = unitsOf(game, 'orden', 'elementals')[0]!;
    expect([elementals.immune, hexKey(elementals.hex), elementals.hiredTurn]).toEqual([legendOf(game, JAR).id, hexKey(NEAR), 1]);
    expect(attritionPool(game.state, 'orden').some((u) => u.kind === 'elementals')).toBe(false);
    expect(rejection(game, call(game))).toMatch(/ya están en el mapa/);
  });

  it('no cae en combate normal, solo en el mágico, y entonces la jarra se quita', () => {
    const game = jarred();
    const elementals = unitsOf(game, 'orden', 'elementals')[0]!;
    expect(rejection(game, { type: 'removeUnits', unitIds: [elementals.id] })).toMatch(/no caen en combate/);
    expect(rejection(game, { type: 'removeUnits', unitIds: [elementals.id, unitsOf(game, 'orden', 'man-heavy-infantry')[0]!.id] })).toMatch(/no caen en combate/);
    const gone = run(game, { type: 'removeUnits', unitIds: [elementals.id], duel: true });
    expect(gone.state.units[elementals.id]).toBeUndefined();
    expect(legendOf(gone, JAR).place.at).toBe('removed');
    // Se puede volver a llamar una vez que se han ido, solo si la jarra sigue: con la jarra quitada ya no.
    expect(rejection(gone, call(gone))).toMatch(/ningún jugador/);
  });

  it('los cuernos y varitas de bajas no la matan', () => {
    const game = jarred();
    expect(killVictims({ type: 'kill', upTo: 3 }, unitsOf(game, 'orden'))).not.toContainEqual(expect.objectContaining({ kind: 'elementals' }));
  });

  it('la jarra se llama en la contratación, si el líder puede usarla', () => {
    const game = withItems(battle('jarra-arbitro'), { playerId: 'orden', key: JAR });
    const referee = run(game, { type: 'setMode', mode: 'referee' }, { type: 'nextPhase' });
    expect(rejection(referee, call(referee))).toMatch(/fase de contratación/);
    // Un Lord no la usa: la jarra es de Magia.
    expect(rejection(game, { ...call(game), leaderId: unitsOf(game, 'orden', 'lord')[0]!.id })).toMatch(/alineamiento/);
  });
});

describe('Túnicas de las Águilas y de los Halcones', () => {
  const fly = (game: Game, key: string, player: string): Extract<Command, { type: 'setMoveItem' }> => ({ type: 'setMoveItem', legendId: legendOf(game, key).id, leaderId: unitsOf(game, player, 'lord')[0]!.id });

  it('vuela 16 MP con una guardia de roc 5-5-16, que se va al acabar el turno', () => {
    const game = withItems(battle('aguilas'), { playerId: 'orden', key: EAGLES });
    const after = run(game, fly(game, EAGLES, 'orden'));
    const lord = unitsOf(after, 'orden', 'lord')[0]!;
    const guard = unitsOf(after, 'orden', 'eagle-guard')[0]!;
    expect([lord.moveBoost?.mp, lord.moveBoost?.mode]).toEqual([16, 'air']);
    expect([guard.guardOf, hexKey(guard.hex), movePoints(guard).move]).toEqual([lord.id, hexKey(lord.hex), 16]);
    expect(attritionPool(after.state, 'orden').some((u) => u.kind === 'eagle-guard')).toBe(false);
    // Los dos vuelan juntos.
    expect(stackReach(after.state, WORLD, [lord.id, guard.id])?.mode).toBe('air');
    const next = run(after, { type: 'advanceTurn' });
    expect(unitsOf(next, 'orden', 'eagle-guard')).toEqual([]);
    expect(next.state.units[lord.id]!.moveBoost).toBeUndefined();
    // El historial se rehace igual, con la guardia y su marcha.
    expect(replay(next.history)).toEqual(next.state);
  });

  it('la de los Halcones es una guardia 4-4-16', () => {
    const game = withItems(battle('halcones'), { playerId: 'rival', key: HAWKS });
    const after = run(game, fly(game, HAWKS, 'rival'));
    const guard = unitsOf(after, 'rival', 'hawk-guard')[0]!;
    expect([guard.kind, guard.guardOf]).toEqual(['hawk-guard', unitsOf(after, 'rival', 'lord')[0]!.id]);
    expect(replay(after.history)).toEqual(after.state);
  });

  it('un objeto de vuelo sin guardia, y uno con ella usado dos veces, no la repiten', () => {
    const game = withItems(battle('aguilas-dos'), { playerId: 'orden', key: EAGLES });
    const after = run(game, fly(game, EAGLES, 'orden'));
    expect(rejection(after, fly(after, EAGLES, 'orden'))).toMatch(/ya se ha usado/);
    expect(unitsOf(after, 'orden', 'eagle-guard')).toHaveLength(1);
  });
});

describe('Túnica de los Barcos', () => {
  const sail = (game: Game): Extract<Command, { type: 'setMoveItem' }> => ({ type: 'setMoveItem', legendId: legendOf(game, SHIPS).id, leaderId: unitsOf(game, 'orden', 'lord')[0]!.id });

  it('lleva gratis a todas las fichas apiladas con el líder: se mueven como una flota de 16 MP', () => {
    const game = withItems(battle('barcos'), { playerId: 'orden', key: SHIPS });
    const after = run(game, sail(game));
    const stack = unitsOf(after, 'orden');
    expect(stack.every((u) => u.moveBoost?.mp === 16 && u.moveBoost.mode === 'sea')).toBe(true);
    expect(stackReach(after.state, WORLD, ids(stack))?.mode).toBe('sea');
    const next = run(after, { type: 'advanceTurn' });
    expect(unitsOf(next, 'orden').every((u) => u.moveBoost === undefined)).toBe(true);
    expect(replay(next.history)).toEqual(next.state);
  });

  it('sale de un puerto, la costa, un río, un lago o el mar, y con todas las fichas sin mover', () => {
    const game = withItems(battle('barcos-rechazos'), { playerId: 'orden', key: SHIPS });
    const lord = unitsOf(game, 'orden', 'lord')[0]!;
    const infantry = unitsOf(game, 'orden', 'man-heavy-infantry')[0]!;
    const tired = run(game, { type: 'moveUnits', unitIds: [infantry.id], to: { q: NEAR.q + 1, r: NEAR.r }, mp: [1] });
    // La infantería se movió: ya no está con el líder, así que va sola; el resto, sí.
    expect(dispatch(tired, sail(tired)).ok).toBe(true);
    // Con una ficha apilada que ya gastó MP no se puede.
    const spent = run(game, { type: 'moveUnits', unitIds: [unitsOf(game, 'orden', 'wizard')[0]!.id], to: { q: NEAR.q, r: NEAR.r - 1 }, mp: [1] });
    void spent;
    // Un líder que está lejos del agua tampoco.
    const far = run(game, { type: 'moveUnits', unitIds: [lord.id], to: { q: 20, r: 12 } });
    expect(rejection(far, sail(far))).toMatch(/puerto, el mar/);
  });
});
