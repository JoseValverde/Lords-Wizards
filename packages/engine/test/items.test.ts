import { describe, expect, it } from 'vitest';
import { battleOdds, type AppliedItem } from '../src/battle.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { applyEvent, createGame, dispatch, type Game } from '../src/game.ts';
import { fromOffset, type Hex } from '../src/hex.ts';
import { isActiveEffect, itemEffect, itemOutcome, itemsHeldBy, levelBonus, replayItemUse, rollItemUse } from '../src/items.ts';
import { levelOf } from '../src/leaders.ts';
import { magicItem, MAGIC_ITEMS } from '../src/legends.ts';
import { mapTerrainFromFile, type MapTerrain, type TerrainFile } from '../src/movement.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';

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
const NEAR = { q: DELVOR.q, r: DELVOR.r + 1 };

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

/** Da a los jugadores objetos ya identificados, sin pasar por el reparto: para probar sus efectos. */
function withItems(game: Game, ...items: { playerId: string; key: string }[]): Game {
  const ids = items.map((_, i) => `ley${String(i + 1).padStart(2, '0')}`);
  const events: GameEvent[] = [
    { type: 'LegendsSetUp', deals: [], spots: [], dealt: items.map((it, i) => ({ legendId: ids[i]!, playerId: it.playerId })), discarded: [], placed: [], rng: game.state.rng },
    ...items.map((it, i): GameEvent => ({ type: 'ItemIdentified', legendId: ids[i]!, rolls: [1], item: it.key, rng: game.state.rng })),
  ];
  return { history: [...game.history, events], state: events.reduce(applyEvent, game.state) };
}

const keyOf = (category: string, code: string, alignment: string | null) => MAGIC_ITEMS.find((i) => i.category === category && i.code === code && i.alignment === alignment)!.key;
const legendOf = (game: Game, key: string) => Object.values(game.state.legends).find((l) => l.item === key)!;
const unitsOf = (game: Game, owner: string, kind?: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && (kind === undefined || u.kind === kind));
const ids = (units: readonly Unit[]) => units.map((u) => u.id);

/** Orden (Lord, Wizard e infantería) junto a la ciudad contra Caos (Lord, Wizard y cuatro fichas) en Delvor. */
function battle(seed: string): Game {
  return run(
    createGame(seed),
    ...players,
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: DELVOR },
    ...Array.from({ length: 4 }, (): Command => ({ type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR })),
  );
}

const useCommand = (game: Game, legendId: string, leaderId: string, attacker = 'orden'): Extract<Command, { type: 'useItem' }> => ({
  type: 'useItem',
  legendId,
  leaderId,
  attacker,
  attackerIds: ids(unitsOf(game, attacker)),
  defenderIds: ids(unitsOf(game, attacker === 'orden' ? 'caos' : 'orden')),
});

const used = (game: Game): Extract<GameEvent, { type: 'ItemUsed' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'ItemUsed');
  if (!e || e.type !== 'ItemUsed') throw new Error('Falta el uso del objeto');
  return e;
};

