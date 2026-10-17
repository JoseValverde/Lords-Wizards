/**
 * Lugares del mapa: ciudades, pueblos y ruinas con su hex, su valor y su
 * imperio (data/map/places.json). Los ingresos (regla 17) y la contratación
 * (regla 13b) dependen de ellos.
 */

import placesJson from '../../../data/map/places.json';
import { fromOffset, hexKey, type Hex } from './hex.ts';

export type PlaceKind = 'city' | 'village' | 'ruins';

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly kind: PlaceKind;
  readonly hex: Hex;
  /** GT al mes; las ruinas no dan. */
  readonly value: number;
  /** Imperio de la regla 23a; null en las ciudades y pueblos libres y en las ruinas. */
  readonly empire: number | null;
  readonly capital: boolean;
}

interface PlacesFile {
  readonly cities: readonly { id: string; name: string; value: number; empire: number | null; capital: boolean; col: number; row: number }[];
  readonly villages: readonly { id: string; name: string; value: number; empire: number | null; col: number; row: number }[];
  readonly ruins: readonly { id: string; name: string; col: number; row: number }[];
}

const file = placesJson as unknown as PlacesFile;

/** Los hexes del fichero van en columna y fila "odd-q", como la cuadrícula del mapa girado. */
const at = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');

/** Ciudades, pueblos y ruinas del mapa. */
export const PLACES: readonly Place[] = [
  ...file.cities.map((c): Place => ({ id: c.id, name: c.name, kind: 'city', hex: at(c.col, c.row), value: c.value, empire: c.empire, capital: c.capital })),
  ...file.villages.map((v): Place => ({ id: v.id, name: v.name, kind: 'village', hex: at(v.col, v.row), value: v.value, empire: v.empire, capital: false })),
  ...file.ruins.map((r): Place => ({ id: r.id, name: r.name, kind: 'ruins', hex: at(r.col, r.row), value: 0, empire: null, capital: false })),
];

const BY_HEX = new Map(PLACES.map((p) => [hexKey(p.hex), p]));
const BY_ID = new Map(PLACES.map((p) => [p.id, p]));

export const placeAt = (h: Hex): Place | undefined => BY_HEX.get(hexKey(h));

export const placeById = (id: string): Place => {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Lugar desconocido: ${id}`);
  return found;
};

/** Lugares que dan ingresos: las ciudades y los pueblos (regla 17). */
export const isIncomePlace = (p: Place): boolean => p.kind !== 'ruins';
