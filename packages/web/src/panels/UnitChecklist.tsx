import { strengthLabel, unitType, type Hex, type Unit, type UnitId } from '@lw/engine';
import { CounterFace, levelBadge, unitName } from '../Counter.tsx';

export interface ChecklistProps {
  readonly units: readonly Unit[];
  readonly checked: readonly UnitId[];
  readonly onToggle: (id: UnitId) => void;
  readonly colorOf: (u: Unit) => string;
  readonly placeName: (h: Hex, preposition?: 'a' | 'de' | 'en') => string;
  readonly showPlace?: boolean;
  /** No se puede cambiar la marca: por ejemplo, al atacar una ciudad hay que hacerlo con todas las fichas. */
  readonly locked?: boolean;
}

export function UnitChecklist({ units, checked, onToggle, colorOf, placeName, showPlace = true, locked = false }: ChecklistProps) {
  if (units.length === 0) return <p className="panel__hint">Ninguna.</p>;
  return (
    <ul className="stack-list combat__list">
      {units.map((u) => {
        const t = unitType(u.kind);
        return (
          <li key={u.id} className="stack-list__row">
            <input type="checkbox" checked={checked.includes(u.id)} onChange={() => onToggle(u.id)} disabled={locked} aria-label={`Marcar ${unitName(u.kind)}`} />
            <svg width={32} height={32} viewBox="-22 -22 44 44" aria-hidden="true">
              <CounterFace kind={u.kind} color={colorOf(u)} size={40} level={levelBadge(u)} />
            </svg>
            <span className="stack-list__text">
              <span className="stack-list__name">{unitName(u.kind)}</span>
              <span className="stack-list__meta">
                {t ? strengthLabel(t) : ''}
                {showPlace ? ` · ${placeName(u.hex)}` : ''}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
