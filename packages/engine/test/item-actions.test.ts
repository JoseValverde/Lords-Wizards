import { describe, expect, it } from 'vitest';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { dispatch, type Game } from '../src/game.ts';
import { hexKey, neighbors, type Hex } from '../src/hex.ts';
import { itemAction, itemOutcome, moveBoostOf, summonableKinds, summonProblem } from '../src/items.ts';
import { stackReach } from '../src/movement.ts';
import { magicItem, MAGIC_ITEMS } from '../src/legends.ts';
import { WORLD } from '../src/world.ts';
import { battle, DELVOR, holds, ids, keyOf, legendOf, NEAR, realGame, rejection, run, unitsOf, withItems } from './helpers.ts';

/** Prueba semillas hasta que una dé lo que se pide: los dados de la eficacia salen del dado de la partida. */
function until(prefix: string, make: (seed: string) => Game, accept: (game: Game) => boolean): Game {
  for (let i = 0; i < 600; i++) {
    const game = make(`${prefix}-${i}`);
    if (accept(game)) return game;
  }
  throw new Error(`Ninguna semilla de ${prefix} dio lo que se pedía`);
}

const acted = (game: Game): Extract<GameEvent, { type: 'ItemActed' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'ItemActed');
  if (!e || e.type !== 'ItemActed') throw new Error('Falta el uso del objeto');
  return e;
};
const placedBy = (game: Game) => game.history.at(-1)!.filter((e) => e.type === 'UnitPlaced');
const worksFor = (game: Game) => itemOutcome(acted(game).die);

const SUS = keyOf('scroll', 'SUS', 'order');
const DSU = keyOf('horn', 'DSU', 'chaos');
const HSU = keyOf('horn', 'HSU', 'neutral');
const KATARE = keyOf('horn', 'K', 'neutral');
const DJINN = keyOf('ring', 'RD', 'chaos');
const SCB = keyOf('scroll', 'SCB', 'neutral');
const TROLL_CONTROL = keyOf('scroll', 'TC', 'order');
const ENT_CONTROL = keyOf('scroll', 'ENC', 'chaos');

describe('lo que hace cada objeto fuera de una batalla (hoja MIT)', () => {
  const action = (category: string, code: string, alignment: string | null) => itemAction(magicItem(keyOf(category, code, alignment))!);

  it('invocar, construir, controlar y moverse salen de la hoja MIT', () => {
    expect(action('scroll', 'SUS', 'order')).toEqual({ type: 'summon', count: 2, from: 'any', once: true });
    expect(action('scroll', 'SUS', 'chaos')).toEqual({ type: 'summon', count: 2, from: 'any', once: true });
    expect(action('horn', 'HSU', 'neutral')).toEqual({ type: 'summon', count: 1, from: 'men' });
    expect(action('horn', 'K', 'neutral')).toEqual({ type: 'summon', count: 1, from: 'alignment' });
    expect(action('ring', 'RD', 'chaos')).toEqual({ type: 'summon', count: 2, from: 'any' });
    expect(action('scroll', 'SCB', 'neutral')).toEqual({ type: 'build', once: true });
    expect(action('scroll', 'TC', 'order')).toEqual({ type: 'control', kinds: ['troll', 'monster-E'], once: true });
    expect(action('horn', 'FS', 'neutral')).toEqual({ type: 'speed' });
    expect(action('ring', 'RWIN', 'order')).toEqual({ type: 'fly', mp: 12 });
    expect(action('ring', 'RWA', 'neutral')).toEqual({ type: 'sail', mp: 16 });
    // Las dos "RD" son cosas distintas: la túnica es una perdición de dragones y el anillo invoca.
    expect(action('robe', 'RD', 'neutral')).toBeUndefined();
    // Lo que cambia una batalla no está aquí.
    expect(action('sword', 'SWI', 'order')).toBeUndefined();
  });

  it('hay un pergamino de control por cada tipo de ficha controlable, y ninguno es de un monstruo que no se controla', () => {
    const controls = MAGIC_ITEMS.filter((i) => itemAction(i)?.type === 'control');
    expect(new Set(controls.map((i) => i.code)).size).toBe(15);
    for (const item of controls) {
      const kinds = (itemAction(item) as Extract<ReturnType<typeof itemAction>, { type: 'control' }>).kinds;
      // Los monstruos F, K, L, Q, R, S, U y V no se invocan ni se controlan (hoja MIT).
      for (const kind of kinds) expect(kind).not.toMatch(/^monster-[FKLQRSUV]$/);
    }
  });

  it('los objetos de movimiento dan MP, vuelo o viaje por mar', () => {
    expect(moveBoostOf({ type: 'speed' })).toEqual({ mp: 20, mode: 'land' });
    expect(moveBoostOf({ type: 'fly', mp: 10 })).toEqual({ mp: 10, mode: 'air' });
    expect(moveBoostOf({ type: 'fly', mp: 10, speed: true }, 'speed')).toEqual({ mp: 20, mode: 'land' });
    expect(moveBoostOf({ type: 'fly', mp: 10, speed: true }, 'fly')).toEqual({ mp: 10, mode: 'air' });
    expect(moveBoostOf({ type: 'sail', mp: 16 })).toEqual({ mp: 16, mode: 'sea' });
    expect(moveBoostOf({ type: 'build', once: true })).toBeNull();
  });
});

