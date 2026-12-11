import { hexKey, neighbors, PLACES } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import terrainJson from '../../../data/map/terrain.json';
import { artTerrainAt, buildMapArt, chainSegments, chaikin, hexesByTerrain, sharedEdge, vertexKey } from '../src/mapArt.ts';
import { fromMapCoord, mapHexes } from '../src/mapData.ts';

const art = buildMapArt().svg;
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe('mapa en vector', () => {
  it('cada hex del mapa tiene su terreno, y los grupos los cubren todos una vez', () => {
    for (const h of mapHexes) expect(artTerrainAt(h)).not.toBeNull();
    const groups = hexesByTerrain();
    const total = [...groups.values()].reduce((n, hs) => n + hs.length, 0);
    expect(total).toBe(mapHexes.length);
    expect(groups.get('mountain')!.length).toBeGreaterThan(100);
    expect(artTerrainAt(fromMapCoord(0, 0))).toBe('sea');
  });

  it('cada lugar lleva su signo, y las capitales su estrella', () => {
    for (const p of PLACES) expect(art).toContain(`data-place="${p.id}"`);
    expect(count(art, 'class="lugar lugar--city"')).toBe(PLACES.filter((p) => p.kind === 'city').length);
    expect(count(art, 'class="lugar lugar--village"')).toBe(PLACES.filter((p) => p.kind === 'village').length);
    expect(count(art, 'class="lugar lugar--ruins"')).toBe(PLACES.filter((p) => p.kind === 'ruins').length);
    const capital = art.slice(art.indexOf('data-place="lavidian"'));
    expect(capital.slice(0, capital.indexOf('</g>'))).toContain('Lavidian');
  });

  it('la costa se cierra: cada trozo de tierra es un contorno cerrado', () => {
    const coast = art.match(/<path id="costa" d="([^"]+)"/)![1]!;
    expect(count(coast, 'M')).toBeGreaterThan(5);
    expect(count(coast, 'M')).toBe(count(coast, 'Z'));
  });

  it('pone un puente donde una carretera o un camino cruza un río', () => {
    const rivers = new Set(terrainJson.rivers.map(([c1, r1, c2, r2]) => [hexKey(fromMapCoord(c1!, r1!)), hexKey(fromMapCoord(c2!, r2!))].sort().join('|')));
    const crossings = [...terrainJson.roads, ...terrainJson.trails].filter(([c1, r1, c2, r2]) =>
      rivers.has([hexKey(fromMapCoord(c1!, r1!)), hexKey(fromMapCoord(c2!, r2!))].sort().join('|')),
    ).length;
    expect(crossings).toBeGreaterThan(0);
    expect(count(art, 'class="puente"')).toBe(crossings);
  });

  it('pesa poco y se dibuja deprisa', () => {
    const t0 = performance.now();
    const { svg } = buildMapArt();
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(svg.length).toBeLessThan(600_000);
  });
});

describe('geometría del dibujo', () => {
  it('dos hexes vecinos comparten un lado de dos vértices, con la misma clave en los dos', () => {
    const h = fromMapCoord(10, 10);
    for (const n of neighbors(h)) {
      const [a, b] = sharedEdge(h, n);
      expect(vertexKey(a)).not.toBe(vertexKey(b));
      const back = sharedEdge(n, h).map(vertexKey).sort();
      expect(back).toEqual([vertexKey(a), vertexKey(b)].sort());
    }
    expect(() => sharedEdge(h, fromMapCoord(14, 10))).toThrow();
  });

  it('une segmentos sueltos en líneas y anillos', () => {
    const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;
    const p = (x: number, y: number) => ({ x, y });
    const open = chainSegments([[p(0, 0), p(1, 0)], [p(2, 0), p(1, 0)], [p(2, 0), p(3, 1)]], key);
    expect(open).toHaveLength(1);
    expect(open[0]!.closed).toBe(false);
    expect(open[0]!.points.map(key).sort()).toEqual(['0,0', '1,0', '2,0', '3,1']);
    const ring = chainSegments([[p(0, 0), p(1, 0)], [p(1, 0), p(1, 1)], [p(1, 1), p(0, 0)]], key);
    expect(ring).toEqual([{ points: expect.any(Array), closed: true }]);
    expect(ring[0]!.points).toHaveLength(3);
    // Un cruce de tres ramas da tres líneas.
    expect(chainSegments([[p(0, 0), p(1, 0)], [p(1, 0), p(2, 0)], [p(1, 0), p(1, 1)]], key)).toHaveLength(3);
  });

  it('suaviza sin mover los extremos y pasando por el medio de cada tramo', () => {
    const line = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], closed: false };
    const smooth = chaikin(line, 2);
    expect(smooth.points[0]).toEqual({ x: 0, y: 0 });
    expect(smooth.points.at(-1)).toEqual({ x: 10, y: 10 });
    const onCurve = (q: { x: number; y: number }) =>
      smooth.points.some((a, i) => {
        const b = smooth.points[i + 1];
        if (!b) return false;
        const cross = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
        const within = Math.min(a.x, b.x) <= q.x && q.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= q.y && q.y <= Math.max(a.y, b.y);
        return Math.abs(cross) < 1e-9 && within;
      });
    expect(onCurve({ x: 5, y: 0 })).toBe(true);
    expect(onCurve({ x: 10, y: 5 })).toBe(true);
    // La esquina se recorta.
    expect(smooth.points).not.toContainEqual({ x: 10, y: 0 });
  });
});
