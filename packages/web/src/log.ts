import {
  applyEvent,
  attritionPercent,
  bargainCost,
  bargainLevel,
  bargainResult,
  bargainText,
  fleetResult,
  fleetSides,
  attritionPool,
  counterLabel,
  END_REASON_NAMES,
  incomeOf,
  itemEffect,
  itemEliminated,
  itemOutcome,
  leaderName,
  levelOf,
  magicItem,
  MONSTERS,
  movePoints,
  MODE_NAMES,
  MODE_SUMMARIES,
  OUTCOME_NAMES,
  PHASE_NAMES,
  PLACES,
  placeAt,
  replay,
  SEARCH_GROUND_NAMES,
  taxOutcomeText,
  turnInfo,
  unitType,
  type GameEvent,
  type GameState,
  type Hex,
  type MonthName,
} from '@lw/engine';
import { describeHex } from './mapData.ts';

export interface LogEntry {
  /** Posición en el historial: estable mientras no se deshaga. */
  readonly key: string;
  readonly year: number;
  readonly turnOfYear: number;
  readonly monthName: MonthName;
  readonly text: string;
  readonly details: readonly string[];
  /** Identificadores de rules.ts. */
  readonly rules: readonly string[];
}

/** Nombre del lugar de un hex si se conoce (por ahora, las capitales del estreno). */
export type PlaceNamer = (hex: Hex) => string | undefined;

/** "en Lavidian (8, 1)", "al hex 9, 1", "del hex 9, 1"… con la preposición ya contraída. */
export const place = (hex: Hex, nameOf: PlaceNamer, prep: 'a' | 'de' | 'en'): string => {
  const name = nameOf(hex);
  if (name) return `${prep} ${name} (${describeHex(hex)})`;
  const article = { a: 'al', de: 'del', en: 'en el' }[prep];
  return `${article} hex ${describeHex(hex)}`;
};

/** Nombre del tipo para usar dentro de una frase: en minúscula salvo Lord y Wizard. */
const kindPhrase = (kind: string): string => {
  const t = unitType(kind);
  if (!t) return kind;
  return t.race === 'leader' ? t.name : t.name.charAt(0).toLowerCase() + t.name.slice(1);
};

/** "Lord, Wizard, infantería ligera ×3 y ballesteros ×2", en el orden en que aparecen. */
export function listUnits(kinds: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  const parts = [...counts].map(([k, n]) => (n > 1 ? `${kindPhrase(k)} ×${n}` : kindPhrase(k)));
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
}

/** "Lord de Orden", "Wizard de Caos" o, si es el líder local de una ciudad, "el Wizard local de la ciudad". */
const leaderLabel = (state: GameState, id: string | null): string => {
  const u = id ? state.units[id] : undefined;
  if (!u) return 'ningún líder';
  return u.owner === null ? `el ${leaderName(u)} de la ciudad` : `${leaderName(u)} de ${playerName(state, u.owner)}`;
};

const losesText = (n: number, who: string): string => (n === 0 ? `${who} no pierde nada` : `${who} pierde ${n === 1 ? '1 ficha' : `${n} fichas`}`);

/** Pasa a minúscula solo la primera letra: "Monstruo F" → "monstruo F". */
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Las defensas de ciudad y los monstruos no son de ningún jugador. */
const NOBODY = '';

const PLACES_BY_ID = new Map(PLACES.map((p) => [p.id, p]));

const playerName = (state: GameState, id: string | null): string => (id ? (state.players[id]?.name ?? id) : 'Sin dueño');

/** Reglas a las que remite una tirada según para qué se hizo. */
const capitalize = (text: string) => `${text[0]?.toUpperCase() ?? ''}${text.slice(1)}`;

export function rulesForRoll(purpose: string): string[] {
  const p = purpose.toLowerCase();
  const found: string[] = [];
  if (/combat|ataque|batalla/.test(p)) found.push('8', 'crt');
  if (/retir/.test(p)) found.push('8c');
  if (/contrat|drag|ent|troll|roc|skorre|gigante/.test(p)) found.push('13');
  if (/atrici/.test(p)) found.push('14');
  return found;
}

