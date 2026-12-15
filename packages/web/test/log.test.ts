import { applyEvent, attritionPool, createGame, dispatch, MAGIC_ITEMS, neighbors, placeAt, undoableSteps, type Command, type Game, type GameEvent } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { buildLog, listUnits, rulesForRoll } from '../src/log.ts';
import { fromMapCoord, nameOf as realNameOf, placeById } from '../src/mapData.ts';
import { domainsOf, openWindow, raiseWindow } from '../src/RuleWindows.tsx';
import { ALL_RULES, rule } from '../src/rules.ts';
import { setupEstreno } from '../src/scenario.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(r.error);
    return r.game;
  }, game);
}

const LAVIDIAN = fromMapCoord(8, 1);
const nameOf = (h: { q: number; r: number }) => (h.q === LAVIDIAN.q && h.r === LAVIDIAN.r ? 'Lavidian' : undefined);

const setup = (): Game =>
  run(
    createGame('registro'),
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'adjustGold', playerId: 'caos', amount: 195, reason: 'Tesoro inicial' },
    { type: 'placeUnit', owner: 'caos', kind: 'man-crossbow', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: LAVIDIAN },
  );

describe('registro', () => {
  it('resume la preparación en una sola entrada', () => {
    const game = setup();
    const log = buildLog(game.history, undoableSteps(game), nameOf);
    expect(log).toHaveLength(1);
    expect(log[0]!.text).toMatch(/Se prepara la mesa/);
    expect(log[0]!.details[0]).toBe('Caos, 195 GT de tesoro; en Lavidian (8, 1): Lord, infantería ligera ×2 y ballesteros.');
    expect(log[0]!.rules).toContain('23');
  });

  it('explica cada orden, de la más reciente a la más antigua, con sus reglas', () => {
    const start = setup();
    const game = run(
      start,
      { type: 'moveUnits', unitIds: ['u2', 'u3'], to: fromMapCoord(9, 1) },
      { type: 'rollDice', count: 2, purpose: 'combate' },
      { type: 'advanceTurn' },
      { type: 'advanceTurn' },
    );
    const log = buildLog(game.history, undoableSteps(start), nameOf);
    expect(log.map((e) => e.text)).toEqual([
      'Empieza el turno 3 del año 1, en Cardinal.',
      'Empieza el turno 2 del año 1, en Bluebird.',
      expect.stringMatching(/^Tirada para combate: \d \+ \d = \d+\.$/),
      'Caos mueve 2 fichas de Lavidian (8, 1) al hex 9, 1.',
      'Se prepara la mesa de la partida.',
    ]);
    // Al pasar del turno 2 al 3 terminó Bluebird: tocaba cobrar ingresos.
    expect(log[0]!.rules).toEqual(['15', '17']);
    expect(log[0]!.details[0]).toMatch(/terminó Bluebird/);
    expect(log[1]!.rules).toEqual(['15']);
    expect(log[2]!.rules).toEqual(['8', 'crt']);
    expect(log[3]!.rules).toEqual(['7', '7a.2']);
    expect(log[3]!.details).toEqual(['Se mueven: infantería ligera ×2.', 'Se quedan en Lavidian (8, 1): Lord y ballesteros.']);
  });

  it('avisa de la atrición al cerrar el turno 6', () => {
    const start = setup();
    let game = start;
    for (let i = 0; i < 6; i++) game = run(game, { type: 'advanceTurn' });
    const [last] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(last!.text).toBe('Empieza el turno 7 del año 1, en Albatross.');
    // El Lord de Caos sube de nivel al acabar la atrición (regla 23h).
    expect(last!.rules).toEqual(['15', '17', '14', '5a']);
    expect(last!.details.at(-1)).toBe('Por la experiencia, suben de nivel: Lord de Caos (a 2).');
  });

  it('cuenta un duelo de líderes con los niveles, el dado y lo que sube', () => {
    const start = run(
      setup(),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: fromMapCoord(9, 1) },
    );
    const lordOrden = Object.values(start.state.units).find((u) => u.owner === 'orden' && u.kind === 'lord')!;
    const lordCaos = Object.values(start.state.units).find((u) => u.owner === 'caos' && u.kind === 'lord')!;
    const game = run(start, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: [lordOrden.id], defenderIds: [lordCaos.id, 'u2'] });
    const [duel] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(duel!.text).toBe('Lord contra Lord en Lavidian (8, 1): Lord de Orden (nivel 1) contra Lord de Caos (nivel 1).');
    expect(duel!.details[0]).toMatch(/^Diferencia de niveles 0; el atacante tira y sale un [1-6]\.$/);
    expect(duel!.rules).toEqual(['8f', 'lvl']);
  });

  it('cuenta el uso de un objeto con el dado de eficacia y lo que cae', () => {
    const start = run(
      setup(),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: fromMapCoord(9, 1) },
    );
    // Un Cuerno del Aturdimiento de Orden, ya identificado.
    const key = MAGIC_ITEMS.find((i) => i.code === 'HST' && i.alignment === 'order')!.key;
    const given: GameEvent[] = [
      { type: 'LegendsSetUp', deals: [], spots: [], dealt: [{ legendId: 'ley01', playerId: 'orden' }], discarded: [], placed: [], rng: start.state.rng },
      { type: 'ItemIdentified', legendId: 'ley01', rolls: [3], item: key, rng: start.state.rng },
    ];
    const ready: Game = { history: [...start.history, given], state: given.reduce(applyEvent, start.state) };
    const lord = Object.values(ready.state.units).find((u) => u.owner === 'orden')!;
    for (let i = 0; i < 100; i++) {
      const game = { ...ready, state: { ...ready.state, rng: [i + 1, 7, 11, 13] as const } };
      const result = dispatch(game, {
        type: 'useItem',
        legendId: 'ley01',
        leaderId: lord.id,
        attacker: 'orden',
        attackerIds: [lord.id],
        defenderIds: Object.values(ready.state.units).filter((u) => u.owner === 'caos').map((u) => u.id),
      });
      if (!result.ok) throw new Error(result.error);
      const used = result.events.find((e) => e.type === 'ItemUsed')!;
      if (used.type !== 'ItemUsed' || used.die > 3 || used.rolls.every((r) => r.die !== 1)) continue;
      const [entry] = buildLog(result.game.history, undoableSteps(start), nameOf);
      expect(entry!.text).toMatch(/^Lord de Orden usa Cuerno del Aturdimiento en Lavidian \(8, 1\): funciona; (cae 1 ficha|caen \d fichas)\.$/);
      expect(entry!.details[0]).toBe(`Eficacia: ${used.die}. Funciona.`);
      expect(entry!.rules).toEqual(['21', 'mit']);
      return;
    }
    throw new Error('Ninguna tirada dio un cuerno que funcione y derribe a alguien');
  });

  it('cuenta el embarque, el viaje de la flota y el desembarque', () => {
    const start = run(
      setup(),
      { type: 'placeUnit', owner: 'caos', kind: 'transport-fleet', hex: LAVIDIAN },
    );
    const fleet = Object.values(start.state.units).find((u) => u.kind === 'transport-fleet')!;
    const infantry = Object.values(start.state.units).filter((u) => u.kind === 'man-light-infantry').map((u) => u.id);
    let game = run(start, { type: 'embark', fleetId: fleet.id, unitIds: infantry });
    const [embark] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(embark!.text).toBe('Caos embarca infantería ligera ×2 en una flota en Lavidian (8, 1).');
    expect(embark!.details[0]).toBe('Paga 2 GT, uno por ficha. Embarcar gasta todo el movimiento de las fichas y de la flota este turno.');
    expect(embark!.rules).toEqual(['7c']);
    game = run(game, { type: 'advanceTurn' }, { type: 'debark', unitIds: infantry });
    const [debark] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(debark!.text).toBe('Caos desembarca infantería ligera ×2 en Lavidian (8, 1).');
  });

  it('cuenta el transporte por aire', () => {
    const start = run(setup(), { type: 'placeUnit', owner: 'caos', kind: 'skorre', hex: LAVIDIAN });
    const skorre = Object.values(start.state.units).find((u) => u.kind === 'skorre')!;
    const lord = Object.values(start.state.units).find((u) => u.kind === 'lord')!;
    const game = run(start, { type: 'moveUnits', unitIds: [skorre.id, lord.id], to: fromMapCoord(8, 4) });
    const [lift] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(lift!.text).toMatch(/^Caos lleva por aire Lord con skorres de Lavidian \(8, 1\) al hex 8, 4\.$/);
    expect(lift!.rules).toEqual(['7d']);
  });

  it('cuenta el cambio de modo, de fase y de jugador, y el fin de la partida', () => {
    const joined = run(setup(), { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' });
    const start = run(joined, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: LAVIDIAN });
    let game = run(start, { type: 'setMode', mode: 'referee' });
    expect(buildLog(game.history, undoableSteps(start), nameOf)[0]).toMatchObject({ text: 'La mesa pasa a modo árbitro.', rules: ['15'] });
    game = run(game, { type: 'nextPhase' });
    expect(buildLog(game.history, undoableSteps(start), nameOf)[0]!.text).toBe('Caos pasa a la fase de leyendas.');
    game = run(game, { type: 'endTurn' });
    expect(buildLog(game.history, undoableSteps(start), nameOf)[0]!.text).toBe('Caos acaba su turno y empieza Orden.');
    game = run(game, { type: 'endTurn' });
    expect(buildLog(game.history, undoableSteps(start), nameOf)[0]!.text).toBe('Orden acaba su turno: han acabado todos.');
    game = run(game, { type: 'endGame', reason: 'vote' });
    const [end] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(end!.text).toMatch(/^Fin de la partida: todos los jugadores votaron acabar\. (Gana|Victoria compartida:) /);
    expect(end!.rules).toEqual(['16']);
  });

  it('cuenta que un Wizard empieza a estudiar y que ya no estudia', () => {
    const start = run(setup(), { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: LAVIDIAN });
    const wizard = Object.values(start.state.units).find((u) => u.kind === 'wizard')!;
    const studying = run(start, { type: 'startStudy', leaderId: wizard.id });
    expect(buildLog(studying.history, undoableSteps(start), nameOf)[0]).toMatchObject({ text: 'Wizard de Caos empieza a estudiar magia en Lavidian (8, 1).', rules: ['5b'] });
    const stopped = run(studying, { type: 'stopStudy', leaderId: wizard.id });
    expect(buildLog(stopped.history, undoableSteps(start), nameOf)[0]!.text).toBe('Wizard de Caos deja de estudiar.');
    // Cuatro turnos seguidos después, sube de nivel y lo dice el cambio de turno.
    let game = studying;
    for (let i = 0; i < 4; i++) game = run(game, { type: 'advanceTurn' });
    const [turn] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(turn!.details.some((d) => /cuatro turnos seguidos de estudio.*Wizard de Caos \(a 2\)/.test(d))).toBe(true);
  });

  it('las ventanas de reglas conocen los duelos y sus dos tablas', () => {
    expect(rule('8f').title).toBe('Duelos de líderes');
    expect(rule('lvl').table).toBe('lvl');
    expect(rule('wvw').table).toBe('wvw');
  });

  it('lista unidades agrupadas', () => {
    expect(listUnits(['lord', 'man-light-infantry', 'man-light-infantry', 'man-crossbow'])).toBe('Lord, infantería ligera ×2 y ballesteros');
    expect(listUnits(['wizard'])).toBe('Wizard');
  });

  it('cuenta las bajas de una ronda y la retirada', () => {
    const start = run(setup(), { type: 'placeUnit', owner: null, kind: 'man-light-infantry', hex: { q: LAVIDIAN.q + 1, r: LAVIDIAN.r } });
    const ids = Object.keys(start.state.units);
    // La retirada sale de un combate de este turno.
    const game = run(start, { type: 'rollRound', attacker: 'caos', attackerIds: [ids[0]!], defenderIds: [ids[4]!], round: 1 });
    const after = run(
      game,
      { type: 'removeUnits', unitIds: ids.slice(1, 3) },
      { type: 'moveUnits', unitIds: [ids[0]!], to: fromMapCoord(8, 3), reason: 'retreat' },
    );
    const log = buildLog(after.history, undoableSteps(game), nameOf);
    expect(log[0]!.text).toBe('Ballesteros de Caos se retira de Lavidian (8, 1) al hex 8, 3.');
    expect(log[0]!.rules).toEqual(['8c']);
    expect(log[1]!.text).toBe('Caen 2 fichas: infantería ligera ×2 de Caos.');
  });

  it('elige las reglas de una tirada por su motivo', () => {
    expect(rulesForRoll('Combate en Gelken')).toEqual(['8', 'crt']);
    expect(rulesForRoll('retirada')).toEqual(['8c']);
    expect(rulesForRoll('contratar un dragón rojo')).toEqual(['13']);
    expect(rulesForRoll('')).toEqual([]);
  });
});

