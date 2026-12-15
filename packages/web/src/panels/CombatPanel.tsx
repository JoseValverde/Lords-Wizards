import { cityDefenseLossProblem, CRT_COLUMNS, crtColumnIndex, duelRow, hexEquals, isLeaderUnit, isUnconqueredCity, leaderName, levelOf, possibleAttackers, unitType, weakestDefenses, type Duel, type DuelSide, type GameState, type Hex, type LeaderKind, type MapTerrain, type Player, type Unit, type UnitId } from '@lw/engine';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { BattleControls, ControlChoice, DuelOutcome, Side } from '../battleFlow.ts';
import { strengthParts, strengthPartsText, summarize, type SideSummary } from '../combatSummary.ts';
import { ALIGNMENT_COLORS, CounterFace, levelBadge, UNOWNED_COLOR, unitName } from '../Counter.tsx';
import { duelCellText } from '../Tables.tsx';
import { UnitChecklist } from './UnitChecklist.tsx';

interface CombatPanelProps {
  readonly controls: BattleControls;
  readonly state: GameState;
  readonly map: MapTerrain;
  readonly players: readonly Player[];
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
  readonly onOpenRule: (id: string) => void;
}

const loses = (n: number) => (n === 0 ? 'no pierde nada' : n === 1 ? 'pierde 1 ficha' : `pierde ${n} fichas`);

