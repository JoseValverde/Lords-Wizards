import { describe, expect, it } from 'vitest';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, type Game } from '../src/game.ts';
import { hexKey } from '../src/hex.ts';
import { antimagicOf, hasInspiration, itemEffect, itemOutcome, levelBonus, replayItemUse, ringProblem, rollItemUse } from '../src/items.ts';
import { duelBetween, POWER_RING_LEVEL } from '../src/leaders.ts';
import { magicItem } from '../src/legends.ts';
import { battle, DELVOR, holds, ids, keyOf, legendOf, realGame, rejection, run, takeRing, unitsOf, withItems } from './helpers.ts';

const sides = (game: Game) => ({ attacker: 'orden', attackerIds: ids(unitsOf(game, 'orden')), defenderIds: ids(unitsOf(game, 'rival')) });
const use = (game: Game, legendId: string, leaderId: string): Extract<Command, { type: 'useItem' }> => ({ type: 'useItem', legendId, leaderId, ...sides(game) });
const duel = (game: Game, kind: 'lord' | 'wizard', power?: string[]): Extract<Command, { type: 'fightLeaders' }> => ({ type: 'fightLeaders', kind, ...sides(game), ...(power ? { power } : {}) });
const engaged = (game: Game): Extract<GameEvent, { type: 'LeadersEngaged' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'LeadersEngaged');
  if (!e || e.type !== 'LeadersEngaged') throw new Error('Falta el duelo');
  return e;
};
const used = (game: Game): Extract<GameEvent, { type: 'ItemUsed' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'ItemUsed');
  if (!e || e.type !== 'ItemUsed') throw new Error('Falta el uso del objeto');
  return e;
};

const HAT = keyOf('robe', 'HM', 'neutral');
const PANIC = keyOf('horn', 'HP', 'chaos');
const INSPIRATION = keyOf('horn', 'HI', 'order');
const POWER = (a: string) => keyOf('ring-of-power', 'ROP', a);