describe('referencias de reglas', () => {
  it('todas tienen resumen y página dentro del PDF', () => {
    for (const r of ALL_RULES) {
      expect(r.summary.length).toBeGreaterThan(0);
      expect(r.pdfPage).toBeGreaterThanOrEqual(19);
      expect(r.pdfPage).toBeLessThanOrEqual(95);
      // Las reglas del libro empiezan en la página 19 del PDF, que es la 1 impresa.
      if (r.page !== null) expect(r.pdfPage).toBe(r.page + 18);
    }
  });

  it('una regla desconocida es un error', () => {
    expect(() => rule('99')).toThrow();
  });
});

describe('ventanas de reglas', () => {
  const viewport = { width: 1400, height: 900 };

  it('abrir dos veces la misma regla no la duplica, la sube', () => {
    let open = openWindow([], '7', viewport);
    open = openWindow(open, '8', viewport);
    open = openWindow(open, '7', viewport);
    expect(open.map((w) => w.id)).toEqual(['7', '8']);
    expect(open[0]!.z).toBeGreaterThan(open[1]!.z);
  });

  it('subir una ventana no cambia el orden de la lista', () => {
    const open = openWindow(openWindow([], '7', viewport), '8', viewport);
    const raised = raiseWindow(open, '7');
    expect(raised.map((w) => w.id)).toEqual(['7', '8']);
    expect(raised[0]!.z).toBeGreaterThan(raised[1]!.z);
  });
});

