import { ALL_RULES } from '../rules.ts';

/** Índice del reglamento: cada regla abre su ventana. */
export function RulesIndex({ onOpenRule }: { onOpenRule: (id: string) => void }) {
  return (
    <section className="panel" aria-labelledby="rules-title">
      <h2 id="rules-title" className="panel__title">
        Reglamento
      </h2>
      <p className="panel__hint">Cada regla se abre en una ventana que puedes mover y cerrar.</p>
      <ul className="rules-index">
        {ALL_RULES.map((r) => (
          <li key={r.id}>
            <button type="button" className="rules-index__item" onClick={() => onOpenRule(r.id)}>
              <span className="rules-index__label">{r.label}</span>
              <span className="rules-index__title">{r.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
