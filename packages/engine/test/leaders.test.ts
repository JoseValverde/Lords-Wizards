import { describe, expect, it } from 'vitest';
import { legendAt } from '../src/cities.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, undo, type Game } from '../src/game.ts';
import { clampDifference, duelBetween, duelGains, duelResult, duelRow, isLeaderMonsterKind, leaderKindOf, levelOf, studyTurns } from '../src/leaders.ts';
import { MONSTERS } from '../src/legends.ts';
import { PLACES, placeById } from '../src/places.ts';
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

const advance = (game: Game, turns: number): Game => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));

const DELVOR = placeById('delvor').hex;
const STABERSTAR = placeById('staberstar');
const NEAR = { q: DELVOR.q, r: DELVOR.r + 1 };

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

const unitsOf = (game: Game, owner: string, kind: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && u.kind === kind);
const one = (game: Game, owner: string, kind: string): Unit => unitsOf(game, owner, kind)[0]!;

/** Un Lord de Orden junto a la ciudad contra un Lord de Caos con dos de infantería en Delvor. */
function lordsTable(seed: string): Game {
  return run(
    createGame(seed),
    ...players,
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR },
  );
}

const duelCommand = (game: Game, kind: 'lord' | 'wizard'): Command => ({
  type: 'fightLeaders',
  kind,
  attacker: 'orden',
  attackerIds: Object.values(game.state.units).filter((u) => u.owner === 'orden').map((u) => u.id),
  defenderIds: Object.values(game.state.units).filter((u) => u.owner === 'caos').map((u) => u.id),
});

const engaged = (game: Game): Extract<GameEvent, { type: 'LeadersEngaged' }> => {
  const e = game.history.at(-1)!.find((x) => x.type === 'LeadersEngaged');
  if (!e || e.type !== 'LeadersEngaged') throw new Error('Falta el duelo');
  return e;
};

describe('las tablas de duelo (páginas 78 y 79)', () => {
  it('cada tabla tiene sus quince diferencias y seis dados', () => {
    for (const kind of ['lord', 'wizard'] as const) {
      for (let d = -7; d <= 7; d++) expect(duelRow(kind, d)).toHaveLength(6);
    }
  });

  it('Lord contra Lord: casillas contrastadas con la imagen', () => {
    // Diferencia 0, dado 1: 2/1 y sube el defensor.
    expect(duelResult('lord', 0, 1)).toEqual({ attackerLoss: 2, defenderLoss: 1, attackerGains: false, defenderGains: true, shift: 0 });
    // +1, dado 5: 2*/3, sube el atacante.
    expect(duelResult('lord', 1, 5)).toEqual({ attackerLoss: 2, defenderLoss: 3, attackerGains: true, defenderGains: false, shift: 0 });
    // +7, dado 6: -*/6, sube el atacante y no pierde nada.
    expect(duelResult('lord', 7, 6)).toEqual({ attackerLoss: 0, defenderLoss: 6, attackerGains: true, defenderGains: false, shift: 0 });
    // -2, dado 1: 2/-*, sube el defensor.
    expect(duelResult('lord', -2, 1)).toEqual({ attackerLoss: 2, defenderLoss: 0, attackerGains: false, defenderGains: true, shift: 0 });
    // -7, dado 6: 3/1 sin niveles.
    expect(duelResult('lord', -7, 6)).toEqual({ attackerLoss: 3, defenderLoss: 1, attackerGains: false, defenderGains: false, shift: 0 });
    // -1, dado 2: 3/2*.
    expect(duelResult('lord', -1, 2)).toMatchObject({ attackerLoss: 3, defenderLoss: 2, defenderGains: true });
  });

  it('Wizard contra Wizard: casillas contrastadas con la imagen', () => {
    // +7, dado 1: R4*, cuatro columnas a la derecha y sube el atacante.
    expect(duelResult('wizard', 7, 1)).toEqual({ attackerLoss: 0, defenderLoss: 0, attackerGains: true, defenderGains: false, shift: 4 });
    // −7, dado 6: L4*, cuatro a la izquierda y sube el defensor.
    expect(duelResult('wizard', -7, 6)).toEqual({ attackerLoss: 0, defenderLoss: 0, attackerGains: false, defenderGains: true, shift: -4 });
    // 0, dado 1: -*/1.
    expect(duelResult('wizard', 0, 1)).toEqual({ attackerLoss: 0, defenderLoss: 1, attackerGains: true, defenderGains: false, shift: 0 });
    // 0, dado 6: 1/-* sube el defensor.
    expect(duelResult('wizard', 0, 6)).toEqual({ attackerLoss: 1, defenderLoss: 0, attackerGains: false, defenderGains: true, shift: 0 });
    // −3, dado 5: L1 sin nivel.
    expect(duelResult('wizard', -3, 5)).toEqual({ attackerLoss: 0, defenderLoss: 0, attackerGains: false, defenderGains: false, shift: -1 });
    // +5, dado 6: -/2*.
    expect(duelResult('wizard', 5, 6)).toMatchObject({ attackerLoss: 0, defenderLoss: 2, defenderGains: true });
  });

  it('una diferencia mayor que siete se lee como siete, y el dado tiene que ser de 1 a 6', () => {
    expect(clampDifference(12)).toBe(7);
    expect(clampDifference(-9)).toBe(-7);
    expect(duelResult('lord', 12, 3)).toEqual(duelResult('lord', 7, 3));
    expect(() => duelResult('lord', 0, 7)).toThrow(/Dado/);
    expect(() => duelResult('lord', 0.5, 3)).toThrow(/Diferencia/);
  });
});