describe('registro de la economía', () => {
  const start = setupEstreno('registro-economia');
  const steps = undoableSteps(start);
  const log = (game: Game) => buildLog(game.history, steps, realNameOf);
  const advance = (game: Game, turns: number) => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));
  const delvor = placeById('delvor').hex;

  it('la preparación cuenta quién controla qué y cuánto ingresa', () => {
    const setupEntry = log(start).at(-1)!;
    expect(setupEntry.details.join(' ')).toMatch(/Orden controla 7 ciudades y pueblos \(20 GT al mes\); Caos controla 6 ciudades y pueblos \(20 GT al mes\)/);
    expect(setupEntry.rules).toContain('17');
  });

  it('los ingresos dicen cuánto y de qué ciudades', () => {
    const entry = log(run(advance(start, 1), { type: 'collectIncome', playerId: 'orden' }))[0]!;
    expect(entry.text).toBe('Orden cobra 20 GT de ingresos y queda con 215.');
    expect(entry.details[0]).toMatch(/Delvor 6, Westend 5/);
    expect(entry.rules).toEqual(['17', '18']);
  });

  it('contratar es una sola entrada con lo que se paga', () => {
    const entry = log(run(start, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: delvor, count: 2 }))[0]!;
    expect(entry.text).toBe('Orden contrata infantería ligera ×2 en Delvor (7, 30).');
    expect(entry.details[0]).toMatch(/Paga 8 GT y le quedan 187/);
    expect(entry.rules).toEqual(['13', '18']);
  });

  it('la atrición cuenta el dado, el porcentaje y las bajas', () => {
    let game = run(advance(start, 5), { type: 'rollAttrition', playerId: 'orden' });
    const roll = log(game)[0]!;
    expect(roll.text).toMatch(/^Orden tira la atrición: [1-6], el (30|25|20|15|10|5) %\.$/);
    expect(roll.details[0]).toMatch(/De 5 fichas que cuentan, (no pierde ninguna|pierde \d+)/);
    expect(roll.rules).toEqual(['14']);

    const loss = game.state.attrition.orden!.loss;
    if (loss > 0) {
      const ids = attritionPool(game.state, 'orden').slice(0, loss).map((u) => u.id);
      game = run(game, { type: 'applyAttrition', playerId: 'orden', unitIds: ids });
      expect(log(game)[0]!.text).toMatch(/^Orden pierde por la atrición /);
    }
  });

  it('al pasar el turno avisa de quién no cobró ni tiró la atrición', () => {
    const entry = log(advance(start, 6))[0]!;
    expect(entry.details.join(' ')).toMatch(/No los cobró Orden ni Caos/);
    expect(entry.details.join(' ')).toMatch(/No la tiraron Orden ni Caos/);
  });

  it('cambiar el control de una ciudad lo cuenta', () => {
    const neurg = placeById('neurg').hex;
    const entry = log(run(start, { type: 'setControl', places: [{ hex: neurg, owner: 'caos' }] }))[0]!;
    expect(entry.text).toBe('Caos controla Neurg.');
    expect(entry.details[0]).toMatch(/Vale 4 GT al mes/);
  });

  it('las unidades especiales cuentan la búsqueda, el precio del dragón y la contratación', () => {
    const lord = Object.values(start.state.units).find((u) => u.owner === 'caos' && u.kind === 'lord')!;
    // Una semilla en la que el dragón salga: se busca hasta dar con ella.
    for (let i = 0; i < 200; i++) {
      let game = run(setupEstreno(`dragon-${i}`), { type: 'adjustGold', playerId: 'caos', amount: 100 });
      const searched = dispatch(game, { type: 'searchSpecial', leaderId: lord.id, kind: 'dragon-red', ground: 'mountain' });
      if (!searched.ok || !searched.game.state.searches[lord.id]!.found) continue;
      game = searched.game;
      expect(log(game)[0]!.text).toMatch(/^Lord de Caos busca dragón rojo en montaña \(en Lavidian \(8, 1\)\): sale un [12] y lo encuentra\.$/);
      game = run(game, { type: 'rollDragonPrice', leaderId: lord.id });
      expect(log(game)[0]!.text).toMatch(/^El dragón pide \d0 GT: un \d por 10\.$/);
      game = run(game, { type: 'hireSpecial', leaderId: lord.id });
      expect(log(game)[0]!.text).toMatch(/^Caos contrata dragón rojo por \d0 GT en Lavidian \(8, 1\)\.$/);
      expect(log(game)[0]!.rules).toEqual(['13a', '14']);
      return;
    }
    throw new Error('Ninguna semilla dio un dragón');
  });
});