function describe(before: GameState, after: GameState, events: readonly GameEvent[], nameOf: PlaceNamer): { text: string; details: string[]; rules: string[] } {
  const first = events[0];
  if (!first) return { text: 'Orden sin efectos.', details: [], rules: [] };

  switch (first.type) {
    case 'GameCreated':
      return { text: 'Empieza la partida.', details: [], rules: ['23'] };

    case 'PlayerJoined':
      return {
        text: `Se une ${first.name}, de ${{ order: 'Orden', neutral: 'Neutralidad', chaos: 'Caos' }[first.alignment]}.`,
        details: [],
        rules: ['5c'],
      };

    case 'UnitPlaced': {
      if (first.immune) {
        return {
          text: `${playerName(before, first.owner)} llama a los Elementales de su Jarra ${place(first.hex, nameOf, 'en')}.`,
          details: ['Una ficha de 10-14 que va con su líder: no cae en combate normal, solo en el mágico si su dueño quiere, y entonces la jarra se quita del mapa (hoja MIT). No sufre atrición.'],
          rules: ['21', 'mit'],
        };
      }
      if (first.hired) {
        const kinds = events.filter((e) => e.type === 'UnitPlaced').map((e) => e.kind);
        const paid = events.find((e) => e.type === 'GoldAdjusted');
        const gold = paid ? -paid.amount : 0;
        const left = after.players[first.owner ?? '']?.gold;
        return {
          text: `${playerName(before, first.owner)} contrata ${listUnits(kinds)} ${place(first.hex, nameOf, 'en')}.`,
          details: [
            `${gold === 0 ? 'No cuesta nada' : `Paga ${gold} GT`}${left === undefined ? '' : ` y le quedan ${left}`}. Las tropas contratadas este turno no sufren la atrición de este turno.`,
            ...(first.inCastle ? ['Entran directamente en el castillo (regla 13b).'] : []),
          ],
          rules: ['13', '18'],
        };
      }
      return {
        text: `${playerName(before, first.owner)} pone ${listUnits([first.kind])} ${place(first.hex, nameOf, 'en')}.`,
        details: ['Añadir a mano no cobra el coste. En partida, contratar se hace desde el panel Economía, en ciudades propias.'],
        rules: ['13'],
      };
    }

    case 'UnitMoved': {
      const moved = events.filter((e) => e.type === 'UnitMoved');
      // Los eventos van de abajo arriba; se cuentan de arriba abajo, como en el inspector.
      const units = moved
        .map((e) => before.units[e.unitId])
        .filter((u) => u !== undefined)
        .reverse();
      const from = units[0]?.hex;
      const owners = [...new Set(units.map((u) => playerName(before, u.owner)))].join(' y ');
      const what = units.length === 1 ? listUnits(units.map((u) => u.kind)) : `${units.length} fichas`;
      // Las que se quedan, de arriba abajo, como en el inspector.
      const stayed = from
        ? Object.values(after.units)
            .filter((u) => u.hex.q === from.q && u.hex.r === from.r)
            .sort((a, b) => b.z - a.z)
        : [];
      const details = units.length > 1 ? [`Se mueven: ${listUnits(units.map((u) => u.kind))}.`] : [];
      const riding = units.filter((u) => u.carrier !== undefined).length;
      if (riding > 0) details.push(`${riding === 1 ? 'Una ficha va embarcada' : `${riding} fichas van embarcadas`} en la flota: viajan con ella sin gastar movimiento (regla 7c).`);
      if (stayed.length > 0) details.push(`Se quedan ${place(from!, nameOf, 'en')}: ${listUnits(stayed.map((u) => u.kind))}.`);
      const costs = moved.map((e) => e.mp).filter((n) => n !== undefined);
      if (costs.length > 0) {
        const mp = (n: number) => `${String(n).replace('.5', ' y medio')} MP`.replace(/^0 y medio MP$/, 'medio MP');
        // Las fichas embarcadas viajan con la flota sin gastar nada: no cuentan para lo que queda.
        const left = Math.min(...moved.filter((e) => before.units[e.unitId]?.carrier === undefined).map((e) => (after.units[e.unitId] ? movePoints(after.units[e.unitId]!).left : 0)));
        const spent = Math.max(...costs);
        details.unshift(
          `${units.length === 1 ? 'Gasta' : 'Gastan'} ${mp(spent)}; ${units.length === 1 ? 'le quedan' : 'a la más justa le quedan'} ${left === 0 ? 'ninguno' : mp(left)} este turno.`,
        );
      }
      const conquest = events.find((e) => e.type === 'PlaceControlled');
      if (conquest?.owner) {
        const city = nameOf(conquest.hex) ?? describeHex(conquest.hex);
        details.push(`${city} queda sin leyenda ni enemigos y pasa a ser de ${playerName(after, conquest.owner)}: ahora suma para sus ingresos (regla 17).`);
      }
      const extraRules = conquest ? ['17'] : [];
      if (first.reason) {
        const verb = first.reason === 'retreat' ? (units.length === 1 ? 'se retira' : 'se retiran') : units.length === 1 ? 'avanza' : 'avanzan';
        details.unshift(
          first.reason === 'retreat'
            ? 'Retirada tras el combate: de uno a tres hexes, sin gastar MP.'
            : 'Avance tras el combate: un hex como mucho, sin gastar MP.',
        );
        return {
          text: `${capitalize(what)} de ${owners} ${verb} ${from ? place(from, nameOf, 'de') : ''} ${place(first.to, nameOf, 'a')}.`.replace('  ', ' '),
          details,
          rules: ['8c', ...extraRules],
        };
      }
      return {
        text: `${owners} mueve ${what} ${from ? place(from, nameOf, 'de') : ''} ${place(first.to, nameOf, 'a')}.`.replace('  ', ' '),
        details,
        rules: ['7', '7a.2', ...extraRules],
      };
    }

    case 'UnitRemoved': {
      const removed = events
        .filter((e) => e.type === 'UnitRemoved')
        .map((e) => before.units[e.unitId])
        .filter((u) => u !== undefined);
      if (first.reason === 'control') {
        return {
          text: `Acaba el combate y se quitan del mapa las fichas arrebatadas: ${listUnits(removed.map((u) => u.kind))}.`,
          details: ['Ninguna ficha controlada con un pergamino puede existir una vez resuelto todo el combate (regla 21d).'],
          rules: ['21'],
        };
      }
      if (first.reason === 'attrition') {
        const owner = removed[0]?.owner ?? null;
        const record = owner ? after.attrition[owner] : undefined;
        return {
          text: `${playerName(before, owner)} pierde por la atrición ${listUnits(removed.map((u) => u.kind))}.`,
          details: [`Elige él cuáles caen y no recupera su coste.${record ? ` Eran ${record.loss} ${record.loss === 1 ? 'ficha' : 'fichas'}, según el dado.` : ''}`],
          rules: ['14'],
        };
      }
      if (removed.length > 1) {
        const byOwner = new Map<string, string[]>();
        for (const u of removed) {
          const who = u.owner === null ? NOBODY : playerName(before, u.owner);
          byOwner.set(who, [...(byOwner.get(who) ?? []), u.kind]);
        }
        return {
          text: `Caen ${removed.length} fichas: ${[...byOwner].map(([who, kinds]) => (who === NOBODY ? listUnits(kinds) : `${listUnits(kinds)} de ${who}`)).join('; ')}.`,
          details: ['Bajas de una ronda de combate, quitadas a la vez. Cada bando elige cuáles pierde.'],
          rules: ['8c', 'crt'],
        };
      }
      const unit = before.units[first.unitId];
      return {
        text: `Se retira ${unit ? `${listUnits([unit.kind])}${unit.owner === null ? '' : ` de ${playerName(before, unit.owner)}`}` : 'una ficha'}${unit ? ` ${place(unit.hex, nameOf, 'en')}` : ''}.`,
        details: ['Las fichas salen del mapa por bajas en combate o por atrición.'],
        rules: ['8c', '14'],
      };
    }

    case 'GoldAdjusted': {
      const gold = after.players[first.playerId]?.gold ?? 0;
      const verb = first.amount > 0 ? 'gana' : 'gasta';
      return {
        text: `${playerName(before, first.playerId)} ${verb} ${Math.abs(first.amount)} GT y queda con ${gold}.`,
        details: first.reason ? [first.reason] : [],
        rules: ['6', '17'],
      };
    }

    case 'GoldTransferred':
      return {
        text: `${playerName(before, first.from)} da ${first.amount} GT a ${playerName(before, first.to)}.`,
        details: [`Quedan con ${after.players[first.from]?.gold ?? 0} y ${after.players[first.to]?.gold ?? 0} GT.`],
        rules: ['19', '6'],
      };

    case 'DiceRolled': {
      const total = first.values.reduce((a, b) => a + b, 0);
      const values = first.values.length > 1 ? `${first.values.join(' + ')} = ${total}` : `${total}`;
      return {
        text: `Tirada${first.purpose ? ` para ${first.purpose}` : ''}: ${values}.`,
        details: [],
        rules: rulesForRoll(first.purpose),
      };
    }

    case 'TurnAdvanced': {
      const ended = turnInfo(before.turn);
      const next = turnInfo(first.turn);
      const details: string[] = [];
      const rules = ['15'];
      if (ended.endsMonth) {
        const missed = before.playerOrder.filter((id) => before.incomeTurn[id] !== before.turn && incomeOf(before, id).total > 0);
        details.push(
          `Al cerrar el turno ${ended.turnOfYear} terminó ${ended.monthName}: tocaba cobrar los ingresos${ended.attrition ? ', después de la atrición' : ''}.${
            missed.length > 0 ? ` No los cobró ${missed.map((id) => playerName(before, id)).join(' ni ')}: no se acumulan.` : ''
          }`,
        );
        rules.push('17');
      }
      if (ended.attrition) {
        const missed = before.playerOrder.filter((id) => before.attrition[id]?.turn !== before.turn);
        details.push(
          `El turno ${ended.turnOfYear} era de atrición: después del combate y antes de contratar, cada jugador pierde parte de sus tropas según un dado.${
            missed.length > 0 ? ` No la tiraron ${missed.map((id) => playerName(before, id)).join(' ni ')}.` : ''
          }`,
        );
        rules.push('14');
      }
      const levelled = events.filter((e) => e.type === 'LevelChanged');
      const byExperience = levelled.filter((e) => e.reason === 'experience');
      const byStudy = levelled.filter((e) => e.reason === 'study');
      if (byExperience.length > 0) {
        details.push(`Por la experiencia, suben de nivel: ${byExperience.map((e) => `${leaderLabel(before, e.unitId)} (a ${e.level})`).join(', ')}.`);
        rules.push('5a');
      }
      if (byStudy.length > 0) {
        details.push(`Cumplen cuatro turnos seguidos de estudio y suben de nivel: ${byStudy.map((e) => `${leaderLabel(before, e.unitId)} (a ${e.level})`).join(', ')}.`);
        rules.push('5b');
      }
      if (next.year !== ended.year) details.push(`Empieza el año ${next.year}.`);
      return { text: `Empieza el turno ${next.turnOfYear} del año ${next.year}, en ${next.monthName}.`, details, rules };
    }

    case 'LeadersEngaged': {
      const kindName = first.kind === 'lord' ? 'Lord' : 'Wizard';
      const side = (id: string | null, level: number) => (id ? `${leaderLabel(before, id)} (nivel ${level})` : `sin ${kindName} (cuenta como 0)`);
      const difference = Math.max(-7, Math.min(7, first.attackerLevel - first.defenderLevel));
      const details: string[] = [
        `Diferencia de niveles ${difference > 0 ? `+${difference}` : difference < 0 ? `−${-difference}` : '0'}; el atacante tira y sale un ${first.die}.`,
        `${capitalize(losesText(first.attackerLoss, 'el atacante'))} y ${losesText(first.defenderLoss, 'el defensor')}, a su elección. El atacante dice primero cuáles.`,
      ];
      if (first.shift !== 0) {
        const n = Math.abs(first.shift);
        details.push(`La tabla de combate normal se desplaza ${n === 1 ? '1 columna' : `${n} columnas`} a la ${first.shift > 0 ? 'derecha, a favor del atacante' : 'izquierda, a favor del defensor'}.`);
      }
      if (first.power && first.power.length > 0) {
        details.push(`${first.power.map((id) => leaderLabel(before, id)).join(' y ')} usa${first.power.length > 1 ? 'n' : ''} su Anillo de Poder y cuenta${first.power.length > 1 ? 'n' : ''} como ${kindName} de nivel 3${first.kind === 'lord' && first.power.some((id) => before.units[id]?.kind === 'wizard') ? ' (ese Wizard no hace el duelo de Wizards)' : ''}; no sube${first.power.length > 1 ? 'n' : ''} de nivel.`);
      }
      if (first.gains.length > 0) details.push(`Sube de nivel: ${first.gains.map((id) => `${leaderLabel(before, id)} (a ${levelOf(before.units[id]!) + 1})`).join(' y ')}.`);
      else details.push('Ningún líder sube de nivel.');
      const studying = first.involved.filter((id) => before.units[id]?.studySince !== undefined);
      if (studying.length > 0) details.push(`${studying.map((id) => leaderLabel(before, id)).join(' y ')} deja de estudiar.`);
      return {
        text: `${kindName} contra ${kindName} ${place(first.hex, nameOf, 'en')}: ${side(first.attackerLeader, first.attackerLevel)} contra ${side(first.defenderLeader, first.defenderLevel)}.`,
        details,
        rules: ['8f', first.kind === 'lord' ? 'lvl' : 'wvw'],
      };
    }

    case 'LevelChanged': {
      const unit = before.units[first.unitId];
      return {
        text: `Se pone a mano el nivel de ${leaderLabel(before, first.unitId)}: de ${unit ? levelOf(unit) : '?'} a ${first.level}.`,
        details: ['Es una corrección: los niveles no bajan en el juego, salvo por un Bastón de Golpear.'],
        rules: [unit?.kind === 'wizard' ? '5b' : '5a'],
      };
    }

    case 'ItemUsed': {
      const legend = before.legends[first.legendId];
      const item = legend?.item ? magicItem(legend.item) : undefined;
      const effect = item ? itemEffect(item) : undefined;
      const outcome = itemOutcome(first.die);
      const name = item?.name ?? 'Un objeto mágico';
      const fallen = effect && outcome !== 'nothing' ? itemEliminated(effect, first.rolls) : [];
      const who = (id: string) => before.units[id];
      const kinds = fallen.map((id) => who(id)?.kind).filter((k): k is string => k !== undefined);
      const details = [`Eficacia: ${first.die}. ${{ works: 'Funciona.', nothing: 'No hace nada (4 o 5).', perverts: 'Se vuelve contra quien lo usa: el efecto cae sobre su propio bando (6).' }[outcome]}`];
      if (item) details.push(item.effect);
      if (first.rolls.length > 0) {
        details.push(
          effect?.type === 'mind'
            ? `Tira por ${leaderLabel(before, first.rolls[0]!.unitId)}: sale un ${first.rolls[0]!.die}${first.rolls[0]!.die === 1 ? ' y baja a nivel 1' : ' y no pasa nada'}.`
            : `Tira un dado por cada ficha afectada (${first.rolls.length}): ${fallen.length === 0 ? 'no cae ninguna' : `caen ${listUnits(kinds)}`}.`,
        );
      }
      if (effect?.type === 'potion') {
        details.push(
          outcome === 'works' ? 'Bebe la poción: vale como un Anillo de Poder en su próximo duelo, y la poción se gasta.' : outcome === 'perverts' ? 'Se vuelve contra él: baja a nivel 1 en el acto (como un Bastón de Golpear), y la poción se gasta.' : 'No hace nada, pero la poción se gasta.',
        );
      }
      if (first.negated) details.push('El bando al que apuntaba tiene un Cuerno de la Inspiración, que anula el Cuerno del Pánico: no se tira el dado.');
      else if (first.panic !== undefined) details.push(`Tira un dado por todo el bando: sale un ${first.panic}${first.panic === 1 ? ' y sus fichas se retiran de uno a tres hexes' : ' y no pasa nada'}.`);
      return {
        text: `${leaderLabel(before, first.leaderId)} usa ${name} ${place(first.hex, nameOf, 'en')}: ${OUTCOME_NAMES[outcome]}${fallen.length > 0 ? `; ${fallen.length === 1 ? 'cae 1 ficha' : `caen ${fallen.length} fichas`}` : ''}${first.panic === 1 ? '; las fichas se retiran' : ''}.`,
        details,
        rules: ['21', 'mit'],
      };
    }

    case 'AdvancedSet':
      return {
        text: first.on ? 'La partida pasa al Avanzado.' : 'La partida vuelve al Básico.',
        details: [first.on ? 'Al acabar cada mes hay una fase de impuestos, después de la atrición y antes de contratar: se puede cobrar el doble o el triple a una ciudad propia, con el riesgo de que se rebele.' : 'Sin fase de impuestos.'],
        rules: ['tax', 'reb'],
      };

    case 'CityTaxed': {
      const place = nameOf(first.hex) ?? describeHex(first.hex);
      const outcome = taxOutcomeText({ times: first.times, rebellion: first.rebellion });
      const value = PLACES.find((p) => p.hex.q === first.hex.q && p.hex.r === first.hex.r)?.value ?? 0;
      const gold = value * first.times;
      const details = [
        `Declara ${first.stated === 2 ? 'el doble' : 'el triple'}: sale un ${first.die} en la tabla y da ${outcome}. ${first.times === 0 ? 'No cobra nada de la ciudad este mes.' : `Cobra ${gold} GT (${value} × ${first.times}) con los ingresos del mes.`}`,
      ];
      const rebels = events.filter((e): e is Extract<GameEvent, { type: 'UnitPlaced' }> => e.type === 'UnitPlaced' && e.rebel === true);
      if (first.rebellion && first.rebelDie !== undefined) {
        details.push(`Rebelión: el dado de los rebeldes da un ${first.rebelDie}, por el valor de la ciudad (${value}), ${first.rebelDie * value} de fuerza: ${listUnits(rebels.map((e) => e.kind))}.`);
        const inCastle = rebels.some((e) => e.inCastle);
        const garrison = Object.values(before.units).some((u) => u.hex.q === first.hex.q && u.hex.r === first.hex.r && u.rebel !== true);
        details.push(
          garrison
            ? 'Hay guarnición en la ciudad: los rebeldes y la guarnición combaten (regla 2b).'
            : inCastle
              ? 'No hay fichas en la ciudad: los rebeldes la toman, con la más fuerte bajo el castillo, y no paga hasta que se recupere.'
              : 'No hay fichas en la ciudad: los rebeldes la toman, y no paga hasta que se recupere.',
        );
      }
      return {
        text: `${playerName(before, first.player)} cobra ${first.stated === 2 ? 'el doble' : 'el triple'} de impuestos a ${place}: sale ${outcome}${first.rebellion ? ' y se rebela' : ''}.`,
        details,
        rules: first.rebellion ? ['tax', 'tt', 'reb'] : ['tax', 'tt'],
      };
    }

    case 'CityScouted': {
      const where = `${nameOf(first.hex) ?? `el hex ${describeHex(first.hex)}`} (${describeHex(first.hex)})`;
      const scout = before.units[first.unitId];
      const who = scout ? (unitType(scout.kind)?.race === 'leader' ? leaderLabel(before, scout.id) : `${kindPhrase(scout.kind)} de ${playerName(before, first.player)}`) : playerName(before, first.player);
      const details: string[] = [];
      if (first.die === undefined) details.push('La Túnica de los Ojos explora sin tirar el dado.');
      else details.push(`Tira un ${first.die}: hace falta un 1 para descubrir algo.`);
      if (first.found) {
        const defenders = events.filter((e): e is Extract<GameEvent, { type: 'UnitPlaced' }> => e.type === 'UnitPlaced');
        if (first.defense) {
          details.push(`Las defensas salen: un ${first.defense.die} por el valor de la ciudad, ${first.defense.strength} de fuerza (${listUnits(defenders.map((e) => e.kind))}).`);
          if (defenders.some((e) => e.kind.startsWith('monster-'))) details.push('Hay un monstruo: no ataca al explorador.');
          if (first.defense.leader) details.push(`Es un líder local: ${first.defense.leader.kind === 'lord' ? 'Lord' : 'Wizard'} de nivel ${first.defense.leader.level}.`);
        } else details.push('Las defensas ya se habían visto.');
        details.push(`${playerName(before, first.player)} mira la leyenda en secreto: sigue boca abajo para los demás hasta que alguien conquiste la ciudad (regla 5a).`);
      } else details.push('No descubre nada de la ciudad.');
      return {
        text: `${playerName(before, first.player)} explora ${where} con ${who}: ${first.found ? 'descubre las defensas y la leyenda' : 'no descubre nada'}.`,
        details,
        rules: ['sc'],
      };
    }

    case 'FleetsFought': {
      const sides = fleetSides(before, first.attacker, first.hex, first.fleetIds);
      const where = place(first.hex, nameOf, 'en');
      if (typeof sides === 'string') return { text: `${playerName(before, first.attacker)} combate con sus flotas ${where}.`, details: [], rules: ['nav'] };
      const target = first.target === undefined ? null : (sides.enemyTransports.find((u) => u.id === first.target) ?? null);
      const out = fleetResult(before, sides, target, first);
      const details: string[] = [];
      sides.attackers.forEach((_, i) => {
        const die = first.rolls[i];
        details.push(out.against[i] === 'fleet' ? `Flota de guerra ${i + 1}: sale un ${die}${die === 1 ? ' y destruye una flota de guerra enemiga' : ': no destruye ninguna'}.` : `Flota de guerra ${i + 1}: contra los transportes, sale un ${die}: ${die} ${die === 1 ? 'ficha' : 'fichas'}.`);
      });
      if (first.counter.length > 0) details.push(`${first.counter.length === 1 ? 'La flota de guerra enemiga responde' : `Las ${first.counter.length} flotas de guerra enemigas responden`} a la vez, con ${first.counter.join(', ')}: ${out.ownLost.length === 0 ? 'no destruyen ninguna' : `destruyen ${out.ownLost.length}`}.`);
      if (target && out.loss > 0) {
        const carried = Object.values(before.units).filter((u) => u.carrier === target.id).length;
        details.push(out.sunk ? `La flota de transporte lleva ${carried} fichas y el golpe es de ${out.loss}: se hunde con todo lo que lleva.` : `Su dueño quita ${out.loss} de las ${carried} fichas que lleva, las que elija.`);
      }
      details.push('Las flotas de guerra que han combatido, o respondido, no vuelven a atacar este turno.');
      const lost = out.enemyLost.length + out.ownLost.length;
      return {
        text: `${playerName(before, first.attacker)} ataca con ${sides.attackers.length === 1 ? 'una flota de guerra' : `${sides.attackers.length} flotas de guerra`} ${where}: ${lost === 0 && !(out.loss > 0) ? 'no cae nada' : [out.enemyLost.length > 0 ? (out.enemyLost.length === 1 ? 'cae una flota de guerra enemiga' : `caen ${out.enemyLost.length} flotas de guerra enemigas`) : '', out.ownLost.length > 0 ? (out.ownLost.length === 1 ? 'cae una propia' : `caen ${out.ownLost.length} propias`) : '', out.loss > 0 ? (out.sunk ? 'se hunde un transporte' : `un transporte pierde ${out.loss} fichas`) : ''].filter(Boolean).join(', ')}.`,
        details,
        rules: ['nav'],
      };
    }

    case 'CityBargained': {
      const where = `con ${nameOf(first.hex) ?? `el hex ${describeHex(first.hex)}`} (${describeHex(first.hex)})`;
      const leader = before.units[first.leaderId];
      const who = leaderLabel(before, first.leaderId);
      const levels = leader ? bargainLevel(before, leader) : null;
      const cell = bargainText(bargainResult(first.level, first.die));
      const details = [
        `Nivel de regateo ${first.level}${levels && levels.items.length > 0 ? ` (nivel ${levels.base} más 7 por ${levels.items.join(' y ')})` : ''}.`,
        first.defenseDie !== undefined ? `Antes se tira la fuerza de las defensas: un ${first.defenseDie} por el valor de la ciudad, ${first.strength}.` : `Las defensas ya estaban a la vista: suman ${first.strength}.`,
        `Tira un ${first.die} en la tabla: ${cell}.`,
      ];
      let text: string;
      if (first.outcome === 'join') {
        text = `${who} regatea ${where} y la ciudad se une a ${playerName(before, first.player)}.`;
        details.push('Entra en la ciudad con su pila, queda como suya y sus defensas se quedan como fichas del jugador. Se queda la leyenda.');
      } else if (first.outcome === 'pay') {
        text = `${who} regatea ${where} y paga ${first.cost} GT para entrar.`;
        details.push(`Paga ${first.strength} × ${first.times} = ${first.cost ?? bargainCost(first.strength, first.times ?? 1)} GT. Las defensas desaparecen, entra con su pila y se queda la leyenda.`);
      } else if (first.outcome === 'broke') {
        text = `${who} regatea ${where}, pero no tiene con qué pagar.`;
        details.push(`Pedían ${first.cost} GT (${first.strength} × ${first.times}): el trato no se cierra, y el regateo de este turno ya está hecho.`);
      } else {
        text = `${who} regatea ${where}: no hay trato.`;
        details.push('Con ese resultado no hay trato: la ciudad no vuelve a negociar con este jugador. Se puede atacar.');
      }
      return { text, details, rules: ['bar', 'bt'] };
    }

    case 'ItemActed': {
      const legend = before.legends[first.legendId];
      const item = legend?.item ? magicItem(legend.item) : undefined;
      const name = item?.name ?? 'un objeto mágico';
      const outcome = itemOutcome(first.die);
      const leader = leaderLabel(before, first.leaderId);
      const at = before.units[first.leaderId]?.hex;
      const where = at ? ` ${place(at, nameOf, 'en')}` : '';
      const details = [`Eficacia: ${first.die}. ${{ works: 'Funciona.', nothing: 'No hace nada (4 o 5).', perverts: 'Se vuelve contra quien lo usa (6).' }[outcome]}`];
      if (item) details.push(item.effect);
      if (events.some((e) => e.type === 'LegendRemoved')) details.push('Un pergamino se lee una sola vez: se quita del mapa.');
      if (first.action === 'summon') {
        const kinds = events.filter((e) => e.type === 'UnitPlaced').map((e) => e.kind);
        if (kinds.length > 0) details.push('Las fichas invocadas aparecen en el hex del líder y, como las contratadas, no sufren la atrición de este turno.');
        else if (outcome === 'perverts') details.push('Al volverse contra quien lo usa, no aparece ninguna ficha.');
        return { text: `${leader} usa ${name}${where}: ${kinds.length > 0 ? `invoca ${listUnits(kinds)}` : OUTCOME_NAMES[outcome]}.`, details, rules: ['21', 'mit'] };
      }
      if (first.action === 'build') {
        const built = events.some((e) => e.type === 'CastlePlaced');
        return { text: `${leader} lee ${name}${where}: ${built ? 'construye un castillo' : OUTCOME_NAMES[outcome]}.`, details, rules: ['21', 'mit', '9'] };
      }
      const grabbed = events.find((e) => e.type === 'UnitControlled');
      const unit = grabbed ? before.units[grabbed.unitId] : undefined;
      if (grabbed && unit) {
        const mine = grabbed.by === before.units[first.leaderId]?.owner;
        details.push(mine ? 'La ficha pasa a su bando hasta el final del combate: después se quita del mapa (regla 21d).' : 'Se vuelve contra él: el enemigo arrebata su ficha más fuerte de ese tipo hasta el final del combate (regla 21d).');
        return { text: `${leader} lee ${name}${where}: ${mine ? `arrebata ${listUnits([unit.kind])}${unit.owner ? ` de ${playerName(before, unit.owner)}` : ''}` : `${playerName(before, grabbed.by)} le arrebata ${listUnits([unit.kind])}`}.`, details, rules: ['21', 'mit'] };
      }
      return { text: `${leader} lee ${name}${where}: ${OUTCOME_NAMES[outcome]}.`, details, rules: ['21', 'mit'] };
    }

    case 'UnitControlled': {
      const unit = before.units[first.unitId];
      return {
        text: `${unit ? listUnits([unit.kind]) : 'Una ficha'} pasa a ${playerName(before, first.by)} ${place(first.to, nameOf, 'en')}.`,
        details: ['Arrebatada por un pergamino de control: se quita del mapa al acabar el combate (regla 21d).'],
        rules: ['21'],
      };
    }

    case 'MoveItemSet': {
      const legend = before.legends[first.legendId];
      const item = legend?.item ? magicItem(legend.item) : undefined;
      const how = { land: `se mueve ${first.mp} MP por tierra`, air: `vuela ${first.mp} MP`, sea: `viaja ${first.mp} MP por agua` }[first.mode];
      const details = ['Se usa en lugar del movimiento normal y vale hasta que acabe el turno (regla 21d). Las reglas de movimiento no cambian.'];
      if (first.carry && first.carry.length > 0) details.push(`Lleva gratis ${first.carry.length === 1 ? 'una ficha apilada' : `a las ${first.carry.length} fichas apiladas`} con él: se mueven como una flota y no sufren más coste (Túnica de los Barcos).`);
      if (first.guard) details.push(`Recibe una ${unitType(first.guard.kind)?.name.toLowerCase() ?? 'guardia'} que le acompaña y se va al acabar el turno.`);
      return {
        text: `${leaderLabel(before, first.leaderId)} usa ${item?.name ?? 'un objeto mágico'}: este turno ${how}.`,
        details,
        rules: ['21', 'mit', '7'],
      };
    }

    case 'WealthClaimed': {
      const legend = before.legends[first.legendId];
      const item = legend?.item ? magicItem(legend.item) : undefined;
      return {
        text: `${playerName(before, first.playerId)} cobra ${first.amount} GT de ${item?.name ?? 'un objeto mágico'} y le quedan ${after.players[first.playerId]?.gold ?? 0}.`,
        details: ['El Anillo de la Riqueza da 10 GT más cada turno a su dueño (hoja MIT).'],
        rules: ['21', 'mit'],
      };
    }

    case 'UnitEmbarked': {
      const boarded = events.filter((e) => e.type === 'UnitEmbarked');
      const units = boarded.map((e) => before.units[e.unitId]).filter((u) => u !== undefined);
      const fleet = before.units[first.fleetId];
      const paid = events.find((e) => e.type === 'GoldAdjusted');
      return {
        text: `${playerName(before, fleet?.owner ?? null)} embarca ${listUnits(units.map((u) => u.kind))} en una flota${fleet ? ` ${place(fleet.hex, nameOf, 'en')}` : ''}.`,
        details: [
          `${paid ? `Paga ${-paid.amount} GT, uno por ficha. ` : ''}Embarcar gasta todo el movimiento de las fichas y de la flota este turno.`,
          'Las fichas embarcadas viajan con la flota, no combaten y, si la flota cae, caen con ella.',
        ],
        rules: ['7c'],
      };
    }

    case 'UnitDebarked': {
      const landed = events.filter((e) => e.type === 'UnitDebarked').map((e) => before.units[e.unitId]).filter((u) => u !== undefined);
      const fleet = landed[0]?.carrier ? before.units[landed[0].carrier] : undefined;
      return {
        text: `${playerName(before, landed[0]?.owner ?? null)} desembarca ${listUnits(landed.map((u) => u.kind))}${fleet ? ` ${place(fleet.hex, nameOf, 'en')}` : ''}.`,
        details: ['Desembarcar gasta todo el movimiento de las fichas y de la flota este turno: no se mueven hasta el siguiente.'],
        rules: ['7c'],
      };
    }

    case 'AirTransported': {
      const carrier = before.units[first.carrierId];
      const passenger = before.units[first.unitId];
      return {
        text: `${playerName(before, carrier?.owner ?? null)} lleva por aire ${passenger ? listUnits([passenger.kind]) : 'una ficha'} con ${carrier ? kindPhrase(carrier.kind) : 'un transportador'}${carrier ? ` ${place(carrier.hex, nameOf, 'de')}` : ''} ${place(first.to, nameOf, 'a')}.`,
        details: ['Un roc, un narque o un skorre lleva una ficha hasta siete hexes; los dos gastan todo su movimiento (regla 7d.21).'],
        rules: ['7d'],
      };
    }

    case 'ModeSet':
      return {
        text: `La mesa pasa a modo ${MODE_NAMES[first.mode].toLowerCase()}.`,
        details: [MODE_SUMMARIES[first.mode]],
        rules: ['15'],
      };

    case 'PhaseSet': {
      const was = before.playerOrder[before.turnPlayer];
      const now = after.playerOrder[first.turnPlayer];
      if (first.turnPlayer !== before.turnPlayer || first.phase === 'done') {
        return {
          text:
            first.phase === 'done'
              ? `${playerName(before, was ?? null)} acaba su turno: han acabado todos.`
              : `${playerName(before, was ?? null)} acaba su turno y empieza ${playerName(after, now ?? null)}.`,
          details: [first.phase === 'done' ? 'Ya se puede pasar al turno siguiente (regla 15a).' : 'Cada jugador pasa por todas sus fases antes de que empiece el siguiente (regla 15a).'],
          rules: ['15'],
        };
      }
      return {
        text: `${playerName(after, now ?? null)} pasa a la fase de ${PHASE_NAMES[first.phase].toLowerCase()}.`,
        details: ['Movimiento, leyendas, combate, atrición si toca y contratación, en ese orden (regla 15b).'],
        rules: ['15', 'fases'],
      };
    }

    case 'GameEnded':
      return {
        text: `Fin de la partida: ${END_REASON_NAMES[first.reason]}. ${first.winners.length === 1 ? 'Gana' : 'Victoria compartida:'} ${first.winners.map((id) => playerName(after, id)).join(' y ')}.`,
        details: ['Gana quien tiene más niveles; con empate, más ingresos, después más objetos de su alineamiento y por último más oro (regla 16).'],
        rules: ['16'],
      };

    case 'StudyStarted': {
      const unit = before.units[first.unitId];
      return {
        text: `${leaderLabel(before, first.unitId)} empieza a estudiar magia${unit ? ` ${place(unit.hex, nameOf, 'en')}` : ''}.`,
        details: [
          'A los cuatro turnos seguidos, sin moverse ni combatir ni contratar, sube un nivel.',
          'Si se mueve o entra en un duelo, el estudio se interrumpe; lo de no contratar lo vigila el jugador.',
        ],
        rules: ['5b'],
      };
    }

    case 'StudyStopped':
      return { text: `${leaderLabel(before, first.unitId)} deja de estudiar.`, details: ['Para subir de nivel estudiando hay que volver a empezar los cuatro turnos.'], rules: ['5b'] };

    case 'CastlePlaced':
      return {
        text: `${playerName(before, first.owner)} tiene un castillo ${place(first.hex, nameOf, 'en')}.`,
        details: ['Dentro de un castillo caben cinco fichas, que defienden con ventaja.'],
        rules: ['9'],
      };

    case 'LegendsSetUp': {
      const onMap = first.placed.length;
      const dealt = first.dealt.map((d) => `${playerName(after, d.playerId)} recibe ${lowerFirst(counterLabel(after.legends[d.legendId]!.counter))}`);
      return {
        text: `Se reparten las leyendas: ${onMap} quedan boca abajo en ciudades y ruinas.`,
        details: [...dealt.map((d) => `${d}.`), `${first.discarded.length} de las repartidas a los jugadores eran monstruos o leyendas en blanco y salen de la partida.`],
        rules: ['11', '23'],
      };
    }

    case 'LegendRevealed': {
      const legend = after.legends[first.legendId]!;
      const where = legend.place.at === 'hex' ? ` ${place(legend.place.hex, nameOf, 'en')}` : '';
      const details: string[] = [];
      const rules = ['11', '12'];
      if (legend.counter.kind === 'monster') {
        const m = MONSTERS[legend.counter.monster];
        details.push(`Defiende la ciudad junto a sus defensas: ${m.attack}-${m.defense}.`);
        if (m.leader) details.push('Es un líder local: tira un dado para el tipo (1-3 Lord, 4-6 Wizard) y otro para su nivel. No sale de la ciudad.');
        rules.push('22');
      } else if (legend.counter.kind === 'item') {
        details.push('Es de quien conquiste la ciudad venciendo a todos sus defensores.');
        rules.push('21');
      } else {
        details.push('Solo es una leyenda: no hay nada.');
      }
      return { text: `Se descubre la leyenda${where}: ${lowerFirst(counterLabel(legend.counter))}.`, details, rules };
    }

    case 'LegendItemTaken': {
      const legend = before.legends[first.legendId]!;
      const from = legend.place.at === 'hex' ? ` ${place(legend.place.hex, nameOf, 'en')}` : '';
      return { text: `${playerName(before, first.playerId)} se queda ${lowerFirst(counterLabel(legend.counter))}${from}.`, details: [], rules: ['21', '10'] };
    }

    case 'LegendRemoved': {
      const legend = before.legends[first.legendId]!;
      const from = legend.place.at === 'hex' ? ` ${place(legend.place.hex, nameOf, 'de')}` : '';
      return { text: `Se retira ${lowerFirst(counterLabel(legend.counter))}${from}.`, details: [], rules: ['11'] };
    }

    case 'ItemIdentified': {
      const item = magicItem(first.item)!;
      const owner = after.legends[first.legendId]!.place;
      const who = owner.at === 'player' ? `${playerName(after, owner.playerId)} identifica` : 'Se identifica';
      const rolls = first.rolls.length > 0 ? ` (dado: ${first.rolls.join(', luego ')})` : '';
      return { text: `${who} su objeto${rolls}: ${item.name}.`, details: [item.effect], rules: ['21', 'mit'] };
    }

    case 'ItemTransferred': {
      const legend = after.legends[first.legendId]!;
      const name = legend.item ? magicItem(legend.item)!.name : lowerFirst(counterLabel(legend.counter));
      return { text: `${playerName(before, first.from)} da ${name} a ${playerName(before, first.to)}.`, details: [], rules: ['19', '12'] };
    }

    case 'UnitCastled': {
      const moved = events.filter((e) => e.type === 'UnitCastled').map((e) => before.units[e.unitId]).filter((u) => u !== undefined);
      const unit = moved[0];
      const what = listUnits(moved.map((u) => u.kind));
      return {
        text: `${playerName(before, unit?.owner ?? null)} ${first.inside ? 'mete' : 'saca'} ${what} ${first.inside ? 'en el' : 'del'} castillo${unit ? ` ${place(unit.hex, nameOf, 'de')}` : ''}.`,
        details: ['Dentro del castillo cada ficha suma 1 a su defensa, quien lo ataca desplaza dos columnas y no se puede retirar. Caben cinco de combate; los líderes aparte (regla 9).'],
        rules: ['9'],
      };
    }

    case 'CityAttacked': {
      const defenders = events.filter((e) => e.type === 'UnitPlaced').map((e) => e.kind);
      const defense = defenders.filter((k) => k.startsWith('city-defense'));
      const count = (kind: string) => defense.filter((k) => k === kind).length;
      const monster = defenders.find((k) => k.startsWith('monster-'));
      const legend = Object.values(after.legends).find((l) => l.place.at === 'hex' && l.place.hex.q === first.hex.q && l.place.hex.r === first.hex.r);
      const details = [`Defensas de ${first.strength}: ${count('city-defense-4')} de 4, ${count('city-defense-2')} de 2 y ${count('city-defense-1')} de 1, siempre las mayores posibles. Reciben el +1 de la ciudad y no se retiran.`];
      const rules = ['10', '11'];
      if (monster) {
        const t = unitType(monster);
        details.push(`La leyenda era un monstruo: ${t?.name.toLowerCase() ?? monster} (letra ${t?.mark ?? '?'}). Defiende con ${t?.defense ?? 0} y no recibe el +1 de la ciudad. Su ataque no cuenta en el Básico.`);
        rules.push('22');
      } else if (legend?.counter.kind === 'item') {
        details.push('La leyenda es un objeto mágico: será de quien venza a todos los defensores.');
        rules.push('21');
      } else {
        details.push('La leyenda estaba en blanco: no hay nada más que las defensas.');
      }
      if (first.leader) {
        details.push(
          `Es un líder local: ${first.leader.kind === 'lord' ? 'Lord' : 'Wizard'} de nivel ${first.leader.level} (dados ${first.leader.rolls.join(' y ')}). Se trata como un líder normal, pero no sale de la ciudad.`,
        );
      }
      return {
        text: `${playerName(before, first.attacker)} declara el ataque ${place(first.hex, nameOf, 'a')}: sale un ${first.die} y las defensas suman ${first.strength}.`,
        details,
        rules,
      };
    }

    case 'PlaceControlled': {
      const changes = events.filter((e) => e.type === 'PlaceControlled');
      const line = (e: (typeof changes)[number]) => {
        const name = nameOf(e.hex) ?? describeHex(e.hex);
        return e.owner ? `${playerName(after, e.owner)} controla ${name}` : `${name} queda sin dueño`;
      };
      if (changes.length === 1) {
        const value = placeAt(first.hex)?.value ?? 0;
        return {
          text: `${line(first)}.`,
          details: [`Vale ${value} GT al mes para quien lo controla. Quien tiene fichas en una ciudad la controla, aunque haya un castillo con otras dentro (regla 17).`],
          rules: ['17', '9'],
        };
      }
      return { text: `Se apunta quién controla ${changes.length} lugares.`, details: changes.map((e) => `${line(e)}.`), rules: ['17'] };
    }

    case 'AttritionRolled': {
      const pool = attritionPool(before, first.playerId).length;
      return {
        text: `${playerName(before, first.playerId)} tira la atrición: ${first.die}, el ${attritionPercent(first.die)} %.`,
        details: [
          pool === 0
            ? 'No tiene tropas que cuenten para la atrición.'
            : `De ${pool} ${pool === 1 ? 'ficha' : 'fichas'} que cuentan, ${first.loss === 0 ? 'no pierde ninguna' : `pierde ${first.loss}`} (redondeando como en el reglamento).`,
          'No cuentan los líderes, las unidades especiales, las flotas ni las tropas recién contratadas.',
        ],
        rules: ['14'],
      };
    }

    case 'IncomeCollected': {
      const names = first.placeIds.map((id) => {
        const p = PLACES_BY_ID.get(id);
        return p ? `${p.name} ${p.value}` : id;
      });
      return {
        text: `${playerName(before, first.playerId)} cobra ${first.amount} GT de ingresos y queda con ${after.players[first.playerId]?.gold ?? 0}.`,
        details: [`Suman: ${names.join(', ')}.`],
        rules: ['17', '18'],
      };
    }

    case 'SpecialSought': {
      const leader = before.units[first.leaderId];
      const type = unitType(first.kind);
      const who = leader ? `${listUnits([leader.kind])} de ${playerName(before, leader.owner)}` : 'Un líder';
      return {
        text: `${who} busca ${type ? lowerFirst(type.name) : first.kind} en ${SEARCH_GROUND_NAMES[first.ground].replace(/ \(.*\)/, '')}${leader ? ` (${place(leader.hex, nameOf, 'en')})` : ''}: sale un ${first.die} y ${first.found ? 'lo encuentra' : 'no hay nada'}.`,
        details: [
          first.found ? 'Puede contratarlo ahora, pagando su coste, y aparece en el hex del líder.' : 'Este líder no puede buscar otra unidad especial en este turno.',
          'Un líder intenta un solo tipo por fase de contratación (regla 13a.2).',
        ],
        rules: ['13a', '13'],
      };
    }

    case 'DragonPriceRolled':
      return {
        text: `El dragón pide ${first.die * 10} GT: un ${first.die} por 10.`,
        details: ['Si no se paga en este turno, el dragón desaparece. También se le puede pagar con cualquier objeto mágico.'],
        rules: ['13a'],
      };

    case 'SpecialHired': {
      const type = unitType(first.kind);
      const leader = before.units[first.leaderId];
      const paid = 'item' in first.paid ? `con ${lowerFirst(counterLabel(before.legends[first.paid.item]!.counter))}` : first.paid.gold === 0 ? 'sin pagar nada' : `por ${first.paid.gold} GT`;
      return {
        text: `${playerName(before, leader?.owner ?? null)} contrata ${type ? lowerFirst(type.name) : first.kind} ${paid}${leader ? ` ${place(leader.hex, nameOf, 'en')}` : ''}.`,
        details: ['La unidad especial no sufre atrición ni cuenta para ella (regla 14a.2).'],
        rules: ['13a', '14'],
      };
    }
  }
}