describe('quién se enfrenta (reglas 8f y 8g)', () => {
  const levelled = (game: Game, id: string, level: number) => run(game, { type: 'setLevel', unitId: id, level });

  it('8f: el ejemplo del reglamento, un Lord de nivel 3 contra un Lord de nivel 2 con un Wizard de nivel 5, da +1', () => {
    let game = run(
      createGame('ejemplo'),
      ...players,
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR },
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: DELVOR },
      { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: DELVOR },
    );
    game = levelled(game, one(game, 'orden', 'lord').id, 3);
    game = levelled(game, one(game, 'caos', 'lord').id, 2);
    game = levelled(game, one(game, 'caos', 'wizard').id, 5);
    const duel = duelBetween('lord', [one(game, 'orden', 'lord')], Object.values(game.state.units).filter((u) => u.owner === 'caos'));
    expect([duel.attacker.level, duel.defender.level, duel.difference]).toEqual([3, 2, 1]);
    expect(duel.defender.leader!.kind).toBe('lord');
    // Contra el Wizard de nivel 5 la cuenta es otra: ahí el Lord enemigo cuenta como 0.
    const wizards = duelBetween('wizard', [one(game, 'orden', 'lord')], Object.values(game.state.units).filter((u) => u.owner === 'caos'));
    expect([wizards.attacker.level, wizards.defender.level, wizards.difference]).toEqual([0, 5, -5]);
  });

  it('un líder solo ante unidades sin líder usa su nivel como diferencia', () => {
    let game = run(createGame('solo'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR });
    game = levelled(game, one(game, 'orden', 'lord').id, 3);
    const duel = duelBetween('lord', [one(game, 'orden', 'lord')], [one(game, 'caos', 'man-light-infantry')]);
    expect(duel.difference).toBe(3);
    // Sin líder enfrente, el asterisco se ignora (regla 8h).
    expect(duel.attackerCanGain).toBe(false);
    expect(duelGains(duel, duelResult('lord', 3, 6))).toEqual([]);
  });

  it('un Wizard enfrente basta para que un Lord suba de nivel, y un Lord no cuenta en Wizard contra Wizard', () => {
    const game = run(createGame('wizard'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR }, { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: DELVOR });
    const lords = duelBetween('lord', [one(game, 'orden', 'lord')], [one(game, 'caos', 'wizard')]);
    expect(lords.attackerCanGain).toBe(true);
    expect(lords.defenderCanGain).toBe(false);
    const wizards = duelBetween('wizard', [one(game, 'orden', 'lord')], [one(game, 'caos', 'wizard')]);
    expect(wizards.attacker.leader).toBeNull();
    expect(wizards.defenderCanGain).toBe(true);
  });

  it('con dos Lords en un bando cuenta el de más nivel', () => {
    let game = run(createGame('dos'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR }, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR });
    const [first, second] = unitsOf(game, 'orden', 'lord');
    game = levelled(game, second!.id, 4);
    const duel = duelBetween('lord', unitsOf(game, 'orden', 'lord'), []);
    expect(duel.attacker.leader!.id).toBe(second!.id);
    expect(duel.attacker.level).toBe(4);
    expect(first!.id).not.toBe(second!.id);
  });

  it('sin ningún líder de ese tipo no hay duelo', () => {
    const game = run(createGame('nada'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR });
    expect(duelBetween('lord', unitsOf(game, 'orden', 'wizard'), unitsOf(game, 'caos', 'man-light-infantry')).problem).toMatch(/No hay ningún Lord/);
    expect(duelBetween('wizard', unitsOf(game, 'orden', 'wizard'), unitsOf(game, 'caos', 'man-light-infantry')).problem).toBeNull();
  });
});