describe('registro de las ciudades', () => {
  const start = setupEstreno('registro-ciudades');
  const steps = undoableSteps(start);
  const log = (game: Game) => buildLog(game.history, steps, realNameOf);
  const delvor = placeById('delvor').hex;
  const staberstar = placeById('staberstar').hex;

  it('meter fichas en el castillo se cuenta con sus reglas', () => {
    const infantry = Object.values(start.state.units).filter((u) => u.owner === 'orden' && u.kind === 'man-light-infantry').map((u) => u.id);
    const entry = log(run(start, { type: 'setCastle', unitIds: infantry, inside: true }))[0]!;
    expect(entry.text).toBe('Orden mete infantería ligera ×3 en el castillo de Delvor (7, 30).');
    expect(entry.rules).toEqual(['9']);
    const out = log(run(start, { type: 'setCastle', unitIds: infantry, inside: true }, { type: 'setCastle', unitIds: infantry.slice(0, 1), inside: false }))[0]!;
    expect(out.text).toBe('Orden saca infantería ligera del castillo de Delvor (7, 30).');
  });

  it('declarar el ataque a una ciudad cuenta el dado, las defensas y la leyenda', () => {
    const entry = log(run(start, { type: 'attackCity', hex: staberstar, attacker: 'orden' }))[0]!;
    expect(entry.text).toMatch(/^Orden declara el ataque a Staberstar \(\d+, \d+\): sale un [1-6] y las defensas suman \d+\.$/);
    expect(entry.details[0]).toMatch(/^Defensas de \d+: \d+ de 4, \d+ de 2 y \d+ de 1/);
    expect(entry.details[1]).toMatch(/monstruo|objeto mágico|en blanco/);
    expect(entry.rules).toEqual(expect.arrayContaining(['10', '11']));
  });

  it('quien llega a un pueblo lo conquista y el registro lo dice', () => {
    const village = placeById('pueblo-c').hex;
    const caos = Object.values(start.state.units).find((u) => u.owner === 'caos' && u.kind === 'man-light-infantry')!;
    const entry = log(run(start, { type: 'moveUnits', unitIds: [caos.id], to: village }))[0]!;
    expect(entry.details.join(' ')).toMatch(/Pueblo C queda sin leyenda ni enemigos y pasa a ser de Caos/);
    expect(entry.rules).toEqual(['7', '7a.2', '17']);
    void delvor;
  });
});

