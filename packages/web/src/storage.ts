import { readGameFile, turnInfo, type Game, type GameFile } from '@lw/engine';

/**
 * Partidas guardadas en el navegador (localStorage): la partida en curso se
 * guarda sola en cada cambio, y además hay partidas guardadas con nombre.
 *
 * Lo guardado vive solo en este navegador. Para jugar a distancia o tener una
 * copia fuera, está el fichero de partida (exportar e importar).
 */

/** Lo mínimo de localStorage que hace falta; en las pruebas se usa uno en memoria. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedGame {
  readonly id: string;
  /** Cómo se ve en la lista de copias. */
  readonly name: string;
  readonly savedAt: string;
  /** Año y turno en que se guardó, para la lista. */
  readonly year: number;
  readonly turnOfYear: number;
  /** Copia hecha sola antes de reemplazar la partida en curso. */
  readonly automatic: boolean;
  readonly file: GameFile;
}

export type StoreResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

const AUTOSAVE_KEY = 'lords-and-wizards.v1.partida-en-curso';
const SAVES_KEY = 'lords-and-wizards.v1.partidas';
/** Copias automáticas que se conservan; las más antiguas se van borrando. */
export const MAX_AUTOMATIC_COPIES = 5;

export function createSaveStore(store: KeyValueStore | null) {
  const read = (key: string): unknown => {
    try {
      const text = store?.getItem(key);
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  };

  const write = (key: string, value: unknown): StoreResult => {
    if (!store) return { ok: false, error: 'Este navegador no deja guardar partidas.' };
    try {
      store.setItem(key, JSON.stringify(value));
      return { ok: true };
    } catch {
      return { ok: false, error: 'No queda espacio en el navegador para guardar. Borra alguna partida o exporta el fichero.' };
    }
  };

  const listSaves = (): SavedGame[] => {
    const data = read(SAVES_KEY);
    if (!Array.isArray(data)) return [];
    // Solo las que siguen siendo partidas válidas.
    return data.filter((s): s is SavedGame => typeof s === 'object' && s !== null && readGameFile((s as SavedGame).file).ok);
  };

  return {
    /** La partida en curso guardada, si la hay y es válida. */
    loadAutosave(): { game: Game; file: GameFile } | null {
      const result = readGameFile(read(AUTOSAVE_KEY));
      return result.ok ? { game: result.game, file: result.file } : null;
    },

    saveAutosave(file: GameFile): StoreResult {
      return write(AUTOSAVE_KEY, file);
    },

    /** Partidas guardadas, la más reciente primero. */
    listSaves(): SavedGame[] {
      return listSaves().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    },

    /**
     * Guarda una copia. `label` es cómo se ve en la lista (por defecto, el
     * nombre de la partida, que el fichero conserva tal cual). Las copias
     * automáticas que sobran se borran.
     */
    putSave(file: GameFile, turn: number, automatic: boolean, label = file.name): StoreResult {
      const info = turnInfo(turn);
      const save: SavedGame = {
        id: `${Date.parse(file.savedAt).toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: label,
        savedAt: file.savedAt,
        year: info.year,
        turnOfYear: info.turnOfYear,
        automatic,
        file,
      };
      const saves = [save, ...listSaves()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      let copies = 0;
      const kept = saves.filter((s) => !s.automatic || ++copies <= MAX_AUTOMATIC_COPIES);
      return write(SAVES_KEY, kept);
    },

    deleteSave(id: string): StoreResult {
      return write(
        SAVES_KEY,
        listSaves().filter((s) => s.id !== id),
      );
    },
  };
}

export type SaveStore = ReturnType<typeof createSaveStore>;

/** localStorage si existe y deja escribir (en algunos modos privados no deja). */
export function browserStore(): KeyValueStore | null {
  try {
    const store = window.localStorage;
    const probe = '__lw_prueba__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

/** Nombre de fichero para exportar: "lords-and-wizards-estreno-año1-turno3-2026-10-16.json". */
export function exportFileName(name: string, year: number, turnOfYear: number, date: Date): string {
  const slug =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'partida';
  const day = date.toISOString().slice(0, 10);
  return `lords-and-wizards-${slug}-año${year}-turno${turnOfYear}-${day}.json`;
}

/** Descarga el fichero de partida en el navegador. */
export function downloadGameFile(file: GameFile, fileName: string): void {
  const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