describe('el duelo en la mesa (fightLeaders)', () => {
  it('tira el dado del motor, apunta la tabla y deja el dado donde estaba para repetirlo', () => {
    const game = lordsTable('duelo');
    const fought = run(game, duelCommand(game, 'lord'));
    const e = engaged(fought);
    expect(e.attackerLevel).toBe(1);
    expect(e.defenderLevel).toBe(1);
    expect(e.attacker).toBe('orden');
    expect(e.hex).toEqual(DELVOR);
    expect(fought.state.rng).toEqual(e.rng);
    const result = duelResult('lord', 0, e.die);
    expect([e.attackerLoss, e.defenderLoss]).toEqual([result.attackerLoss, result.defenderLoss]);
    // Deshacer y repetir da el mismo dado.
    const again = run(undo(fought), duelCommand(game, 'lord'));
    expect(engaged(again)).toEqual(e);
  });

  it('el asterisco sube un nivel a quien señala', () => {
    for (let i = 0; i < 200; i++) {
      const game = lordsTable(`asterisco-${i}`);
      const fought = run(game, duelCommand(game, 'lord'));
      const e = engaged(fought);
      const result = duelResult('lord', 0, e.die);
      const attackerLord = one(fought, 'orden', 'lord');
      const defenderLord = one(fought, 'caos', 'lord');
      expect(levelOf(attackerLord)).toBe(result.attackerGains ? 2 : 1);
      expect(levelOf(defenderLord)).toBe(result.defenderGains ? 2 : 1);
      if (result.attackerGains) expect(e.gains).toEqual([attackerLord.id]);
    }
  });

  it('Wizard contra Wizard apunta el desplazamiento de la tabla de combate', () => {
    for (let i = 0; i < 100; i++) {
      let game = run(createGame(`wizards-${i}`), ...players, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR }, { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: DELVOR });
      game = run(game, { type: 'setLevel', unitId: one(game, 'orden', 'wizard').id, level: 4 });
      const fought = run(game, duelCommand(game, 'wizard'));
      const e = engaged(fought);
      expect([e.attackerLevel, e.defenderLevel]).toEqual([4, 1]);
      expect(e.shift).toBe(duelResult('wizard', 3, e.die).shift);
    }
  });

  it('un duelo que no puede ser se rechaza', () => {
    const game = lordsTable('rechazos');
    const lordOnly = run(createGame('sin-lord'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR });
    expect(rejection(lordOnly, duelCommand(lordOnly, 'lord'))).toMatch(/No hay ningún Lord/);
    expect(rejection(game, { ...(duelCommand(game, 'lord') as Extract<Command, { type: 'fightLeaders' }>), attacker: 'nadie' })).toMatch(/No hay ningún jugador/);
    expect(rejection(game, { ...(duelCommand(game, 'lord') as Extract<Command, { type: 'fightLeaders' }>), defenderIds: [] })).toMatch(/los dos bandos/);
    expect(rejection(game, { ...(duelCommand(game, 'lord') as Extract<Command, { type: 'fightLeaders' }>), defenderIds: ['u99'] })).toMatch(/No hay ninguna ficha/);
    const own = Object.values(game.state.units).filter((u) => u.owner === 'orden').map((u) => u.id);
    expect(rejection(game, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: own, defenderIds: own })).toMatch(/fichas propias/);
    expect(rejection(game, { ...(duelCommand(game, 'lord') as Extract<Command, { type: 'fightLeaders' }>), kind: 'dragon' as never })).toMatch(/Lord contra Lord/);
  });
});