describe('registro de los objetos fuera de una batalla y de las opciones nuevas', () => {
  const keyOf = (category: string, code: string, alignment: string | null) => MAGIC_ITEMS.find((i) => i.category === category && i.code === code && i.alignment === alignment)!.key;

  /** Caos en Lavidian y Orden al lado, con los objetos ya identificados, sin pasar por el reparto. */
  function withItems(...items: { playerId: string; key: string }[]): { game: Game; steps: number } {
    const start = run(
      setup(),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: LAVIDIAN },
      { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: LAVIDIAN },
      { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: LAVIDIAN },
      { type: 'placeUnit', owner: 'caos', kind: 'troll', hex: LAVIDIAN },
    );
    const ids = items.map((_, i) => `ley${String(i + 1).padStart(2, '0')}`);
    const given: GameEvent[] = [
      { type: 'LegendsSetUp', deals: [], spots: [], dealt: items.map((it, i) => ({ legendId: ids[i]!, playerId: it.playerId })), discarded: [], placed: [], rng: start.state.rng },
      ...items.map((it, i): GameEvent => ({ type: 'ItemIdentified', legendId: ids[i]!, rolls: [1], item: it.key, rng: start.state.rng })),
    ];
    return { game: { history: [...start.history, given], state: given.reduce(applyEvent, start.state) }, steps: undoableSteps(start) };
  }
  const unit = (game: Game, owner: string, kind: string) => Object.values(game.state.units).find((u) => u.owner === owner && u.kind === kind)!;
  /** Prueba dados distintos hasta que el resultado del mando sea el que se busca. */
  function dice(game: Game, command: (g: Game) => Command, accept: (events: readonly GameEvent[]) => boolean): Game {
    for (let i = 0; i < 400; i++) {
      const tried = { ...game, state: { ...game.state, rng: [i + 1, 7, 11, 13] as const } };
      const result = dispatch(tried, command(tried));
      if (result.ok && accept(result.events)) return result.game;
    }
    throw new Error('Ninguna tirada dio lo que se buscaba');
  }

  it('invocar cuenta la eficacia, las fichas que aparecen y que no sufren la atrición', () => {
    const { game, steps } = withItems({ playerId: 'caos', key: keyOf('horn', 'DSU', 'chaos') });
    const after = dice(
      game,
      (g) => ({ type: 'summon', legendId: 'ley01', leaderId: unit(g, 'caos', 'lord').id, kinds: ['man-light-infantry'] }),
      (ev) => ev.some((e) => e.type === 'UnitPlaced'),
    );
    const [entry] = buildLog(after.history, steps, nameOf);
    expect(entry!.text).toMatch(/^Lord de Caos usa Tambor de la Invocación en Lavidian \(8, 1\): invoca infantería ligera\.$/);
    expect(entry!.details[0]).toMatch(/^Eficacia: [123]\. Funciona\.$/);
    expect(entry!.details.join(' ')).toMatch(/no sufren la atrición de este turno/);
    expect(entry!.rules).toEqual(['21', 'mit']);
  });

  it('un objeto de movimiento cuenta cómo se mueve el líder este turno', () => {
    const { game, steps } = withItems({ playerId: 'caos', key: keyOf('ring', 'RS', 'chaos') });
    const after = run(game, { type: 'setMoveItem', legendId: 'ley01', leaderId: unit(game, 'caos', 'lord').id });
    const [entry] = buildLog(after.history, steps, nameOf);
    expect(entry!.text).toBe('Lord de Caos usa Anillo de la Velocidad: este turno se mueve 20 MP por tierra.');
    expect(entry!.rules).toEqual(['21', 'mit', '7']);
  });

  it('un pergamino de control cuenta la ficha arrebatada, y al acabar el combate se quita', () => {
    const { game, steps } = withItems({ playerId: 'orden', key: keyOf('scroll', 'TC', 'order') });
    const troll = unit(game, 'caos', 'troll');
    const command = (g: Game): Command => ({
      type: 'controlUnit',
      legendId: 'ley01',
      leaderId: unit(g, 'orden', 'lord').id,
      targetId: troll.id,
      attacker: 'orden',
      attackerIds: [unit(g, 'orden', 'lord').id, unit(g, 'orden', 'wizard').id],
      defenderIds: Object.values(g.state.units).filter((u) => u.owner === 'caos').map((u) => u.id),
    });
    // Orden y Caos están en el mismo hex: se separa a Orden para que el pergamino tenga a quién atacar.
    const apart = run(game, { type: 'moveUnits', unitIds: [unit(game, 'orden', 'lord').id, unit(game, 'orden', 'wizard').id], to: fromMapCoord(9, 1) });
    const after = dice(apart, command, (ev) => ev.some((e) => e.type === 'UnitControlled'));
    const [read] = buildLog(after.history, steps, nameOf);
    expect(read!.text).toMatch(/^Lord de Orden lee Pergamino de control de trolls en .*: arrebata trolls de Caos\.$/);
    expect(read!.details.join(' ')).toMatch(/Un pergamino se lee una sola vez/);
    const released = run(after, { type: 'releaseControlled' });
    const [end] = buildLog(released.history, steps, nameOf);
    expect(end!.text).toBe('Acaba el combate y se quitan del mapa las fichas arrebatadas: trolls.');
    expect(end!.rules).toEqual(['21']);
  });

  it('el Anillo de Poder en un duelo y el pánico de un cuerno se cuentan', () => {
    const { game, steps } = withItems({ playerId: 'orden', key: 'ring-of-power:order' }, { playerId: 'caos', key: keyOf('horn', 'HP', 'chaos') });
    const apart = run(game, { type: 'moveUnits', unitIds: [unit(game, 'orden', 'lord').id, unit(game, 'orden', 'wizard').id], to: fromMapCoord(9, 1) });
    const sides = (g: Game) => ({ attacker: 'orden', attackerIds: [unit(g, 'orden', 'lord').id], defenderIds: Object.values(g.state.units).filter((u) => u.owner === 'caos').map((u) => u.id) });
    const duel = run(apart, { type: 'fightLeaders', kind: 'wizard', ...sides(apart), power: [unit(apart, 'orden', 'lord').id] });
    const [fight] = buildLog(duel.history, steps, nameOf);
    expect(fight!.text).toMatch(/^Wizard contra Wizard en .*: Lord de Orden \(nivel 3\) contra Wizard de Caos \(nivel 1\)\.$/);
    expect(fight!.details.join(' ')).toMatch(/Lord de Orden usa su Anillo de Poder y cuenta como Wizard de nivel 3; no sube de nivel/);
    // El Cuerno del Pánico: la tirada de un dado por todo el bando.
    const panic = dice(
      apart,
      (g) => ({ type: 'useItem', legendId: 'ley02', leaderId: unit(g, 'caos', 'lord').id, attacker: 'orden', ...{ attackerIds: sides(g).attackerIds, defenderIds: sides(g).defenderIds } }),
      (ev) => ev.some((e) => e.type === 'ItemUsed' && e.panic === 1 && e.die <= 3),
    );
    const [horn] = buildLog(panic.history, steps, nameOf);
    expect(horn!.text).toMatch(/^Lord de Caos usa Cuerno del Pánico en .*: funciona; las fichas se retiran\.$/);
    expect(horn!.details.join(' ')).toMatch(/Tira un dado por todo el bando: sale un 1 y sus fichas se retiran de uno a tres hexes/);
  });
  it('explorar y regatear con una ciudad se cuentan con los dados, las defensas y la tabla', () => {
    const find = (command: (hex: { q: number; r: number }, id: string) => Command, accept: (events: readonly GameEvent[]) => boolean) => {
      for (let i = 0; i < 400; i++) {
        const base = setupEstreno(`trato-registro-${i}`);
        const legend = Object.values(base.state.legends).find((l) => l.place.at === 'hex' && placeAt(l.place.hex)?.kind === 'city' && l.counter.kind === 'item');
        if (!legend || legend.place.at !== 'hex') continue;
        const hex = legend.place.hex;
        const start = run(base, { type: 'setAdvanced', on: true }, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: neighbors(hex)[0]! });
        const lord = Object.values(start.state.units).filter((u) => u.owner === 'orden' && u.kind === 'lord').at(-1)!;
        const result = dispatch(start, command(hex, lord.id));
        if (result.ok && accept(result.events)) return { start, game: result.game };
      }
      throw new Error('Ninguna semilla dio ese resultado');
    };
    const scouted = find((hex, id) => ({ type: 'scoutCity', playerId: 'orden', unitId: id, hex }), (ev) => ev.some((e) => e.type === 'CityScouted' && e.found));
    const [scout] = buildLog(scouted.game.history, undoableSteps(scouted.start), nameOf);
    expect(scout!.text).toMatch(/^Orden explora .* con Lord de Orden: descubre las defensas y la leyenda\.$/);
    expect(scout!.details.join(' ')).toMatch(/Tira un 1.*Las defensas salen.*mira la leyenda en secreto/);
    expect(scout!.rules).toEqual(['sc']);
    const joined = find((hex, id) => ({ type: 'bargainCity', playerId: 'orden', leaderId: id, hex }), (ev) => ev.some((e) => e.type === 'CityBargained' && e.outcome === 'join'));
    const [bargain] = buildLog(joined.game.history, undoableSteps(joined.start), nameOf);
    expect(bargain!.text).toMatch(/^Lord de Orden regatea .* y la ciudad se une a Orden\.$/);
    expect(bargain!.details.join(' ')).toMatch(/Nivel de regateo 1.*Tira un 1 en la tabla: j/);
    expect(bargain!.rules).toEqual(['bar', 'bt']);
  });
  it('un combate entre flotas cuenta los dados, lo que cae y que no repiten este turno', () => {
    const sea = neighbors(fromMapCoord(8, 1))[0]!;
    for (let i = 0; i < 400; i++) {
      const start = run(
        createGame(`mar-registro-${i}`),
        { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
        { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
        { type: 'setAdvanced', on: true },
        { type: 'placeUnit', owner: 'orden', kind: 'war-fleet', hex: sea },
        { type: 'placeUnit', owner: 'caos', kind: 'war-fleet', hex: sea },
      );
      const fleet = Object.values(start.state.units).find((u) => u.owner === 'orden')!;
      const result = dispatch(start, { type: 'fleetBattle', playerId: 'orden', hex: sea, fleetIds: [fleet.id] });
      if (!result.ok) throw new Error(result.error);
      const e = result.events[0]!;
      if (e.type !== 'FleetsFought' || e.rolls[0] !== 1 || e.counter[0] === 1) continue;
      const [fight] = buildLog(result.game.history, undoableSteps(start), nameOf);
      expect(fight!.text).toMatch(/^Orden ataca con una flota de guerra .*: cae una flota de guerra enemiga\.$/);
      expect(fight!.details.join(' ')).toMatch(/sale un 1 y destruye una flota de guerra enemiga.*no vuelven a atacar este turno/);
      expect(fight!.rules).toEqual(['nav']);
      return;
    }
    throw new Error('Ninguna semilla dio ese resultado');
  });
});

describe('ventana del primer turno', () => {
  it('lista los dominios del estreno: cada bando, las ciudades de su imperio, que coinciden con donde contrata', () => {
    const { state } = setupEstreno('dominios');
    const domains = Object.fromEntries(domainsOf(state).map((d) => [d.player.id, d]));
    expect(domains.orden!.cities.map((c) => c.id).sort()).toEqual(['delvor', 'neurg', 'rosenburg', 'westend']);
    expect(domains.orden!.cities.find((c) => c.capital)?.id).toBe('delvor');
    expect(domains.caos!.cities.map((c) => c.id)).toContain('lavidian');
    expect(domains.caos!.cities.map((c) => c.id)).not.toContain('delvor');
    expect(domains.orden!.villages.length).toBeGreaterThan(0);
  });
});
