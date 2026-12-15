import { useRef, useState } from 'react';
import type { Seat } from '../scenario.ts';
import type { SavedGame } from '../storage.ts';
import { NewGameForm } from './NewGameForm.tsx';

interface GamePanelProps {
  readonly name: string;
  /** Si la partida en curso se está guardando sola en el navegador, o por qué no. */
  readonly autosave: { readonly ok: true } | { readonly ok: false; readonly error: string };
  readonly saves: readonly SavedGame[];
  readonly onRename: (name: string) => void;
  readonly onSave: () => void;
  readonly onLoad: (id: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onExport: () => void;
  readonly onImport: (file: File) => void;
  readonly onNew: (seats: readonly Seat[]) => void;
}

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Guardar y cargar en el navegador, y pasar la partida por fichero para jugar a distancia. */
export function GamePanel({ name, autosave, saves, onRename, onSave, onLoad, onDelete, onExport, onImport, onNew }: GamePanelProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <section className="panel" data-help="game" aria-labelledby="game-title">
      <h2 id="game-title" className="panel__title">
        Partida
      </h2>
      <label className="field">
        Nombre
        <input type="text" value={name} onChange={(e) => onRename(e.target.value)} maxLength={80} />
      </label>
      <p className={autosave.ok ? 'panel__hint game__status' : 'panel__hint game__status game__status--error'} role="status">
        {autosave.ok ? 'Se guarda sola en este navegador con cada acción.' : autosave.error}
      </p>

      <div className="game__actions">
        <button type="button" className="button" onClick={onSave}>
          Guardar copia
        </button>
        <button type="button" className="button" onClick={onExport}>
          Exportar fichero
        </button>
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
          Importar fichero
        </button>
        <button type="button" className="button" aria-expanded={creating} onClick={() => setCreating((c) => !c)}>
          Partida nueva
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImport(file);
            e.target.value = '';
          }}
        />
      </div>

      {creating && (
        <NewGameForm
          onStart={(seats) => {
            setCreating(false);
            onNew(seats);
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      <p className="panel__hint">
        Para jugar a distancia: al acabar tu turno, exporta el fichero y envíaselo a quien juega después. Lo importa, juega su turno y te lo devuelve. Al importarlo
        verás marcado en el registro lo que ha hecho.
      </p>

      {saves.length > 0 && (
        <>
          <h3 className="add-unit__title game__saves-title">Copias guardadas</h3>
          <ul className="saves">
            {saves.map((s) => (
              <li key={s.id} className="saves__row">
                <span className="saves__text">
                  <span className="saves__name">{s.name}</span>
                  <span className="saves__meta">
                    Año {s.year} · turno {s.turnOfYear} · {formatDate(s.savedAt)}
                    {s.automatic && ' · copia automática'}
                  </span>
                </span>
                {confirmDelete === s.id ? (
                  <span className="saves__confirm">
                    <button
                      type="button"
                      className="button button--small button--danger"
                      onClick={() => {
                        setConfirmDelete(null);
                        onDelete(s.id);
                      }}
                    >
                      Borrar
                    </button>
                    <button type="button" className="button button--small" onClick={() => setConfirmDelete(null)}>
                      No
                    </button>
                  </span>
                ) : (
                  <span className="saves__confirm">
                    <button type="button" className="button button--small" onClick={() => onLoad(s.id)} aria-label={`Cargar ${s.name}`}>
                      Cargar
                    </button>
                    <button type="button" className="button button--small button--ghost" onClick={() => setConfirmDelete(s.id)} aria-label={`Borrar ${s.name}`}>
                      ✕
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="panel__hint">Antes de cargar, importar o empezar otra partida, la que estabas jugando se guarda aquí como copia automática.</p>
        </>
      )}
    </section>
  );
}
