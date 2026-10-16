import type { Alignment } from './state.ts';

/**
 * Leyendas (regla 11): lo que esconde cada ciudad. Puede ser un monstruo, un
 * objeto mágico o nada (una leyenda en blanco).
 *
 * La mezcla es la de la hoja blanca de fichas: 20 monstruos (A a V), 21
 * objetos mágicos y 10 leyendas en blanco. Los objetos llevan impresa solo la
 * categoría y el alineamiento; cuál es en concreto se decide con un dado en la
 * tabla de objetos mágicos (MIT) al encontrarlo.
 *
 * Los efectos son resúmenes propios de la explicación de la MIT; el detalle
 * está en el reglamento (páginas de la MIT, tras las reglas).
 */

export type MonsterId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L' | 'M' | 'N' | 'P' | 'Q' | 'R' | 'S' | 'T' | 'U' | 'V';

export interface MonsterType {
  readonly id: MonsterId;
  readonly name: string;
  readonly attack: number;
  readonly defense: number;
  readonly move: number;
  /** Es un líder local: se tira un dado para el tipo (1-3 Lord, 4-6 Wizard) y otro para el nivel. */
  readonly leader?: true;
  /** Lo pueden arrebatar los pergaminos de control (los dragones, trolls y gigantes). */
  readonly controllable: boolean;
}

export const MONSTERS: Readonly<Record<MonsterId, MonsterType>> = {
  A: { id: 'A', name: 'Un dragón rojo', attack: 12, defense: 12, move: 0, controllable: true },
  B: { id: 'B', name: 'Dos dragones rojos', attack: 24, defense: 24, move: 0, controllable: true },
  C: { id: 'C', name: 'Un líder', attack: 0, defense: 0, move: 10, leader: true, controllable: true },
  D: { id: 'D', name: 'Un líder', attack: 0, defense: 0, move: 10, leader: true, controllable: true },
  E: { id: 'E', name: 'Dos fichas de trolls', attack: 16, defense: 12, move: 0, controllable: true },
  F: { id: 'F', name: 'Un balrog', attack: 22, defense: 15, move: 0, controllable: false },
  G: { id: 'G', name: 'Dos fichas de gigantes', attack: 14, defense: 14, move: 0, controllable: true },
  H: { id: 'H', name: 'Un líder con caballería pesada', attack: 7, defense: 5, move: 0, leader: true, controllable: true },
  J: { id: 'J', name: 'Dos dragones púrpura', attack: 18, defense: 18, move: 0, controllable: true },
  K: { id: 'K', name: 'Un chamán con elementales', attack: 10, defense: 14, move: 0, controllable: false },
  L: { id: 'L', name: 'Arañas gigantes', attack: 20, defense: 13, move: 0, controllable: false },
  M: { id: 'M', name: 'Un líder', attack: 0, defense: 0, move: 10, leader: true, controllable: true },
  N: { id: 'N', name: 'Un líder', attack: 0, defense: 0, move: 10, leader: true, controllable: true },
  P: { id: 'P', name: 'Un dragón púrpura', attack: 9, defense: 9, move: 0, controllable: true },
  Q: { id: 'Q', name: 'Swek esqueléticos', attack: 30, defense: 6, move: 0, controllable: false },
  R: { id: 'R', name: 'Espectros de Zene', attack: 0, defense: 24, move: 0, controllable: false },
  S: { id: 'S', name: 'Rex', attack: 18, defense: 11, move: 0, controllable: false },
  T: { id: 'T', name: 'Dos dragones verdes', attack: 18, defense: 24, move: 0, controllable: true },
  U: { id: 'U', name: 'Hombres de piedra', attack: 11, defense: 11, move: 0, controllable: false },
  V: { id: 'V', name: 'Ogros', attack: 8, defense: 7, move: 0, controllable: false },
};

export type ItemCategory = 'sword' | 'horn' | 'robe' | 'scroll' | 'ring' | 'magic' | 'ring-of-power';