describe('el Sombrero Antimagia (hoja MIT, HM)', () => {
  it('actúa solo: es un efecto de la hoja y no se usa en la ronda', () => {
    expect(itemEffect(magicItem(HAT)!)).toEqual({ type: 'antimagic' });
    const game = withItems(battle('sombrero', 'neutral'), { playerId: 'rival', key: HAT });
    expect(rejection(game, use(game, legendOf(game, HAT).id, unitsOf(game, 'rival', 'lord')[0]!.id))).toMatch(/actúa solo/);
  });

  it('lo lleva un líder del bando que puede usarlo, y lo ve el bando contrario', () => {
    const game = withItems(battle('quien-lo-lleva', 'neutral'), { playerId: 'rival', key: HAT });
    expect(antimagicOf(game.state, unitsOf(game, 'rival'))?.name).toBe('Sombrero Antimagia');
    expect(antimagicOf(game.state, unitsOf(game, 'orden'))).toBeUndefined();
    // Sin un líder suyo en el bando, el sombrero no está en la batalla.
    expect(antimagicOf(game.state, unitsOf(game, 'rival', 'man-light-infantry'))).toBeUndefined();
    // Un Lord de Orden no podría usarlo si fuera suyo (es de Neutralidad).
    const order = withItems(battle('de-orden'), { playerId: 'orden', key: HAT });
    expect(antimagicOf(order.state, unitsOf(order, 'orden'))).toBeUndefined();
  });

  it('anula los objetos del enemigo: no los deja usar y no suman niveles', () => {
    const game = withItems(battle('anula', 'neutral'), { playerId: 'rival', key: HAT }, { playerId: 'orden', key: keyOf('horn', 'HST', 'order') }, { playerId: 'orden', key: keyOf('ring', 'RWIS', 'order') });
    const lord = unitsOf(game, 'orden', 'lord')[0]!;
    expect(rejection(game, use(game, legendOf(game, keyOf('horn', 'HST', 'order')).id, lord.id))).toMatch(/Sombrero Antimagia.*anula/);
    // El Anillo de la Sabiduría suma 3 niveles, salvo frente al sombrero.
    expect(levelBonus(game.state, lord, 'lord').total).toBe(3);
    expect(levelBonus(game.state, lord, 'lord', unitsOf(game, 'rival')).total).toBe(0);
    const fought = run(game, duel(game, 'lord'));
    expect([engaged(fought).attackerLevel, engaged(fought).defenderLevel]).toEqual([1, 1]);
  });

  it('no anula los objetos de quien lo lleva, ni el combate mágico', () => {
    // La Corona de Razib (Neutralidad) suma 1 nivel al Lord o al Wizard.
    const game = withItems(battle('propios', 'neutral'), { playerId: 'rival', key: HAT }, { playerId: 'rival', key: keyOf('ring', 'CR', 'neutral') });
    const fought = run(game, duel(game, 'lord'));
    expect([engaged(fought).attackerLevel, engaged(fought).defenderLevel]).toEqual([1, 2]);
    // El duelo de Wizards sigue haciéndose: el sombrero solo quita los objetos.
    expect(run(fought, duel(fought, 'wizard')).history.at(-1)![0]!.type).toBe('LeadersEngaged');
  });

  it('un fichero con un nivel de un objeto frente al sombrero se rechaza', () => {
    const base = takeRing(realGame('fichero-sombrero', 'neutral', (g) => holds(g, 'rival', HAT)), 'orden', 'order');
    const fought = run(base, duel(base, 'lord'));
    // El Anillo de Poder de Orden suma 4 niveles, pero el sombrero del rival los anula.
    expect([engaged(fought).attackerLevel, engaged(fought).defenderLevel]).toEqual([1, 1]);
    const file = JSON.parse(JSON.stringify(toGameFile(fought, { name: 'x', setupSteps: 1 })));
    const read = parseGameFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(fought.state);
    file.history.flat().find((e: any) => e.type === 'LeadersEngaged').attackerLevel = 5;
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});

describe('el Cuerno del Pánico (hoja MIT, HP) y el de la Inspiración (HI)', () => {
  it('el Cuerno del Pánico es un efecto de la ronda; el de la Inspiración lo anula', () => {
    expect(itemEffect(magicItem(PANIC)!)).toEqual({ type: 'panic' });
    const game = withItems(battle('inspiracion'), { playerId: 'orden', key: INSPIRATION }, { playerId: 'rival', key: PANIC });
    expect(hasInspiration(game.state, unitsOf(game, 'orden'))).toBe(true);
    expect(hasInspiration(game.state, unitsOf(game, 'rival'))).toBe(false);
  });

  it('tira la eficacia y, si funciona, un solo dado para todo el bando: con un 1 se retiran', () => {
    const effect = { type: 'panic' } as const;
    const seen = new Set<string>();
    for (let i = 0; i < 400 && seen.size < 3; i++) {
      const rng = createGame(`panico-${i}`).state.rng;
      const r = rollItemUse(rng, effect, { enemy: ['a', 'b'], own: ['c'] });
      expect(r.rolls).toEqual([]);
      if (r.outcome === 'nothing') {
        expect(r.panic).toBeUndefined();
        seen.add('nada');
      } else {
        expect(r.panic).toBeGreaterThanOrEqual(1);
        expect(r.negated).toBeUndefined();
        seen.add(r.outcome);
      }
    }
    expect([...seen].sort()).toEqual(['nada', 'perverts', 'works']);
  });

  it('un Cuerno de la Inspiración en el bando al que apunta anula el pánico y no deja dado', () => {
    const effect = { type: 'panic' } as const;
    for (let i = 0; i < 100; i++) {
      const rng = createGame(`anula-${i}`).state.rng;
      const r = rollItemUse(rng, effect, { enemy: [], own: [] }, { enemy: true, own: false });
      if (r.outcome === 'works') {
        expect(r.negated).toBe(true);
        expect(r.panic).toBeUndefined();
        return;
      }
    }
    throw new Error('Ninguna semilla dio un uso que funcione');
  });

  it('en una batalla, usar el cuerno apunta el pánico o su anulación', () => {
    let negated = 0;
    let rolled = 0;
    for (let i = 0; i < 600 && (negated === 0 || rolled === 0); i++) {
      const guard = i % 2 === 0;
      const base = withItems(battle(`pan-${i}`), { playerId: 'rival', key: PANIC }, ...(guard ? [{ playerId: 'orden', key: INSPIRATION }] : []));
      const lord = unitsOf(base, 'rival', 'lord')[0]!;
      const after = run(base, use(base, legendOf(base, PANIC).id, lord.id));
      const e = used(after);
      if (itemOutcome(e.die) === 'nothing') continue;
      // Quien se pervierte apunta a su propio bando (sin Inspiración): ahí no hay anulación.
      const target = itemOutcome(e.die) === 'works' ? guard : false;
      expect(e.negated === true).toBe(target);
      expect(e.panic !== undefined).toBe(!target);
      target ? negated++ : rolled++;
    }
    expect(negated).toBeGreaterThan(0);
    expect(rolled).toBeGreaterThan(0);
  });

  it('en un fichero de verdad, el dado del pánico se rehace y un dado retocado se rechaza', () => {
    for (let i = 0; i < 200; i++) {
      const base = realGame(`pan-fichero-${i}`, 'chaos', (g) => holds(g, 'rival', PANIC));
      const lord = unitsOf(base, 'rival', 'lord')[0]!;
      const after = run(base, use(base, legendOf(base, PANIC).id, lord.id));
      const e = used(after);
      if (e.panic === undefined) continue;
      const file = JSON.parse(JSON.stringify(toGameFile(after, { name: 'x', setupSteps: 1 })));
      const read = parseGameFile(JSON.stringify(file));
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.game.state).toEqual(after.state);
      file.history.flat().find((x: any) => x.type === 'ItemUsed').panic = e.panic === 6 ? 1 : e.panic + 1;
      expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
      return;
    }
    throw new Error('Ninguna semilla dio un uso con pánico');
  });

  it('rehacer un uso con pánico da lo mismo', () => {
    const effect = { type: 'panic' } as const;
    for (let i = 0; i < 100; i++) {
      const rng = createGame(`rehace-${i}`).state.rng;
      const r = rollItemUse(rng, effect, { enemy: [], own: [] });
      if (r.panic === undefined) continue;
      const again = replayItemUse(rng, [], true);
      expect([again.die, again.panic, again.rng]).toEqual([r.die, r.panic, r.rng]);
      return;
    }
    throw new Error('Ninguna semilla dio pánico');
  });
});

describe('la opción del Anillo de Poder (hoja MIT)', () => {
  /** Orden con su Anillo de Poder, y solo con el líder del tipo que se indica: así el anillo no suma a otro. */
  const ringGame = (seed: string, keep: 'lord' | 'wizard' | 'both', rivalRing = false) => {
    const base = withItems(battle(seed), { playerId: 'orden', key: POWER('order') }, ...(rivalRing ? [{ playerId: 'rival', key: POWER('chaos') }] : []));
    const drop = keep === 'both' ? [] : unitsOf(base, 'orden', keep === 'lord' ? 'wizard' : 'lord');
    return drop.length > 0 ? run(base, { type: 'removeUnits', unitIds: ids(drop) }) : base;
  };

  it('el Lord cuenta como Wizard de nivel 3 en el duelo de Wizards, sin sumar sus 4 niveles', () => {
    const game = ringGame('anillo-lord', 'lord');
    const lord = unitsOf(game, 'orden', 'lord')[0]!;
    // Sin la opción, Orden no tiene ningún Wizard en la batalla: cuenta 0.
    expect(duelBetween('wizard', unitsOf(game, 'orden'), unitsOf(game, 'rival')).attacker.level).toBe(0);
    const viaRing = duelBetween('wizard', unitsOf(game, 'orden'), unitsOf(game, 'rival'), undefined, { ring: new Set([lord.id]) });
    expect([viaRing.attacker.leader?.id, viaRing.attacker.level, viaRing.attacker.byRing]).toEqual([lord.id, POWER_RING_LEVEL, true]);
    expect(viaRing.attackerCanGain).toBe(false);
    const fought = run(game, duel(game, 'wizard', [lord.id]));
    expect([engaged(fought).attackerLevel, engaged(fought).defenderLevel, engaged(fought).power]).toEqual([3, 1, [lord.id]]);
    expect(engaged(fought).gains).toEqual([]);
  });

  it('el Wizard cuenta como Lord de nivel 3 en el duelo de Lords y ya no hace el de Wizards', () => {
    const game = ringGame('anillo-wizard', 'wizard');
    const wizard = unitsOf(game, 'orden', 'wizard')[0]!;
    const asLord = run(game, duel(game, 'lord', [wizard.id]));
    expect([engaged(asLord).attackerLevel, engaged(asLord).defenderLevel]).toEqual([3, 1]);
    expect(asLord.state.battles[hexKey(DELVOR)]?.asLord).toEqual([wizard.id]);
    // En el duelo de Wizards ese Wizard ya no cuenta ("no puede usar la MCRT"), aunque con el anillo habría sumado 4.
    const wizardDuel = run(asLord, duel(asLord, 'wizard'));
    expect([engaged(wizardDuel).attackerLeader, engaged(wizardDuel).attackerLevel]).toEqual([null, 0]);
  });

  it('solo vale con el anillo, para el otro tipo, un líder por jugador y en la batalla', () => {
    const game = ringGame('anillo-rechazos', 'both', true);
    const lord = unitsOf(game, 'orden', 'lord')[0]!;
    const wizard = unitsOf(game, 'orden', 'wizard')[0]!;
    expect(rejection(game, duel(game, 'lord', [lord.id]))).toMatch(/ya cuenta como Lord/);
    expect(rejection(game, duel(game, 'wizard', [unitsOf(game, 'orden', 'man-heavy-infantry')[0]!.id]))).toMatch(/Solo un Lord o un Wizard/);
    expect(rejection(game, duel(game, 'wizard', ['u99']))).toMatch(/tiene que estar en la batalla/);
    // El rival lleva su propio anillo (de Caos): puede usarlo.
    const rivalLord = unitsOf(game, 'rival', 'lord')[0]!;
    expect(ringProblem(game.state, 'wizard', [rivalLord.id], unitsOf(game, 'orden'), unitsOf(game, 'rival'))).toBeNull();
    // Dos líderes de un mismo jugador no pueden usarlo a la vez (solo hay un anillo).
    expect(ringProblem(game.state, 'lord', [wizard.id, unitsOf(game, 'orden', 'lord')[0]!.id], unitsOf(game, 'orden'), unitsOf(game, 'rival'))).not.toBeNull();
    // Sin anillo, no hay opción.
    const none = battle('sin-anillo');
    expect(rejection(none, duel(none, 'wizard', [unitsOf(none, 'orden', 'lord')[0]!.id]))).toMatch(/Anillo de Poder identificado/);
  });

  it('un Sombrero Antimagia del enemigo anula también la opción', () => {
    const game = withItems(battle('anillo-sombrero', 'neutral'), { playerId: 'orden', key: POWER('order') }, { playerId: 'rival', key: HAT });
    expect(rejection(game, duel(game, 'wizard', [unitsOf(game, 'orden', 'lord')[0]!.id]))).toMatch(/Sombrero Antimagia.*anula el Anillo de Poder/);
  });

  it('el fichero se rehace con la opción y rechaza un anillo que no es suyo o un nivel que no cuadra', () => {
    const base = takeRing(realGame('anillo-fichero', 'chaos', () => true), 'orden', 'order');
    const lord = unitsOf(base, 'orden', 'lord')[0]!;
    const game = run(base, { type: 'removeUnits', unitIds: ids(unitsOf(base, 'orden', 'wizard')) });
    const fought = run(game, duel(game, 'wizard', [lord.id]));
    expect([engaged(fought).attackerLevel, engaged(fought).power]).toEqual([3, [lord.id]]);
    const file = JSON.parse(JSON.stringify(toGameFile(fought, { name: 'x', setupSteps: 1 })));
    const read = parseGameFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(fought.state);
    // Un nivel que no es el del anillo.
    const wrongLevel = JSON.parse(JSON.stringify(file));
    wrongLevel.history.flat().find((e: any) => e.type === 'LeadersEngaged').attackerLevel = 5;
    expect(parseGameFile(JSON.stringify(wrongLevel))).toMatchObject({ ok: false });
    // Un líder del rival, que no lleva anillo, no puede reclamarlo.
    const stolen = JSON.parse(JSON.stringify(file));
    stolen.history.flat().find((e: any) => e.type === 'LeadersEngaged').power = [unitsOf(game, 'rival', 'lord')[0]!.id];
    expect(parseGameFile(JSON.stringify(stolen))).toMatchObject({ ok: false });
  });
});
