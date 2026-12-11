import type { ReactNode } from 'react';
import { MODE_NAMES, MODE_SUMMARIES, type GameMode } from '@lw/engine';

interface SettingsPanelProps {
  readonly mode: GameMode;
  readonly onMode: (mode: GameMode) => void;
  readonly advanced: boolean;
  readonly onAdvanced: (on: boolean) => void;
  /** Interruptores de la vista (ayuda, registro, noche, cuadrícula). */
  readonly children: ReactNode;
}

/** Solapa de configuración: cómo se juega la partida y cómo se ve la mesa. */
export function SettingsPanel({ mode, onMode, advanced, onAdvanced, children }: SettingsPanelProps) {
  return (
    <section className="panel settings" aria-labelledby="settings-title">
      <h2 id="settings-title" className="panel__title">
        Configuración
      </h2>
      <h3 className="settings__heading">Modo de juego</h3>
      <div className="mode" role="radiogroup" aria-label="Modo de la mesa">
        {(['council', 'referee'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'mode__option mode__option--on' : 'mode__option'} onClick={() => mode !== m && onMode(m)} title={MODE_SUMMARIES[m]}>
        {MODE_NAMES[m]}
          </button>
        ))}
      </div>
      <p className="panel__hint guide__mode">{MODE_SUMMARIES[mode]}</p>
      <div className="mode" role="radiogroup" aria-label="Reglas de la partida">
        {([false, true] as const).map((on) => (
          <button
        key={String(on)}
        type="button"
        role="radio"
        aria-checked={advanced === on}
        className={advanced === on ? 'mode__option mode__option--on' : 'mode__option'}
        onClick={() => advanced !== on && onAdvanced(on)}
        title={on ? 'El Avanzado añade impuestos y rebeliones, y lo que vendrá en la Fase 4, sobre el Básico.' : 'Solo las reglas del Básico.'}
          >
        {on ? 'Avanzado' : 'Básico'}
          </button>
        ))}
      </div>
      <h3 className="settings__heading">La mesa</h3>
      <div className="settings__toggles">{children}</div>
    </section>
  );
}