export const ITEM_CATEGORY_NAMES: Readonly<Record<ItemCategory, string>> = {
  sword: 'Espada',
  horn: 'Cuerno o tambor',
  robe: 'Túnica',
  scroll: 'Pergamino',
  ring: 'Anillo o joya',
  magic: 'Magia',
  'ring-of-power': 'Anillo de Poder',
};

export type LegendCounter =
  | { readonly kind: 'monster'; readonly monster: MonsterId }
  | { readonly kind: 'item'; readonly category: ItemCategory; readonly alignment: Alignment | null }
  | { readonly kind: 'blank' };

export interface MagicItem {
  /** Clave única: categoría y código de la MIT ("sword:SWI"). Hay códigos repetidos entre categorías. */
  readonly key: string;
  readonly category: ItemCategory;
  /** null en la categoría Magia: la puede usar cualquier Wizard. */
  readonly alignment: Alignment | null;
  /** Resultado del dado en la MIT; null en los Anillos de Poder, que no se tiran. */
  readonly roll: number | null;
  readonly code: string;
  readonly name: string;
  readonly effect: string;
}

const BANE = 'Todas las fichas enemigas de ese tipo en la pila quedan con ataque y defensa 1.';
const CONTROL = 'Antes del combate, arrebata al enemigo una ficha de ese tipo para esa batalla. Un solo uso.';

type Row = readonly [code: string, name: string, effect: string];