describe('efectos de los objetos', () => {
  it('cada objeto con efecto en combate sale de la hoja MIT', () => {
    expect(itemEffect(magicItem(keyOf('sword', 'SWI', 'order'))!)).toEqual({ type: 'weaken', attack: 2, defense: 2 });
    expect(itemEffect(magicItem(keyOf('sword', 'SWH', 'neutral'))!)).toEqual({ type: 'weaken', attack: 4, defense: 4 });
    expect(itemEffect(magicItem(keyOf('horn', 'HK', 'chaos'))!)).toEqual({ type: 'kill', upTo: 4 });
    expect(itemEffect(magicItem(keyOf('horn', 'DE', 'chaos'))!)).toEqual({ type: 'kill', upTo: 3, everyone: true });
    expect(itemEffect(magicItem(keyOf('robe', 'CS', 'order'))!)).toEqual({ type: 'shift', columns: 2 });
    expect(itemEffect(magicItem(keyOf('ring', 'AS', 'chaos'))!)).toEqual({ type: 'kill', upTo: 3 });
    expect(itemEffect(magicItem(keyOf('magic', 'SOS', null))!)).toEqual({ type: 'mind' });
    expect(itemEffect(magicItem(keyOf('ring-of-power', 'ROP', 'order'))!)).toEqual({ type: 'power' });
    // Las dos "RD" son cosas distintas: la túnica es una perdición y el anillo invoca.
    expect(itemEffect(magicItem(keyOf('robe', 'RD', 'neutral'))!)?.type).toBe('bane');
    expect(itemEffect(magicItem(keyOf('ring', 'RD', 'chaos'))!)).toBeUndefined();
    // Moverse, invocar o construir no cambia una batalla.
    expect(itemEffect(magicItem(keyOf('horn', 'FS', 'neutral'))!)).toBeUndefined();
    expect(itemEffect(magicItem(keyOf('scroll', 'SCB', 'neutral'))!)).toBeUndefined();
  });

  it('los bonos de nivel son fijos y el resto se usa en la ronda', () => {
    expect(isActiveEffect({ type: 'level', lord: 3 })).toBe(false);
    expect(isActiveEffect({ type: 'power' })).toBe(false);
    expect(isActiveEffect({ type: 'kill', upTo: 1 })).toBe(true);
    expect(isActiveEffect({ type: 'stop' })).toBe(true);
  });

  it('la eficacia es la de la hoja MIT: 1 a 3 funciona, 4 y 5 nada, 6 se pervierte', () => {
    expect([1, 2, 3, 4, 5, 6].map(itemOutcome)).toEqual(['works', 'works', 'works', 'nothing', 'nothing', 'perverts']);
  });
});

describe('niveles que suman los objetos', () => {
  const lordOf = (g: Game, o: string) => unitsOf(g, o, 'lord')[0]!;
  const wizardOf = (g: Game, o: string) => unitsOf(g, o, 'wizard')[0]!;

  it('un Anillo de la Sabiduría suma 3 al Lord, y no al Wizard', () => {
    const game = withItems(battle('niveles'), { playerId: 'orden', key: keyOf('ring', 'RWIS', 'order') });
    expect(levelBonus(game.state, lordOf(game, 'orden'), 'lord')).toEqual({ total: 3, items: ['Anillo de la Sabiduría'] });
    expect(levelBonus(game.state, wizardOf(game, 'orden'), 'wizard').total).toBe(0);
    expect(levelBonus(game.state, lordOf(game, 'caos'), 'lord').total).toBe(0);
  });

  it('suman todos los que lleva el jugador, y un Anillo de Poder suma 4 al líder de cada tipo', () => {
    const game = withItems(battle('suman'), { playerId: 'caos', key: keyOf('ring-of-power', 'ROP', 'chaos') }, { playerId: 'caos', key: keyOf('ring', 'RI', 'chaos') }, { playerId: 'caos', key: keyOf('robe', 'SZ', 'chaos') });
    expect(levelBonus(game.state, wizardOf(game, 'caos'), 'wizard').total).toBe(4 + 2 + 2);
    expect(levelBonus(game.state, lordOf(game, 'caos'), 'lord').total).toBe(4);
    // En el duelo del otro tipo un líder no cuenta: ni nivel ni objetos.
    expect(levelBonus(game.state, lordOf(game, 'caos'), 'wizard').total).toBe(0);
  });

  it('no suma lo que el líder no puede usar, ni lo que sigue sin identificar', () => {
    // La Túnica de la Sabiduría es de Neutralidad: un Lord de Orden no la usa (regla 20a).
    const game = withItems(battle('no-suma'), { playerId: 'orden', key: keyOf('robe', 'RW', 'neutral') });
    expect(levelBonus(game.state, lordOf(game, 'orden'), 'lord').total).toBe(0);
    // Un objeto sin identificar no suma nada, aunque sea de su jugador.
    const unidentified = run(battle('sin-identificar'), { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 8 }], spots: [] });
    expect(itemsHeldBy(unidentified.state, 'orden')).toEqual([]);
    expect(levelBonus(unidentified.state, lordOf(unidentified, 'orden'), 'lord').total).toBe(0);
  });

  it('los niveles de los objetos cuentan en el duelo, y el asterisco sube el nivel propio', () => {
    const base = withItems(battle('duelo-objetos'), { playerId: 'orden', key: keyOf('ring', 'RWIS', 'order') });
    const fought = run(base, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: ids(unitsOf(base, 'orden')), defenderIds: ids(unitsOf(base, 'caos')) });
    const e = fought.history.at(-1)![0]!;
    if (e.type !== 'LeadersEngaged') throw new Error('falta el duelo');
    expect([e.attackerLevel, e.defenderLevel]).toEqual([4, 1]);
    // Sube el nivel de verdad (1), no el que suman los objetos.
    expect(levelOf(lordOf(fought, 'orden'))).toBeLessThanOrEqual(2);
    expect(levelOf(lordOf(fought, 'orden'))).toBeGreaterThanOrEqual(1);
  });

  it('un fichero con un nivel de más por un objeto que no existe se rechaza', () => {
    const base = battle('fichero-niveles');
    const fought = run(base, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: ids(unitsOf(base, 'orden')), defenderIds: ids(unitsOf(base, 'caos')) });
    const file = JSON.parse(JSON.stringify(toGameFile(fought, { name: 'x', setupSteps: 0 })));
    const duel = file.history.flat().find((e: any) => e.type === 'LeadersEngaged');
    duel.attackerLevel = 4;
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});

