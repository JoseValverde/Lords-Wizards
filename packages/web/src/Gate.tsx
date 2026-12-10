import type { ReactNode } from 'react';
import { phaseProblem, type Command, type GameState } from '@lw/engine';

/**
 * Por qué una orden no se puede dar ahora en modo árbitro (fase o jugador equivocados), o null.
 * En modo consejo siempre null: la mesa avisa al hacerla, pero deja.
 */
export function refereeBlock(state: GameState, command: { readonly type: Command['type'] } & Record<string, unknown>): string | null {
  return state.mode === 'referee' ? phaseProblem(state, command as unknown as Command) : null;
}

/**
 * Apaga un bloque de acciones que no tocan ahora: todo lo de dentro queda deshabilitado y se dice por qué.
 * Si no hay problema, no añade nada.
 */
export function Gate({ problem, children }: { readonly problem: string | null; readonly children: ReactNode }) {
  if (!problem) return <>{children}</>;
  return (
    <fieldset className="gate" disabled>
      <p className="gate__why">
        <span className="gate__mark" aria-hidden="true">
          ⊘
        </span>
        <span>
          <strong>Ahora no.</strong> {problem}
        </span>
      </p>
      <div className="gate__body">{children}</div>
    </fieldset>
  );
}