/** Filas de la MIT: para cada dado del 1 al 6, el objeto de Orden, Neutralidad y Caos. */
const TABLE: Readonly<Record<Exclude<ItemCategory, 'magic' | 'ring-of-power'>, readonly (readonly [Row, Row, Row])[]>> = {
  sword: [
    [['SWI', 'Espada de Hielo', 'Resta 2 al ataque y la defensa de todas las fichas enemigas.'], ['SWH', 'Espada de los Héroes', 'Resta 4 al ataque y la defensa de todas las fichas enemigas.'], ['SWF', 'Espada de Fuego', 'Resta 2 al ataque y la defensa de todas las fichas enemigas.']],
    [['REB', 'Perdición de los dragones rojos', BANE], ['ELB', 'Perdición de los elfos', BANE], ['BLAB', 'Perdición de los dragones negros', BANE]],
    [['GRB', 'Perdición de los dragones verdes', BANE], ['OB', 'Perdición de los orcos', BANE], ['GOB', 'Perdición de los dragones de oro', BANE]],
    [['TB', 'Perdición de los trolls', BANE], ['DB', 'Perdición de los enanos', BANE], ['SIB', 'Perdición de los dragones de plata', BANE]],
    [['SKB', 'Perdición de los skorres', BANE], ['GIB', 'Perdición de los gigantes', BANE], ['ROB', 'Perdición de los rocs', BANE]],
    [['PB', 'Perdición de los dragones púrpura', BANE], ['NB', 'Perdición de los narques', BANE], ['ENB', 'Perdición de los ents', BANE]],
  ],
  horn: [
    [['HI', 'Cuerno de la Inspiración', 'Anula un Cuerno del Pánico; si el enemigo no lo usa, vale como Cuerno del Valor.'], ['HD', 'Cuerno de la Sordera', 'Cada ficha enemiga cae con un 1 o un 2.'], ['HP', 'Cuerno del Pánico', 'Con un 1, las fichas enemigas se retiran de 1 a 3 hexes.']],
    [['HBR', 'Cuerno del Valor', 'Suma 2 al ataque de cada ficha apilada con el líder.'], ['DD', 'Tambor de la Sordera', 'Como el Cuerno de la Sordera.'], ['HF', 'Cuerno del Miedo', 'Resta 2 a la defensa de las fichas enemigas.']],
    [['HST', 'Cuerno del Aturdimiento', 'Cada ficha enemiga cae con un 1.'], ['HSU', 'Cuerno de la Invocación', 'El líder invoca una ficha de hombres de su alineamiento, del tipo que quiera.'], ['HBL', 'Cuerno de la Ceguera', 'Cada ficha enemiga cae con un 1, 2 o 3.']],
    [['LS', 'Laúd de las Tormentas', 'Detiene la batalla en el acto; en ese ataque no hay más combate, ni mágico.'], ['DSTU', 'Tambor del Aturdimiento', 'Como el Cuerno del Aturdimiento.'], ['HK', 'Cuerno de la Muerte', 'Cada ficha enemiga cae con un 1 a 4.']],
    [['DSTR', 'Tambor de la Fuerza', 'Suma 2 al ataque y la defensa de las fichas propias.'], ['FS', 'Flauta de la Velocidad', 'El líder mueve 20 MP por turno en vez de 10.'], ['DSU', 'Tambor de la Invocación', 'Como el Cuerno de la Invocación.']],
    [['HH', 'Arpa del Cielo', 'El líder puede volar 10 MP por turno.'], ['K', 'Katare', 'El líder invoca una ficha de su alineamiento, de cualquier tipo.'], ['DE', 'Tambor del Terremoto', 'Todas las fichas, líderes incluidos, caen con un 1 a 3; cada jugador tira por las suyas.']],
  ],
  robe: [
    [['SL', 'Bufanda de Lageps', 'Suma 2 al nivel de combate mágico de un Wizard.'], ['RD', 'Túnica de Delber', 'Vale como perdición de cualquier tipo de dragón.'], ['SZ', 'Fajín de Ztruk', 'Suma 2 al nivel de combate mágico de un Wizard.']],
    [['RIC', 'Túnica de Hielo', 'Resta 2 al ataque de las fichas enemigas.'], ['HM', 'Sombrero Antimagia', 'Anula los objetos mágicos enemigos, aunque no el combate mágico.'], ['RF', 'Túnica de Fuego', 'Resta 2 a la defensa de las fichas enemigas.']],
    [['CS', 'Capa de Sinthea', 'Desplaza dos columnas la tabla de combate a favor de su dueño.'], ['RW', 'Túnica de la Sabiduría', 'Suma 2 niveles a un Lord.'], ['RST', 'Túnica de la Fuerza', 'Desplaza una columna la tabla de combate a favor de su dueño.']],
    [['RSH', 'Túnica de los Barcos', 'Transporte gratis para la pila del líder; no cae en combate naval.'], ['RIN', 'Túnica de la Inteligencia', 'Suma 3 niveles a un Wizard.'], ['RG', 'Túnica de la Astucia', 'Suma 7 niveles al líder para regatear.']],
    [['REA', 'Túnica de las Águilas', 'El líder vuela 16 MP con una guardia de roc: cuenta como una ficha 5-5-16.'], ['SS', 'Sandalias de la Velocidad', 'El líder mueve 20 MP por turno.'], ['RH', 'Túnica de los Halcones', 'Como la de las Águilas, con una guardia 4-4-16.']],
    [['RK', 'Túnica del Conocimiento', 'Como el Anillo del Conocimiento.'], ['REY', 'Túnica de los Ojos', 'Explora una leyenda vecina sin tirar el dado.'], ['BE', 'Botas de Emyaj', 'Como las Sandalias de la Velocidad, o vuela 10 MP.']],
  ],
  scroll: [
    [['SKC', 'Pergamino de control de skorres', CONTROL], ['DC', 'Pergamino de control de enanos', CONTROL], ['ROC', 'Pergamino de control de rocs', CONTROL]],
    [['TC', 'Pergamino de control de trolls', CONTROL], ['GIC', 'Pergamino de control de gigantes', CONTROL], ['ENC', 'Pergamino de control de ents', CONTROL]],
    [['REC', 'Pergamino de control de dragones rojos', CONTROL], ['ELC', 'Pergamino de control de elfos', CONTROL], ['GOC', 'Pergamino de control de dragones de oro', CONTROL]],
    [['GRC', 'Pergamino de control de dragones verdes', CONTROL], ['OC', 'Pergamino de control de orcos', CONTROL], ['SIC', 'Pergamino de control de dragones de plata', CONTROL]],
    [['SUS', 'Pergamino de la Invocación', 'El líder invoca dos fichas de cualquier tipo. Un solo uso.'], ['PC', 'Pergamino de control de dragones púrpura', CONTROL], ['SUS', 'Pergamino de la Invocación', 'El líder invoca dos fichas de cualquier tipo. Un solo uso.']],
    [['NC', 'Pergamino de control de narques', CONTROL], ['SCB', 'Pergamino de construir castillos', 'El líder construye un castillo en el hex de tierra donde está. Un solo uso.'], ['BLAC', 'Pergamino de control de dragones negros', CONTROL]],
  ],
  ring: [
    [['NF', 'Collar de Fonasak', 'Vale como perdición de los dragones del Caos.'], ['CR', 'Corona de Razib', 'Suma 1 nivel al Lord o al Wizard.'], ['NNE', 'Collar de Nesredep', 'Vale como perdición de los dragones del Orden.']],
    [['AR', 'Amuleto de Renhcit', 'Vale como perdición de orcos y skorres.'], ['RWA', 'Anillo de las Olas', 'El líder viaja 16 MP por agua, saliendo de puerto, mar, costa o río.'], ['BN', 'Brazalete de Namdlog', 'Vale como perdición de elfos y rocs.']],
    [['NNO', 'Collar de Nospmis', 'Como el Bastón de Golpear.'], ['RWE', 'Anillo de la Riqueza', 'Su dueño recibe 10 GT más por turno.'], ['AS', 'Amuleto de Seivad', 'Como la Varita de Bolas de Fuego.']],
    [['RWIS', 'Anillo de la Sabiduría', 'Suma 3 niveles a un Lord.'], ['RK', 'Anillo del Conocimiento', 'El Wizard crea un objeto mágico en 2 turnos en vez de 4.'], ['RD', 'Anillo del Djinn', 'Su dueño invoca dos fichas de cualquier tipo.']],
    [['RC', 'Anillo del Carisma', 'Suma 7 niveles al líder para regatear.'], ['BR', 'Anillo del Constructor de Puentes', 'Los defensores no tienen la ventaja del río frente a la pila del líder.'], ['RI', 'Anillo de la Inteligencia', 'Suma 2 niveles a un Wizard.']],
    [['RWIN', 'Anillo de los Vientos', 'El líder vuela 12 MP por turno.'], ['WR', 'Anillo del Constructor de Murallas', 'Castillo provisional: cinco fichas a elegir tienen su ventaja.'], ['RS', 'Anillo de la Velocidad', 'El líder mueve 20 MP por turno en vez de 10.']],
  ],
};

