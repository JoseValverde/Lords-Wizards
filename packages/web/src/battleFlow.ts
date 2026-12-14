import {
  antimagicOf,
  battleOdds,
  castleAt,
  castleEntryProblem,
  controllableBy,
  canTryWithdraw,
  counterLabel,
  crtResult,
  canUse,
  DUEL_ORDER,
  duelBetween,
  favoredSide,
  hexEquals,
  hexKey,
  isActiveEffect,
  isLeaderUnit,
  itemAction,
  itemEffect,
  itemEliminated,
  itemOutcome,
  itemsHeldBy,
  levelBonus,
  magicItem,
  OUTCOME_NAMES,
  isUnconqueredCity,
  legendAt,
  lossesFor,
  otherSide,
  possibleAttackers,
  rebellionBattle,
  retreatHexes,
  ringProblem,
  unitType,
  unitsAt,
  wallBuilderOf,
  withdrawSucceeds,
  type BattleOdds,
  type AppliedItem,
  type CastleTarget,
  type CombatResult,
  type Command,
  type GameEvent,
  type GameState,
  type Duel,
  type Hex,
  type HeldItem,
  type LeaderKind,
  type MagicItem,
  type MapTerrain,
  type PlayerId,
  type Side as ItemSide,
  type StackReach,
  type Unit,
  type UnitId,
} from '@lw/engine';
import { useState } from 'react';

/**
 * El curso de una batalla en la mesa (regla 8), en modo consejo: la mesa
 * calcula la columna, tira, propone las bajas y guía la retirada y el avance;
 * cada paso es una orden normal que queda en el registro y se puede deshacer.
 */

export type Side = 'attacker' | 'defender';

export type BattleStep = 'setup' | 'duel' | 'losses' | 'between' | 'retreat' | 'advance' | 'over';

/** Lo que sacó un duelo de líderes (reglas 8f y 8g), para la columna y las bajas de la batalla. */
export interface DuelOutcome {
  readonly die: number;
  /** Fichas que piden los dos bandos, ya contando con las que hay. */
  readonly attackerLoss: number;
  readonly defenderLoss: number;
  /** Wizard contra Wizard: columnas que desplaza la tabla de combate; positivo a favor del atacante. */
  readonly shift: number;
  readonly gains: readonly UnitId[];
}

/** Lo que ha dicho cada bando sobre retirarse tras la ronda (regla 8c2.1). */
export type Declaration = 'stay' | 'failed' | null;

export interface Battle {
  readonly defenderHex: Hex;
  /** Quién ataca; null si atacan los rebeldes de una ciudad (Avanzado, regla 2b). */
  readonly attacker: PlayerId | null;
  /** Contra qué jugador se ataca, cuando atacan los rebeldes: el dueño de la guarnición. */
  readonly against?: PlayerId;
  /** La batalla es la de una rebelión: la guarnición y los rebeldes de una ciudad, en el mismo hex. */
  readonly rebellion?: true;
  /** Fichas que atacan; tras cada ronda, las que quedan. */
  readonly attackerIds: readonly UnitId[];
  /** Desde dónde atacaban: el defensor puede avanzar a ellos si el atacante se va. */
  readonly attackerHexes: readonly Hex[];
  /** Si el defensor tiene fichas dentro y fuera del castillo: a quién se ataca (regla 9h). */
  readonly target: CastleTarget;
  /** Rondas ya tiradas. */
  readonly round: number;
  readonly step: BattleStep;
  readonly roll: { readonly die: number; readonly columnLabel: string; readonly result: CombatResult } | null;
  readonly declared: { readonly attacker: Declaration; readonly defender: Declaration };
  /**
   * Quién se retira, en orden (el defensor primero si se van los dos), y desde dónde. `panic`: lo manda un Cuerno del
   * Pánico, y las fichas que no se retiran (las del castillo, las defensas) se quedan y la batalla sigue.
   */
  readonly retreat: { readonly queue: readonly Side[]; readonly origins: Readonly<Record<UnitId, Hex>>; readonly mutual: boolean; readonly panic?: true } | null;
  /** Quién puede avanzar un hex, y adónde. */
  readonly advance: { readonly side: Side; readonly into: readonly Hex[] } | null;
  /** Duelos de líderes ya hechos en esta batalla (una sola vez, antes de la primera ronda). */
  readonly duels: Readonly<Record<LeaderKind, DuelOutcome | null>>;
  /** Fichas del defensor en el castillo provisional de un Anillo del Constructor de Murallas (hoja MIT, WR). */
  readonly wall: readonly UnitId[];
  /** Líderes que usarán su Anillo de Poder para contar como líder del otro tipo en el duelo de cada tipo (hoja MIT). */
  readonly ring: Readonly<Record<LeaderKind, readonly UnitId[]>>;
  /** Wizards que ya contaron como Lord por su Anillo de Poder: no hacen el duelo de Wizards. */
  readonly asLord: readonly UnitId[];
  /** Las bajas de un duelo, mientras se eligen. */
  readonly duelLosses: { readonly kind: LeaderKind; readonly attackerLoss: number; readonly defenderLoss: number } | null;
  /** Objetos usados en la ronda que viene, con el bando al que favorecen: cambian la fuerza y la columna (regla 21c). */
  readonly applied: readonly AppliedItem[];
  /** Líderes que ya han usado un objeto en esta ronda: uno por líder y ronda. */
  readonly itemsUsed: readonly UnitId[];
  /** Objetos ya usados en esta ronda: un objeto no se usa dos veces en la misma ronda. */
  readonly legendsUsed: readonly string[];
  /** Qué ha pasado con los objetos de esta ronda, en frases. */
  readonly itemLog: readonly string[];
  readonly note: string;
}