/** Resume la preparación de la mesa (las primeras órdenes) en una sola entrada. */
function describeSetup(state: GameState, nameOf: PlaceNamer): { text: string; details: string[]; rules: string[] } {
  const details = state.playerOrder.map((id) => {
    const player = state.players[id]!;
    const units = Object.values(state.units).filter((u) => u.owner === id);
    const byHex = new Map<string, { hex: Hex; kinds: string[] }>();
    for (const u of [...units].sort((a, b) => b.z - a.z)) {
      const key = `${u.hex.q},${u.hex.r}`;
      const entry = byHex.get(key) ?? { hex: u.hex, kinds: [] };
      entry.kinds.push(u.kind);
      byHex.set(key, entry);
    }
    const armies = [...byHex.values()].map((g) => `${place(g.hex, nameOf, 'en')}: ${listUnits(g.kinds)}`).join('; ');
    return `${player.name}, ${player.gold} GT de tesoro${armies ? `; ${armies}` : ''}.`;
  });
  const castles = Object.values(state.castles).map((c) => `${playerName(state, c.owner)} tiene castillo ${place(c.hex, nameOf, 'en')}`);
  const legends = Object.values(state.legends);
  if (castles.length > 0) details.push(`${castles.join('; ')}.`);
  const held = state.playerOrder
    .map((id) => ({ id, income: incomeOf(state, id) }))
    .filter(({ income }) => income.places.length > 0)
    .map(({ id, income }) => `${playerName(state, id)} controla ${income.places.length} ciudades y pueblos (${income.total} GT al mes)`);
  if (held.length > 0) details.push(`${held.join('; ')}.`);
  if (legends.length > 0) {
    const held = legends.filter((l) => l.place.at === 'player');
    const onMap = legends.filter((l) => l.place.at === 'hex').length;
    details.push(
      `Leyendas: ${onMap} boca abajo en ciudades neutrales y ruinas. ${
        held.length === 0 ? 'A ningún jugador le tocó un objeto mágico.' : held.map((l) => `${playerName(state, l.place.at === 'player' ? l.place.playerId : null)} recibe ${lowerFirst(counterLabel(l.counter))}`).join('; ') + '.'
      }`,
    );
  }
  return { text: 'Se prepara la mesa de la partida de estreno.', details, rules: ['23', '5a', '5b', '9', '11', '17'] };
}

/**
 * El registro de la partida, de lo más reciente a lo más antiguo: una entrada
 * por orden, con lo que pasó, los detalles y las reglas que tocan. Las
 * primeras `setupSteps` órdenes (la preparación) se resumen en una sola.
 */
export function buildLog(history: readonly (readonly GameEvent[])[], setupSteps: number, nameOf: PlaceNamer): LogEntry[] {
  if (history.length === 0) return [];
  const setupEnd = Math.min(setupSteps, history.length - 1);
  let state = replay(history.slice(0, setupEnd + 1));
  const entries: LogEntry[] = [];

  const setupInfo = turnInfo(1);
  entries.push({ key: 'preparacion', year: setupInfo.year, turnOfYear: setupInfo.turnOfYear, monthName: setupInfo.monthName, ...describeSetup(state, nameOf) });

  for (let i = setupEnd + 1; i < history.length; i++) {
    const events = history[i]!;
    const before = state;
    state = events.reduce(applyEvent, state);
    const info = turnInfo(before.turn);
    entries.push({ key: String(i), year: info.year, turnOfYear: info.turnOfYear, monthName: info.monthName, ...describe(before, state, events, nameOf) });
  }
  return entries.reverse();
}
