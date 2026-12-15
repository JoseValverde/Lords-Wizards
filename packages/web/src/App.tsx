import { applyTheme, readThemeSetting, writeThemeSetting, type ThemeName } from './theme.ts';
import {
  attackMarks,
  legendMarks,
  continuation,
  counterLabel,
  dealingsAt,
  END_REASON_NAMES,
  dispatch,
  hexEquals,
  hexKey,
  isCavalry,
  magicItem,
  moveCosts,
  movePoints,
  neighbors,
  parseHexKey,
  PHASE_NAMES,
  possibleAttackerPlayers,
  activePlayer,
  airLiftPair,
  AIR_LIFT_RANGE,
  canAttackFrom,
  castleController,
  debarkProblem,
  embarkProblem,
  isFleet,
  isPort,
  legendKeepProblem,
  parseGameFile,
  phaseProblem,
  MANUAL_PLACE_REFEREE,
  readGameFile,
  stackReach,
  strengthLabel,
  studyProblem,
  toGameFile,
  turnInfo,
  undo,
  undoableSteps,
  unitsAt,
  unitType,
  type Command,
  type Game,
  type GameEvent,
  type Hex,
  type PlayerId,
  type StackReach,
  type UnitId,
} from '@lw/engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBattle } from './battleFlow.ts';
import { unitName } from './Counter.tsx';
import { pendingEconomy } from './economyFlow.ts';
import { HELP, type HelpContent } from './help.ts';
import { HelpLayer } from './HelpLayer.tsx';
import { buildLog, place } from './log.ts';
import { MapView } from './MapView.tsx';
import { describeHex, hexFacts, isMapHex, nameOf, placeAt, terrain, terrainName } from './mapData.ts';
import { CombatPanel } from './panels/CombatPanel.tsx';
import { DicePanel } from './panels/DicePanel.tsx';
import { DealingsPanel } from './panels/DealingsPanel.tsx';
import { EconomyPanel } from './panels/EconomyPanel.tsx';
import { NavalPanel } from './panels/NavalPanel.tsx';
import { GamePanel } from './panels/GamePanel.tsx';
import { ItemsPanel } from './panels/ItemsPanel.tsx';
import { GoldTrack } from './panels/GoldTrack.tsx';
import { LogPanel } from './panels/LogPanel.tsx';
import { StackInspector } from './panels/StackInspector.tsx';
import { TurnGuide } from './panels/TurnGuide.tsx';
import { VictoryPanel } from './panels/VictoryPanel.tsx';
import { TurnHud } from './TurnHud.tsx';
import { SideTabs } from './SideTabs.tsx';
import { manualBlock, refereeBlock } from './Gate.tsx';
import { blockedRule } from './blocked.ts';
import { RulesIndex } from './panels/RulesIndex.tsx';
import { SettingsPanel } from './panels/SettingsPanel.tsx';
import { FIRST_TURN_WINDOW, openWindow, raiseWindow, RuleWindows, type OpenRule } from './RuleWindows.tsx';
import { ESTRENO_CONTROL, ESTRENO_NAME, gameName, randomSeed, setupEstreno, setupGame, type Seat } from './scenario.ts';
import { browserStore, createSaveStore, downloadGameFile, exportFileName, type SavedGame } from './storage.ts';

/** Órdenes de preparación del estreno: no se deshacen y el registro las resume. */
const SETUP_STEPS = undoableSteps(setupEstreno('cuenta'));
const DEFAULT_NAME = ESTRENO_NAME;
const newEstreno = (): Game => setupEstreno(randomSeed());

/** Lo que define la partida en curso; es lo que se guarda y se exporta. */
interface Session {
  readonly game: Game;
  readonly name: string;
  readonly setupSteps: number;
  /** Primera orden que llegó en el último fichero importado: el registro la marca como nueva. */
  readonly newSince: number | null;
}

const store = createSaveStore(browserStore());

const HELP_KEY = 'lw.ayuda';
const readHelpSetting = (): boolean => {
  try {
    return window.localStorage.getItem(HELP_KEY) === '1';
  } catch {
    return false;
  }
};
const writeHelpSetting = (on: boolean) => {
  try {
    window.localStorage.setItem(HELP_KEY, on ? '1' : '0');
  } catch {
    // Sin almacenamiento, la ayuda simplemente no se recuerda.
  }
};

const mpText = (n: number): string => (n === 0.5 ? 'medio MP' : `${String(n).replace('.5', ' y medio')} MP`);

function initialSession(): Session {
  const saved = store.loadAutosave();
  if (saved) return { game: saved.game, name: saved.file.name, setupSteps: saved.file.setupSteps, newSince: null };
  return { game: newEstreno(), name: DEFAULT_NAME, setupSteps: SETUP_STEPS, newSince: null };
}