/** Un pergamino de control que un bando puede leer ahora, los líderes que lo leen y las fichas enemigas que arrebata (regla 21d). */
export interface ControlChoice {
  readonly side: ItemSide;
  readonly held: HeldItem;
  readonly leaders: readonly Unit[];
  readonly targets: readonly Unit[];
}

/** Un objeto que un bando puede usar ahora, y los líderes que lo pueden usar. */
export interface ItemChoice {
  readonly side: ItemSide;
  readonly held: HeldItem;
  readonly leaders: readonly Unit[];
}

interface UseBattleArgs {
  readonly state: GameState;
  readonly map: MapTerrain;
  readonly run: (command: Command, success: (events: readonly GameEvent[]) => string) => readonly GameEvent[] | null;
  readonly setMessage: (text: string) => void;
  /** "en Gelken", "al hex 8, 2"…: el lugar con su preposición. */
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
}

const sideName = (s: Side) => (s === 'attacker' ? 'el atacante' : 'el defensor');
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

export function useBattle({ state, map, run, setMessage, placeName }: UseBattleArgs) {
  const [battle, setBattle] = useState<Battle | null>(null);

  const alive = (ids: readonly UnitId[]) => ids.filter((id) => state.units[id]);
  // Una ciudad con leyenda se ataca con todas las fichas disponibles, las que haya al empezar la ronda (regla 10).
  const attackerIds = battle && battle.step === 'setup' && isUnconqueredCity(state, battle.defenderHex)
    ? possibleAttackers(state, map, battle.defenderHex, battle.attacker).map((u) => u.id)
    : (battle?.attackerIds ?? []);
  // El duelo de Wizards desplaza la columna de toda la batalla (regla 8g).
  const odds: BattleOdds | null = battle
    ? battleOdds(state, map, alive(attackerIds), battle.defenderHex, { target: battle.target, leaderShift: battle.duels.wizard?.shift ?? 0, items: battle.applied, wall: battle.wall, ...(battle.against ? { against: battle.against } : {}) })
    : null;
  /** A quienes se ataca: las fichas del hex, o solo las de la ciudad si el atacante lo elige así. */
  const defenders = odds?.defenders ?? [];
  /** Duelos que tocan en esta batalla: hay líder de ese tipo y aún no se ha hecho; solo antes de la primera ronda (reglas 8f y 8g). */
  /** Los Sombreros Antimagia de la batalla: el de un bando anula los objetos del otro (hoja MIT, HM). */
  const hats: { readonly side: ItemSide; readonly item: MagicItem }[] = battle && odds ? (['attacker', 'defender'] as const).flatMap((side) => {
    const item = antimagicOf(state, side === 'attacker' ? odds.attackers : defenders);
    return item ? [{ side, item }] : [];
  }) : [];
  /** Líderes que pueden usar su Anillo de Poder en el duelo de ese tipo para contar como líder del otro. */
  const ringCandidates = (kind: LeaderKind): Unit[] =>
    odds ? [...odds.attackers, ...defenders].filter((u) => isLeaderUnit(u) && ringProblem(state, kind, [u.id], odds.attackers, defenders) === null) : [];
  const duels: { kind: LeaderKind; duel: Duel; done: DuelOutcome | null; ring: Unit[]; chosen: readonly UnitId[] }[] =
    battle && odds && !odds.needsDeclaration && battle.round === 0
      ? DUEL_ORDER.map((kind) => ({
          kind,
          duel: duelBetween(kind, odds.attackers, defenders, (u) => levelBonus(state, u, kind, odds.attackers.includes(u) ? defenders : odds.attackers), { ring: new Set(battle.ring[kind]), benched: new Set(battle.asLord) }),
          done: battle.duels[kind],
          ring: battle.duels[kind] ? [] : ringCandidates(kind),
          chosen: battle.ring[kind],
        })).filter((d) => d.duel.problem === null || d.ring.length > 0)
      : [];
  /** El siguiente duelo por hacer: Lord contra Lord va antes que Wizard contra Wizard. */
  const nextDuel = duels.find((d) => d.done === null && d.duel.problem === null)?.kind ?? null;
  /**
   * Objetos que cada bando puede usar antes de una ronda (reglas 8i y 21c): los identificados de su
   * jugador con un efecto que se usa en la ronda, que algún líder suyo en la batalla pueda usar y no haya usado ya uno.
   */
  const itemChoices: ItemChoice[] =
    battle && odds && !odds.needsDeclaration && (battle.step === 'setup' || battle.step === 'between')
      ? (['attacker', 'defender'] as const).flatMap((side) => {
          const units = side === 'attacker' ? odds.attackers : defenders;
          // El Sombrero Antimagia del bando contrario anula los objetos de este.
          if (hats.some((h) => h.side !== side)) return [];
          const owner = units.find((u) => u.owner !== null)?.owner ?? null;
          const player = owner ? state.players[owner] : undefined;
          if (!player) return [];
          const leaders = units.filter((u) => (u.kind === 'lord' || u.kind === 'wizard') && u.owner === owner && !battle.itemsUsed.includes(u.id));
          return itemsHeldBy(state, player.id).flatMap((held) => {
            if (battle.legendsUsed.includes(held.legend.id)) return [];
            const effect = itemEffect(held.item);
            if (!effect || !isActiveEffect(effect)) return [];
            const usable = leaders.filter((u) => canUse(held.item, { alignment: player.alignment, kind: u.kind as LeaderKind }));
            return usable.length > 0 ? [{ side, held, leaders: usable }] : [];
          });
        })
      : [];

  /**
   * Pergaminos de control que cada bando puede leer, antes de todo combate (regla 21d): los identificados de su jugador,
   * con un líder suyo en la batalla que los pueda usar y alguna ficha enemiga del tipo que arrebatan.
   */
  const controlChoices: ControlChoice[] =
    battle && odds && !odds.needsDeclaration && battle.round === 0 && battle.step === 'setup'
      ? (['attacker', 'defender'] as const).flatMap((side) => {
          const units = side === 'attacker' ? odds.attackers : defenders;
          const foes = side === 'attacker' ? defenders : odds.attackers;
          if (hats.some((h) => h.side !== side)) return [];
          const owner = units.find((u) => u.owner !== null)?.owner ?? null;
          const player = owner ? state.players[owner] : undefined;
          if (!player) return [];
          return itemsHeldBy(state, player.id).flatMap((held) => {
            const action = itemAction(held.item);
            if (action?.type !== 'control') return [];
            const leaders = units.filter((u) => (u.kind === 'lord' || u.kind === 'wizard') && u.owner === owner && canUse(held.item, { alignment: player.alignment, kind: u.kind as LeaderKind }));
            const targets = foes.filter((u) => controllableBy(action, u));
            return leaders.length > 0 && targets.length > 0 ? [{ side, held, leaders, targets }] : [];
          });
        })
      : [];

  const update = (change: Partial<Battle>) => setBattle((b) => (b ? { ...b, ...change } : b));

  /** Empieza una batalla contra un hex con todas las fichas vecinas del atacante. */
  const start = (defenderHex: Hex, attacker: PlayerId | null) => {
    const attackers = possibleAttackers(state, map, defenderHex, attacker);
    setBattle({
      defenderHex,
      attacker,
      attackerIds: attackers.map((u) => u.id),
      attackerHexes: [],
      target: 'hex',
      round: 0,
      step: 'setup',
      roll: null,
      declared: { attacker: null, defender: null },
      retreat: null,
      advance: null,
      duels: { lord: null, wizard: null },
      ring: { lord: [], wizard: [] },
      asLord: [],
      wall: [],
      duelLosses: null,
      applied: [],
      itemsUsed: [],
      legendsUsed: [],
      itemLog: [],
      note: '',
    });
    setMessage(
      isUnconqueredCity(state, defenderHex)
        ? `Ataque ${placeName(defenderHex, 'a')}: declara el ataque para ver sus defensas.`
        : `Combate ${placeName(defenderHex)}: elige las fichas que atacan y tira la primera ronda.`,
    );
  };

  /**
   * Empieza la batalla de una rebelión (Avanzado, regla 2b): ataca la guarnición o los rebeldes, según la mayor diferencia, y con
   * las dos negativas, la guarnición puede atacar o dejarlo.
   */
  const startRebellion = (hex: Hex) => {
    const fight = rebellionBattle(state, map, hex);
    if (!fight) {
      setMessage('No hay rebeldes y guarnición en esa ciudad: si no hay fichas en ella, los rebeldes la han tomado y se les ataca desde fuera.');
      return;
    }
    setBattle({
      defenderHex: hex,
      attacker: fight.attacker,
      ...(fight.attacker === null ? { against: fight.owner } : {}),
      rebellion: true,
      attackerIds: fight.odds.attackers.map((u) => u.id),
      attackerHexes: [],
      target: 'hex',
      round: 0,
      step: 'setup',
      roll: null,
      declared: { attacker: null, defender: null },
      retreat: null,
      advance: null,
      duels: { lord: null, wizard: null },
      ring: { lord: [], wizard: [] },
      asLord: [],
      wall: [],
      duelLosses: null,
      applied: [],
      itemsUsed: [],
      legendsUsed: [],
      itemLog: [],
      note: fight.optional
        ? 'Las dos diferencias son negativas: nadie puede atacar. Si quieres, la guarnición ataca igualmente; si no, cierra el combate y la rebelión sigue.'
        : fight.attacker === null
          ? `Los rebeldes atacan a la guarnición (diferencia ${fight.rebelDifference} contra ${fight.garrisonDifference}).`
          : `La guarnición ataca a los rebeldes (diferencia ${fight.garrisonDifference} contra ${fight.rebelDifference}${fight.garrisonDifference === fight.rebelDifference ? ': con empate ataca la guarnición' : ''}).`,
    });
    setMessage(`Rebelión ${placeName(hex, 'en')}: combate de la guarnición contra los rebeldes.`);
  };

  /**
   * Declarar el ataque a una ciudad con leyenda (regla 10): se tiran sus defensas, se descubre la
   * leyenda y hay que atacar con todas las fichas disponibles.
   */
  const declareAttack = () => {
    if (!battle || battle.attacker === null) return;
    const city = placeName(battle.defenderHex, 'a');
    const events = run({ type: 'attackCity', hex: battle.defenderHex, attacker: battle.attacker }, (ev) => {
      const e = ev[0];
      return e?.type === 'CityAttacked' ? `Ataque ${city}: sale un ${e.die} y las defensas suman ${e.strength}.` : '';
    });
    if (!events) return;
    update({ attackerIds: possibleAttackers(state, map, battle.defenderHex, battle.attacker).map((u) => u.id), note: 'Ya han aparecido las defensas. Hay que atacar con todas las fichas disponibles.' });
  };

  const toggleAttacker = (id: UnitId) =>
    setBattle((b) =>
      b && b.step === 'setup'
        ? { ...b, attackerIds: b.attackerIds.includes(id) ? b.attackerIds.filter((x) => x !== id) : [...b.attackerIds, id] }
        : b,
    );

  /** Tira una ronda con la columna de ahora (la fuerza cambia tras cada ronda de bajas). */
  const rollRound = () => {
    if (!battle || !odds || odds.problems.length > 0 || nextDuel !== null) return;
    const round = battle.round + 1;
    const events = run({ type: 'rollRound', attacker: battle.attacker, attackerIds: odds.attackers.map((u) => u.id), defenderIds: defenders.map((u) => u.id), round, purpose: `combate ${placeName(battle.defenderHex)}, ronda ${round}` }, (ev) => {
      const e = ev[0];
      if (e?.type !== 'DiceRolled') return '';
      const r = crtResult(odds.column, e.values[0]!);
      const loses = (n: number) => (n === 0 ? 'no pierde nada' : `pierde ${n}`);
      return `Ronda ${round}, columna "${odds.columnLabel}", dado ${e.values[0]}: el atacante ${loses(r.attacker)} y el defensor ${loses(r.defender)}.`;
    });
    const rolled = events?.[0];
    if (rolled?.type !== 'DiceRolled') return;
    const die = rolled.values[0]!;
    // Los Elementales de una Jarra no caen en combate normal (hoja MIT, JOE): no cuentan para las bajas.
    const mortal = (units: readonly Unit[]) => units.filter((u) => u.immune === undefined).length;
    const result = lossesFor(crtResult(odds.column, die), mortal(odds.attackers), mortal(odds.defenders));
    update({
      round,
      attackerIds: odds.attackers.map((u) => u.id),
      roll: { die, columnLabel: odds.columnLabel, result },
      step: 'losses',
      // Los que atacan desde dentro de la ciudad no dejan ningún hex al que el defensor pueda avanzar (regla 9f).
      attackerHexes: battle.attackerHexes.length > 0 ? battle.attackerHexes : odds.attackers.map((u) => u.hex).filter((h, i, all) => all.findIndex((x) => hexEquals(x, h)) === i && !hexEquals(h, battle.defenderHex)),
      declared: { attacker: null, defender: null },
      // Los objetos valen para una ronda: la siguiente empieza sin ninguno.
      applied: [],
      itemsUsed: [],
      legendsUsed: [],
      itemLog: [],
    });
  };

  /**
   * Con todos los defensores de una ciudad eliminados, su leyenda se resuelve: un objeto es de
   * quien atacó y un monstruo o una leyenda en blanco salen del mapa (regla 10f). Sin esto la
   * ciudad seguiría sin poder ocuparse. Devuelve una frase para la nota del panel.
   */
  const resolveLegend = (hex: Hex, attacker: PlayerId): string => {
    const legend = legendAt(state, hex);
    if (!legend || !legend.revealed) return '';
    if (legend.counter.kind === 'item') {
      run({ type: 'takeLegendItem', legendId: legend.id, playerId: attacker }, () => `${state.players[attacker]?.name ?? attacker} se queda ${counterLabel(legend.counter).toLowerCase()}.`);
      return ` ${state.players[attacker]?.name ?? 'El atacante'} se queda el objeto mágico de la ciudad.`;
    }
    run({ type: 'removeLegend', legendId: legend.id }, () => 'La leyenda sale del mapa.');
    return ' La leyenda sale del mapa y la ciudad queda libre.';
  };

  /**
   * Tira el duelo de Lord contra Lord o de Wizard contra Wizard con los líderes de los dos bandos
   * (reglas 8f y 8g), antes de la primera ronda. Si pide fichas, se eligen y se quitan a continuación.
   */
  const fightDuel = (kind: LeaderKind) => {
    if (!battle || !odds || nextDuel !== kind) return;
    const name = kind === 'lord' ? 'Lord' : 'Wizard';
    const events = run(
      {
        type: 'fightLeaders',
        kind,
        attacker: battle.attacker,
        attackerIds: odds.attackers.map((u) => u.id),
        defenderIds: defenders.map((u) => u.id),
        round: battle.round,
        ...(battle.ring[kind].length > 0 ? { power: battle.ring[kind] } : {}),
      },
      (ev) => {
        const e = ev[0];
        if (e?.type !== 'LeadersEngaged') return '';
        const loses = (n: number) => (n === 0 ? 'no pierde nada' : `pierde ${n}`);
        return `${name} contra ${name}, dado ${e.die}: el atacante ${loses(e.attackerLoss)} y el defensor ${loses(e.defenderLoss)}${e.shift === 0 ? '' : `; la tabla se desplaza ${Math.abs(e.shift)} a la ${e.shift > 0 ? 'derecha' : 'izquierda'}`}${e.gains.length > 0 ? '; sube un nivel' : ''}${e.power ? '; con el Anillo de Poder' : ''}.`;
      },
    );
    const e = events?.[0];
    if (e?.type !== 'LeadersEngaged') return;
    // Los líderes no cuentan como fichas de baja; si no hay tantas como pide la tabla, caen todas (regla 8c.3).
    const fighters = (units: readonly { id: UnitId }[]) => units.filter((u) => !isLeaderUnit(state.units[u.id]!)).length;
    const outcome: DuelOutcome = {
      die: e.die,
      attackerLoss: Math.min(e.attackerLoss, fighters(odds.attackers)),
      defenderLoss: Math.min(e.defenderLoss, fighters(defenders)),
      shift: e.shift,
      gains: e.gains,
    };
    const duelsDone = { ...battle.duels, [kind]: outcome };
    // Un Wizard que cuenta como Lord por su anillo no hace el duelo de Wizards (hoja MIT).
    const asLord = kind === 'lord' ? [...battle.asLord, ...battle.ring.lord.filter((id) => state.units[id]?.kind === 'wizard')] : battle.asLord;
    if (outcome.attackerLoss + outcome.defenderLoss === 0) {
      update({ duels: duelsDone, asLord, note: '' });
    } else {
      update({ duels: duelsDone, asLord, step: 'duel', duelLosses: { kind, attackerLoss: outcome.attackerLoss, defenderLoss: outcome.defenderLoss }, note: '' });
    }
  };

  /** Marca o desmarca a un líder para que use su Anillo de Poder en el duelo de ese tipo; un solo líder por jugador. */
  const toggleRing = (kind: LeaderKind, id: UnitId) => {
    if (!battle) return;
    const chosen = battle.ring[kind];
    const owner = state.units[id]?.owner;
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen.filter((x) => state.units[x]?.owner !== owner), id];
    update({ ring: { ...battle.ring, [kind]: next } });
  };

  /**
   * Si los defensores llevan un Anillo del Constructor de Murallas y no hay castillo, las fichas que pueden meterse en su
   * castillo provisional: las de combate del hex (hoja MIT, WR).
   */
  const wallChoice = (() => {
    if (!battle || !odds || odds.needsDeclaration || battle.step === 'over') return null;
    const enemies = unitsAt(state, battle.defenderHex).filter((u) => u.owner !== battle.attacker && u.carrier === undefined);
    const item = wallBuilderOf(state, enemies, odds.attackers);
    if (!item || castleAt(state, battle.defenderHex)) return null;
    return { item, candidates: enemies.filter((u) => !isLeaderUnit(u) && unitType(u.kind)?.symbol !== 'fleet') };
  })();
  const toggleWall = (id: UnitId) => {
    if (!battle) return;
    update({ wall: battle.wall.includes(id) ? battle.wall.filter((x) => x !== id) : [...battle.wall, id].slice(-5) });
  };

  /**
   * Un líder usa un objeto mágico antes de la ronda (reglas 8i y 21c): tira su eficacia y, si el objeto lo pide,
   * un dado por ficha. Lo que cambia la fuerza o la columna vale para la ronda que viene; las bajas caen en el acto.
   */
  const useItem = (legendId: string, leaderId: UnitId) => {
    if (!battle || !odds) return;
    const choice = itemChoices.find((c) => c.held.legend.id === legendId && c.leaders.some((u) => u.id === leaderId));
    if (!choice) return;
    const { item } = choice.held;
    const effect = itemEffect(item)!;
    const events = run(
      { type: 'useItem', legendId, leaderId, attacker: battle.attacker, attackerIds: odds.attackers.map((u) => u.id), defenderIds: defenders.map((u) => u.id) },
      (ev) => {
        const e = ev.find((x) => x.type === 'ItemUsed');
        return e?.type === 'ItemUsed' ? `${item.name}: sale un ${e.die} y ${OUTCOME_NAMES[itemOutcome(e.die)]}.` : '';
      },
    );
    const e = events?.find((x) => x.type === 'ItemUsed');
    if (e?.type !== 'ItemUsed') return;
    const outcome = itemOutcome(e.die);
    const favors = favoredSide(e.side, outcome);
    const eliminated = outcome === 'nothing' ? [] : itemEliminated(effect, e.rolls);
    const owner = choice.side === 'attacker' ? 'el atacante' : 'el defensor';
    const panicText = e.negated ? '; el Cuerno de la Inspiración lo anula' : e.panic !== undefined ? `; dado ${e.panic}: ${e.panic === 1 ? 'las fichas se retiran' : 'no se retiran'}` : '';
    const sentence = `${item.name} (${owner}): sale un ${e.die} y ${OUTCOME_NAMES[outcome]}${eliminated.length > 0 ? `; ${eliminated.length === 1 ? 'cae 1 ficha' : `caen ${eliminated.length} fichas`}` : e.rolls.length > 0 ? '; no cae ninguna ficha' : ''}${panicText}.`;
    const applies = favors !== null && ['weaken', 'boost', 'bane', 'shift'].includes(effect.type);
    update({
      itemsUsed: [...battle.itemsUsed, leaderId],
      legendsUsed: [...battle.legendsUsed, legendId],
      itemLog: [...battle.itemLog, sentence],
      applied: applies ? [...battle.applied, { name: item.name, effect, favors }] : battle.applied,
    });
    if (effect.type === 'stop' && favors !== null) {
      update({ step: 'over', note: `${item.name} detiene la batalla: no hay más combate en este ataque.` });
      return;
    }
    // Pánico: con un 1 se retiran las fichas del bando al que apunta (el contrario a quien se favorece), salvo las que no se retiran.
    if (e.panic === 1 && favors !== null) {
      const panicked = otherSide(favors);
      const units = panicked === 'attacker' ? odds.attackers : defenders;
      const leaving = units.filter((u) => canTryWithdraw([u])).map((u) => u.id);
      if (leaving.length === 0) {
        update({ itemLog: [...battle.itemLog, sentence, 'Ninguna ficha se retira: las del castillo, las defensas de ciudad y los monstruos no se retiran (reglas 9g y 10b).'] });
        return;
      }
      beginRetreat([panicked], `${item.name}: ${panicked === 'attacker' ? 'el atacante' : 'el defensor'} se retira. Toca cada pila y arrástrala de uno a tres hexes.`, leaving);
      return;
    }
    if (eliminated.length > 0) {
      const attackerIds = new Set(odds.attackers.map((u) => u.id));
      takeLosses(
        eliminated.filter((id) => attackerIds.has(id)),
        eliminated.filter((id) => !attackerIds.has(id)),
        'item',
      );
    }
  };

  /**
   * Un líder lee un pergamino de control antes de la primera ronda (regla 21d): si funciona, la ficha elegida pasa a su
   * bando hasta el final del combate. Cuenta ya entre los que atacan, o deja de contar.
   */
  const readControl = (legendId: string, leaderId: UnitId, targetId: UnitId) => {
    if (!battle || !odds) return;
    const choice = controlChoices.find((c) => c.held.legend.id === legendId && c.leaders.some((u) => u.id === leaderId) && c.targets.some((u) => u.id === targetId));
    if (!choice) return;
    const { item } = choice.held;
    const events = run(
      { type: 'controlUnit', legendId, leaderId, targetId, attacker: battle.attacker, attackerIds: odds.attackers.map((u) => u.id), defenderIds: defenders.map((u) => u.id), round: battle.round },
      (ev) => {
        const e = ev.find((x) => x.type === 'ItemActed');
        return e?.type === 'ItemActed' ? `${item.name}: sale un ${e.die} y ${OUTCOME_NAMES[itemOutcome(e.die)]}.` : '';
      },
    );
    const e = events?.find((x) => x.type === 'ItemActed');
    if (e?.type !== 'ItemActed') return;
    const outcome = itemOutcome(e.die);
    const grab = events?.find((x) => x.type === 'UnitControlled');
    const owner = choice.side === 'attacker' ? 'el atacante' : 'el defensor';
    const mine = grab && grab.by === state.units[leaderId]?.owner;
    const sentence = `${item.name} (${owner}): sale un ${e.die} y ${OUTCOME_NAMES[outcome]}${grab ? (mine ? '; arrebata la ficha, que combate con su bando' : '; el enemigo arrebata su ficha más fuerte de ese tipo') : ''}.`;
    const current = odds.attackers.map((u) => u.id);
    update({
      itemLog: [...battle.itemLog, sentence],
      ...(grab ? { attackerIds: grab.by === battle.attacker ? [...current.filter((id) => id !== grab.unitId), grab.unitId] : current.filter((id) => id !== grab.unitId) } : {}),
    });
  };

  /** Líderes que defienden solos, sin ninguna ficha con ellos: en el Básico caen si les atacan (regla 5a.3). */
  const loneLeaders: readonly Unit[] =
    battle && odds && !odds.needsDeclaration && battle.round === 0 && battle.step === 'setup' && defenders.length > 0 && defenders.every((u) => u.owner !== null && (u.kind === 'lord' || u.kind === 'wizard'))
      ? defenders
      : [];

  /** Quita las bajas elegidas y decide cómo sigue la batalla. */
  const takeLosses = (attackerLosses: readonly UnitId[], defenderLosses: readonly UnitId[], from: 'round' | 'duel' | 'item' = 'round') => {
    if (!battle) return;
    const ids = [...attackerLosses, ...defenderLosses];
    // Las bajas de un objeto ya se han quitado al usarlo: aquí solo se decide cómo sigue la batalla.
    if (ids.length > 0 && from !== 'item') {
      const done = run(
        { type: 'removeUnits', unitIds: ids, ...(from === 'duel' ? { duel: true as const } : {}) },
        () => `Bajas ${from === 'duel' ? 'del duelo de líderes' : `de la ronda ${battle.round}`}: ${attackerLosses.length} del atacante y ${defenderLosses.length} del defensor.`,
      );
      if (!done) return;
    }
    const attackersLeft = battle.attackerIds.filter((id) => state.units[id] && !attackerLosses.includes(id));
    const defendersLeft = defenders.filter((u) => !defenderLosses.includes(u.id));
    // Rebelión: cuando cae un bando se acaba, sin avance: los rebeldes y la guarnición ya están en la ciudad (regla 2c).
    if (battle.rebellion && (attackersLeft.length === 0 || defendersLeft.length === 0) && from !== 'item') {
      const rebelsAttack = battle.attacker === null;
      const rebelsFell = rebelsAttack ? attackersLeft.length === 0 : defendersLeft.length === 0;
      update({
        attackerIds: attackersLeft,
        step: 'over',
        note: attackersLeft.length === 0 && defendersLeft.length === 0 ? 'Han caído los dos bandos.' : rebelsFell ? 'Los rebeldes han caído: la ciudad vuelve a su dueño y a dar ingresos.' : 'La guarnición ha caído: los rebeldes se quedan con la ciudad hasta que se recupere (regla 2c).',
      });
      return;
    }
    if (attackersLeft.length === 0 && defendersLeft.length === 0) {
      update({ attackerIds: [], step: 'over', note: 'Han caído los dos bandos.' });
    } else if (defendersLeft.length === 0 && unitsAt(state, battle.defenderHex).some((u) => u.owner !== battle.attacker && u.carrier === undefined && !defenderLosses.includes(u.id))) {
      // Solo se atacó a la ciudad y quedan fichas dentro del castillo: el hex no está libre (regla 9h).
      update({ attackerIds: attackersLeft, step: 'over', note: 'Han caído las fichas de la ciudad, pero quedan otras dentro del castillo: no se puede avanzar. Para seguir, ataca el hex entero.' });
    } else if (defendersLeft.length === 0) {
      update({
        attackerIds: attackersLeft,
        step: 'advance',
        advance: { side: 'attacker', into: [battle.defenderHex] },
        note: `El defensor ha caído.${battle.attacker === null ? '' : resolveLegend(battle.defenderHex, battle.attacker)} El atacante puede avanzar al hex que defendía.`,
      });
    } else if (attackersLeft.length === 0 && !defendersLeft.some((u) => u.owner !== null)) {
      // Las defensas de ciudad, los monstruos y los rebeldes no salen de su hex: el defensor no avanza (regla 10b).
      update({ attackerIds: [], step: 'over', note: 'El atacante ha caído. Las defensas de la ciudad no salen de ella: nadie avanza.' });
    } else if (attackersLeft.length === 0) {
      update({
        attackerIds: [],
        step: 'advance',
        advance: { side: 'defender', into: battle.attackerHexes },
        note: 'El atacante ha caído. El defensor puede avanzar a uno de los hexes desde los que le atacaban.',
      });
    } else {
      // Tras un duelo se vuelve a la preparación, para el otro duelo o la primera ronda.
      update({ attackerIds: attackersLeft, step: from === 'round' ? 'between' : from === 'duel' ? 'setup' : battle.step, duelLosses: null, note: '' });
    }
  };

  /** Empieza la retirada del primer bando de la cola. */
  const beginRetreat = (queue: Side[], note: string, only?: readonly UnitId[]) => {
    if (!battle) return;
    const origins: Record<UnitId, Hex> = {};
    for (const side of queue) {
      const ids = (side === 'attacker' ? alive(battle.attackerIds) : defenders.map((u) => u.id)).filter((id) => only === undefined || only.includes(id));
      for (const id of ids) origins[id] = state.units[id]!.hex;
    }
    update({ step: 'retreat', retreat: { queue, origins, mutual: queue.length > 1, ...(only ? { panic: true as const } : {}) }, note });
  };

  /** Un bando intenta retirarse: 1 o 2 en un dado (regla 8c2.1). El atacante declara primero. */
  const tryWithdraw = (side: Side) => {
    if (!battle) return;
    const purpose = side === 'attacker' ? 'retirada del atacante' : 'retirada del defensor';
    const events = run({ type: 'rollDice', count: 1, purpose }, (ev) => {
      const e = ev[0];
      return e?.type === 'DiceRolled' ? `${capital(sideName(side))} intenta retirarse: ${e.values[0]}, ${withdrawSucceeds(e.values[0]!) ? 'lo consigue' : 'no lo consigue'}.` : '';
    });
    const rolled = events?.[0];
    if (rolled?.type !== 'DiceRolled') return;
    if (withdrawSucceeds(rolled.values[0]!)) {
      // Las fichas de la ciudad que atacan al castillo se retiran del ataque sin salir de la ciudad (regla 9g).
      if (side === 'attacker' && odds?.inside) {
        update({ step: 'over', attackerIds: [], retreat: null, note: 'El atacante se retira del ataque sin salir de la ciudad (regla 9g).' });
        return;
      }
      beginRetreat([side], `${capital(sideName(side))} se retira: arrastra sus fichas de uno a tres hexes.`);
    } else {
      update({ declared: { ...battle.declared, [side]: 'failed' } });
    }
  };

  const stay = (side: Side) => battle && update({ declared: { ...battle.declared, [side]: 'stay' } });

  /** Los dos bandos se retiran de común acuerdo: sin tirar, el defensor primero (regla 8c2.1). */
  const bothWithdraw = () => beginRetreat(['defender', 'attacker'], 'Se retiran los dos, sin tirar. Primero el defensor: arrastra sus fichas de uno a tres hexes.');

  const retreatingSide: Side | null = battle?.retreat?.queue[0] ?? null;
  const retreatingIds: UnitId[] =
    battle && retreatingSide
      ? Object.keys(battle.retreat!.origins).filter((id) => {
          const u = state.units[id];
          if (!u) return false;
          return retreatingSide === 'attacker' ? battle.attackerIds.includes(id) : !battle.attackerIds.includes(id);
        })
      : [];
  /** Fichas que aún no se han movido de su hex de salida. */
  const stillHere = retreatingIds.filter((id) => hexEquals(state.units[id]!.hex, battle!.retreat!.origins[id]!) && state.units[id]!.inCastle !== true);
  /**
   * Fichas del defensor que pueden retirarse al castillo de su hex: si es amigo, caben cinco y no está también
   * bajo ataque (reglas 9g y 9h b).
   */
  const shelterable: UnitId[] = (() => {
    if (!battle?.retreat || retreatingSide !== 'defender' || (odds?.mixed && battle.target === 'hex')) return [];
    const ids: UnitId[] = [];
    for (const id of stillHere) {
      const u = state.units[id]!;
      if (castleEntryProblem(state, u.hex, u.owner, u.kind, ids.length) === null) ids.push(id);
    }
    return ids;
  })();

  /** Retira al castillo las fichas que caben: se quedan en el hex, dentro de él, y ya no tienen que irse. */
  const retreatToCastle = () => {
    if (shelterable.length === 0) return;
    run({ type: 'setCastle', unitIds: shelterable, inside: true }, () => `${shelterable.length === 1 ? 'Una ficha se retira' : `${shelterable.length} fichas se retiran`} al castillo.`);
  };
  const stranded = stillHere.filter((id) => retreatHexes(state, map, [id], battle!.retreat!.origins[id]).size === 0);

  /** Termina la retirada de un bando: las que no tienen adónde ir caen. */
  const finishRetreat = () => {
    if (!battle?.retreat || !retreatingSide) return;
    if (stillHere.some((id) => !stranded.includes(id))) {
      setMessage('Aún quedan fichas por retirar: arrástralas de uno a tres hexes.');
      return;
    }
    if (stranded.length > 0) {
      run({ type: 'removeUnits', unitIds: stranded }, () => `${stranded.length === 1 ? 'Una ficha no tenía' : `${stranded.length} fichas no tenían`} adónde retirarse y cae${stranded.length === 1 ? '' : 'n'}.`);
    }
    // Rebelión: la guarnición que sale deja la ciudad a los rebeldes (regla 2c).
    if (battle.rebellion) {
      update({ step: 'over', retreat: null, note: 'La guarnición ha salido de la ciudad: los rebeldes se quedan con ella hasta que se recupere (regla 2c).' });
      return;
    }
    // Tras un pánico, las fichas que no se retiran (las del castillo, las defensas) siguen combatiendo.
    if (battle.retreat.panic) {
      const origins = battle.retreat.origins;
      const stayed =
        retreatingSide === 'attacker'
          ? alive(battle.attackerIds).filter((id) => !(id in origins))
          : unitsAt(state, battle.defenderHex).filter((u) => u.owner !== battle.attacker && u.carrier === undefined && !(u.id in origins)).map((u) => u.id);
      if (stayed.length > 0) {
        update({
          step: 'between',
          retreat: null,
          declared: { attacker: null, defender: null },
          ...(retreatingSide === 'attacker' ? { attackerIds: stayed } : {}),
          note: `${capital(sideName(retreatingSide))} se ha retirado salvo ${stayed.length === 1 ? 'una ficha, que no se retira' : `${stayed.length} fichas, que no se retiran`}: el combate sigue.`,
        });
        return;
      }
    }
    const [, ...rest] = battle.retreat.queue;
    if (rest.length > 0) {
      update({ retreat: { ...battle.retreat, queue: rest }, note: 'Ahora se retira el atacante: arrastra sus fichas de uno a tres hexes. No puede entrar en el hex que deja el defensor.' });
      return;
    }
    if (!battle.retreat.mutual) {
      // Se retiró un solo bando: el otro puede avanzar un hex.
      const advancing: Side = retreatingSide === 'attacker' ? 'defender' : 'attacker';
      if (advancing === 'defender' && !defenders.some((u) => u.owner !== null)) {
        update({ step: 'over', retreat: null, note: 'El atacante se ha retirado. Las defensas de la ciudad no salen de ella: nadie avanza.' });
        return;
      }
      update({
        step: 'advance',
        retreat: null,
        advance: { side: advancing, into: retreatingSide === 'defender' ? [battle.defenderHex] : battle.attackerHexes },
        note: advancing === 'attacker' ? 'El defensor se ha retirado: el atacante puede avanzar al hex que deja.' : 'El atacante se ha retirado: el defensor puede avanzar a uno de los hexes desde los que le atacaban.',
      });
    } else {
      update({ step: 'over', retreat: null, note: 'Se han retirado los dos bandos. Nadie avanza.' });
    }
  };

  /** Avanza las fichas elegidas un hex (no gasta MP). */
  const advanceTo = (unitIds: readonly UnitId[], to: Hex) => {
    if (!battle || unitIds.length === 0) return;
    // Pueden venir de hexes distintos: se mueven por hex de salida.
    const byHex = new Map<string, UnitId[]>();
    for (const id of unitIds) {
      const u = state.units[id];
      if (!u) continue;
      byHex.set(hexKey(u.hex), [...(byHex.get(hexKey(u.hex)) ?? []), id]);
    }
    for (const ids of byHex.values()) {
      // Las fichas del castillo "avanzan" a la ciudad saliendo de él: se ponen encima de la ficha del castillo (regla 9g).
      if (ids.every((id) => hexEquals(state.units[id]!.hex, to))) {
        run({ type: 'setCastle', unitIds: ids, inside: false }, () => `${ids.length === 1 ? 'Una ficha sale' : `${ids.length} fichas salen`} del castillo a la ciudad.`);
        continue;
      }
      run({ type: 'moveUnits', unitIds: ids, to, reason: 'advance' }, () => `${ids.length === 1 ? 'Avanza una ficha' : `Avanzan ${ids.length} fichas`} ${placeName(to, 'a')}.`);
    }
    update({ step: 'over', advance: null, note: 'Combate terminado.' });
  };

  const skipAdvance = () => update({ step: 'over', advance: null, note: 'Combate terminado, sin avanzar.' });

  /** Alcance para arrastrar durante una retirada; null si las fichas no se están retirando. */
  const retreatReach = (unitIds: readonly UnitId[]): StackReach | null => {
    if (!battle?.retreat || unitIds.length === 0 || !unitIds.every((id) => retreatingIds.includes(id))) return null;
    const origin = battle.retreat.origins[unitIds[0]!]!;
    if (unitIds.some((id) => !hexEquals(battle.retreat!.origins[id]!, origin))) return null;
    let hexes = retreatHexes(state, map, unitIds, origin);
    // Si se retiran los dos, el atacante no puede entrar en el hex que deja el defensor.
    if (retreatingSide === 'attacker') hexes = new Map([...hexes].filter(([key]) => key !== hexKey(battle.defenderHex)));
    return {
      hexes: new Map([...hexes.keys()].map((key) => [key, { left: 0, onlyHex: false }])),
      left: 0,
      mp: 0,
      mode: 'land',
      purpose: 'retreat',
    };
  };

  /** Si un arrastre es parte de la retirada en curso; si lo es, lo hace. */
  const retreatMove = (unitIds: readonly UnitId[], to: Hex): boolean => {
    const reach = retreatReach(unitIds);
    if (!reach) return false;
    if (!reach.hexes.has(hexKey(to))) {
      setMessage('La retirada es de uno a tres hexes, sin agua, fichas enemigas ni acantilados: las fichas vuelven a su sitio.');
      return true;
    }
    run({ type: 'moveUnits', unitIds, to, reason: 'retreat' }, () => `${unitIds.length === 1 ? 'Una ficha se retira' : `${unitIds.length} fichas se retiran`} ${placeName(to, 'a')}.`);
    return true;
  };

  return {
    battle,
    odds,
    defenders,
    retreatingSide,
    retreatingIds,
    stillHere,
    shelterable,
    retreatToCastle,
    stranded,
    canWithdraw: (side: Side) =>
      side === 'attacker' ? canTryWithdraw(odds?.attackers ?? []) : canTryWithdraw(defenders),
    start,
    startRebellion,
    declareAttack,
    duels,
    nextDuel,
    fightDuel,
    toggleRing,
    wallChoice,
    toggleWall,
    hats,
    itemChoices,
    useItem,
    loneLeaders,
    eliminateLoneLeaders: () => takeLosses([], loneLeaders.map((u) => u.id)),
    setTarget: (target: CastleTarget) => update({ target }),
    toggleAttacker,
    rollRound,
    takeLosses,
    tryWithdraw,
    stay,
    bothWithdraw,
    finishRetreat,
    advanceTo,
    skipAdvance,
    controlChoices,
    readControl,
    /** Acaba el combate: se quitan del mapa las fichas arrebatadas por pergaminos de control (regla 21d). */
    close: () => {
      if (Object.values(state.units).some((u) => u.controlled !== undefined)) run({ type: 'releaseControlled' }, () => 'Acaba el combate: se quitan del mapa las fichas arrebatadas por pergaminos (regla 21d).');
      setBattle(null);
    },
    retreatReach,
    retreatMove,
  };
}

export type BattleControls = ReturnType<typeof useBattle>;