describe('invocar (cuernos, pergamino y Anillo del Djinn)', () => {
  const summon = (game: Game, key: string, player: string, kinds: string[]): Extract<Command, { type: 'summon' }> => ({
    type: 'summon',
    legendId: legendOf(game, key).id,
    leaderId: unitsOf(game, player, 'lord')[0]!.id,
    kinds,
  });

  it('con un 1 a 3 aparecen las fichas elegidas en el hex del líder, y el pergamino se quema', () => {
    const after = until('invoca', (seed) => {
      const g = withItems(battle(seed), { playerId: 'orden', key: SUS });
      return run(g, summon(g, SUS, 'orden', ['elf-infantry', 'dragon-black']));
    }, (g) => worksFor(g) === 'works');
    const lord = unitsOf(after, 'orden', 'lord')[0]!;
    expect(placedBy(after).map((e) => e.kind)).toEqual(['elf-infantry', 'dragon-black']);
    for (const e of placedBy(after)) expect([e.owner, e.hired, hexKey(e.hex)]).toEqual(['orden', true, hexKey(lord.hex)]);
    expect(unitsOf(after, 'orden', 'dragon-black')[0]?.hiredTurn).toBe(1);
    expect(legendOf(after, SUS).place.at).toBe('removed');
  });

  it('con un 4 a 6 no aparece nada, y el pergamino se quema igual', () => {
    const after = until('no-invoca', (seed) => {
      const g = withItems(battle(seed), { playerId: 'orden', key: SUS });
      return run(g, summon(g, SUS, 'orden', ['elf-infantry', 'elf-bow']));
    }, (g) => worksFor(g) !== 'works');
    expect(placedBy(after)).toEqual([]);
    expect(legendOf(after, SUS).place.at).toBe('removed');
  });

  it('el Cuerno de la Invocación llama una ficha de hombres, el Katare una del alineamiento y el pergamino dos de cualquier tipo', () => {
    // Caos (DSU): solo hombres.
    const chaos = withItems(battle('hombres'), { playerId: 'rival', key: DSU });
    expect(rejection(chaos, summon(chaos, DSU, 'rival', ['orc-light-infantry']))).toMatch(/hombres/);
    expect(rejection(chaos, summon(chaos, DSU, 'rival', ['lord']))).toMatch(/no se invoca/);
    expect(rejection(chaos, summon(chaos, DSU, 'rival', ['transport-fleet']))).toMatch(/flota/);
    expect(rejection(chaos, summon(chaos, DSU, 'rival', ['man-light-infantry', 'man-bow']))).toMatch(/una ficha/);
    expect(dispatch(chaos, summon(chaos, DSU, 'rival', ['man-heavy-infantry'])).ok).toBe(true);
    // Neutralidad (Katare y HSU): del alineamiento, o solo hombres.
    const neutral = withItems(battle('katare', 'neutral'), { playerId: 'rival', key: KATARE }, { playerId: 'rival', key: HSU });
    expect(rejection(neutral, summon(neutral, KATARE, 'rival', ['elf-infantry']))).toMatch(/alineamiento/);
    expect(dispatch(neutral, summon(neutral, KATARE, 'rival', ['dwarf-heavy-infantry'])).ok).toBe(true);
    expect(dispatch(neutral, summon(neutral, KATARE, 'rival', ['giant'])).ok).toBe(true);
    expect(rejection(neutral, summon(neutral, HSU, 'rival', ['dwarf-heavy-infantry']))).toMatch(/hombres/);
    expect(dispatch(neutral, summon(neutral, HSU, 'rival', ['man-heavy-infantry'])).ok).toBe(true);
    // El pergamino: dos, de cualquier tipo.
    const scroll = withItems(battle('pergamino'), { playerId: 'orden', key: SUS });
    expect(rejection(scroll, summon(scroll, SUS, 'orden', ['elf-infantry']))).toMatch(/dos fichas/);
    expect(dispatch(scroll, summon(scroll, SUS, 'orden', ['orc-bow', 'troll'])).ok).toBe(true);
  });

  it('lo que se puede invocar sale del catálogo, sin líderes ni flotas ni defensas', () => {
    const kinds = summonableKinds('any', 'order').map((t) => t.id);
    expect(kinds).toContain('man-light-infantry');
    expect(kinds).toContain('dragon-gold');
    expect(kinds).not.toContain('lord');
    expect(kinds).not.toContain('transport-fleet');
    expect(kinds).not.toContain('city-defense-4');
    expect(summonableKinds('men', 'chaos').every((t) => t.race === 'man')).toBe(true);
    expect(summonableKinds('alignment', 'chaos').every((t) => t.alignments.includes('chaos'))).toBe(true);
    expect(summonProblem('elf-bow', 'alignment', 'chaos')).toMatch(/alineamiento/);
    expect(summonProblem('nada', 'any', 'chaos')).toMatch(/desconocido/);
  });

  it('un objeto sin quemar se invoca una vez por turno, y otra vez al siguiente', () => {
    const game = withItems(battle('djinn'), { playerId: 'rival', key: DJINN });
    const first = run(game, summon(game, DJINN, 'rival', ['orc-bow', 'orc-bow']));
    expect(first.state.legends[legendOf(first, DJINN).id]!.place.at).toBe('player');
    expect(rejection(first, summon(first, DJINN, 'rival', ['orc-bow', 'orc-bow']))).toMatch(/ya se ha usado en este turno/);
    const next = run(first, { type: 'advanceTurn' });
    expect(dispatch(next, summon(next, DJINN, 'rival', ['orc-bow', 'orc-bow'])).ok).toBe(true);
  });

  it('solo lo usa un líder del jugador que lo tiene y que puede usarlo', () => {
    const game = withItems(battle('quien'), { playerId: 'orden', key: SUS }, { playerId: 'rival', key: DSU });
    expect(rejection(game, { ...summon(game, SUS, 'orden', ['elf-bow', 'elf-bow']), leaderId: unitsOf(game, 'rival', 'lord')[0]!.id })).toMatch(/mismo jugador/);
    expect(rejection(game, { ...summon(game, SUS, 'orden', ['elf-bow', 'elf-bow']), leaderId: unitsOf(game, 'orden', 'man-heavy-infantry')[0]!.id })).toMatch(/Solo un Lord o un Wizard/);
    // El cuerno del Caos no lo toca un Lord de Orden.
    const crossed = withItems(battle('cruzado'), { playerId: 'orden', key: DSU });
    expect(rejection(crossed, summon(crossed, DSU, 'orden', ['man-bow']))).toMatch(/alineamiento/);
    expect(rejection(game, { ...summon(game, SUS, 'orden', ['elf-bow', 'elf-bow']), legendId: 'ley99' })).toMatch(/ningún jugador/);
    // Los objetos de otra clase no invocan.
    const other = withItems(battle('otra-clase'), { playerId: 'orden', key: keyOf('sword', 'SWI', 'order') });
    expect(rejection(other, summon(other, keyOf('sword', 'SWI', 'order'), 'orden', ['man-bow']))).toMatch(/no sirve para eso/);
  });

  it('en árbitro se invoca en la fase de contratación, y el primer turno también antes de mover', () => {
    const game = withItems(battle('arbitro-invoca'), { playerId: 'orden', key: SUS });
    const referee = run(game, { type: 'setMode', mode: 'referee' });
    // El primer turno se contrata antes de mover (regla 18).
    expect(dispatch(referee, summon(referee, SUS, 'orden', ['elf-bow', 'elf-bow'])).ok).toBe(true);
    const later = run(referee, { type: 'nextPhase' });
    expect(rejection(later, summon(later, SUS, 'orden', ['elf-bow', 'elf-bow']))).toMatch(/fase de contratación/);
    const hire = run(later, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(dispatch(hire, summon(hire, SUS, 'orden', ['elf-bow', 'elf-bow'])).ok).toBe(true);
    // Otro jugador no invoca en el turno de Orden.
    const rivalHat = withItems(battle('turno-ajeno'), { playerId: 'rival', key: DSU });
    const turn = run(rivalHat, { type: 'setMode', mode: 'referee' }, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(rejection(turn, summon(turn, DSU, 'rival', ['man-bow']))).toMatch(/Es el turno de Orden/);
  });

  it('en un fichero de verdad, el dado de la eficacia se rehace y uno retocado se rechaza', () => {
    const base = realGame('invoca-fichero', 'chaos', (g) => holds(g, 'orden', SUS));
    const after = run(base, summon(base, SUS, 'orden', ['elf-infantry', 'elf-bow']));
    const file = JSON.parse(JSON.stringify(toGameFile(after, { name: 'x', setupSteps: 1 })));
    const read = parseGameFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(after.state);
    const e = file.history.flat().find((x: any) => x.type === 'ItemActed');
    e.die = e.die === 6 ? 1 : e.die + 1;
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});

describe('construir (Pergamino de construir castillos)', () => {
  const build = (game: Game, player = 'rival'): Extract<Command, { type: 'buildCastle' }> => ({ type: 'buildCastle', legendId: legendOf(game, SCB).id, leaderId: unitsOf(game, player, 'lord')[0]!.id });

  it('con un 1 a 3 se construye un castillo en el hex del líder, y el pergamino se quema', () => {
    const after = until('castillo', (seed) => {
      const g = withItems(battle(seed, 'neutral'), { playerId: 'rival', key: SCB });
      return run(g, build(g));
    }, (g) => worksFor(g) === 'works');
    const castle = Object.values(after.state.castles)[0]!;
    expect([castle.owner, hexKey(castle.hex)]).toEqual(['rival', hexKey(DELVOR)]);
    expect(legendOf(after, SCB).place.at).toBe('removed');
  });

  it('no se construye donde ya hay un castillo', () => {
    const walled = withItems(run(battle('castillo-previo', 'neutral'), { type: 'placeCastle', hex: DELVOR, owner: 'rival' }), { playerId: 'rival', key: SCB });
    expect(rejection(walled, build(walled))).toMatch(/Ya hay un castillo/);
  });

  it('con un 4 a 6 no se construye nada', () => {
    const after = until('sin-castillo', (seed) => {
      const g = withItems(battle(seed, 'neutral'), { playerId: 'rival', key: SCB });
      return run(g, build(g));
    }, (g) => worksFor(g) !== 'works');
    expect(Object.keys(after.state.castles)).toHaveLength(0);
    expect(legendOf(after, SCB).place.at).toBe('removed');
  });

  it('no se construye en el agua', () => {
    let water: Hex | null = null;
    for (let q = 0; q < 60 && !water; q++) for (let r = 0; r < 45 && !water; r++) if (['sea', 'lake'].includes(WORLD.terrainAt({ q, r }) ?? '')) water = { q, r };
    expect(water).not.toBeNull();
    const base = withItems(battle('agua', 'neutral'), { playerId: 'rival', key: SCB });
    const wet = run(base, { type: 'moveUnits', unitIds: [unitsOf(base, 'rival', 'lord')[0]!.id], to: water! });
    expect(rejection(wet, build(wet))).toMatch(/en tierra/);
  });
});

describe('controlar (pergaminos de control, regla 21d)', () => {
  /** Orden (Lord, Wizard, infantería y un troll suyo) ataca Delvor, donde el rival tiene un troll y un ent. */
  function control(seed: string, extra: Command[] = [], defenderAlignment: 'chaos' | 'neutral' = 'chaos'): Game {
    return run(battle(seed, defenderAlignment), { type: 'placeUnit', owner: 'rival', kind: 'troll', hex: DELVOR }, { type: 'placeUnit', owner: 'orden', kind: 'ent', hex: NEAR }, ...extra);
  }
  const read = (game: Game, key: string, leader: 'orden' | 'rival', targetId: string, over: Partial<Extract<Command, { type: 'controlUnit' }>> = {}): Extract<Command, { type: 'controlUnit' }> => ({
    type: 'controlUnit',
    legendId: legendOf(game, key).id,
    leaderId: unitsOf(game, leader, 'lord')[0]!.id,
    targetId,
    attacker: 'orden',
    attackerIds: ids(unitsOf(game, 'orden')),
    defenderIds: ids(unitsOf(game, 'rival')),
    ...over,
  });
  const grabbed = (game: Game) => Object.values(game.state.units).filter((u) => u.controlled !== undefined);

  it('con un 1 a 3, la ficha del enemigo pasa al bando de quien lee el pergamino, y este se quema', () => {
    const after = until('control-ataca', (seed) => {
      const g = withItems(control(seed), { playerId: 'orden', key: TROLL_CONTROL });
      return run(g, read(g, TROLL_CONTROL, 'orden', unitsOf(g, 'rival', 'troll')[0]!.id));
    }, (g) => worksFor(g) === 'works');
    const troll = grabbed(after)[0]!;
    // Se pone con las fichas del atacante y recuerda de quién era.
    expect([troll.kind, troll.owner, hexKey(troll.hex), troll.controlled]).toEqual(['troll', 'orden', hexKey(NEAR), { from: 'rival' }]);
    expect(legendOf(after, TROLL_CONTROL).place.at).toBe('removed');
  });

  it('quien defiende arrebata una ficha del atacante, que se pone con él', () => {
    const after = until('control-defiende', (seed) => {
      const g = withItems(control(seed), { playerId: 'rival', key: ENT_CONTROL });
      return run(g, read(g, ENT_CONTROL, 'rival', unitsOf(g, 'orden', 'ent')[0]!.id));
    }, (g) => worksFor(g) === 'works');
    const ent = grabbed(after)[0]!;
    expect([ent.kind, ent.owner, hexKey(ent.hex), ent.controlled]).toEqual(['ent', 'rival', hexKey(DELVOR), { from: 'orden' }]);
  });

  it('con un 4 o un 5 no pasa nada, y con un 6 el enemigo se queda con la ficha más fuerte de ese tipo de quien lee', () => {
    const nothing = until('control-nada', (seed) => {
      const g = withItems(control(seed), { playerId: 'orden', key: TROLL_CONTROL });
      return run(g, read(g, TROLL_CONTROL, 'orden', unitsOf(g, 'rival', 'troll')[0]!.id));
    }, (g) => worksFor(g) === 'nothing');
    expect(grabbed(nothing)).toEqual([]);
    expect(legendOf(nothing, TROLL_CONTROL).place.at).toBe('removed');
    const perverted = until('control-pervierte', (seed) => {
      const g = withItems(control(seed, [{ type: 'placeUnit', owner: 'orden', kind: 'troll', hex: NEAR }]), { playerId: 'orden', key: TROLL_CONTROL });
      return run(g, read(g, TROLL_CONTROL, 'orden', unitsOf(g, 'rival', 'troll')[0]!.id));
    }, (g) => worksFor(g) === 'perverts');
    const stolen = grabbed(perverted)[0]!;
    expect([stolen.kind, stolen.owner, hexKey(stolen.hex), stolen.controlled]).toEqual(['troll', 'rival', hexKey(DELVOR), { from: 'orden' }]);
  });

  it('solo arrebata fichas del enemigo, del tipo del pergamino, que se puedan controlar', () => {
    const game = withItems(control('rechazos-control'), { playerId: 'orden', key: TROLL_CONTROL });
    const troll = unitsOf(game, 'rival', 'troll')[0]!;
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', unitsOf(game, 'rival', 'man-light-infantry')[0]!.id))).toMatch(/no es de un tipo que/);
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', unitsOf(game, 'orden', 'ent')[0]!.id))).toMatch(/del enemigo/);
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', 'u99'))).toMatch(/del enemigo/);
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', troll.id, { to: { q: 0, r: 0 } }))).toMatch(/fichas del bando/);
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', troll.id, { attackerIds: ids(unitsOf(game, 'orden', 'man-heavy-infantry')) }))).toMatch(/en la batalla/);
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', troll.id, { legendId: 'ley99' }))).toMatch(/ningún jugador/);
    // Un pergamino de otro alineamiento no lo lee un Lord de Orden.
    const crossed = withItems(control('cruzado-control'), { playerId: 'orden', key: ENT_CONTROL });
    expect(rejection(crossed, read(crossed, ENT_CONTROL, 'orden', unitsOf(crossed, 'rival', 'troll')[0]!.id))).toMatch(/alineamiento/);
  });

  it('un Sombrero Antimagia del enemigo lo anula', () => {
    const game = withItems(control('control-sombrero', [], 'neutral'), { playerId: 'orden', key: TROLL_CONTROL }, { playerId: 'rival', key: keyOf('robe', 'HM', 'neutral') });
    expect(rejection(game, read(game, TROLL_CONTROL, 'orden', unitsOf(game, 'rival', 'troll')[0]!.id))).toMatch(/Sombrero Antimagia/);
  });

  it('la ficha arrebatada no se mueve y se quita al acabar el combate', () => {
    const after = until('control-quita', (seed) => {
      const g = withItems(control(seed), { playerId: 'orden', key: TROLL_CONTROL });
      return run(g, read(g, TROLL_CONTROL, 'orden', unitsOf(g, 'rival', 'troll')[0]!.id));
    }, (g) => worksFor(g) === 'works');
    const troll = grabbed(after)[0]!;
    expect(rejection(after, { type: 'moveUnits', unitIds: [troll.id], to: DELVOR })).toMatch(/arrebatada/);
    const released = run(after, { type: 'releaseControlled' });
    expect(released.state.units[troll.id]).toBeUndefined();
    expect(rejection(released, { type: 'releaseControlled' })).toMatch(/Ninguna|ninguna/);
    // Retirarse o avanzar sí es un movimiento de la batalla, una vez librada.
    const fought = run(after, { type: 'rollRound', attacker: 'orden', attackerIds: ids(unitsOf(after, 'orden')), defenderIds: ids(unitsOf(after, 'rival')), round: 1 });
    expect(dispatch(fought, { type: 'moveUnits', unitIds: [troll.id], to: { q: NEAR.q, r: NEAR.r + 1 }, reason: 'retreat' }).ok).toBe(true);
  });

  it('en árbitro se lee antes de la primera ronda, en el combate, y no se sale del combate con fichas arrebatadas', () => {
    const base = withItems(control('arbitro-control'), { playerId: 'orden', key: TROLL_CONTROL });
    const referee = run(base, { type: 'setMode', mode: 'referee' });
    const troll = unitsOf(referee, 'rival', 'troll')[0]!;
    expect(rejection(referee, read(referee, TROLL_CONTROL, 'orden', troll.id))).toMatch(/fase de combate/);
    const combat = run(referee, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(rejection(combat, read(combat, TROLL_CONTROL, 'orden', troll.id, { round: 1 }))).toMatch(/antes de la primera ronda/);
    const after = until('arbitro-control-ok', (seed) => {
      const g = run(withItems(control(seed), { playerId: 'orden', key: TROLL_CONTROL }), { type: 'setMode', mode: 'referee' }, { type: 'nextPhase' }, { type: 'nextPhase' });
      return run(g, read(g, TROLL_CONTROL, 'orden', unitsOf(g, 'rival', 'troll')[0]!.id, { round: 0 }));
    }, (g) => worksFor(g) === 'works');
    expect(rejection(after, { type: 'nextPhase' })).toMatch(/arrebatada/);
    expect(rejection(after, { type: 'endTurn' })).toMatch(/arrebatada/);
    const released = run(after, { type: 'releaseControlled' });
    expect(dispatch(released, { type: 'nextPhase' }).ok).toBe(true);
  });

  it('en un fichero de verdad, el control se rehace y el dado retocado se rechaza', () => {
    const base = realGame('control-fichero', 'chaos', (g) => holds(g, 'orden', TROLL_CONTROL));
    const game = run(base, { type: 'placeUnit', owner: 'rival', kind: 'troll', hex: DELVOR });
    const after = run(game, read(game, TROLL_CONTROL, 'orden', unitsOf(game, 'rival', 'troll')[0]!.id));
    const file = JSON.parse(JSON.stringify(toGameFile(after, { name: 'x', setupSteps: 1 })));
    const again = parseGameFile(JSON.stringify(file));
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.game.state).toEqual(after.state);
    const e = file.history.flat().find((x: any) => x.type === 'ItemActed');
    e.die = e.die === 6 ? 1 : e.die + 1;
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});

describe('moverse más, volar y viajar por mar con objetos', () => {
  const FLUTE = keyOf('horn', 'FS', 'neutral');
  const HARP = keyOf('horn', 'HH', 'order');
  const BOOTS = keyOf('robe', 'BE', 'chaos');
  const WAVES = keyOf('ring', 'RWA', 'neutral');
  const set = (game: Game, key: string, player: string, mode?: 'speed' | 'fly'): Extract<Command, { type: 'setMoveItem' }> => ({
    type: 'setMoveItem',
    legendId: legendOf(game, key).id,
    leaderId: unitsOf(game, player, 'lord')[0]!.id,
    ...(mode ? { mode } : {}),
  });
  const lordOf = (game: Game, player: string) => game.state.units[unitsOf(game, player, 'lord')[0]!.id]!;

  it('una Flauta de la Velocidad da 20 MP al líder este turno, y al siguiente vuelve a 10', () => {
    const game = withItems(battle('flauta', 'neutral'), { playerId: 'rival', key: FLUTE });
    const fast = run(game, set(game, FLUTE, 'rival'));
    expect(lordOf(fast, 'rival').moveBoost).toEqual({ mp: 20, mode: 'land', legendId: legendOf(fast, FLUTE).id });
    // Mueve más de 10 MP de una vez; sin el objeto, no podría.
    const lord = lordOf(fast, 'rival');
    expect(dispatch(game, { type: 'moveUnits', unitIds: [lord.id], to: NEAR, mp: [15] }).ok).toBe(false);
    const moved = run(fast, { type: 'moveUnits', unitIds: [lord.id], to: NEAR, mp: [15] });
    expect(lordOf(moved, 'rival').mpSpent).toBe(15);
    // El alcance de la pila usa los MP del objeto.
    expect(stackReach(fast.state, WORLD, [lord.id])?.mp).toBe(20);
    expect(stackReach(game.state, WORLD, [lord.id])?.mp).toBe(10);
    const next = run(moved, { type: 'advanceTurn' });
    expect(lordOf(next, 'rival').moveBoost).toBeUndefined();
    expect(lordOf(next, 'rival').mpSpent).toBe(0);
    expect(stackReach(next.state, WORLD, [lord.id])?.mp).toBe(10);
  });

  it('un Arpa del Cielo deja volar 10 MP: el líder se mueve por aire', () => {
    const game = withItems(battle('arpa'), { playerId: 'orden', key: HARP });
    const flying = run(game, set(game, HARP, 'orden'));
    const lord = lordOf(flying, 'orden');
    expect(lord.moveBoost?.mode).toBe('air');
    const reach = stackReach(flying.state, WORLD, [lord.id])!;
    expect([reach.mode, reach.mp]).toEqual(['air', 10]);
    // Una ficha que vuela llega a más hexes que a pie.
    const walking = stackReach(game.state, WORLD, [lord.id])!;
    expect(reach.hexes.size).toBeGreaterThan(walking.hexes.size);
  });

  it('las Botas de Emyaj son 20 MP por tierra o vuelo de 10, a elegir', () => {
    const game = withItems(battle('botas'), { playerId: 'rival', key: BOOTS });
    expect(lordOf(run(game, set(game, BOOTS, 'rival', 'speed')), 'rival').moveBoost).toMatchObject({ mp: 20, mode: 'land' });
    expect(lordOf(run(game, set(game, BOOTS, 'rival', 'fly')), 'rival').moveBoost).toMatchObject({ mp: 10, mode: 'air' });
    // Sin decir nada, vuela.
    expect(lordOf(run(game, set(game, BOOTS, 'rival')), 'rival').moveBoost).toMatchObject({ mp: 10, mode: 'air' });
    // Un objeto que solo da velocidad no deja volar, y uno que vuela no da 20 por tierra.
    const flute = withItems(battle('solo-velocidad', 'neutral'), { playerId: 'rival', key: FLUTE });
    expect(rejection(flute, set(flute, FLUTE, 'rival', 'fly'))).toMatch(/no deja volar/);
    const harp = withItems(battle('solo-vuelo'), { playerId: 'orden', key: HARP });
    expect(rejection(harp, set(harp, HARP, 'orden', 'speed'))).toMatch(/no da más movimiento por tierra/);
  });

  it('el Anillo de las Olas hace viajar 16 MP por agua, si el líder sale de la costa, un río, un lago o el mar', () => {
    let coast: Hex | null = null;
    let inland: Hex | null = null;
    for (let q = 0; q < 60; q++) {
      for (let r = 0; r < 45; r++) {
        const h = { q, r };
        const t = WORLD.terrainAt(h);
        if (t === null || t === 'sea' || t === 'lake') continue;
        if (!coast && WORLD.isCoast(h)) coast = h;
        if (!inland && !WORLD.isCoast(h) && neighbors(h).every((n) => !WORLD.side(h, n).river && !['sea', 'lake'].includes(WORLD.terrainAt(n) ?? ''))) inland = h;
      }
    }
    const base = withItems(battle('olas', 'neutral'), { playerId: 'rival', key: WAVES });
    const lordId = unitsOf(base, 'rival', 'lord')[0]!.id;
    const shore = run(base, { type: 'moveUnits', unitIds: [lordId], to: coast! });
    const sailing = run(shore, set(shore, WAVES, 'rival'));
    expect(lordOf(sailing, 'rival').moveBoost).toMatchObject({ mp: 16, mode: 'sea' });
    expect(stackReach(sailing.state, WORLD, [lordId])?.mode).toBe('sea');
    const far = run(base, { type: 'moveUnits', unitIds: [lordId], to: inland! });
    expect(rejection(far, set(far, WAVES, 'rival'))).toMatch(/puerto, el mar/);
  });

  it('el objeto se usa una vez por turno, antes de moverse, con un líder suyo y una sola vez por líder', () => {
    const game = withItems(battle('reglas-mov', 'neutral'), { playerId: 'rival', key: FLUTE }, { playerId: 'rival', key: keyOf('ring', 'RS', 'chaos') });
    const fast = run(game, set(game, FLUTE, 'rival'));
    expect(rejection(fast, set(fast, FLUTE, 'rival'))).toMatch(/ya se ha usado en este turno/);
    const lord = lordOf(game, 'rival');
    const moved = run(game, { type: 'moveUnits', unitIds: [lord.id], to: NEAR, mp: [2] });
    expect(rejection(moved, set(moved, FLUTE, 'rival'))).toMatch(/ya se ha movido/);
    // El otro líder del jugador sí puede, con otro objeto o al turno siguiente.
    const wizardSet: Command = { type: 'setMoveItem', legendId: legendOf(fast, FLUTE).id, leaderId: unitsOf(fast, 'rival', 'wizard')[0]!.id };
    expect(rejection(fast, wizardSet)).toMatch(/ya se ha usado/);
    expect(rejection(game, { ...set(game, FLUTE, 'rival'), leaderId: unitsOf(game, 'orden', 'lord')[0]!.id })).toMatch(/mismo jugador/);
  });

  it('en árbitro se usa en la fase de movimiento del jugador al que le toca', () => {
    const game = withItems(battle('arbitro-mov'), { playerId: 'orden', key: HARP }, { playerId: 'rival', key: keyOf('horn', 'FS', 'neutral') });
    const referee = run(game, { type: 'setMode', mode: 'referee' });
    expect(dispatch(referee, set(referee, HARP, 'orden')).ok).toBe(true);
    const later = run(referee, { type: 'nextPhase' });
    expect(rejection(later, set(later, HARP, 'orden'))).toMatch(/fase de movimiento/);
  });
});