/** Panel de una batalla: fuerzas, columna, tiradas, bajas, retirada y avance (regla 8). */
export function CombatPanel({ controls, state, map, players, placeName, onOpenRule }: CombatPanelProps) {
  const { battle, odds, defenders } = controls;
  if (!battle || !odds) return null;
  const nameOfPlayer = (id: string | null) => (id ? (players.find((p) => p.id === id)?.name ?? id) : 'los rebeldes');
  const colorOf = (u: Unit) => {
    const p = players.find((pl) => pl.id === u.owner);
    return p ? ALIGNMENT_COLORS[p.alignment] : UNOWNED_COLOR;
  };
  const mustAttackWithAll = isUnconqueredCity(state, battle.defenderHex);
  const candidates = battle.step === 'setup' ? possibleAttackers(state, map, battle.defenderHex, battle.attacker) : odds.attackers;

  return createPortal(
    <section className={battle.step === 'retreat' ? 'panel combat combat-window combat-window--compact' : 'panel combat combat-window'} aria-labelledby="combat-title" data-help="combat">
      <div className="panel__head">
        <h2 id="combat-title" className="panel__title">
          Combate {placeName(battle.defenderHex)}
        </h2>
        <button type="button" className="button button--ghost" onClick={controls.close} aria-label="Terminar el combate">
          ✕
        </button>
      </div>
      <p className="panel__lead">
        {odds.needsDeclaration ? `${nameOfPlayer(battle.attacker)} ataca la ciudad: aún no se ven sus defensas` : `${battle.rebellion ? 'Rebelión: ' : ''}${nameOfPlayer(battle.attacker)} ataca a ${defenders[0]?.owner ? nameOfPlayer(defenders[0].owner) : defenders[0]?.rebel ? 'los rebeldes' : 'la defensa de la ciudad'}`}
        {battle.round > 0 && ` · ronda ${battle.round}`}
      </p>

      {odds.needsDeclaration ? (
        <p className="combat__problem">{odds.problems.find((p) => /leyenda/.test(p))}</p>
      ) : (
        <>
          <div className="duel-board">
            <SideCard role="attacker" name={nameOfPlayer(battle.attacker)} total={odds.attack} units={odds.attackers} colorOf={colorOf} parts={strengthPartsText(strengthParts(odds, 'attacker'))} />
            <div className="duel-board__mid">
              <span className="duel-board__label">Diferencia</span>
              <strong className="duel-board__diff">{odds.difference > 0 ? `+${odds.difference}` : odds.difference}</strong>
              <span className="duel-board__column">
                Columna <strong>{odds.columnLabel}</strong>
                {odds.shift > 0 && ` (sin desplazar, ${CRT_COLUMNS[crtColumnIndex(odds.difference)]!.label})`}
              </span>
              {battle.roll && (battle.step === 'losses' || battle.step === 'between') ? <Die key={`${battle.round}-${battle.roll.die}`} value={battle.roll.die} /> : <div className="die die--waiting" aria-hidden="true">?</div>}
              {battle.roll && battle.step === 'losses' && <p className="duel-board__says">{battle.roll.die}: {battle.roll.result.attacker || '–'}/{battle.roll.result.defender || '–'} (atacante/defensor)</p>}
            </div>
            <SideCard role="defender" name={defenders[0]?.owner ? nameOfPlayer(defenders[0].owner) : defenders[0]?.rebel ? 'Rebeldes' : 'Defensa de la ciudad'} total={odds.defense} units={defenders} colorOf={colorOf} parts={strengthPartsText(strengthParts(odds, 'defender'))} />
          </div>
          {odds.reasons.length > 0 && (
            <ul className="combat__reasons">
              {odds.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
          <ol className="combat__results" aria-label="Resultados posibles según el dado">
            {odds.results.map((r, i) => (
              <li key={i} className={battle.roll && battle.step === 'losses' && battle.roll.die === i + 1 ? 'combat__result combat__result--rolled' : 'combat__result'}>
                <span className="combat__die">{i + 1}</span>
                <span>
                  {r.attacker || '–'}/{r.defender || '–'}
                </span>
              </li>
            ))}
          </ol>
          <p className="panel__hint">A la izquierda de la barra, lo que pierde el atacante; a la derecha, el defensor.</p>
          {odds.problems.map((p, i) => (
            <p key={i} className="combat__problem">
              {p}
            </p>
          ))}
        </>
      )}

      {battle.note && <p className="combat__note">{battle.note}</p>}

      {battle.step === 'setup' && (
        <>
          <h3 className="add-unit__title">Fichas que atacan</h3>
          <UnitChecklist units={candidates} checked={mustAttackWithAll ? candidates.map((u) => u.id) : battle.attackerIds} onToggle={controls.toggleAttacker} colorOf={colorOf} placeName={placeName} locked={mustAttackWithAll} />
          {mustAttackWithAll && <p className="panel__hint">Una ciudad con leyenda se ataca con todas las fichas disponibles (regla 10).</p>}
          {odds.mixed && (
            <fieldset className="combat__target">
              <legend>El defensor tiene fichas dentro y fuera del castillo</legend>
              <label className="field--check">
                <input type="radio" name="castle-target" checked={battle.target === 'hex'} onChange={() => controls.setTarget('hex')} />
                Atacar todo el hex: +1 por ficha y dos columnas a la izquierda
              </label>
              <label className="field--check">
                <input type="radio" name="castle-target" checked={battle.target === 'city'} onChange={() => controls.setTarget('city')} />
                Atacar solo a las de la ciudad: +1 y una columna; las del castillo no combaten
              </label>
            </fieldset>
          )}
          {(controls.duels.length > 0 || controls.itemChoices.length > 0 || controls.battle?.itemLog.length) && <p className="magic-band">✦ Magia en este combate: duelos de líderes y objetos mágicos</p>}
          {controls.duels.length > 0 && <Duels controls={controls} nameOfPlayer={nameOfPlayer} />}
          <Wall controls={controls} colorOf={colorOf} placeName={placeName} />
          <Items controls={controls} />
          {controls.loneLeaders.length > 0 && (
            <div className="duel">
              <p>
                {controls.loneLeaders.length === 1 ? 'El líder defiende solo' : 'Los líderes defienden solos'}: en el Básico, un líder sin tropas que es atacado queda eliminado (regla 5a.3).
              </p>
              <button type="button" className="button button--primary" onClick={controls.eliminateLoneLeaders}>
                {controls.loneLeaders.length === 1 ? 'Cae el líder' : 'Caen los líderes'}
              </button>
            </div>
          )}
          {odds.needsDeclaration ? (
            <button type="button" className="button button--primary" disabled={candidates.length === 0} onClick={controls.declareAttack}>
              Declarar el ataque y ver las defensas
            </button>
          ) : (
            <button type="button" className="button button--primary" disabled={odds.problems.length > 0 || controls.nextDuel !== null} onClick={controls.rollRound}>
              Tirar la ronda 1
            </button>
          )}
          {controls.nextDuel !== null && <p className="panel__hint">Antes de la primera ronda hay que resolver el duelo de líderes.</p>}
        </>
      )}

      {battle.step === 'duel' && battle.duelLosses && (
        <DuelLosses key={battle.duelLosses.kind} controls={controls} attackers={odds.attackers.filter((u) => !isLeaderUnit(u))} defenders={defenders.filter((u) => !isLeaderUnit(u))} colorOf={colorOf} placeName={placeName} />
      )}

      {battle.step === 'losses' && battle.roll && (
        <Losses key={battle.round} controls={controls} attackers={odds.attackers.filter((u) => u.immune === undefined)} defenders={defenders.filter((u) => u.immune === undefined)} colorOf={colorOf} placeName={placeName} />
      )}

      {battle.step === 'between' && <Wall controls={controls} colorOf={colorOf} placeName={placeName} />}
      {battle.step === 'between' && (controls.itemChoices.length > 0 || battle.itemLog.length > 0) && <p className="magic-band">✦ Magia: objetos que se pueden usar antes de la ronda</p>}
      {battle.step === 'between' && <Items controls={controls} />}
      {battle.step === 'between' && <Between controls={controls} />}

      {battle.step === 'retreat' && controls.retreatingSide && (
        <div className="combat__step">
          <p>
            Se retira <strong>{controls.retreatingSide === 'attacker' ? 'el atacante' : 'el defensor'}</strong>: toca cada pila y arrástrala a un hex de la zona verde, de uno a tres hexes. La retirada no gasta MP.
          </p>
          <p className="panel__hint">
            {controls.stillHere.length === 0
              ? 'Ya se han retirado todas.'
              : `Faltan ${controls.stillHere.length === 1 ? '1 ficha' : `${controls.stillHere.length} fichas`}${controls.stranded.length > 0 ? `; ${controls.stranded.length} no tiene${controls.stranded.length === 1 ? '' : 'n'} adónde ir y caerá${controls.stranded.length === 1 ? '' : 'n'}` : ''}.`}
          </p>
          {controls.shelterable.length > 0 && (
            <button type="button" className="button" onClick={controls.retreatToCastle}>
              Retirarse al castillo ({controls.shelterable.length === 1 ? '1 ficha' : `${controls.shelterable.length} fichas`})
            </button>
          )}
          <button
            type="button"
            className="button button--primary"
            disabled={controls.stillHere.some((id) => !controls.stranded.includes(id))}
            onClick={controls.finishRetreat}
          >
            Retirada hecha
          </button>
        </div>
      )}

      {battle.step === 'advance' && battle.advance && <Advance key={battle.round} controls={controls} state={state} colorOf={colorOf} placeName={placeName} />}

      {battle.step === 'over' && (
        <button type="button" className="button" onClick={controls.close}>
          Cerrar
        </button>
      )}

      <div className="log__rules combat__rules">
        {['8', 'crt', '8c', '8e', ...(controls.duels.length > 0 || battle.duels.lord || battle.duels.wizard ? ['8f', ...controls.duels.map((d) => (d.kind === 'lord' ? 'lvl' : 'wvw'))] : []), ...(controls.itemChoices.length > 0 || battle.itemLog.length > 0 ? ['21', 'mit'] : []), ...(mustAttackWithAll ? ['10'] : []), ...(odds.mixed || odds.position === 'castle' ? ['9'] : [])].map((id) => (
          <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id === '8e' ? 'tec' : id)}>
            {id === 'crt' ? 'Tabla de combate' : id === '8e' ? 'Tabla de terreno' : id === 'mit' ? 'Tabla de objetos' : id === 'lvl' ? 'Lord contra Lord' : id === 'wvw' ? 'Wizard contra Wizard' : id === '8f' ? 'Reglas 8f a 8h' : `Regla ${id}`}
          </button>
        ))}
      </div>
    </section>,
    document.body,
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

interface DuelsProps {
  readonly controls: BattleControls;
  readonly nameOfPlayer: (id: string | null) => string;
}

/** Duelos de líderes antes de la primera ronda: Lord contra Lord y luego Wizard contra Wizard (reglas 8f y 8g). */
function Duels({ controls, nameOfPlayer }: DuelsProps) {
  return (
    <div className="duels" aria-label="Duelos de líderes">
      <h3 className="add-unit__title">Duelos de líderes</h3>
      {controls.duels.map(({ kind, duel, done, ring, chosen }) => (
        <DuelBox
          key={kind}
          kind={kind}
          duel={duel}
          done={done}
          turn={controls.nextDuel === kind}
          onFight={() => controls.fightDuel(kind)}
          nameOfPlayer={nameOfPlayer}
          ring={ring}
          chosen={chosen}
          onRing={(id) => controls.toggleRing(kind, id)}
        />
      ))}
      <p className="panel__hint">Cada bando cuenta su líder de más nivel; sin líder de ese tipo, cuenta 0. El asterisco sube un nivel solo si enfrente hay algún líder.</p>
    </div>
  );
}

/** Objetos mágicos que cada bando puede usar antes de la ronda (reglas 8i y 21c). */
function Items({ controls }: { readonly controls: BattleControls }) {
  const { battle, itemChoices, hats, controlChoices } = controls;
  if (!battle || (itemChoices.length === 0 && battle.itemLog.length === 0 && hats.length === 0 && controlChoices.length === 0)) return null;
  return (
    <div className="duels" aria-label="Objetos mágicos">
      <h3 className="add-unit__title">Objetos mágicos</h3>
      {hats.map(({ side, item }) => (
        <p key={side} className="panel__hint">
          {item.name} ({side === 'attacker' ? 'atacante' : 'defensor'}): anula los objetos mágicos {side === 'attacker' ? 'del defensor' : 'del atacante'} en toda la batalla, pero no el combate mágico.
        </p>
      ))}
      {battle.itemLog.map((line, i) => (
        <p key={i} className="panel__hint">
          {line}
        </p>
      ))}
      {controlChoices.map((choice) => (
        <ControlRow key={`${choice.side}-${choice.held.legend.id}`} choice={choice} onRead={controls.readControl} />
      ))}
      {itemChoices.map(({ side, held, leaders }) => (
        <div key={`${side}-${held.legend.id}`} className="duel">
          <p>
            <strong>{held.item.name}</strong> ({side === 'attacker' ? 'atacante' : 'defensor'}): {held.item.effect}
          </p>
          <div className="combat__choice">
            {leaders.map((u) => (
              <button key={u.id} type="button" className="button button--small" onClick={() => controls.useItem(held.legend.id, u.id)}>
                Usar con {leaderName(u)} (nivel {levelOf(u)})
              </button>
            ))}
          </div>
        </div>
      ))}
      {itemChoices.length > 0 && <p className="panel__hint">Un líder usa un objeto por ronda, antes de tirar. Eficacia: 1 a 3 funciona, 4 y 5 no hace nada, 6 se vuelve contra quien lo usa. Las bajas caen en el acto; la fuerza y la columna valen para la ronda que viene.</p>}
    </div>
  );
}

/** Castillo provisional de un Anillo del Constructor de Murallas: el defensor elige hasta cinco fichas (hoja MIT, WR). */
function Wall({ controls, colorOf, placeName }: { readonly controls: BattleControls; readonly colorOf: (u: Unit) => string; readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string }) {
  const { wallChoice, battle } = controls;
  if (!wallChoice || !battle || wallChoice.candidates.length === 0) return null;
  return (
    <div className="duels" aria-label="Castillo provisional">
      <h3 className="add-unit__title">{wallChoice.item.name}</h3>
      <p className="panel__hint">
        Un castillo provisional para cinco fichas del defensor: las que marques reciben el +1 y las dos columnas del castillo ({battle.wall.length} de 5). No vale como castillo para nada más.
      </p>
      <UnitChecklist units={wallChoice.candidates} checked={battle.wall} onToggle={controls.toggleWall} colorOf={colorOf} placeName={placeName} showPlace={false} />
    </div>
  );
}

/** Un pergamino de control que se puede leer antes de la primera ronda (regla 21d). */
function ControlRow({ choice, onRead }: { readonly choice: ControlChoice; readonly onRead: (legendId: string, leaderId: UnitId, targetId: UnitId) => void }) {
  const { side, held, leaders, targets } = choice;
  const [leaderId, setLeaderId] = useState<UnitId>(leaders[0]!.id);
  const [targetId, setTargetId] = useState<UnitId>(targets[0]!.id);
  return (
    <div className="duel">
      <p>
        <strong>{held.item.name}</strong> ({side === 'attacker' ? 'atacante' : 'defensor'}): {held.item.effect} Se lee una sola vez, antes de la primera ronda: con 1 a 3 arrebata la ficha hasta el final del combate; con 4 o 5 no pasa nada; con 6 se vuelve contra quien lo lee.
      </p>
      <div className="combat__choice">
        <select value={leaderId} onChange={(e) => setLeaderId(e.target.value)} aria-label="Líder que lee el pergamino">
          {leaders.map((u) => (
            <option key={u.id} value={u.id}>
              {leaderName(u)} (nivel {levelOf(u)})
            </option>
          ))}
        </select>
        <select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Ficha que se arrebata">
          {targets.map((u) => (
            <option key={u.id} value={u.id}>
              {unitType(u.kind)?.name ?? u.kind}
              {u.owner ? '' : ' (de la ciudad)'}
            </option>
          ))}
        </select>
        <button type="button" className="button button--small" onClick={() => onRead(held.legend.id, leaderId, targetId)}>
          Leer el pergamino
        </button>
      </div>
    </div>
  );
}

interface DuelBoxProps {
  readonly kind: LeaderKind;
  readonly duel: Duel;
  readonly done: DuelOutcome | null;
  /** Le toca a este duelo: Lord contra Lord va antes que Wizard contra Wizard. */
  readonly turn: boolean;
  readonly onFight: () => void;
  readonly nameOfPlayer: (id: string | null) => string;
  /** Líderes que pueden usar su Anillo de Poder para contar como líder de este tipo, y los que lo han marcado. */
  readonly ring: readonly Unit[];
  readonly chosen: readonly UnitId[];
  readonly onRing: (id: UnitId) => void;
}

function DuelBox({ kind, duel, done, turn, onFight, nameOfPlayer, ring, chosen, onRing }: DuelBoxProps) {
  const name = kind === 'lord' ? 'Lord' : 'Wizard';
  const who = (side: DuelSide) =>
    side.leader
      ? side.byRing
        ? `${leaderName(side.leader)}${side.leader.owner ? ` de ${nameOfPlayer(side.leader.owner)}` : ''}, que cuenta como ${name} de nivel ${side.level} por su Anillo de Poder`
        : `${leaderName(side.leader)}${side.leader.owner ? ` de ${nameOfPlayer(side.leader.owner)}` : ''}, nivel ${levelOf(side.leader)}${side.bonus > 0 ? ` + ${side.bonus} por ${side.bonusItems.join(' y ')}` : ''}`
      : `sin ${name} (cuenta 0)`;
  const gains = (side: DuelSide, can: boolean) => (side.leader && !can ? (side.byRing ? ' (por el anillo, no sube)' : ' (sin líder enfrente, no sube)') : '');
  return (
    <div className="duel">
      <p>
        <strong>
          {name} contra {name}
        </strong>
        : atacante {who(duel.attacker)}
        {gains(duel.attacker, duel.attackerCanGain)}; defensor {who(duel.defender)}
        {gains(duel.defender, duel.defenderCanGain)}. Diferencia <strong>{signed(duel.difference)}</strong>.
      </p>
      <ol className="combat__results" aria-label={`Resultados de ${name} contra ${name} según el dado`}>
        {duelRow(kind, duel.difference).map((r, i) => (
          <li key={i} className={done?.die === i + 1 ? 'combat__result combat__result--rolled' : 'combat__result'}>
            <span className="combat__die">{i + 1}</span>
            <span>{duelCellText(kind, r)}</span>
          </li>
        ))}
      </ol>
      {!done &&
        ring.map((u) => (
          <label key={u.id} className="field--check">
            <input type="checkbox" checked={chosen.includes(u.id)} onChange={() => onRing(u.id)} />
            Anillo de Poder: {leaderName(u)} de {nameOfPlayer(u.owner)} cuenta como {name} de nivel 3{u.kind === 'wizard' ? ' y no hace el duelo de Wizards' : ''}
          </label>
        ))}
      {done ? (
        <p className="panel__hint">
          Dado {done.die}: el atacante {done.attackerLoss === 0 ? 'no pierde nada' : `pierde ${done.attackerLoss}`} y el defensor {done.defenderLoss === 0 ? 'no pierde nada' : `pierde ${done.defenderLoss}`}
          {done.shift !== 0 && `; la tabla de combate se desplaza ${Math.abs(done.shift)} ${Math.abs(done.shift) === 1 ? 'columna' : 'columnas'} a la ${done.shift > 0 ? 'derecha' : 'izquierda'}`}
          {done.gains.length > 0 && '; un líder sube de nivel'}.
        </p>
      ) : (
        <button type="button" className="button button--primary" disabled={!turn} onClick={onFight}>
          Tirar {name} contra {name}
        </button>
      )}
    </div>
  );
}

interface DuelLossesProps {
  readonly controls: BattleControls;
  readonly attackers: readonly Unit[];
  readonly defenders: readonly Unit[];
  readonly colorOf: (u: Unit) => string;
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
}

/** Bajas de un duelo de líderes: cada bando elige fichas que no sean líderes. */
function DuelLosses({ controls, attackers, defenders, colorOf, placeName }: DuelLossesProps) {
  const need = controls.battle!.duelLosses!;
  const [att, setAtt] = useState<UnitId[]>(need.attackerLoss >= attackers.length ? attackers.map((u) => u.id) : []);
  const [def, setDef] = useState<UnitId[]>(need.defenderLoss >= defenders.length ? defenders.map((u) => u.id) : []);
  const toggle = (list: UnitId[], set: (ids: UnitId[]) => void) => (id: UnitId) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const ready = att.length === Math.min(need.attackerLoss, attackers.length) && def.length === Math.min(need.defenderLoss, defenders.length);
  return (
    <div className="combat__step">
      <p>
        El duelo cuesta fichas: el atacante <strong>{loses(need.attackerLoss)}</strong> y el defensor <strong>{loses(need.defenderLoss)}</strong>. Cada bando elige cuáles; los líderes no cuentan.
      </p>
      {need.attackerLoss > 0 && (
        <>
          <h3 className="add-unit__title">
            Bajas del atacante ({att.length} de {need.attackerLoss})
          </h3>
          <UnitChecklist units={attackers} checked={att} onToggle={toggle(att, setAtt)} colorOf={colorOf} placeName={placeName} />
        </>
      )}
      {need.defenderLoss > 0 && (
        <>
          <h3 className="add-unit__title">
            Bajas del defensor ({def.length} de {need.defenderLoss})
          </h3>
          <UnitChecklist units={defenders} checked={def} onToggle={toggle(def, setDef)} colorOf={colorOf} placeName={placeName} showPlace={false} />
        </>
      )}
      <button type="button" className="button button--primary" disabled={!ready} onClick={() => controls.takeLosses(att, def, 'duel')}>
        Quitar las bajas del duelo
      </button>
    </div>
  );
}

interface LossesProps {
  readonly controls: BattleControls;
  readonly attackers: readonly Unit[];
  readonly defenders: readonly Unit[];
  readonly colorOf: (u: Unit) => string;
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
}

/** Cada bando elige sus bajas; el atacante dice primero cuáles (hoja de combate). */
function Losses({ controls, attackers, defenders, colorOf, placeName }: LossesProps) {
  const roll = controls.battle!.roll!;
  const need = roll.result;
  // Si hay que perderlas todas, ya van marcadas.
  const [att, setAtt] = useState<UnitId[]>(need.attacker >= attackers.length ? attackers.map((u) => u.id) : []);
  // Las defensas de ciudad caen de las más débiles a las más fuertes (regla 10d): ya vienen marcadas así.
  const weakest = (): UnitId[] => weakestDefenses(defenders, need.defender).map((u) => u.id);
  const [def, setDef] = useState<UnitId[]>(need.defender >= defenders.length ? defenders.map((u) => u.id) : weakest());
  const toggle = (list: UnitId[], set: (ids: UnitId[]) => void) => (id: UnitId) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const orderProblem = cityDefenseLossProblem(defenders, defenders.filter((u) => def.includes(u.id)));
  const ready = att.length === need.attacker && def.length === need.defender && orderProblem === null;
  return (
    <div className="combat__step">
      <p>
        Dado <strong>{roll.die}</strong> en la columna "{roll.columnLabel}": el atacante <strong>{loses(need.attacker)}</strong> y el defensor <strong>{loses(need.defender)}</strong>.
        {need.attacker + need.defender > 0 && ' Cada bando elige cuáles.'}
      </p>
      {need.attacker > 0 && (
        <>
          <h3 className="add-unit__title">
            Bajas del atacante ({att.length} de {need.attacker})
          </h3>
          <UnitPicker units={attackers} marked={att} onToggle={toggle(att, setAtt)} colorOf={colorOf} />
        </>
      )}
      {need.defender > 0 && (
        <>
          <h3 className="add-unit__title">
            Bajas del defensor ({def.length} de {need.defender})
          </h3>
          <UnitPicker units={defenders} marked={def} onToggle={toggle(def, setDef)} colorOf={colorOf} />
          {orderProblem && <p className="combat__problem">{orderProblem}</p>}
          {defenders.some((u) => u.owner === null) && (
            <button type="button" className="button button--small" onClick={() => setDef(weakest())}>
              Las más débiles primero
            </button>
          )}
        </>
      )}
      <div className="combat__summary" aria-label="Cómo quedan las fuerzas" aria-live="polite">
        <SummaryCard title="Quedan en la defensa" side="defender" summary={summarize(controls.odds!, 'defender', def)} />
        <SummaryCard title="Quedan en el ataque" side="attacker" summary={summarize(controls.odds!, 'attacker', att)} />
      </div>
      <button type="button" className="button button--primary" disabled={!ready} onClick={() => controls.takeLosses(att, def)}>
        {need.attacker + need.defender === 0 ? 'Nadie pierde: seguir' : 'Quitar las bajas'}
      </button>
    </div>
  );
}

/** Tras una ronda: retirarse o seguir. El atacante declara primero (hoja de combate). */
function Between({ controls }: { readonly controls: BattleControls }) {
  const { battle } = controls;
  const declared = battle!.declared;
  const side = (s: Side, label: string) => {
    const said = declared[s];
    if (said) return <p className="panel__hint">{label}: {said === 'stay' ? 'sigue combatiendo' : 'no consiguió retirarse'}.</p>;
    const canTry = controls.canWithdraw(s);
    return (
      <div className="combat__choice">
        <span>{label}</span>
        <button type="button" className="decide decide--primary" onClick={() => controls.stay(s)}>
          <strong>Seguir combatiendo</strong>
          <span>Va a la ronda siguiente con las fichas que quedan</span>
        </button>
        <button type="button" className="decide" disabled={!canTry} onClick={() => controls.tryWithdraw(s)} title={canTry ? 'Lo consigue con 1 o 2 en un dado' : 'No puede retirarse: está en el castillo o son defensas de ciudad'}>
          <strong>Intentar retirarse</strong>
          <span>{canTry ? 'Tira un dado: con 1 o 2 escapa; con 3 a 6 sigue luchando' : 'No puede: está en el castillo o son defensas de ciudad'}</span>
        </button>
      </div>
    );
  };
  const bothDeclared = declared.attacker !== null && declared.defender !== null;
  return (
    <div className="combat__step">
      <p>Tras la ronda {battle!.round} siguen los dos bandos. Antes de la siguiente, cada uno puede intentar retirarse.</p>
      {declared.attacker === null && declared.defender === null && controls.canWithdraw('attacker') && controls.canWithdraw('defender') && (
        <button type="button" className="button" onClick={controls.bothWithdraw}>
          Los dos se retiran (sin tirar)
        </button>
      )}
      {side('attacker', 'El atacante')}
      {declared.attacker !== null && side('defender', 'El defensor')}
      {bothDeclared && (
        <button type="button" className="button button--primary" onClick={controls.rollRound}>
          Tirar la ronda {battle!.round + 1}
        </button>
      )}
    </div>
  );
}

interface AdvanceProps {
  readonly controls: BattleControls;
  readonly state: GameState;
  readonly colorOf: (u: Unit) => string;
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
}

/** Avance tras el combate: un hex como mucho (regla 8c). */
function Advance({ controls, state, colorOf, placeName }: AdvanceProps) {
  const { battle } = controls;
  const advance = battle!.advance!;
  const units =
    advance.side === 'attacker'
      ? battle!.attackerIds.map((id) => state.units[id]).filter((u) => u !== undefined)
      : Object.values(state.units).filter((u) => hexEquals(u.hex, battle!.defenderHex));
  const [chosen, setChosen] = useState<UnitId[]>(() => units.map((u) => u.id));
  const toggle = (id: UnitId) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <div className="combat__step">
      <h3 className="add-unit__title">Fichas que avanzan</h3>
      <div className="combat__choice">
        <button type="button" className="button button--small" onClick={() => setChosen(units.map((u) => u.id))}>
          Todas
        </button>
        <button type="button" className="button button--small" onClick={() => setChosen([])}>
          Ninguna
        </button>
      </div>
      <UnitPicker units={units} marked={chosen} onToggle={toggle} colorOf={colorOf} markGlyph="✓" />
      <div className="combat__choice">
        {advance.into.map((h) => (
          <button key={`${h.q},${h.r}`} type="button" className="button button--primary" disabled={chosen.length === 0} onClick={() => controls.advanceTo(chosen, h)}>
            Avanzar {placeName(h, 'a')}
          </button>
        ))}
        <button type="button" className="button" onClick={controls.skipAdvance}>
          No avanzar
        </button>
      </div>
    </div>
  );
}

const strengthTotal = (units: readonly Unit[]) => units.length;

interface SideCardProps {
  readonly role: 'attacker' | 'defender';
  readonly name: string;
  readonly total: number;
  readonly units: readonly Unit[];
  readonly colorOf: (u: Unit) => string;
  /** Desglose de la fuerza (impresa, objetos, terreno), si hay algo que sumar. */
  readonly parts?: string | null;
}

/** Un bando del combate: insignia, nombre, fuerza total, desglose y sus fichas. El atacante va a la izquierda y el defensor a la derecha. */
function SummaryCard({ title, side, summary }: { readonly title: string; readonly side: 'attacker' | 'defender'; readonly summary: SideSummary }) {
  const list = summary.remaining.map((r) => `${r.count} ${unitName(r.kind)}`);
  const leaders = summary.leaders;
  return (
    <div className={`combat__after combat__after--${side}`}>
      <h4 className="combat__after-title">{title}</h4>
      <dl>
        <dt>Fichas</dt>
        <dd>
          {summary.unitsAfter} de {summary.unitsBefore}
          {list.length > 0 && <span className="combat__after-detail"> ({list.join(', ')})</span>}
        </dd>
        <dt>Fuerza</dt>
        <dd>
          <strong>{summary.strengthAfter}</strong> <span className="combat__after-detail">(antes {summary.strengthBefore})</span>
        </dd>
        <dt>Líderes</dt>
        <dd>{leaders.length === 0 ? 'Ninguno' : leaders.map((l) => `${l.name} N.${l.level} ${l.stays ? 'sigue' : 'cae'}`).join(', ')}</dd>
      </dl>
    </div>
  );
}

function SideCard({ role, name, total, units, colorOf, parts }: SideCardProps) {
  return (
    <div className={`side-card side-card--${role}`}>
      <div className="side-card__head">
        <span className="side-card__badge" aria-hidden="true">
          {role === 'attacker' ? '⚔' : '⛨'}
        </span>
        <span>
          <span className="side-card__role">{role === 'attacker' ? 'Atacante' : 'Defensor'}</span>
          <span className="side-card__name">{name}</span>
        </span>
      </div>
      <p className="side-card__total">
        <span>{role === 'attacker' ? 'Fuerza de ataque' : 'Fuerza de defensa'}</span>
        <strong>{total}</strong>
      </p>
      {parts && <p className="side-card__parts">{parts}</p>}
      <div className="side-card__units" aria-label={`${strengthTotal(units)} fichas`}>
        {units.map((u) => (
          <svg key={u.id} width={44} height={44} viewBox="-22 -22 44 44" role="img" aria-label={unitName(u.kind)}>
            <CounterFace kind={u.kind} color={colorOf(u)} size={40} level={levelBadge(u)} />
          </svg>
        ))}
      </div>
    </div>
  );
}

/** El dado de la ronda: rueda un momento y se queda a la vista (sin animación si se pide menos movimiento). */
function Die({ value }: { readonly value: number }) {
  return (
    <div className="die die--rolled" role="img" aria-label={`Dado: ${value}`}>
      {value}
    </div>
  );
}

interface UnitPickerProps {
  readonly units: readonly Unit[];
  readonly marked: readonly UnitId[];
  readonly onToggle: (id: UnitId) => void;
  readonly colorOf: (u: Unit) => string;
  readonly markGlyph?: string;
}

/** Fichas para marcar tocándolas (bajas o fichas que avanzan), en lugar de una lista. */
function UnitPicker({ units, marked, onToggle, colorOf, markGlyph = '✕' }: UnitPickerProps) {
  if (units.length === 0) return <p className="panel__hint">Ninguna.</p>;
  return (
    <div className="unit-picker">
      {units.map((u) => {
        const on = marked.includes(u.id);
        return (
          <button key={u.id} type="button" className={on ? 'unit-picker__unit unit-picker__unit--on' : 'unit-picker__unit'} aria-pressed={on} onClick={() => onToggle(u.id)} aria-label={`${on ? 'Quitar la marca de' : 'Marcar'} ${unitName(u.kind)}`}>
            <svg width={52} height={52} viewBox="-22 -22 44 44" aria-hidden="true">
              <CounterFace kind={u.kind} color={colorOf(u)} size={40} level={levelBadge(u)} />
            </svg>
            {on && <span className={markGlyph === '✓' ? 'unit-picker__mark unit-picker__mark--ok' : 'unit-picker__mark'}>{markGlyph}</span>}
          </button>
        );
      })}
    </div>
  );
}