describe('usar un objeto en la batalla (regla 21c)', () => {
  const HORN_STUN = keyOf('horn', 'HST', 'order');
  const SOS = keyOf('magic', 'SOS', null);

  it('el dado de eficacia y un dado por ficha enemiga: caen las que sacan el mínimo', () => {
    let seen = { works: 0, nothing: 0, perverts: 0 };
    for (let i = 0; i < 300; i++) {
      const base = withItems(battle(`cuerno-${i}`), { playerId: 'orden', key: HORN_STUN });
      const lord = unitsOf(base, 'orden', 'lord')[0]!;
      const after = run(base, useCommand(base, legendOf(base, HORN_STUN).id, lord.id));
      const e = used(after);
      const outcome = itemOutcome(e.die);
      seen = { ...seen, [outcome]: seen[outcome] + 1 };
      expect(after.state.rng).toEqual(e.rng);
      const enemy = unitsOf(base, 'caos').filter((u) => u.kind === 'man-light-infantry');
      if (outcome === 'works') {
        // Se tira por las cuatro fichas enemigas, sin los líderes, y caen las que sacan 1.
        expect(e.rolls.map((r) => r.unitId).sort()).toEqual(ids(enemy).sort());
        const fallen = e.rolls.filter((r) => r.die === 1).map((r) => r.unitId);
        expect(unitsOf(after, 'caos').filter((u) => u.kind === 'man-light-infantry').map((u) => u.id).sort()).toEqual(ids(enemy).filter((id) => !fallen.includes(id)).sort());
        expect(unitsOf(after, 'caos', 'lord')).toHaveLength(1);
      } else if (outcome === 'nothing') {
        expect(e.rolls).toEqual([]);
        expect(Object.keys(after.state.units)).toEqual(Object.keys(base.state.units));
      } else {
        // Se vuelve contra quien lo usa: tira por sus propias fichas, sin líderes.
        expect(e.rolls.map((r) => r.unitId).sort()).toEqual(ids(unitsOf(base, 'orden', 'man-heavy-infantry')));
      }
    }
    expect(seen.works).toBeGreaterThan(50);
    expect(seen.nothing).toBeGreaterThan(50);
    expect(seen.perverts).toBeGreaterThan(10);
  });

  it('los monstruos no caen por magia, y el Tambor del Terremoto tira también por los líderes de los dos bandos', () => {
    const DE = keyOf('horn', 'DE', 'chaos');
    for (let i = 0; i < 100; i++) {
      const base = withItems(
        run(battle(`terremoto-${i}`), { type: 'placeUnit', owner: 'caos', kind: 'monster-A', hex: DELVOR }),
        { playerId: 'caos', key: DE },
      );
      const lord = unitsOf(base, 'caos', 'lord')[0]!;
      const after = run(base, {
        type: 'useItem',
        legendId: legendOf(base, DE).id,
        leaderId: lord.id,
        attacker: 'orden',
        attackerIds: ids(unitsOf(base, 'orden')),
        defenderIds: ids(Object.values(base.state.units).filter((u) => u.owner !== 'orden')),
      });
      const e = used(after);
      if (itemOutcome(e.die) === 'nothing') continue;
      const rolled = e.rolls.map((r) => r.unitId);
      expect(rolled).toContain(unitsOf(base, 'orden', 'lord')[0]!.id);
      expect(rolled).toContain(lord.id);
      expect(rolled).not.toContain(Object.values(base.state.units).find((u) => u.kind === 'monster-A')!.id);
      return;
    }
    throw new Error('Ninguna semilla dio un terremoto que funcione');
  });

  it('el Bastón de Golpear baja al líder enemigo de más nivel a nivel 1 con un 1', () => {
    let reset = 0;
    for (let i = 0; i < 400; i++) {
      let base = withItems(battle(`baston-${i}`), { playerId: 'orden', key: SOS });
      base = run(base, { type: 'setLevel', unitId: unitsOf(base, 'caos', 'lord')[0]!.id, level: 5 });
      const wizard = unitsOf(base, 'orden', 'wizard')[0]!;
      const after = run(base, useCommand(base, legendOf(base, SOS).id, wizard.id));
      const e = used(after);
      const outcome = itemOutcome(e.die);
      if (outcome === 'nothing') {
        expect(e.rolls).toEqual([]);
        continue;
      }
      expect(e.rolls).toHaveLength(1);
      // Contra el Lord de nivel 5 si funciona; contra el Wizard o el Lord propios más altos si se pervierte.
      if (outcome === 'works') expect(e.rolls[0]!.unitId).toBe(unitsOf(base, 'caos', 'lord')[0]!.id);
      if (e.rolls[0]!.die === 1 && outcome === 'works') {
        expect(levelOf(after.state.units[e.rolls[0]!.unitId]!)).toBe(1);
        reset++;
      } else {
        expect(levelOf(after.state.units[e.rolls[0]!.unitId]!)).toBe(levelOf(base.state.units[e.rolls[0]!.unitId]!));
      }
    }
    expect(reset).toBeGreaterThan(5);
  });

  it('los objetos de efecto fijo en la batalla (espadas, túnicas) solo tiran la eficacia', () => {
    const SWI = keyOf('sword', 'SWI', 'order');
    const base = withItems(battle('espada'), { playerId: 'orden', key: SWI });
    const after = run(base, useCommand(base, legendOf(base, SWI).id, unitsOf(base, 'orden', 'lord')[0]!.id));
    expect(used(after).rolls).toEqual([]);
    expect(Object.keys(after.state.units)).toEqual(Object.keys(base.state.units));
  });

  it('rechaza lo que no se puede usar', () => {
    const base = withItems(
      battle('rechazos-objetos'),
      { playerId: 'orden', key: HORN_STUN },
      { playerId: 'orden', key: keyOf('ring', 'RWIS', 'order') },
      { playerId: 'orden', key: keyOf('horn', 'HD', 'neutral') },
      { playerId: 'orden', key: keyOf('horn', 'FS', 'neutral') },
      { playerId: 'caos', key: keyOf('horn', 'HK', 'chaos') },
    );
    const lord = unitsOf(base, 'orden', 'lord')[0]!;
    const stun = legendOf(base, HORN_STUN).id;
    expect(rejection(base, useCommand(base, legendOf(base, keyOf('ring', 'RWIS', 'order')).id, lord.id))).toMatch(/no hay que usarlo/);
    expect(rejection(base, useCommand(base, legendOf(base, keyOf('horn', 'HD', 'neutral')).id, lord.id))).toMatch(/alineamiento/);
    expect(rejection(base, useCommand(base, legendOf(base, keyOf('horn', 'FS', 'neutral')).id, lord.id))).toMatch(/a mano/);
    // El objeto de Caos no es de Orden.
    expect(rejection(base, useCommand(base, legendOf(base, keyOf('horn', 'HK', 'chaos')).id, lord.id))).toMatch(/mismo jugador/);
    // Un líder que no combate, un objeto que no está, una ficha que no es líder.
    expect(rejection(base, { ...useCommand(base, stun, lord.id), attackerIds: ids(unitsOf(base, 'orden', 'man-heavy-infantry')) })).toMatch(/en la batalla/);
    expect(rejection(base, useCommand(base, 'ley99', lord.id))).toMatch(/ningún jugador/);
    expect(rejection(base, useCommand(base, stun, unitsOf(base, 'orden', 'man-heavy-infantry')[0]!.id))).toMatch(/Solo un Lord o un Wizard/);
    // Sin identificar.
    for (let i = 0; i < 200; i++) {
      const blind = run(battle(`ciega-${i}`), { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 8 }], spots: [] });
      const held = Object.values(blind.state.legends).find((l) => l.place.at === 'player' && l.counter.kind === 'item');
      if (!held) continue;
      expect(rejection(blind, useCommand(blind, held.id, unitsOf(blind, 'orden', 'lord')[0]!.id))).toMatch(/identificar/);
      return;
    }
    throw new Error('Ninguna semilla dio un objeto');
  });

  it('rehacer los dados de un uso da lo mismo, y una tirada retocada no cuadra', () => {
    for (let i = 0; i < 300; i++) {
      const base = withItems(battle(`fichero-uso-${i}`), { playerId: 'orden', key: HORN_STUN });
      const after = run(base, useCommand(base, legendOf(base, HORN_STUN).id, unitsOf(base, 'orden', 'lord')[0]!.id));
      if (itemOutcome(used(after).die) !== 'works') continue;
      // El reparto sintético no sale del dado: se prueba el uso suelto, rehaciéndolo contra el estado anterior.
      const e = used(after);
      const again = replayItemUse(base.state.rng, e.rolls);
      expect([again.die, again.rolls, again.rng]).toEqual([e.die, e.rolls, e.rng]);
      // Con una tirada retocada, lo que sale del dado ya no coincide con lo escrito.
      const forged = e.rolls.map((r, k) => (k === 0 ? { ...r, die: r.die === 6 ? 5 : r.die + 1 } : r));
      expect(replayItemUse(base.state.rng, forged).rolls).not.toEqual(forged);
      return;
    }
    throw new Error('Ninguna semilla dio un uso que funcione');
  });

  it('en un fichero de verdad, el uso se rehace y un dado retocado se rechaza', () => {
    for (let i = 0; i < 4000; i++) {
      let game = run(battle(`real-${i}`), { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 8 }], spots: [] });
      const held = Object.values(game.state.legends).find((l) => l.place.at === 'player' && l.counter.kind === 'item');
      if (!held) continue;
      game = run(game, { type: 'identifyItem', legendId: held.id });
      const legend = game.state.legends[held.id]!;
      const effect = itemEffect(magicItem(legend.item!)!);
      if (!effect || effect.type !== 'kill' || itemsHeldBy(game.state, 'orden').length === 0) continue;
      const lord = unitsOf(game, 'orden', 'lord')[0]!;
      const wizard = unitsOf(game, 'orden', 'wizard')[0]!;
      const who = [lord, wizard].find((u) => dispatch(game, useCommand(game, legend.id, u.id)).ok);
      if (!who) continue;
      game = run(game, useCommand(game, legend.id, who.id));
      if (used(game).rolls.length === 0) continue;
      const file = toGameFile(game, { name: 'x', setupSteps: 0 });
      const read = parseGameFile(JSON.stringify(file));
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.game.state).toEqual(game.state);
      const forged = (change: (e: any) => void): string => {
        const copy = JSON.parse(JSON.stringify(file));
        change(copy.history.flat().find((e: any) => e.type === 'ItemUsed'));
        return JSON.stringify(copy);
      };
      expect(parseGameFile(forged((e) => (e.die = e.die === 6 ? 1 : e.die + 1)))).toMatchObject({ ok: false });
      expect(parseGameFile(forged((e) => (e.rolls[0].die = e.rolls[0].die === 6 ? 1 : e.rolls[0].die + 1)))).toMatchObject({ ok: false });
      expect(parseGameFile(forged((e) => e.rolls.pop()))).toMatchObject({ ok: false });
      return;
    }
    throw new Error('Ninguna semilla dio un objeto de bajas que funcione');
  });

  it('rollItemUse no tira por fichas si el objeto no hace nada', () => {
    const effect = { type: 'kill', upTo: 1 } as const;
    for (let i = 0; i < 100; i++) {
      const rng = createGame(`dado-${i}`).state.rng;
      const r = rollItemUse(rng, effect, { enemy: ['a', 'b'], own: ['c'] });
      expect(r.rolls.map((x) => x.unitId)).toEqual(r.outcome === 'works' ? ['a', 'b'] : r.outcome === 'perverts' ? ['c'] : []);
    }
  });
});

