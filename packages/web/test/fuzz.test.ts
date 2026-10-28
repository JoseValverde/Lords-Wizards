import { expect, it } from 'vitest';
import { dispatch, neighbors, parseGameFile, replay, toGameFile, WORLD, type Command, type Game, type Hex } from '@lw/engine';
import { placeById } from '../src/mapData.ts';
import { setupEstreno } from '../src/scenario.ts';

/**
 * Órdenes al azar sobre la partida de estreno, en consejo y en árbitro, con un frente de combate y objetos repartidos:
 * red contra lo que ninguna prueba concreta prevé. Ninguna orden puede lanzar una excepción, y la partida tiene que
 * rehacerse igual desde su historial y desde su fichero.
 */

// Generador pseudoaleatorio sencillo, independiente del dado de la partida.
function lcg(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it('órdenes al azar no rompen la partida, el historial ni el fichero', () => {
  const problems = new Map<string, number>();
  const note = (k: string) => problems.set(k, (problems.get(k) ?? 0) + 1);
  let applied = 0;
  let rejected = 0;
  const kinds = new Map<string, number>();
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = lcg(seed * 7919);
    const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rnd() * xs.length)];
    let game: Game = setupEstreno(`fuzz-${seed}`);
    if (seed % 3 === 0) game = (dispatch(game, { type: 'setAdvanced', on: true }) as { game: Game }).game;
    if (seed % 2 === 0) game = dispatch(game, { type: 'setMode', mode: 'referee' }).ok ? (dispatch(game, { type: 'setMode', mode: 'referee' }) as { game: Game }).game : game;
    // Reparto de objetos: los de las ciudades pasan a los jugadores para que haya con qué probar.
    for (const l of Object.values(game.state.legends)) {
      if (l.place.at === 'hex' && l.counter.kind === 'item') {
        const r1 = dispatch(game, { type: 'revealLegend', legendId: l.id });
        if (r1.ok) game = r1.game;
        const r2 = dispatch(game, { type: 'takeLegendItem', legendId: l.id, playerId: rnd() < 0.5 ? 'orden' : 'caos' });
        if (r2.ok) game = r2.game;
      }
    }
    for (const l of Object.values(game.state.legends)) {
      if (l.place.at === 'player' && l.counter.kind === 'item' && !l.item) {
        const r = dispatch(game, { type: 'identifyItem', legendId: l.id });
        if (r.ok) game = r.game;
      }
    }
    // Un frente: tropas de los dos bandos pegadas, para que haya combates, duelos, objetos y pergaminos.
    const delvor = placeById('delvor').hex;
    const front = neighbors(delvor).find((n) => !['sea', 'lake', 'city', null].includes(WORLD.terrainAt(n)) && !WORLD.side(delvor, n).cliff)!;
    for (const [owner, kind, hex] of [
      ['caos', 'lord', front], ['caos', 'wizard', front], ['caos', 'troll', front], ['caos', 'dragon-green', front], ['caos', 'orc-heavy-infantry', front], ['caos', 'orc-heavy-infantry', front],
      ['orden', 'ent', delvor], ['orden', 'roc', delvor], ['orden', 'man-heavy-infantry', delvor],
    ] as const) {
      const r = dispatch(game, { type: 'placeUnit', owner, kind, hex });
      if (r.ok) game = r.game;
    }
    // Con el Avanzado, flotas de guerra de los dos bandos y un transporte con fichas en un mismo hex, para el combate naval.
    if (seed % 3 === 0) {
      const sea = neighbors(front)[0]!;
      for (const [owner, kind] of [['orden', 'war-fleet'], ['orden', 'war-fleet'], ['caos', 'war-fleet'], ['caos', 'transport-fleet']] as const) {
        const r = dispatch(game, { type: 'placeUnit', owner, kind, hex: sea });
        if (r.ok) game = r.game;
      }
    }
    for (let step = 0; step < 1500; step++) {
      const s = game.state;
      const units = Object.values(s.units);
      const legends = Object.values(s.legends);
      const players = s.playerOrder;
      const unit = pick(units);
      const leader = pick(units.filter((u) => u.kind === 'lord' || u.kind === 'wizard'));
      const player = pick(players)!;
      const held = pick(legends.filter((l) => l.place.at === 'player'));
      const near = (h: Hex): Hex => pick(neighbors(h))!;
      const group = (u: typeof unit) => units.filter((x) => u && x.owner === u.owner && x.hex.q === u.hex.q && x.hex.r === u.hex.r);
      const foes = (u: typeof unit) => units.filter((x) => u && x.owner !== u.owner);
      const enemyAdj = unit ? pick(foes(unit).filter((f) => neighbors(unit.hex).some((n) => n.q === f.hex.q && n.r === f.hex.r))) : undefined;
      const sidesFor = (): { attacker: string; attackerIds: string[]; defenderIds: string[] } | null => {
        if (!enemyAdj || !unit) return null;
        return { attacker: unit.owner!, attackerIds: group(unit).map((u) => u.id), defenderIds: units.filter((x) => x.owner === enemyAdj.owner && x.hex.q === enemyAdj.hex.q && x.hex.r === enemyAdj.hex.r).map((u) => u.id) };
      };
      const r = rnd();
      let cmd: Command | null = null;
      if (r < 0.28 && unit) cmd = { type: 'moveUnits', unitIds: group(unit).map((u) => u.id).slice(0, 1 + Math.floor(rnd() * 3)), to: near(unit.hex), mp: [1] };
      else if (r < 0.34) cmd = { type: 'rollDice', count: 1 };
      else if (r < 0.42) cmd = { type: 'nextPhase' };
      else if (r < 0.46) cmd = { type: 'endTurn' };
      else if (r < 0.5) cmd = { type: 'advanceTurn' };
      else if (r < 0.54 && unit) cmd = { type: 'attackCity', hex: near(unit.hex), attacker: unit.owner! };
      else if (r < 0.62 && sidesFor()) cmd = { type: 'fightLeaders', kind: rnd() < 0.5 ? 'lord' : 'wizard', ...sidesFor()!, round: rnd() < 0.8 ? 0 : 1, ...(leader && rnd() < 0.3 ? { power: [leader.id] } : {}) };
      else if (r < 0.7 && sidesFor()) cmd = { type: 'rollRound', ...sidesFor()!, round: 1 + Math.floor(rnd() * 3) };
      else if (r < 0.78 && sidesFor() && held && leader) cmd = { type: 'useItem', legendId: held.id, leaderId: leader.id, ...sidesFor()! };
      else if (r < 0.83 && sidesFor() && held && leader) { const sd = sidesFor()!; cmd = { type: 'controlUnit', legendId: held.id, leaderId: leader.id, targetId: pick(sd.defenderIds)!, ...sd, round: 0 }; }
      else if (r < 0.87 && held && leader) cmd = { type: 'summon', legendId: held.id, leaderId: leader.id, kinds: ['man-light-infantry', 'orc-bow'].slice(0, 1 + Math.floor(rnd() * 2)) };
      else if (r < 0.9 && held && leader) cmd = { type: 'buildCastle', legendId: held.id, leaderId: leader.id };
      else if (r < 0.94 && held && leader) cmd = { type: 'setMoveItem', legendId: held.id, leaderId: leader.id, ...(rnd() < 0.3 ? { mode: 'fly' as const } : {}) };
      else if (r < 0.96) cmd = { type: 'releaseControlled' };
      else if (r < 0.97) cmd = { type: 'collectIncome', playerId: player };
      else if (r < 0.972) {
        const fleet = pick(units.filter((u) => u.kind === 'war-fleet'));
        if (fleet) cmd = { type: 'fleetBattle', playerId: fleet.owner!, hex: fleet.hex, fleetIds: units.filter((u) => u.kind === 'war-fleet' && u.owner === fleet.owner && u.hex.q === fleet.hex.q && u.hex.r === fleet.hex.r).map((u) => u.id) };
      } else if (r < 0.975 && unit) {
        const city = pick(neighbors(unit.hex));
        cmd = rnd() < 0.5 && city ? { type: 'scoutCity', playerId: unit.owner!, unitId: unit.id, hex: city } : city && leader ? { type: 'bargainCity', playerId: leader.owner!, leaderId: leader.id, hex: city } : null;
      } else if (r < 0.985) {
        const city = pick(Object.keys(s.control).filter((k) => s.control[k] === player));
        if (city) { const [q, rr] = city.split(',').map(Number) as [number, number]; cmd = { type: 'taxCity', playerId: player, hex: { q, r: rr }, stated: rnd() < 0.5 ? 2 : 3 }; }
      } else if (r < 0.99) {
        const rebel = units.find((u) => u.rebel === true);
        const mine = rebel && units.filter((u) => u.owner !== null && u.rebel !== true && u.hex.q === rebel.hex.q && u.hex.r === rebel.hex.r);
        if (rebel && mine && mine.length > 0) {
          const sd = { attackerIds: rnd() < 0.5 ? mine.map((u) => u.id) : units.filter((u) => u.rebel === true && u.hex.q === rebel.hex.q && u.hex.r === rebel.hex.r).map((u) => u.id) };
          const rebelIds = units.filter((u) => u.rebel === true && u.hex.q === rebel.hex.q && u.hex.r === rebel.hex.r).map((u) => u.id);
          const attackerIsRebel = sd.attackerIds[0] === rebelIds[0];
          cmd = { type: 'rollRound', attacker: attackerIsRebel ? null : mine[0]!.owner!, attackerIds: sd.attackerIds, defenderIds: attackerIsRebel ? mine.map((u) => u.id) : rebelIds, round: 1 };
        }
      }
      else if (unit) cmd = { type: 'removeUnits', unitIds: [unit.id] };
      if (!cmd) continue;
      let result;
      try {
        result = dispatch(game, cmd);
      } catch (e) {
        note(`EXCEPCIÓN ${cmd.type}: ${(e as Error).message}`);
        continue;
      }
      kinds.set(`${cmd.type}${result.ok ? '' : ' (rechazada)'}`, (kinds.get(`${cmd.type}${result.ok ? '' : ' (rechazada)'}`) ?? 0) + 1);
      if (!result.ok) {
        rejected++;
        continue;
      }
      applied++;
      game = result.game;
      if (step % 100 === 99) {
        try {
          if (JSON.stringify(replay(game.history)) !== JSON.stringify(game.state)) note('replay distinto');
        } catch (e) {
          note(`replay falla: ${(e as Error).message}`);
        }
      }
    }
    // El estado final se rehace igual y el fichero no se rechaza por algo que no sea el azar retocado.
    try {
      if (JSON.stringify(replay(game.history)) !== JSON.stringify(game.state)) note('replay final distinto');
    } catch (e) {
      note(`replay final falla: ${(e as Error).message}`);
    }
    const read = parseGameFile(JSON.stringify(toGameFile(game, { name: 'f', setupSteps: 0 })));
    if (!read.ok) note(`fichero: ${read.error.slice(0, 140)}`);
    else if (JSON.stringify(read.game.state) !== JSON.stringify(game.state)) note('fichero rehecho distinto');
  }
  expect(applied).toBeGreaterThan(5000);
  expect(kinds.get('fightLeaders') ?? 0).toBeGreaterThan(0);
  expect(kinds.get('rollRound') ?? 0).toBeGreaterThan(0);
  expect([...problems]).toEqual([]);
});