describe('la experiencia de los Lords (reglas 5a.1 y 23h)', () => {
  function table(): Game {
    return run(
      createGame('experiencia'),
      ...players,
      { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: DELVOR },
      { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: DELVOR },
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: NEAR },
    );
  }

  it('cada Lord sube un nivel al acabar cada atrición, y el Wizard no', () => {
    let game = advance(table(), 5);
    expect(game.state.turn).toBe(6);
    expect(levelOf(one(game, 'orden', 'lord'))).toBe(1);
    game = advance(game, 1);
    expect(game.history.at(-1)!.map((e) => e.type)).toEqual(['TurnAdvanced', 'LevelChanged', 'LevelChanged']);
    expect(levelOf(one(game, 'orden', 'lord'))).toBe(2);
    expect(levelOf(one(game, 'caos', 'lord'))).toBe(2);
    expect(levelOf(one(game, 'orden', 'wizard'))).toBe(1);
    // Hasta el siguiente.
    game = advance(game, 5);
    expect(levelOf(one(game, 'orden', 'lord'))).toBe(2);
    game = advance(game, 1);
    expect(game.state.turn).toBe(13);
    expect(levelOf(one(game, 'orden', 'lord'))).toBe(3);
  });

  it('los líderes locales y las fichas sin dueño no ganan experiencia', () => {
    const game = advance(run(table(), { type: 'placeUnit', owner: null, kind: 'lord', hex: NEAR }), 6);
    const stray = Object.values(game.state.units).find((u) => u.owner === null)!;
    expect(levelOf(stray)).toBe(1);
  });

  it('un fichero con la experiencia repetida o a destiempo se rechaza', () => {
    const file = JSON.parse(JSON.stringify(toGameFile(advance(table(), 6), { name: 'x', setupSteps: 0 })));
    const read = (events: object[]) => parseGameFile(JSON.stringify({ ...file, history: [...file.history, events] }));
    const lord = one(advance(table(), 6), 'orden', 'lord');
    // Segunda subida en el mismo turno.
    expect(read([{ type: 'LevelChanged', unitId: lord.id, level: 3, reason: 'experience' }])).toMatchObject({ ok: false });
    // Una subida de dos niveles de golpe.
    const early = JSON.parse(JSON.stringify(toGameFile(advance(table(), 2), { name: 'x', setupSteps: 0 })));
    early.history.push([{ type: 'LevelChanged', unitId: lord.id, level: 2, reason: 'experience' }]);
    expect(parseGameFile(JSON.stringify(early))).toMatchObject({ ok: false });
  });
});