describe('objetos en la fuerza y la columna de una batalla', () => {
  const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
  const map: MapTerrain = mapTerrainFromFile({ version: 1, legend: { c: 'clear' }, rows: Array(7).fill('ccccccc'), cities: [], coast: [], rivers: [], roads: [], trails: [], cliffs: [] } satisfies TerrainFile, 'odd-q');
  const DEFENDER = C(3, 3);
  const SOUTH = C(3, 4);

  function table(...units: { owner: 'orden' | 'caos'; kind: string; at: Hex }[]): Game {
    return run(createGame('objetos'), ...players, ...units.map((u): Command => ({ type: 'placeUnit', owner: u.owner, kind: u.kind, hex: u.at })));
  }
  const game = table(
    { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    { owner: 'caos', kind: 'man-medium-horse', at: DEFENDER },
    { owner: 'caos', kind: 'dragon-red', at: DEFENDER },
  );
  const attackers = ids(unitsOf(game, 'orden'));
  const odds = (...items: AppliedItem[]) => battleOdds(game.state, map, attackers, DEFENDER, { items });
  // 10 de ataque contra 4 + 12 de defensa: diferencia −6.
  const plain = odds();

  it('sin objetos, lo de siempre', () => {
    expect([plain.attack, plain.defense, plain.difference]).toEqual([10, 16, -6]);
  });

  it('una espada resta a cada ficha enemiga, y una perdición deja la ficha en 1', () => {
    expect(odds({ name: 'Espada de Hielo', effect: { type: 'weaken', attack: 2, defense: 2 }, favors: 'attacker' }).defense).toBe(12);
    expect(odds({ name: 'Espada de los Héroes', effect: { type: 'weaken', attack: 4, defense: 4 }, favors: 'attacker' }).defense).toBe(8);
    // A favor del defensor resta al ataque.
    expect(odds({ name: 'Túnica de Hielo', effect: { type: 'weaken', attack: 2 }, favors: 'defender' }).attack).toBe(6);
    // Perdición del dragón rojo: el dragón queda en 1 de defensa.
    const bane = odds({ name: 'Perdición de los dragones rojos', effect: { type: 'bane', kinds: ['dragon-red'] }, favors: 'attacker' });
    expect(bane.defense).toBe(5);
    expect(bane.reasons.some((r) => /Perdición de los dragones rojos/.test(r))).toBe(true);
  });

  it('un cuerno suma a las fichas propias, y no baja de 0', () => {
    expect(odds({ name: 'Cuerno del Valor', effect: { type: 'boost', attack: 2 }, favors: 'attacker' }).attack).toBe(14);
    expect(odds({ name: 'Tambor de la Fuerza', effect: { type: 'boost', attack: 2, defense: 2 }, favors: 'defender' }).defense).toBe(20);
    expect(odds({ name: 'Espada de los Héroes', effect: { type: 'weaken', attack: 4, defense: 4 }, favors: 'defender' }).attack).toBe(2);
  });

  it('una capa desplaza la columna a favor de quien la usa', () => {
    const shifted = (n: AppliedItem['favors']) => odds({ name: 'Capa de Sinthea', effect: { type: 'shift', columns: 2 }, favors: n }).column;
    expect(shifted('attacker')).toBe(plain.column + 2);
    expect(shifted('defender')).toBe(plain.column - 2);
  });
});