const MAGIC_ROWS: readonly Row[] = [
  ['WOF', 'Varita de Bolas de Fuego', 'Cada ficha enemiga cae con un 1, 2 o 3.'],
  ['JOE', 'Jarra de los Elementales', 'Una guardia 10-14 que no cae en combate: el líder no puede ser eliminado ni capturado.'],
  ['CB', 'Bola de Cristal', 'Desplaza dos columnas la tabla de combate mágico a favor de su dueño.'],
  ['POP', 'Poción de Poder', 'Vale como un Anillo de Poder durante un uso.'],
  ['DMS', 'Lucero del Alba Danzante', 'Como la Espada de los Héroes.'],
  ['SOS', 'Bastón de Golpear', 'Con un 1, el líder enemigo baja a nivel 1.'],
];

const POWER_EFFECT =
  'Un Lord suma 4 niveles en combate normal (o cuenta como Wizard de nivel 3 en combate mágico); un Wizard suma 4 niveles en combate mágico (o cuenta como Lord de nivel 3).';

const ALIGNMENT_ORDER: readonly Alignment[] = ['order', 'neutral', 'chaos'];

export const MAGIC_ITEMS: readonly MagicItem[] = [
  ...(Object.keys(TABLE) as (keyof typeof TABLE)[]).flatMap((category) =>
    TABLE[category].flatMap((row, i) =>
      row.map(([code, name, effect], a) => ({ key: `${category}:${code}:${ALIGNMENT_ORDER[a]}`, category, alignment: ALIGNMENT_ORDER[a]!, roll: i + 1, code, name, effect })),
    ),
  ),
  ...MAGIC_ROWS.map(([code, name, effect], i) => ({ key: `magic:${code}`, category: 'magic' as const, alignment: null, roll: i + 1, code, name, effect })),
  ...ALIGNMENT_ORDER.map((alignment) => ({
    key: `ring-of-power:${alignment}`,
    category: 'ring-of-power' as const,
    alignment,
    roll: null,
    code: 'ROP',
    name: `Anillo de Poder ${{ order: 'del Orden', neutral: 'de la Neutralidad', chaos: 'del Caos' }[alignment]}`,
    effect: POWER_EFFECT,
  })),
];

