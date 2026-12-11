/**
 * Textos del modo ayuda: qué es cada parte de la mesa y qué reglas mirar.
 * Los elementos llevan `data-help` con una de estas claves; las del mapa
 * (hex, pila, castillo, leyenda) se componen al vuelo en App.
 */

export interface HelpContent {
  readonly title: string;
  readonly body: readonly string[];
  /** Reglas que abre la ficha, por su identificador de rules.ts. */
  readonly rules: readonly string[];
}

export const HELP: Readonly<Record<string, HelpContent>> = {
  guide: {
    title: 'Qué puedes hacer',
    body: [
      'Las fases del turno en orden, con cómo se hace cada una en esta mesa. Toca una fase para marcar por dónde vas; la marca se borra al pasar el turno.',
      'Debajo, lo que trae el turno siguiente y pistas sobre lo que tienes seleccionado. El enlace del final abre la guía de juego.',
    ],
    rules: ['fases', '2'],
  },
  combat: {
    title: 'Combate',
    body: [
      'Suma el ataque de las fichas marcadas y la defensa del hex atacado, aplica terreno, ciudad, castillo y río, y da la columna de la tabla de combate con sus seis resultados.',
      'Tira cada ronda, propone las bajas, y lleva la retirada (arrastrando en la zona verde) y el avance de un hex. Cada paso se puede deshacer.',
      'En una ciudad con leyenda, declara el ataque para ver sus defensas; con fichas dentro y fuera del castillo, elige a quién atacas.',
      'Si hay líderes, antes de la primera ronda se tiran los duelos de Lord contra Lord y de Wizard contra Wizard con sus niveles: quitan fichas, suben niveles y el de Wizards desplaza la columna.',
      'Antes de cada ronda, un líder puede usar un objeto mágico: la mesa tira su eficacia y aplica su efecto en esa ronda.',
    ],
    rules: ['8', 'crt', '8c', 'tec', '9', '10', '8f', '21'],
  },
  economy: {
    title: 'Economía',
    body: [
      'La atrición, los ingresos del mes y la contratación del jugador elegido. La mesa hace las cuentas y tira el dado; el jugador elige qué fichas pierde y qué contrata.',
      'Los ingresos salen de las ciudades y pueblos que controla. Las tropas se contratan en ciudades propias; las unidades especiales las busca un líder en el terreno adecuado.',
    ],
    rules: ['13', '13a', '14', '17', '18'],
  },
  'turn-track': {
    title: 'Pista de turnos',
    body: [
      'Tres años de nueve meses, con dos turnos por mes. Al acabar cada mes se cobran los ingresos; al acabar los turnos 6, 12 y 18 de cada año hay atrición (casillas marcadas).',
      'El botón pasa al turno siguiente cuando han jugado todos; en modo árbitro no se activa hasta que han acabado todos.',
    ],
    rules: ['15', '17', '14'],
  },
  dice: {
    title: 'Dados',
    body: [
      'Tira uno o dos dados de seis caras. Las tiradas salen de la semilla de la partida y quedan en el registro: deshacer y volver a tirar da lo mismo.',
      'Los botones de abajo abren la tabla de combate y la de terreno.',
    ],
    rules: ['8', 'crt', 'tec'],
  },
  gold: {
    title: 'Talentos de Oro (GT)',
    body: [
      'El tesoro de cada jugador. Los ingresos y las contrataciones se hacen desde el panel Economía; aquí se ajusta a mano.',
      'También se puede dar oro a otro jugador: préstamos, pagos, rescates.',
    ],
    rules: ['6', '17', '13'],
  },
  items: {
    title: 'Objetos mágicos',
    body: [
      'Los objetos que tiene cada jugador. Boca abajo solo se sabe la categoría; al identificarlo, una tirada en la tabla de objetos dice cuál es.',
      'Se pueden pasar a otro jugador: venta, regalo o préstamo. Los que cambian una batalla se usan desde el panel de combate; los que suman niveles valen por sí solos en los duelos; los de invocar, construir y moverse se usan aquí mismo.',
    ],
    rules: ['21', '12', 'mit'],
  },
  game: {
    title: 'Partida',
    body: [
      'La partida se guarda sola en este navegador. Puedes guardar copias con nombre, cargarlas y empezar otra.',
      'Para jugar a distancia, exporta el fichero y pásaselo al otro jugador; al importarlo, la mesa marca en el registro lo que es nuevo.',
    ],
    rules: [],
  },
  log: {
    title: 'Registro',
    body: ['Todo lo que ha pasado en la partida, explicado, con enlaces a las reglas de cada acción.'],
    rules: [],
  },
  inspector: {
    title: 'Inspector del hex',
    body: [
      'Las fichas del hex tocado. Marca cuáles mover: al arrastrar la pila se mueven solo las marcadas.',
      'También sirve para añadir o retirar fichas, para descubrir la leyenda de la ciudad y, en los líderes, para ver su nivel, poner a estudiar a un Wizard o corregir el nivel a mano.',
      'En un puerto con una flota, embarca y desembarca las fichas marcadas.',
    ],
    rules: ['7a.2', '3', '11', '5a', '5b', '7c'],
  },
  victory: {
    title: 'Victoria',
    body: [
      'Quién sigue en la partida y cómo va cada jugador para ganar: niveles de todos sus líderes, ingresos, objetos mágicos de su alineamiento y oro, por ese orden. La fila destacada es quien ganaría ahora.',
      'La partida acaba si solo queda un líder, si los líderes que quedan son de un jugador, al final del turno 54 o por voto unánime.',
    ],
    rules: ['16'],
  },
  zoom: {
    title: 'Zoom',
    body: ['Acerca, aleja o ve el mapa entero. También con las teclas + − y 0, la rueda del ratón o pellizcando.', 'Con el teclado: Tab hasta el mapa, flechas para moverte de hex en hex, Intro para elegir uno, M para mover ahí sus fichas y Escape para soltar.'],
    rules: [],
  },
  undo: {
    title: 'Deshacer',
    body: ['Quita la última acción. Si deshaces una tirada y vuelves a tirar, sale lo mismo: el dado sigue la semilla de la partida.'],
    rules: [],
  },
  'toggle-log': {
    title: 'Registro',
    body: ['Muestra u oculta el registro de la partida a la izquierda del mapa.'],
    rules: [],
  },
  hud: {
    title: 'El turno',
    body: [
      'Quién juega ahora, su tesoro y lo que cobra al mes, las fases de su turno (la marcada es la de ahora) y en qué punto del año estáis. Con "Siguiente fase" se avanza; con "Pasar al turno" empieza el siguiente cuando han jugado todos.',
    ],
    rules: ['15', '17'],
  },
  'toggle-panels': {
    title: 'Paneles',
    body: ['Muestra u oculta la columna de paneles de la derecha, para ver más mapa.'],
    rules: [],
  },
  'toggle-theme': {
    title: 'Noche',
    body: ['Pasa la mesa a tinta oscura para jugar con poca luz. El mapa y las fichas no cambian. Se recuerda en este navegador.'],
    rules: [],
  },
  'toggle-grid': {
    title: 'Cuadrícula',
    body: ['Marca más los hexes y pone en cada uno su columna y fila, como salen en la barra de arriba.'],
    rules: [],
  },
  'toggle-help': {
    title: 'Ayuda',
    body: ['Con la ayuda activada, al dejar el puntero sobre algo aparece qué es y qué reglas mirar. Escape la cierra.'],
    rules: [],
  },
};