describe('estudiar magia (reglas 5b.1 y 23i)', () => {
  const CITY = DELVOR;
  const RUINS = PLACES.find((p) => p.kind === 'ruins')!.hex;

  function wizardIn(hex = CITY): Game {
    return run(createGame('estudio'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex }, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex });
  }
  const wizard = (game: Game) => one(game, 'orden', 'wizard');

  it('cuatro turnos seguidos en una ciudad suben un nivel', () => {
    let game = run(wizardIn(), { type: 'startStudy', leaderId: wizard(wizardIn()).id });
    expect(studyTurns(game.state, wizard(game))).toBe(1);
    game = advance(game, 3);
    expect(levelOf(wizard(game))).toBe(1);
    expect(studyTurns(game.state, wizard(game))).toBe(4);
    game = advance(game, 1);
    expect(game.history.at(-1)!.map((e) => e.type)).toEqual(['TurnAdvanced', 'LevelChanged']);
    expect(levelOf(wizard(game))).toBe(2);
    // Acaba el estudio: para el siguiente nivel hay que empezar otra vez.
    expect(wizard(game).studySince).toBeUndefined();
    expect(levelOf(wizard(advance(game, 4)))).toBe(2);
  });

  it('moverse interrumpe el estudio', () => {
    let game = run(wizardIn(), { type: 'startStudy', leaderId: wizard(wizardIn()).id }, { type: 'advanceTurn' }, { type: 'advanceTurn' });
    game = run(game, { type: 'moveUnit', unitId: wizard(game).id, to: NEAR });
    expect(wizard(game).studySince).toBeUndefined();
    game = run(game, { type: 'moveUnit', unitId: wizard(game).id, to: CITY });
    expect(levelOf(wizard(advance(game, 6)))).toBe(1);
  });

  it('un duelo interrumpe el estudio', () => {
    let game = run(wizardIn(), { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: NEAR });
    game = run(game, { type: 'startStudy', leaderId: wizard(game).id });
    game = run(game, { type: 'fightLeaders', kind: 'wizard', attacker: 'caos', attackerIds: [one(game, 'caos', 'wizard').id], defenderIds: [wizard(game).id] });
    expect(wizard(game).studySince).toBeUndefined();
  });

  it('se estudia en una ciudad o unas ruinas, no en campo abierto ni en un pueblo, y solo un Wizard sin moverse', () => {
    const open = wizardIn({ q: 0, r: 0 });
    expect(rejection(open, { type: 'startStudy', leaderId: wizard(open).id })).toMatch(/ciudad o en unas ruinas/);
    const village = wizardIn(placeById('pueblo-c').hex);
    expect(rejection(village, { type: 'startStudy', leaderId: wizard(village).id })).toMatch(/ciudad o en unas ruinas/);
    const game = wizardIn();
    expect(rejection(game, { type: 'startStudy', leaderId: one(game, 'orden', 'lord').id })).toMatch(/solo un Wizard/i);
    const moved = run(game, { type: 'moveUnits', unitIds: [wizard(game).id], to: NEAR, mp: [1] }, { type: 'moveUnits', unitIds: [wizard(game).id], to: CITY, mp: [1] });
    expect(rejection(moved, { type: 'startStudy', leaderId: wizard(moved).id })).toMatch(/ya se ha movido/);
    const started = run(game, { type: 'startStudy', leaderId: wizard(game).id });
    expect(rejection(started, { type: 'startStudy', leaderId: wizard(started).id })).toMatch(/ya está estudiando/);
  });

  it('se puede dejar de estudiar', () => {
    const game = run(wizardIn(), { type: 'startStudy', leaderId: wizard(wizardIn()).id });
    const stopped = run(game, { type: 'stopStudy', leaderId: wizard(game).id });
    expect(wizard(stopped).studySince).toBeUndefined();
    expect(rejection(stopped, { type: 'stopStudy', leaderId: wizard(stopped).id })).toMatch(/no está estudiando/);
  });

  it('un fichero con un nivel de estudio sin los cuatro turnos se rechaza', () => {
    const game = advance(run(wizardIn(), { type: 'startStudy', leaderId: wizard(wizardIn()).id }), 2);
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 'x', setupSteps: 0 })));
    file.history.push([{ type: 'LevelChanged', unitId: wizard(game).id, level: 2, reason: 'study' }]);
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false, error: expect.stringContaining('Estudio') });
  });

  it('en unas ruinas también se estudia', () => {
    const game = run(createGame('ruinas'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: RUINS });
    const started = run(game, { type: 'startStudy', leaderId: one(game, 'orden', 'wizard').id });
    expect(levelOf(one(advance(started, 4), 'orden', 'wizard'))).toBe(2);
  });
});

describe('nivel a mano', () => {
  it('corrige el nivel de un líder, y solo de un líder', () => {
    const game = run(createGame('a-mano'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR }, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: NEAR });
    const lord = one(game, 'orden', 'lord');
    expect(levelOf(run(game, { type: 'setLevel', unitId: lord.id, level: 5 }).state.units[lord.id]!)).toBe(5);
    expect(rejection(game, { type: 'setLevel', unitId: lord.id, level: 1 })).toMatch(/Ya es de nivel 1/);
    expect(rejection(game, { type: 'setLevel', unitId: lord.id, level: 0 })).toMatch(/nivel va de/);
    expect(rejection(game, { type: 'setLevel', unitId: one(game, 'orden', 'man-light-infantry').id, level: 2 })).toMatch(/Solo un líder/);
  });
});