const ITEMS_BY_KEY = new Map(MAGIC_ITEMS.map((i) => [i.key, i]));

export const magicItem = (key: string): MagicItem | undefined => ITEMS_BY_KEY.get(key);

/** El objeto que sale en la MIT para una ficha de objeto y un dado. */
export function itemForRoll(category: ItemCategory, alignment: Alignment | null, roll: number): MagicItem {
  const found = MAGIC_ITEMS.find((i) => i.category === category && i.alignment === (category === 'magic' ? null : alignment) && i.roll === (category === 'ring-of-power' ? null : roll));
  if (!found) throw new Error(`No hay objeto para ${category} ${alignment ?? ''} ${roll}`);
  return found;
}

/**
 * Quién puede usar un objeto (regla 20a): un líder de su mismo alineamiento.
 * Los de la categoría Magia, cualquier Wizard.
 */
export function canUse(item: { category: ItemCategory; alignment: Alignment | null }, leader: { alignment: Alignment; kind: 'lord' | 'wizard' }): boolean {
  if (item.category === 'magic') return leader.kind === 'wizard';
  return item.alignment === leader.alignment;
}

export interface LegendDefinition {
  readonly id: string;
  readonly counter: LegendCounter;
}

const MONSTER_IDS = Object.keys(MONSTERS) as MonsterId[];
const ITEM_COUNTERS: readonly { category: ItemCategory; alignment: Alignment | null }[] = [
  ...(['sword', 'horn', 'robe', 'scroll', 'ring'] as const).flatMap((category) => ALIGNMENT_ORDER.map((alignment) => ({ category, alignment }))),
  { category: 'magic', alignment: null },
  { category: 'magic', alignment: null },
  { category: 'magic', alignment: null },
  ...ALIGNMENT_ORDER.map((alignment) => ({ category: 'ring-of-power' as const, alignment })),
];
const BLANK_COUNT = 10;

/** Todas las fichas de leyenda de la caja, con identificador estable. */
export const LEGEND_POOL: readonly LegendDefinition[] = [
  ...MONSTER_IDS.map((monster) => ({ kind: 'monster' as const, monster })),
  ...ITEM_COUNTERS.map((c) => ({ kind: 'item' as const, ...c })),
  ...Array.from({ length: BLANK_COUNT }, () => ({ kind: 'blank' as const })),
].map((counter, i) => ({ id: `ley${String(i + 1).padStart(2, '0')}`, counter }));

const POOL_BY_ID = new Map(LEGEND_POOL.map((l) => [l.id, l]));

export const legendDefinition = (id: string): LegendDefinition | undefined => POOL_BY_ID.get(id);

export const isRingOfPower = (c: LegendCounter): boolean => c.kind === 'item' && c.category === 'ring-of-power';

/** "Espada del Orden", "Monstruo F", "Leyenda en blanco": la cara de la ficha. */
export function counterLabel(c: LegendCounter): string {
  if (c.kind === 'blank') return 'Leyenda en blanco';
  if (c.kind === 'monster') return `Monstruo ${c.monster}: ${MONSTERS[c.monster].name.charAt(0).toLowerCase()}${MONSTERS[c.monster].name.slice(1)}`;
  const of = c.alignment ? { order: ' del Orden', neutral: ' de la Neutralidad', chaos: ' del Caos' }[c.alignment] : '';
  return c.category === 'ring-of-power' ? `Anillo de Poder${of}` : `${ITEM_CATEGORY_NAMES[c.category]}${of}`;
}
