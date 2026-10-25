/**
 * El mapa del mundo como lo ve el motor: el terreno de cada hex, la costa, los ríos y los caminos de
 * data/map/terrain.json. Lo usan las órdenes que dependen de dónde está algo, como embarcar en un puerto.
 * Lo demás de la mesa (alcance de las fichas, combate) recibe el mapa por parámetro.
 */

import terrainJson from '../../../data/map/terrain.json';
import { mapTerrainFromFile, type MapTerrain, type TerrainFile } from './movement.ts';
import { isPort } from './transport.ts';
import { PLACES } from './places.ts';

export const WORLD: MapTerrain = mapTerrainFromFile(terrainJson as unknown as TerrainFile, 'odd-q');

/** Las ciudades que son puerto: en la costa o en un río (regla 7c.2:3). */
export const PORT_CITIES = PLACES.filter((p) => isPort(WORLD, p.hex));
