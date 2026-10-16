import { createGame, dispatch, toGameFile, type Command, type Game } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { isNewEntry } from '../src/panels/LogPanel.tsx';
import { createSaveStore, exportFileName, MAX_AUTOMATIC_COPIES, type KeyValueStore } from '../src/storage.ts';

function memoryStore(limit = Infinity): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k),
  };
}

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(r.error);
    return r.game;
  }, game);
}

const game = (): Game =>
  run(
    createGame('almacen'),
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'rollDice', count: 2 },
    { type: 'advanceTurn' },
  );

const file = (name: string, savedAt = '2026-10-16T12:00:00Z') => toGameFile(game(), { name, setupSteps: 1, savedAt: new Date(savedAt) });

describe('partida en curso', () => {
  it('se guarda y se recupera igual', () => {
    const store = createSaveStore(memoryStore());
    expect(store.loadAutosave()).toBeNull();
    expect(store.saveAutosave(file('Estreno'))).toEqual({ ok: true });
    const loaded = store.loadAutosave();
    expect(loaded?.file.name).toBe('Estreno');
    expect(loaded?.game.state).toEqual(game().state);
  });

  it('ignora lo guardado si está roto', () => {
    const memory = memoryStore();
    memory.data.set('lords-and-wizards.v1.partida-en-curso', '{"format":"otra"}');
    expect(createSaveStore(memory).loadAutosave()).toBeNull();
    memory.data.set('lords-and-wizards.v1.partida-en-curso', 'no es json');
    expect(createSaveStore(memory).loadAutosave()).toBeNull();
  });

  it('avisa si no hay almacén o no queda espacio', () => {
    expect(createSaveStore(null).saveAutosave(file('x'))).toMatchObject({ ok: false });
    expect(createSaveStore(memoryStore(10)).saveAutosave(file('x'))).toMatchObject({ ok: false, error: expect.stringMatching(/espacio/) });
  });
});

describe('copias guardadas', () => {
  it('se listan de la más reciente a la más antigua, con año y turno', () => {
    const store = createSaveStore(memoryStore());
    store.putSave(file('Primera', '2026-10-16T10:00:00Z'), 2, false);
    store.putSave(file('Segunda', '2026-10-16T11:00:00Z'), 20, false);
    const saves = store.listSaves();
    expect(saves.map((s) => [s.name, s.year, s.turnOfYear])).toEqual([
      ['Segunda', 2, 2],
      ['Primera', 1, 2],
    ]);
  });

  it('se pueden borrar', () => {
    const store = createSaveStore(memoryStore());
    store.putSave(file('Una'), 1, false);
    const [save] = store.listSaves();
    store.deleteSave(save!.id);
    expect(store.listSaves()).toEqual([]);
  });

  it('solo conserva las copias automáticas más recientes, y nunca borra las manuales', () => {
    const store = createSaveStore(memoryStore());
    store.putSave(file('Manual', '2026-10-01T00:00:00Z'), 1, false);
    for (let i = 0; i < MAX_AUTOMATIC_COPIES + 3; i++) {
      store.putSave(file(`Copia ${i}`, `2026-10-16T1${i}:00:00Z`), 1, true);
    }
    const saves = store.listSaves();
    expect(saves.filter((s) => s.automatic)).toHaveLength(MAX_AUTOMATIC_COPIES);
    expect(saves.some((s) => s.name === 'Manual')).toBe(true);
    expect(saves.some((s) => s.name === 'Copia 0')).toBe(false);
  });
});

describe('fichero exportado', () => {
  it('lleva nombre, año, turno y fecha, sin caracteres raros', () => {
    expect(exportFileName('Estreno: Delvor contra Lavidian', 1, 3, new Date('2026-10-16T09:00:00Z'))).toBe(
      'lords-and-wizards-estreno-delvor-contra-lavidian-año1-turno3-2026-10-16.json',
    );
    expect(exportFileName('¡¡!!', 2, 18, new Date('2026-10-16T09:00:00Z'))).toBe('lords-and-wizards-partida-año2-turno18-2026-10-16.json');
  });
});

describe('registro tras importar', () => {
  it('marca como nuevas las órdenes llegadas en el fichero', () => {
    expect(isNewEntry('7', 5)).toBe(true);
    expect(isNewEntry('4', 5)).toBe(false);
    expect(isNewEntry('preparacion', 0)).toBe(false);
    expect(isNewEntry('7', null)).toBe(false);
  });
});

describe('etiqueta de las copias', () => {
  it('la lista muestra la etiqueta pero el fichero conserva el nombre de la partida', () => {
    const store = createSaveStore(memoryStore());
    store.putSave(file('Estreno'), 3, true, 'Estreno (antes de importar)');
    const [save] = store.listSaves();
    expect(save!.name).toBe('Estreno (antes de importar)');
    expect(save!.file.name).toBe('Estreno');
  });
});