export function App() {
  const [session, setSession] = useState<Session>(initialSession);
  const { game, setupSteps } = session;
  const setGame = (next: Game) => setSession((s) => ({ ...s, game: next, newSince: null }));
  const latestGame = useRef(game);
  latestGame.current = game;
  const [saves, setSaves] = useState<SavedGame[]>(() => store.listSaves());
  const [autosave, setAutosave] = useState<{ ok: true } | { ok: false; error: string }>({ ok: true });
  const [hover, setHover] = useState<Hex | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showLog, setShowLog] = useState(true);
  const [leftTab, setLeftTab] = useState('registro');
  const [showPanels, setShowPanels] = useState(true);
  const [tab, setTab] = useState('turno');
  const [selectedHex, setSelectedHex] = useState<Hex | null>(null);
  const [selectedIds, setSelectedIds] = useState<UnitId[]>([]);
  const [openRules, setOpenRules] = useState<OpenRule[]>([]);
  const [blocked, setBlocked] = useState<{ readonly text: string; readonly rule: string | null } | null>(null);
  const [message, setMessage] = useState('Toca una pila para verla en el inspector; arrástrala para moverla.');
  const [showHelp, setShowHelp] = useState(readHelpSetting);
  const [theme, setTheme] = useState<ThemeName>(readThemeSetting);

  const { state } = game;
  const players = state.playerOrder.map((id) => state.players[id]!).filter(Boolean);
  const unitsHere = selectedHex ? unitsAt(state, selectedHex) : [];
  const selectionHere = selectedIds.filter((id) => unitsHere.some((u) => u.id === id));
  const legendHere = selectedHex
    ? (Object.values(state.legends).find((l) => l.place.at === 'hex' && hexEquals(l.place.hex, selectedHex)) ?? null)
    : null;
  // Mar (regla 7c): la flota del hex, y qué se puede embarcar o desembarcar con las fichas marcadas.
  const markedHere = unitsHere.filter((u) => selectionHere.includes(u.id));
  const fleetHere = unitsHere.find(isFleet);
  const toEmbark = markedHere.filter((u) => !isFleet(u) && u.carrier === undefined);
  const toDebark = markedHere.filter((u) => u.carrier !== undefined);
  const sea =
    selectedHex && (fleetHere || toDebark.length > 0)
      ? {
          port: isPort(terrain, selectedHex),
          embark: { ids: toEmbark.map((u) => u.id), problem: refereeBlock(state, { type: 'embark', fleetId: fleetHere?.id ?? '' }) ?? (toEmbark.length === 0 ? 'Marca las fichas que embarcan.' : embarkProblem(state, terrain, fleetHere, toEmbark)) },
          debark: { ids: toDebark.map((u) => u.id), problem: refereeBlock(state, { type: 'debark', unitIds: toDebark.map((u) => u.id) }) ?? (toDebark.length === 0 ? 'Marca las fichas embarcadas que desembarcan.' : debarkProblem(state, terrain, toDebark)) },
        }
      : null;
  const castleHere = selectedHex ? (Object.values(state.castles).find((c) => hexEquals(c.hex, selectedHex)) ?? null) : null;
  const heldItems = Object.values(state.legends).filter((l) => l.place.at === 'player');
  const legendName = (id: string): string => {
    const l = state.legends[id];
    if (!l) return 'la leyenda';
    return l.item ? (magicItem(l.item)?.name ?? counterLabel(l.counter)) : counterLabel(l.counter);
  };
  const log = useMemo(() => buildLog(game.history, setupSteps, nameOf), [game.history, setupSteps]);

  const placeName = (h: Hex, preposition: 'a' | 'de' | 'en' = 'en') => place(h, nameOf, preposition);
  const combat = useBattle({ state, map: terrain, run: (command, success) => run(command, success), setMessage, placeName });
  // Al abrirse un combate, el archivador pasa a su solapa.
  const battleOpen = Boolean(combat.battle);
  useEffect(() => {
    if (battleOpen) setTab('combate');
  }, [battleOpen]);

  /**
   * Hasta dónde llegan unas fichas: en una retirada, de uno a tres hexes sin
   * gastar MP; si no, con los MP que les quedan según el terreno del mapa.
   */
  const reachOf = useCallback(
    (unitIds: readonly UnitId[]): StackReach | null => combat.retreatReach(unitIds) ?? stackReach(game.state, terrain, unitIds),
    [game.state, combat.battle],
  );
  const selectionReach = useMemo(() => (selectionHere.length > 0 ? reachOf(selectionHere) : null), [reachOf, selectionHere.join(',')]);
  const activeId = activePlayer(state);
  /** Indicadores sobre el mapa según la fase: leyendas en la de leyendas, hexes atacables en la de combate. */
  const marks = useMemo(
    () => ({
      legends: state.phase === 'legends' ? legendMarks(state, activeId) : [],
      attacks: state.phase === 'combat' ? attackMarks(state, terrain, activeId) : [],
    }),
    [state, activeId],
  );
  const ownerName = (owner: PlayerId | null) => (owner ? (state.players[owner]?.name ?? owner) : 'nadie');

  /** Pistas del panel "Qué puedes hacer" sobre lo que hay seleccionado. */
  const hints: string[] = [];
  if (selectedHex && selectionHere.length > 0 && selectionReach) {
    const n = selectionHere.length;
    const reachable = selectionReach.hexes.size - 1;
    const they = n === 1 ? 'Esta ficha' : `Estas ${n} fichas`;
    if (selectionReach.mp === 0) hints.push(`${n === 1 ? 'Esta ficha no se mueve' : 'Alguna de estas fichas no se mueve'}: su movimiento es 0.`);
    else if (reachable === 0) {
      hints.push(
        `${they} ya no ${n === 1 ? 'puede' : 'pueden'} moverse este turno: ${
          selectionReach.left > 0 ? `${n === 1 ? 'lo que le queda' : 'lo que le queda a la más justa'} no alcanza para ningún hex vecino` : n === 1 ? 'ha gastado sus MP' : 'la más justa ha gastado sus MP'
        }.`,
      );
      const fresh = selectionHere.filter((id) => state.units[id] && movePoints(state.units[id]).left > 0);
      if (n > 1 && fresh.length > 0) {
        hints.push(`${fresh.length === 1 ? 'Una ficha aún tiene MP' : `${fresh.length} fichas aún tienen MP`}: márcalas solas en el inspector para seguir moviéndolas.`);
      }
    }
    else {
      const left = selectionReach.left === selectionReach.mp ? `${selectionReach.mp} MP` : `${mpText(selectionReach.left)} de ${selectionReach.mp}`;
      hints.push(`${they} ${n === 1 ? 'tiene' : 'tienen'} ${left}${n > 1 ? ' (cuenta la más justa)' : ''}: ${n === 1 ? 'llega' : 'llegan'} a ${reachable} ${reachable === 1 ? 'hex' : 'hexes'} más.`);
    }
    const cavalry = selectionHere.some((id) => {
      const t = state.units[id] ? unitType(state.units[id].kind) : undefined;
      return t ? isCavalry(t) : false;
    });
    if (cavalry) hints.push('La caballería no puede entrar en pantanos.');
    if (selectionReach.mode === 'air') hints.push('Vuelan: 1 MP por hex sea cual sea el terreno, pero no pueden acabar en el agua.');
    if (selectionReach.mode === 'sea') hints.push('Es una flota: va por mar, lagos, costa y ríos (1 MP por hex o lado de río). Se embarca y se desembarca solo en un puerto, al empezar el turno.');
    const lift = airLiftPair(selectionHere.map((id) => state.units[id]).filter((u) => u !== undefined));
    if (lift) hints.push(`${unitName(lift.carrier.kind)} lleva a ${unitName(lift.passenger.kind).toLowerCase()} hasta ${AIR_LIFT_RANGE} hexes: los dos gastan todo su movimiento.`);
    const mover = state.units[selectionHere[0]!]?.owner ?? null;
    const enemies = neighbors(selectedHex).filter((h) => unitsAt(state, h).some((u) => u.owner !== mover));
    if (enemies.length > 0) {
      const who = [...new Set(enemies.flatMap((h) => unitsAt(state, h).filter((u) => u.owner !== mover).map((u) => ownerName(u.owner))))];
      hints.push(`Al lado hay fichas de ${who.join(' y ')}: no se puede entrar en su hex, pero se les puede atacar después de mover.`);
    }
    const legendCities = neighbors(selectedHex).filter(
      (h) => placeAt(h)?.kind === 'city' && Object.values(state.legends).some((l) => l.place.at === 'hex' && hexEquals(l.place.hex, h)),
    );
    for (const h of legendCities) hints.push(`${nameOf(h)} está al lado y conserva su leyenda: no se entra, se ataca a sus defensas.`);
  } else if (selectedHex && unitsHere.length === 0) {
    hints.push(`Hex ${describeHex(selectedHex)}: sin fichas. Desde el inspector puedes añadir alguna.`);
  } else if (!selectedHex) {
    hints.push('Toca una pila para ver hasta dónde llega este turno.');
  }

  hints.unshift(...pendingEconomy(state));

  /** Contenido de la ficha de ayuda de cada cosa de la mesa. */
  const resolveHelp = (id: string, arg: string | null): HelpContent | null => {
    if (id === 'hex') {
      if (!hover || !isMapHex(hover)) return null;
      const name = nameOf(hover);
      const body = [...hexFacts(hover)];
      const here = unitsAt(state, hover);
      if (here.length > 0) body.push(`Fichas de ${ownerName(here[0]!.owner)}: ${here.length}.`);
      const reached = selectionReach?.hexes.get(hexKey(hover));
      if (selectionReach && selectedHex && !hexEquals(selectedHex, hover)) {
        body.push(
          reached
            ? reached.onlyHex
              ? 'Las fichas marcadas solo llegan aquí moviendo este único hex (regla 7b.5).'
              : `Las fichas marcadas llegan aquí con ${reached.left > 0 ? `${mpText(reached.left)} de sobra` : 'los MP justos'}.`
            : 'Las fichas marcadas no llegan aquí este turno.',
        );
      }
      const place = placeAt(hover);
      return {
        title: `Hex ${describeHex(hover)}${name ? ` · ${name}` : ''}`,
        body,
        rules: ['tec', '7', ...(place?.kind === 'city' ? ['10', '11'] : []), ...(place?.kind === 'village' ? ['17'] : [])],
      };
    }
    if (id === 'stack' && arg) {
      const h = parseHexKey(arg);
      const here = unitsAt(state, h);
      if (here.length === 0) return null;
      const kinds = new Map<string, number>();
      for (const u of here) kinds.set(u.kind, (kinds.get(u.kind) ?? 0) + 1);
      const list = [...kinds].map(([kind, n]) => {
        const t = unitType(kind);
        return `${n > 1 ? `${n} × ` : ''}${unitName(kind)}${t ? ` (${strengthLabel(t)})` : ''}`;
      });
      return {
        title: `Pila de ${ownerName(here[0]!.owner)} · ${here.length} ${here.length === 1 ? 'ficha' : 'fichas'}`,
        body: [
          list.join(', ') + '.',
          (() => {
            const left = Math.min(...here.map((u) => movePoints(u).left));
            const full = here.every((u) => movePoints(u).spent === 0);
            return full ? 'No se ha movido este turno.' : `Le quedan ${mpText(left)} a la ficha más justa.`;
          })(),
          'Los números son ataque, defensa y movimiento. Tócala para verla en el inspector y ver su alcance; arrástrala para moverla.',
        ],
        rules: ['3', '7', '7a.2'],
      };
    }
    if (id === 'castle' && arg) {
      const castle = state.castles[arg];
      if (!castle) return null;
      return {
        title: `Castillo${nameOf(castle.hex) ? ` de ${nameOf(castle.hex)}` : ''}`,
        body: [
          `De ${ownerName(castleController(state, castle))}, que tiene fichas dentro o, si no hay nadie, lo construyó. Caben cinco fichas de combate; cada una suma 1 a su defensa, no se retira y quien ataca desplaza dos columnas a la izquierda. Los líderes entran aparte.`,
        ],
        rules: ['9'],
      };
    }
    if (id === 'legend' && arg) {
      const legend = state.legends[arg];
      if (!legend) return null;
      const city = legend.place.at === 'hex' ? nameOf(legend.place.hex) : undefined;
      const kind = legend.counter.kind;
      return {
        title: legend.revealed ? `Leyenda: ${legendName(legend.id)}` : 'Leyenda boca abajo',
        body: [
          legend.revealed
            ? kind === 'monster'
              ? 'Un monstruo que defiende la ciudad junto a sus defensas.'
              : kind === 'item'
                ? 'Un objeto mágico: se lo queda quien venza a los defensores.'
                : 'Una leyenda en blanco: aquí no había nada.'
            : 'Puede ser un monstruo, un objeto mágico o nada. Se descubre al atacar la ciudad.',
          ...(city ? [`Mientras ${city} conserve su leyenda no se puede entrar ni pasar por ella.`] : []),
        ],
        rules: ['11', '10', ...(kind === 'monster' ? ['22'] : kind === 'item' ? ['21'] : [])],
      };
    }
    return HELP[id] ?? null;
  };

  /**
   * Aplica una orden; si sale bien, guarda la partida y devuelve sus eventos.
   * Parte de la última partida aplicada, no de la del render: así varias
   * órdenes seguidas en un mismo clic (bajas y avance de un combate) se suman.
   */
  const run = (command: Command, success: (events: readonly GameEvent[]) => string): readonly GameEvent[] | null => {
    // En consejo la mesa deja hacerlo, pero avisa si no toca ahora (reglas 15a y 15b).
    const warning = latestGame.current.state.mode === 'council' ? phaseProblem(latestGame.current.state, command) : null;
    const result = dispatch(latestGame.current, command);
    if (!result.ok) {
      setMessage(result.error);
      setBlocked({ text: result.error, rule: blockedRule(result.error) });
      return null;
    }
    setBlocked(null);
    latestGame.current = result.game;
    setGame(result.game);
    setMessage(`${success(result.events)}${warning ? ` Aviso: ${warning}` : ''}`.trim());
    return result.events;
  };

  /** Partidas guardadas antes de los ingresos no saben quién controla qué: se apunta lo del estreno. */
  const claimEstreno = () =>
    run({ type: 'setControl', places: ESTRENO_CONTROL.filter((p) => state.players[p.owner]) }, () => 'Apuntadas las ciudades y pueblos de cada imperio.');

  const selectHex = (h: Hex | null) => {
    setSelectedHex(h);
    if (h) {
      setLeftTab('hex');
      setShowLog(true);
    } else setLeftTab('registro');
    setSelectedIds(h ? unitsAt(state, h).map((u) => u.id) : []);
  };

  const openRule = (id: string) =>
    setOpenRules((open) => openWindow(open, id, { width: window.innerWidth, height: window.innerHeight }));

  // En el primer turno se abre sola la ventana que explica lo que se permite y qué es de cada jugador (reglas 18 y 23a).
  const firstTurn = state.turn === 1 && Object.keys(state.players).length > 0;
  useEffect(() => {
    if (firstTurn) openRule(FIRST_TURN_WINDOW);
  }, [firstTurn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedHex(null);
        setSelectedIds([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /**
   * Mueve unas fichas pagando los MP del camino más barato. Fuera de su
   * alcance no se mueven: nunca se gasta más movimiento del que tienen.
   */
  const moveUnits = (unitIds: readonly UnitId[], to: Hex) => {
    if (!isMapHex(to)) {
      setMessage('Ese punto está fuera del mapa: las fichas vuelven a su sitio.');
      return;
    }
    if (combat.retreatMove(unitIds, to)) return;
    const costs = moveCosts(state, terrain, unitIds, to);
    if (!costs) {
      const reach = reachOf(unitIds);
      const left = reach ? mpText(reach.left) : '0 MP';
      const why = 
        `No ${unitIds.length === 1 ? 'llega' : 'llegan'} ${place(to, nameOf, 'a')}: ${reach && reach.left > 0 ? `${unitIds.length === 1 ? 'le quedan' : 'a la más justa le quedan'} ${left}` : 'no quedan MP este turno'}. Vuelven a su sitio.`;
      ;
      setMessage(why);
      setBlocked({ text: why, rule: '7' });
      return;
    }
    const moved = run({ type: 'moveUnits', unitIds, to, mp: costs }, () => {
      const what =
        unitIds.length === 1
          ? `${unitName(state.units[unitIds[0]!]?.kind ?? '')} movida ${place(to, nameOf, 'a')}`
          : `${unitIds.length} fichas movidas ${place(to, nameOf, 'a')}`;
      if (airLiftPair(unitIds.map((id) => state.units[id]).filter((u) => u !== undefined))) return `${what}, por aire: los dos gastan todo su movimiento.`;
      const spent = Math.max(...costs);
      return `${what}: ${spent === 0.5 ? 'medio MP' : `${String(spent).replace('.5', ' y medio')} MP`}.`;
    });
    if (moved) {
      setSelectedHex(to);
      setSelectedIds([...unitIds]);
    }
  };

  const addUnit = (owner: PlayerId | null, kind: string) => {
    if (!selectedHex) return;
    const events = run({ type: 'placeUnit', owner, kind, hex: selectedHex }, () => `${unitName(kind)} añadida ${place(selectedHex, nameOf, 'en')}.`);
    const placed = events?.[0];
    if (placed?.type === 'UnitPlaced') setSelectedIds((ids) => [...ids, placed.unitId]);
  };

  const canUndo = undoableSteps(game) > setupSteps;

  // La partida en curso se guarda sola en el navegador con cada cambio.
  useEffect(() => {
    setAutosave(store.saveAutosave(toGameFile(session.game, { name: session.name, setupSteps: session.setupSteps })));
  }, [session.game, session.name, session.setupSteps]);

  const currentFile = () => toGameFile(game, { name: session.name, setupSteps });

  /**
   * Cambia la partida en curso por otra. Si en la actual se ha jugado algo,
   * antes se guarda como copia automática para no perderla.
   */
  const replaceSession = (next: Session, reason: string) => {
    if (undoableSteps(game) > setupSteps && continuation(game, next.game) === null) {
      const copy = store.putSave(currentFile(), game.state.turn, true, `${session.name} (antes de ${reason})`);
      if (!copy.ok) setMessage(copy.error);
      setSaves(store.listSaves());
    }
    setSession(next);
    setSelectedHex(null);
    setSelectedIds([]);
  };

  const saveCopy = () => {
    const result = store.putSave(currentFile(), game.state.turn, false);
    setSaves(store.listSaves());
    setMessage(result.ok ? `Copia guardada: ${session.name}.` : result.error);
  };

  const loadSave = (id: string) => {
    const save = saves.find((s) => s.id === id);
    const result = save ? readGameFile(save.file) : null;
    if (!save || !result?.ok) {
      setMessage(result && !result.ok ? result.error : 'No se encuentra esa copia.');
      return;
    }
    replaceSession({ game: result.game, name: result.file.name, setupSteps: result.file.setupSteps, newSince: null }, 'cargar otra');
    setMessage(`Cargada: ${result.file.name}.`);
  };

  const importFile = async (file: File) => {
    const result = parseGameFile(await file.text());
    if (!result.ok) {
      setMessage(`No se ha importado ${file.name}: ${result.error}`);
      return;
    }
    const added = continuation(game, result.game);
    if (added === 0) {
      setMessage('El fichero es la misma partida que tienes: no trae nada nuevo.');
      return;
    }
    const next: Session = {
      game: result.game,
      name: result.file.name,
      setupSteps: result.file.setupSteps,
      newSince: added === null ? null : game.history.length,
    };
    replaceSession(next, 'importar');
    setMessage(
      added === null
        ? 'Fichero importado. No continuaba tu partida (era otra, o deshacía acciones tuyas): la tuya queda como copia automática.'
        : `Fichero importado: ${added === 1 ? '1 acción nueva' : `${added} acciones nuevas`}, marcadas en el registro.`,
    );
  };

  const exportGame = () => {
    const info = turnInfo(game.state.turn);
    downloadGameFile(currentFile(), exportFileName(session.name, info.year, info.turnOfYear, new Date()));
    setMessage('Fichero de partida descargado.');
  };

  const newGame = (seats: readonly Seat[]) => {
    const fresh = setupGame(randomSeed(), seats);
    const name = gameName(seats);
    replaceSession({ game: fresh, name, setupSteps: undoableSteps(fresh), newSince: null }, 'empezar otra');
    setMessage(name === ESTRENO_NAME ? 'Partida nueva: Delvor contra Lavidian.' : `Partida nueva de ${seats.length} jugadores: ${seats.map((s) => s.name.trim()).join(', ')}.`);
  };

  const turnLocked =
    state.mode === 'referee' && activeId !== null && state.phase !== 'done'
      ? `Aún no han acabado todos: ahora es la fase de ${PHASE_NAMES[state.phase].toLowerCase()} de ${ownerName(activeId)}.`
      : null;
  const advanceTurn = () =>
    run({ type: 'advanceTurn' }, () => {
      const next = turnInfo(state.turn + 1);
      return `Empieza el turno ${next.turnOfYear} del año ${next.year} (${next.monthName}).`;
    });

  return (
    <div className="app">
      <main className={['table', showLog ? '' : 'table--no-left', showPanels ? '' : 'table--no-panels'].filter(Boolean).join(' ')}>
        <h1 className="visually-hidden">Lords &amp; Wizards</h1>
        <div className="top">
          <TurnHud
            state={state}
            activeId={activeId}
            mode={state.mode}
            onPhase={(id) => run({ type: 'setPhase', phase: id }, () => `Fase marcada: ${PHASE_NAMES[id].toLowerCase()}.`)}
            onNextPhase={() => run({ type: 'nextPhase' }, () => 'Siguiente fase.')}
            onEndTurn={() => run({ type: 'endTurn' }, () => `${ownerName(activeId)} acaba su turno.`)}
            onAdvance={advanceTurn}
            locked={turnLocked}
          />
        </div>
        <MapView
          layoutKey={`${showLog}-${showPanels}`}
          state={state}
          showGrid={showGrid}
          selectedHex={selectedHex}
          selectedUnitIds={selectionHere}
          onHoverHex={setHover}
          onSelectHex={selectHex}
          onMoveUnits={moveUnits}
          reachOf={reachOf}
          marks={marks}
        />
        <footer className="ribbon carta">
          <div className="ribbon__line">
            <p className="ribbon__message" role="status">
              {message}
            </p>
            {blocked && (
              <div className="blocked-alert" role="alert">
                <span className="gate__mark" aria-hidden="true">
                  ⊘
                </span>
                <span className="blocked-alert__text">{blocked.text}</span>
                {blocked.rule && (
                  <button type="button" className="button button--small" onClick={() => openRule(blocked.rule!)}>
                    Ver la regla {blocked.rule}
                  </button>
                )}
                <button type="button" className="button button--small" onClick={() => setBlocked(null)} aria-label="Cerrar el aviso">
                  ✕
                </button>
              </div>
            )}
            <span className="ribbon__hex" aria-live="off">
              {hover && isMapHex(hover) ? `Hex ${describeHex(hover)} · ${terrainName(hover)}` : ''}
            </span>
            <button
              type="button"
              className="button"
              data-help="undo"
              disabled={!canUndo}
              onClick={() => {
                setGame(undo(game));
                setMessage('Deshecha la última acción.');
              }}
            >
              Deshacer
            </button>
          </div>
        </footer>
        <aside className="side side--left" aria-label="Registro e inspector">
          <SideTabs
            side="left"
            label="Registro e inspector"
            active={leftTab}
            open={showLog}
            onChange={(id) => {
              if (id === leftTab && showLog) setShowLog(false);
              else {
                setLeftTab(id);
                setShowLog(true);
              }
            }}
            tabs={[
              {
                id: 'hex',
                label: 'Hex',
                icon: 'hex',
                content: selectedHex ? (
                    <StackInspector
                      hex={selectedHex}
                      units={unitsHere}
                      selected={selectionHere}
                      players={players}
                      onToggle={(id) => setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))}
                      onSelectAll={(all) => setSelectedIds(all ? unitsHere.map((u) => u.id) : [])}
                      onRemove={(id) => run({ type: 'removeUnit', unitId: id }, () => `${unitName(state.units[id]?.kind ?? '')} retirada del mapa.`)}
                      onAdd={addUnit}
                manualProblem={state.mode === 'referee' ? MANUAL_PLACE_REFEREE : null}
                      onClose={() => selectHex(null)}
                      castle={castleHere ? { ...castleHere, owner: castleController(state, castleHere) } : null}
                      onSetCastle={(unitIds, inside) =>
                        run({ type: 'setCastle', unitIds, inside }, () => `${unitIds.length === 1 ? 'Una ficha' : `${unitIds.length} fichas`} ${inside ? 'entra' : 'sale'}${unitIds.length === 1 ? '' : 'n'} ${inside ? 'en el' : 'del'} castillo.`)
                      }
                      legend={legendHere}
                      spies={legendHere && selectedHex ? players.filter((p) => dealingsAt(state, selectedHex).spies.includes(p.id)) : []}
                      onRevealLegend={() =>
                        legendHere &&
                        run({ type: 'revealLegend', legendId: legendHere.id }, () => `La leyenda era: ${counterLabel(legendHere.counter)}.`)
                      }
                      onTakeItem={(playerId) =>
                        legendHere &&
                        run({ type: 'takeLegendItem', legendId: legendHere.id, playerId }, () => `${state.players[playerId]?.name} se queda ${legendName(legendHere.id)}.`)
                      }
                      onRemoveLegend={() => legendHere && run({ type: 'removeLegend', legendId: legendHere.id }, () => 'Leyenda retirada del mapa.')}
                      controller={state.control[hexKey(selectedHex)] ?? null}
                      onSetControl={(owner) =>
                        run({ type: 'setControl', places: [{ hex: selectedHex, owner }] }, () => `${nameOf(selectedHex) ?? 'El lugar'} ${owner ? `pasa a ${ownerName(owner)}` : 'queda sin dueño'}.`)
                      }
                      attackers={combat.battle ? [] : possibleAttackerPlayers(state, terrain, selectedHex).map((id) => state.players[id]!).filter(Boolean)}
                      onAttack={(attacker) => combat.start(selectedHex, attacker)}
                attackProblem={(attacker) => refereeBlock(state, { type: 'attackCity', attacker })}
                legendProblem={legendHere ? refereeBlock(state, { type: 'revealLegend', legendId: legendHere.id }) : null}
                      takeProblem={(playerId) =>
                        !legendHere
                          ? null
                          : (playerId === '' ? refereeBlock(state, { type: 'removeLegend', legendId: legendHere.id }) : refereeBlock(state, { type: 'takeLegendItem', legendId: legendHere.id, playerId })) ??
                            (state.mode === 'referee' ? legendKeepProblem(state, legendHere.place.at === 'hex' ? legendHere.place.hex : selectedHex!) : null)
                      }
                      insideAttackers={unitsHere.filter((u) => canAttackFrom(state, terrain, u, selectedHex)).flatMap((u) => (u.owner ? [u.owner] : []))}
                      sea={sea}
                      onEmbark={(ids) => fleetHere && run({ type: 'embark', fleetId: fleetHere.id, unitIds: ids }, () => `${ids.length === 1 ? 'Una ficha embarca' : `${ids.length} fichas embarcan`} por ${ids.length} GT: todas gastan su movimiento este turno.`)}
                      onDebark={(ids) => run({ type: 'debark', unitIds: ids }, () => `${ids.length === 1 ? 'Una ficha desembarca' : `${ids.length} fichas desembarcan`}: ellas y la flota gastan su movimiento este turno.`)}
                      turn={state.turn}
                      studyProblem={(unit) => refereeBlock(state, { type: 'startStudy', leaderId: unit.id }) ?? studyProblem(state, unit)}
                      castleProblem={(unitIds) => refereeBlock(state, { type: 'setCastle', unitIds })}
                      activeId={activeId}
                      onStartStudy={(id) => run({ type: 'startStudy', leaderId: id }, () => 'El Wizard empieza a estudiar magia: cuatro turnos seguidos aquí, sin moverse ni combatir.')}
                      onStopStudy={(id) => run({ type: 'stopStudy', leaderId: id }, () => 'El Wizard deja de estudiar.')}
                      manualLocks={{ setLevel: manualBlock(state, 'setLevel'), removeUnit: manualBlock(state, 'removeUnit'), setControl: manualBlock(state, 'setControl') }}
                      onSetLevel={(id, level) => run({ type: 'setLevel', unitId: id, level }, () => `Nivel puesto a ${level}.`)}
                    />
                ) : (
                  <section className="panel">
                    <h2 className="panel__title">Inspector del hex</h2>
                    <p className="panel__hint">Toca un hex del mapa para ver sus fichas, su castillo o su leyenda, y lo que puedes hacer allí.</p>
                  </section>
                ),
              },
              {
                id: 'registro',
                label: 'Registro',
                icon: 'log',
                content: (
                  <LogPanel entries={log} newSince={session.newSince} onOpenRule={openRule} />
                ),
              },
            ]}
          />
        </aside>
          <aside className="side side--panels" aria-label="Paneles de la mesa">
            <SideTabs
              active={tab}
              open={showPanels}
              onChange={(id) => {
                if (id === tab && showPanels) setShowPanels(false);
                else {
                  setTab(id);
                  setShowPanels(true);
                }
              }}
              tabs={[
                {
                  id: 'turno',
                  label: 'Turno',
                  icon: 'turn',
                  content: (
                    <>
                    <TurnGuide
                      turn={state.turn}
                      advanced={state.advanced}
                      flow={activeId ? { player: ownerName(activeId), phase: state.phase } : null}
                      hints={hints}
                      onOpenRule={openRule}
                    />
                    <VictoryPanel state={state} players={players} onEnd={(reason) => run({ type: 'endGame', reason }, (ev) => {
                      const e = ev[0];
                      return e?.type === 'GameEnded' ? `Fin de la partida: ${END_REASON_NAMES[e.reason]}.` : '';
                    })} onOpenRule={openRule} />
                    </>
                  ),
                },
                {
                  id: 'combate',
                  label: 'Combate',
                  icon: 'combat',
                  alert: Boolean(combat.battle),
                  content: (
                    <>
                    {!combat.battle && (
                      <section className="panel">
                        <h2 className="panel__title">Combate</h2>
                        <p className="panel__hint">No hay ningún combate abierto. Toca un hex enemigo en el mapa y pulsa «Atacar este hex» en el inspector.</p>
                      </section>
                    )}
                    {combat.battle && (
                      <CombatPanel controls={combat} state={state} map={terrain} players={players} placeName={placeName} onOpenRule={openRule} />
                    )}
                    <DicePanel
                      history={game.history}
                      onOpenRule={openRule}
                      onRoll={(count, purpose) =>
                        run({ type: 'rollDice', count, purpose }, (ev) => {
                          const roll = ev[0];
                          return roll?.type === 'DiceRolled' ? `Tirada${purpose ? ` (${purpose})` : ''}: ${roll.values.join(' + ')}.` : '';
                        })
                      }
                    />
                    </>
                  ),
                },
                {
                  id: 'economia',
                  label: 'Economía',
                  icon: 'economy',
                  content: (
                    <>
                    <EconomyPanel state={state} map={terrain} players={players} placeName={placeName} run={run} activeId={activeId} onRebellion={combat.startRebellion} onClaimEstreno={claimEstreno} onOpenRule={openRule} />
                    <GoldTrack
                      players={players}
                      adjustProblem={manualBlock(state, 'adjustGold')}
                      onAdjust={(playerId, amount) =>
                        run({ type: 'adjustGold', playerId, amount }, () => `${state.players[playerId]?.name}: ${amount > 0 ? '+' : '−'}${Math.abs(amount)} GT.`)
                      }
                      onTransfer={(from, to, amount) =>
                        run({ type: 'transferGold', from, to, amount }, () => `${state.players[from]?.name} da ${amount} GT a ${state.players[to]?.name}.`)
                      }
                    />
                    </>
                  ),
                },
                {
                  id: 'leyendas',
                  label: 'Leyendas',
                  icon: 'legends',
                  content: (
                    <>
                    <DealingsPanel state={state} players={players} placeName={placeName} run={run} activeId={activeId} onOpenRule={openRule} />
                    <ItemsPanel
                      state={state}
                      players={players}
                      items={heldItems}
                      onSummon={(legendId, leaderId, kinds) =>
                        run({ type: 'summon', legendId, leaderId, kinds }, (ev) => {
                          const e = ev.find((x) => x.type === 'ItemActed');
                          const made = ev.filter((x) => x.type === 'UnitPlaced').length;
                          return e?.type === 'ItemActed' ? `${legendName(legendId)}: sale un ${e.die}${made > 0 ? ` y aparece${made === 1 ? ' una ficha' : `n ${made} fichas`}` : ' y no aparece nada'}.` : '';
                        })
                      }
                      onBuild={(legendId, leaderId) =>
                        run({ type: 'buildCastle', legendId, leaderId }, (ev) => {
                          const e = ev.find((x) => x.type === 'ItemActed');
                          return e?.type === 'ItemActed' ? `${legendName(legendId)}: sale un ${e.die}${ev.some((x) => x.type === 'CastlePlaced') ? ' y se construye el castillo' : ' y no se construye nada'}.` : '';
                        })
                      }
                      onWealth={(legendId, leaderId) =>
                        run({ type: 'claimWealth', legendId, leaderId }, (ev) => {
                          const e = ev.find((x) => x.type === 'WealthClaimed');
                          return e?.type === 'WealthClaimed' ? `${legendName(legendId)}: cobra ${e.amount} GT.` : '';
                        })
                      }
                      onElementals={(legendId, leaderId) => run({ type: 'callElementals', legendId, leaderId }, () => `${legendName(legendId)}: los Elementales se ponen con el líder.`)}
                      onMoveItem={(legendId, leaderId, mode) =>
                        run({ type: 'setMoveItem', legendId, leaderId, ...(mode ? { mode } : {}) }, () => `${legendName(legendId)}: el líder se mueve con el objeto este turno.`)
                      }
                      onOpenRule={openRule}
                      onIdentify={(legendId) =>
                        run({ type: 'identifyItem', legendId }, (ev) => {
                          const e = ev[0];
                          return e?.type === 'ItemIdentified' ? `Identificado: ${magicItem(e.item)?.name}.` : '';
                        })
                      }
                      onTransfer={(legendId, to) =>
                        run({ type: 'transferItem', legendId, to }, () => `${legendName(legendId)} pasa a ${state.players[to]?.name}.`)
                      }
                    />
                    </>
                  ),
                },
                ...(state.advanced
                  ? [
                      {
                        id: 'flotas',
                        label: 'Flotas',
                        icon: 'fleet' as const,
                        content: (
                          <>
                          <NavalPanel state={state} players={players} placeName={placeName} run={run} activeId={activeId} onOpenRule={openRule} />
                          </>
                        ),
                      },
                    ]
                  : []),
                {
                  id: 'reglas',
                  label: 'Reglas',
                  icon: 'rules',
                  content: <RulesIndex onOpenRule={openRule} />,
                },
                {
                  id: 'config',
                  label: 'Ajustes',
                  icon: 'settings',
                  content: (
                    <SettingsPanel
                      mode={state.mode}
                      onMode={(mode) => run({ type: 'setMode', mode }, () => (mode === 'referee' ? 'Modo árbitro: la mesa hace cumplir el orden de las fases y de los jugadores.' : 'Modo consejo: la mesa calcula y avisa, y deja hacer.'))}
                      advanced={state.advanced}
                      onAdvanced={(on) => run({ type: 'setAdvanced', on }, () => (on ? 'Avanzado: al acabar cada mes hay una fase de impuestos.' : 'Solo el Básico: sin fase de impuestos.'))}
                    >
                      <label className="bar__toggle" data-help="toggle-help">
                        <input
                          type="checkbox"
                          checked={showHelp}
                          onChange={(e) => {
                            setShowHelp(e.target.checked);
                            writeHelpSetting(e.target.checked);
                          }}
                        />
                        Ayuda
                      </label>
                      <label className="bar__toggle" data-help="toggle-theme">
                        <input
                          type="checkbox"
                          checked={theme === 'noche'}
                          onChange={(e) => {
                            const next: ThemeName = e.target.checked ? 'noche' : 'papel';
                            setTheme(next);
                            applyTheme(next);
                            writeThemeSetting(next);
                          }}
                        />
                        Noche
                      </label>
                      <label className="bar__toggle" data-help="toggle-grid">
                        <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                        Cuadrícula
                      </label>
                    </SettingsPanel>
                  ),
                },
                {
                  id: 'partida',
                  label: 'Partida',
                  icon: 'game',
                  content: (
                    <>
                    <GamePanel
                      name={session.name}
                      autosave={autosave}
                      saves={saves}
                      onRename={(name) => setSession((s) => ({ ...s, name }))}
                      onSave={saveCopy}
                      onLoad={loadSave}
                      onDelete={(id) => {
                        const result = store.deleteSave(id);
                        setSaves(store.listSaves());
                        if (!result.ok) setMessage(result.error);
                      }}
                      onExport={exportGame}
                      onImport={(file) => void importFile(file)}
                      onNew={newGame}
                    />
                    </>
                  ),
                },
              ]}
            />
          </aside>
      </main>
      <HelpLayer enabled={showHelp} resolve={resolveHelp} onOpenRule={openRule} />
      <RuleWindows
        windows={openRules}
        state={state}
        onOpenRule={openRule}
        onMove={(id, x, y) => setOpenRules((open) => open.map((w) => (w.id === id ? { ...w, x, y } : w)))}
        onFocus={(id) => setOpenRules((open) => raiseWindow(open, id))}
        onClose={(id) => setOpenRules((open) => open.filter((w) => w.id !== id))}
      />
    </div>
  );
}