describe('el líder local de una ciudad (regla 22)', () => {
  function attacked(): Game {
    for (let i = 0; i < 2000; i++) {
      const game = run(createGame(`local-${i}`), ...players, { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 4 }, { playerId: 'caos', cities: 4 }], spots: [STABERSTAR.hex] });
      const legend = legendAt(game.state, STABERSTAR.hex);
      if (legend?.counter.kind !== 'monster' || !MONSTERS[legend.counter.monster].leader) continue;
      return run(game, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: { q: STABERSTAR.hex.q + 1, r: STABERSTAR.hex.r } }, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' });
    }
    throw new Error('Ninguna semilla dio un líder local');
  }

  it('su ficha lleva el tipo y el nivel que salieron en los dados', () => {
    const game = attacked();
    const legend = legendAt(game.state, STABERSTAR.hex)!;
    const local = Object.values(game.state.units).find((u) => u.owner === null && isLeaderMonsterKind(u.kind))!;
    expect(local.leaderKind).toBe(legend.leader!.kind);
    expect(local.level).toBe(legend.leader!.level);
    expect(leaderKindOf(local)).toBe(legend.leader!.kind);
  });

  it('se enfrenta en el duelo como cualquier líder, y su nivel sube con el asterisco', () => {
    const game = attacked();
    const local = Object.values(game.state.units).find((u) => u.owner === null && isLeaderMonsterKind(u.kind))!;
    const attackers = unitsOf(game, 'orden', 'lord');
    const kind = local.leaderKind!;
    // Un Wizard local no se enfrenta a un Lord en Lord contra Lord: cuenta como 0.
    const duel = duelBetween('lord', attackers, [local]);
    expect(duel.defender.leader?.id ?? null).toBe(kind === 'lord' ? local.id : null);
    expect(duel.problem).toBeNull();
    const fought = run(game, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: attackers.map((u) => u.id), defenderIds: [local.id] });
    expect(engaged(fought).involved).toContain(local.id);
  });
});

describe('fichero de partida con líderes', () => {
  function played(): Game {
    const game = lordsTable('fichero-lideres');
    return advance(run(game, duelCommand(game, 'lord')), 6);
  }

  it('guarda y lee el duelo y los niveles, y rehace el mismo estado', () => {
    const game = played();
    const read = parseGameFile(JSON.stringify(toGameFile(game, { name: 'lideres', setupSteps: 0 })));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
  });

  const tampered = (change: (event: any) => void): string => {
    const file = JSON.parse(JSON.stringify(toGameFile(played(), { name: 'lideres', setupSteps: 0 })));
    change(file.history.flat().find((e: any) => e.type === 'LeadersEngaged'));
    return JSON.stringify(file);
  };

  it('rechaza un duelo con el dado, las pérdidas o los niveles retocados', () => {
    expect(parseGameFile(tampered((e) => (e.die = e.die === 6 ? 1 : e.die + 1)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => (e.attackerLoss += 1)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => (e.defenderLevel += 3)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => (e.shift = 2)))).toMatchObject({ ok: false });
  });

  it('rechaza un nivel que el asterisco no da', () => {
    for (let i = 0; i < 100; i++) {
      const base = lordsTable(`sin-nivel-${i}`);
      const fought = run(base, duelCommand(base, 'lord'));
      const e = engaged(fought);
      const result = duelResult('lord', 0, e.die);
      if (result.attackerGains) continue;
      const file = JSON.parse(JSON.stringify(toGameFile(fought, { name: 'x', setupSteps: 0 })));
      file.history.flat().find((x: any) => x.type === 'LeadersEngaged').gains = [one(fought, 'orden', 'lord').id];
      expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
      return;
    }
    throw new Error('Ninguna semilla dio un duelo sin nivel para el atacante');
  });

  it('una partida de antes de los niveles sigue valiendo: todo líder es de nivel 1', () => {
    const game = run(createGame('antigua'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR });
    expect(one(game, 'orden', 'lord').level).toBeUndefined();
    expect(levelOf(one(game, 'orden', 'lord'))).toBe(1);
  });
});
