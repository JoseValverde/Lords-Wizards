/**
 * Referencias al reglamento para el registro y las ventanas de reglas.
 *
 * Los resúmenes son propios, no el texto del reglamento: explican la regla en
 * pocas líneas y remiten a la página del libro para leerla entera. La página
 * del libro (`page`) es la que lleva impresa; `pdfPage` es la del PDF escaneado,
 * que tiene 18 páginas de portada e historia delante de las reglas.
 */

export interface RuleRef {
  readonly id: string;
  /** "Regla 7", "Hoja de fases"… */
  readonly label: string;
  readonly title: string;
  /** Página impresa del reglamento; null para las hojas de tablas, que no la llevan. */
  readonly page: number | null;
  readonly pdfPage: number;
  readonly summary: readonly string[];
  /** Contradicciones o huecos del reglamento que afectan a la regla, y qué hace la mesa. */
  readonly note?: string;
  /** Tabla que la ventana dibuja debajo del resumen. */
  readonly table?: 'crt' | 'tec' | 'lvl' | 'wvw' | 'tax' | 'bargain';
}

const RULES: readonly RuleRef[] = [
  {
    id: '2',
    label: 'Regla 2',
    title: 'Curso de la partida',
    page: 2,
    pdfPage: 20,
    summary: [
      'La partida se cuenta en años de nueve meses, y cada mes tiene dos turnos.',
      'En cada turno los jugadores van por orden: uno mueve y combate mientras los demás esperan. Cuando han jugado todos, avanza el turno.',
    ],
  },
  {
    id: '3',
    label: 'Regla 3',
    title: 'Las unidades',
    page: 2,
    pdfPage: 20,
    summary: [
      'Cada ficha de tropa lleva tres números: ataque, defensa y movimiento (por ejemplo, 4-3-3).',
      'Hay fichas que no son tropas, como castillos, marcadores de oro o de control.',
    ],
  },
  {
    id: '5',
    label: 'Regla 5',
    title: 'Los líderes',
    page: 5,
    pdfPage: 23,
    summary: [
      'Cada jugador es un Lord, un Wizard o ambos; con 2 a 6 jugadores, cada uno lleva los dos.',
      'Un líder sin tropas es una ficha 0-0-10. En el Básico, si le atacan estando solo, queda eliminado, y quien pierde su último líder sale de la partida.',
    ],
    note: 'La captura de líderes es una regla Opcional y todavía hay que decidir cómo encaja con esta eliminación. La mesa ofrece hacer caer a un líder solo que es atacado; si el jugador pierde todos sus líderes, queda fuera de la partida.',
  },
  {
    id: '5a',
    label: 'Regla 5a',
    title: 'Los Lords',
    page: 5,
    pdfPage: 23,
    summary: [
      'Empiezan con 120 GT y 3 de infantería ligera de su alineamiento, en una ciudad con castillo.',
      'Suben de nivel con la experiencia, al acabar cada atrición (cada seis turnos, tres meses), y al ganar un duelo contra otro Lord. Los niveles no se pierden.',
    ],
    note: 'La mesa sube a los Lords solos al pasar el turno 6, 12 y 18 de cada año. El Lord que sustituye a otro eliminado (regla Opcional de captura) tiene que esperar seis turnos: eso llega con la captura.',
  },
  {
    id: '5b',
    label: 'Regla 5b',
    title: 'Los Wizards',
    page: 5,
    pdfPage: 23,
    summary: [
      'Empiezan con 75 GT y 2 de ballesteros de su alineamiento, en una ciudad con castillo.',
      'Suben de nivel estudiando cuatro turnos seguidos en una ciudad o en unas ruinas, sin combatir ni contratar, o al ganar un duelo mágico.',
    ],
    note: 'La mesa cuenta los cuatro turnos desde que el jugador pulsa "Estudiar", con el Wizard quieto. Moverlo o meterlo en un duelo interrumpe el estudio; que no contrate mientras estudia lo vigila el jugador, porque el reglamento no dice qué líder paga cada contratación.',
  },
  {
    id: '5c',
    label: 'Reglas 5c y 20',
    title: 'Alineamientos',
    page: 6,
    pdfPage: 24,
    summary: [
      'Orden, Neutralidad o Caos. Se elige al empezar y no se cambia en toda la partida.',
      'El alineamiento decide qué tropas se pueden contratar y qué objetos mágicos se pueden usar. Las alianzas, en cambio, son libres.',
    ],
  },
  {
    id: '6',
    label: 'Regla 6',
    title: 'Talentos de Oro',
    page: 6,
    pdfPage: 24,
    summary: [
      'Los GT son el dinero del juego. Se apuntan en la pista de tres filas: centenas, decenas y unidades.',
      'Se gastan sobre todo en contratar tropas y se ganan con los ingresos de ciudades y pueblos.',
    ],
  },
  {
    id: '7',
    label: 'Regla 7',
    title: 'Movimiento',
    page: 7,
    pdfPage: 25,
    summary: [
      'En la fase de movimiento se mueven las fichas que se quiera, hex a hex, gastando puntos de movimiento según el terreno.',
      'Nunca se entra en un hex con fichas de otro jugador, y el movimiento va siempre antes del combate. Moverse no obliga a atacar.',
    ],
  },
  {
    id: '7a.2',
    label: 'Regla 7a.2',
    title: 'Apilamiento',
    page: 8,
    pdfPage: 26,
    summary: [
      'Puedes juntar en un hex todas las fichas propias que quieras. Dentro de un castillo caben cinco.',
      'Tus fichas no pueden compartir hex con las de otro jugador.',
    ],
  },
  {
    id: '7c',
    label: 'Regla 7c',
    title: 'Movimiento por mar',
    page: 10,
    pdfPage: 28,
    summary: [
      'Una flota de transporte (0-4-16) lleva fichas de puerto a puerto: 1 MP por hex de mar, lago o costa, y 1 MP por lado de río. No pasa de donde nace un río.',
      'Embarcar cuesta 1 GT por ficha; se embarca y se desembarca solo en un puerto (una ciudad en la costa o en un río), con la flota y las fichas en el puerto al empezar el turno, y gasta todo el movimiento de las dos. No se embarca y desembarca el mismo turno.',
      'Las fichas embarcadas van con la flota. Una flota defiende con 4, y si cae, caen con ella las fichas que lleva.',
    ],
    note: 'La mesa lleva los ríos tal como están dibujados: un río acaba donde acaba su dibujo, que es donde nace (la "X" del mapa). Una flota no cruza Wasserton ni Pelendior si las controla otro jugador. Los puertos salen del mapa de terreno: 22 de las 28 ciudades están en la costa o en un río.',
  },
  {
    id: '7d',
    label: 'Regla 7d',
    title: 'Movimiento por aire',
    page: 12,
    pdfPage: 30,
    summary: [
      'Rocs, narques, skorres y dragones solo vuelan: 1 MP por hex sea cual sea el terreno. Empiezan y acaban en tierra, y pasan por encima de fichas enemigas sin poder parar en ellas.',
      'Un roc, un narque o un skorre lleva una ficha de su jugador (hombres, elfos, orcos o un líder) hasta siete hexes. Tienen que empezar el turno en el mismo hex, y los dos gastan todo su movimiento. No llevan a otros transportadores ni dragones.',
    ],
    note: 'Para llevar una ficha por aire, arrastra juntos al transportador y a la ficha, sin mover antes ninguno de los dos: la mesa lo entiende como un transporte.',
  },
  {
    id: '8',
    label: 'Regla 8',
    title: 'Combate',
    page: 12,
    pdfPage: 30,
    summary: [
      'Después de mover se puede atacar a hexes vecinos. Se suma el ataque de todos los atacantes y la defensa de todos los defensores.',
      'La diferencia da la columna de la tabla de combate y un dado da las bajas de cada bando. El terreno desplaza la columna a favor del defensor.',
    ],
  },
  {
    id: '8c',
    label: 'Regla 8c',
    title: 'Bajas y retirada',
    page: 14,
    pdfPage: 32,
    summary: [
      'Cada bando elige qué fichas pierde. El combate sigue hasta que un bando se retira o desaparece.',
      'Tras la primera ronda, un bando puede intentar retirarse sacando 1 o 2 en un dado, y se aleja de uno a tres hexes.',
    ],
    note: 'Esta regla dice que, si se retiran los dos, primero lo hace el defensor; la hoja de la tabla de combate dice que el atacante. La mesa sigue la regla: el atacante declara primero, si los dos quieren irse la batalla acaba sin tirar, se retira antes el defensor y el atacante no puede entrar en el hex que deja.',
  },
  {
    id: '8f',
    label: 'Reglas 8f a 8h',
    title: 'Duelos de líderes',
    page: 15,
    pdfPage: 33,
    summary: [
      'Al empezar una batalla, si hay líderes, cada bando anuncia el nivel del suyo. Primero Lord contra Lord y luego Wizard contra Wizard: el nivel del defensor se resta al del atacante, y el atacante tira un dado en la tabla.',
      'Con varios Lords o Wizards cuenta el de más nivel. Contra unidades sin líder, o contra el otro tipo de líder, solo cuenta su nivel: el otro vale 0. Cada bando pierde las fichas que diga la tabla, a su elección.',
      'Un asterisco sube un nivel al líder de ese bando, solo si enfrente hay algún líder. Los niveles no se pierden. En Wizard contra Wizard, R y L desplazan la tabla de combate de esa batalla a la derecha o a la izquierda.',
    ],
    note: 'El reglamento dice que el duelo va "tras anunciar el combate" y no lo repite en cada ronda: la mesa lo hace una vez, antes de la primera. Los líderes no cuentan como fichas de baja; si no hay tantas fichas como pide la tabla, caen todas (8c.3). La hoja de Lord contra Lord termina diciendo que un Wizard que usa magia no sube de nivel, aunque la tabla lo marque, lo que choca con la regla 5b.1 b: la mesa da el nivel que marca la tabla de Wizard contra Wizard.',
  },
  {
    id: '9',
    label: 'Regla 9',
    title: 'Castillos',
    page: 17,
    pdfPage: 35,
    summary: [
      'Dentro de un castillo caben cinco fichas de combate; los líderes y los objetos no cuentan. Cada ficha de dentro suma 1 a su defensa, y quien ataca un castillo desplaza dos columnas a la izquierda.',
      'Una ciudad la controla quien tiene fichas en la ciudad, no en el castillo. Las fichas de dentro de un castillo no pueden retirarse del combate.',
    ],
    note: 'La mesa distingue las fichas de dentro y de fuera del castillo. Una ciudad con castillo la pueden compartir dos jugadores, uno dentro y otro fuera (9d): con fichas enemigas solo en el castillo se pasa y se para, y quien llega la controla; con una sola en la ciudad, no (9e). La ciudad ataca al castillo y el castillo ataca a la ciudad desde el mismo hex (9f), con la rosquilla si a la vez atacan fichas de fuera (9i). La ciudad que se retira sale del hex; el que está en el castillo no se retira, y quien defiende la ciudad puede retirarse al castillo si es amigo y caben (9g). Al atacar un hex con fichas dentro y fuera, se elige a quién (9h). Con fichas de dos jugadores enemigos en el hex a la vez, la mesa ataca al primero que encuentra.',
  },
  {
    id: '10',
    label: 'Regla 10',
    title: 'Defensas de ciudad',
    page: 19,
    pdfPage: 37,
    summary: [
      'Una ciudad que aún tiene su leyenda no se puede atravesar ni ocupar. Al atacarla se tira un dado: el resultado por el valor de la ciudad da la fuerza de sus defensas, en fichas de 4, 2 y 1.',
      'Si la leyenda es un objeto mágico, se lo queda quien vence a todos los defensores.',
    ],
    note: 'La mesa tira las defensas al declarar el ataque (con todas las fichas disponibles), pone las fichas de 4, 2 y 1 siempre con las mayores posibles, y las trata como el resto de defensores: reciben el +1 de la ciudad y no se retiran. Cuando caen todas, la leyenda se resuelve sola y quien llega con fichas controla la ciudad. Las bajas de las defensas de ciudad van de las más débiles a las más fuertes, como pide la regla 10d: la mesa las propone así y no deja quitar una de 4 si queda una de 2 o de 1.',
  },
  {
    id: '11',
    label: 'Regla 11',
    title: 'Leyendas',
    page: 21,
    pdfPage: 39,
    summary: [
      'Cada ciudad y las dos ruinas tienen una leyenda boca abajo: un monstruo, un objeto mágico o nada.',
      'Al empezar, cada jugador recibe una por ciudad que controla y se queda los objetos; los monstruos y las leyendas en blanco salen de la partida. Después se añaden los tres Anillos de Poder y el resto se reparte por las ciudades neutrales y las ruinas.',
    ],
  },
  {
    id: '12',
    label: 'Regla 12',
    title: 'Conocimiento común',
    page: 22,
    pdfPage: 40,
    summary: [
      'Un objeto mágico descubierto queda boca arriba: todos saben qué es y quién lo tiene.',
      'Los objetos se pueden comprar, vender, regalar, prestar o destruir como acuerden los jugadores.',
    ],
  },
  {
    id: '13',
    label: 'Regla 13',
    title: 'Contratar unidades',
    page: 22,
    pdfPage: 40,
    summary: [
      'Al final del turno se contratan tropas en las ciudades propias, pagando su coste en GT y solo de tu alineamiento.',
      'Las unidades especiales (ents, rocs, trolls, gigantes, dragones…) hay que buscarlas con un líder en el terreno adecuado y una tirada.',
    ],
  },
  {
    id: '13a',
    label: 'Regla 13a',
    title: 'Unidades especiales',
    page: 22,
    pdfPage: 40,
    summary: [
      'Ents, rocs, trolls, skorres, narques, gigantes y dragones no se compran en una ciudad: un líder los busca en el terreno adecuado con un dado y, si salen, los contrata allí mismo; aparecen en su hex.',
      'Ents: bosque, con un 1, y no cuestan nada. Rocs, skorres, narques y gigantes: montaña, con 1 o 2. Trolls: un hex con puente fuera de ciudades y pueblos, con 1 o 2. Dragones: de oro y rojos en montaña, de plata y verdes en bosque, negros en pantano y púrpura en desierto, con 1 o 2.',
      'Un líder intenta un solo tipo por fase de contratación. Un dragón pide 10 GT por lo que salga en un dado, o cualquier objeto mágico, aunque su dueño no pueda usarlo.',
    ],
    note: 'El reglamento solo dice que el dragón desaparece si no se le paga en esa fase. La mesa hace lo mismo con cualquier unidad especial encontrada: o se contrata en ese turno, o se pierde. Aparece en el hex donde esté el líder al contratar.',
  },
  {
    id: '14',
    label: 'Regla 14',
    title: 'Atrición',
    page: 24,
    pdfPage: 42,
    summary: [
      'Al final de los turnos 6, 12 y 18 de cada año, cada jugador pierde una parte de sus tropas según un dado: del 5 % al 30 %.',
      'No cuentan los líderes, las unidades especiales, las flotas de guerra ni lo que va embarcado.',
    ],
    note: 'La atrición va después del combate y antes de cobrar y contratar, como dicen esta regla, la 18 y la de impuestos; la hoja de fases la pone al final. Las tropas recién contratadas no la sufren. La hoja de fases solo la lista hasta el turno 48, y la regla 15 sitúa la del turno 6 en Falcon, aunque ese turno cierra Dove: la mesa sigue la regla 15 (también en el 54) y el calendario calculado.',
  },
  {
    id: '15',
    label: 'Regla 15',
    title: 'Turnos y duración',
    page: 25,
    pdfPage: 43,
    summary: [
      'Dos turnos por mes y nueve meses por año. La partida termina como mucho al acabar el tercer año: 54 turnos.',
      'Antes de empezar se decide el orden de los jugadores, que se mantiene en cada turno.',
      'En un turno cada jugador pasa por todas sus fases —movimiento, leyendas, combate, contratación y atrición— y después empieza el siguiente. Cuando han acabado todos, se pasa de turno (reglas 15a y 15b).',
    ],
    note: 'La mesa tiene dos modos. En consejo marca la fase y el jugador, y avisa si algo no toca ahora, pero deja hacerlo. En árbitro lo hace cumplir: cada orden va en su fase y la hace el jugador al que le toca, la atrición y los ingresos del mes tienen que estar hechos para acabar el turno, y no se pasa de turno hasta que han acabado todos. La retirada, el avance y los duelos son del combate, y la primera ronda no se tira sin los duelos de líderes que toquen (Lord contra Lord primero, cada uno una vez); invocar y construir con objetos son de la contratación, mover con objetos es del movimiento y los pergaminos de control, del combate: no se sale del combate con fichas arrebatadas. El primer turno se contrata antes de mover (regla 18). Lo que no depende de la fase (oro, dados, niveles a mano, objetos, mover las fichas de quien defiende al retirarse) se hace siempre.',
  },
  {
    id: '16',
    label: 'Regla 16',
    title: 'Cómo se gana',
    page: 25,
    pdfPage: 43,
    summary: [
      'La partida acaba antes si solo queda un líder en el mapa, si los líderes que quedan son de un solo jugador o si todos lo acuerdan. Un jugador sin líderes está fuera de la partida.',
      'Si se llega al final, gana quien tenga más niveles; si empatan, más ingresos, después más objetos mágicos de su alineamiento y por último más oro.',
    ],
    note: 'Con varios líderes por jugador, los niveles se suman todos (regla 16a). Un líder que defiende solo cae si le atacan (regla 5a.3). La mesa lleva la tabla de quién ganaría ahora; acabar la partida es una acción, no pasa sola. Al final del turno 54, en consejo se puede acabar cuando se quiera; en árbitro, cuando han acabado todos.',
  },
  {
    id: '17',
    label: 'Regla 17',
    title: 'Ingresos',
    page: 26,
    pdfPage: 44,
    summary: [
      'Cada ciudad y cada pueblo da cada mes tantos GT como su número a quien lo controla.',
      'Se cobra al acabar el mes, es decir, cada dos turnos.',
    ],
    note: 'Se cobra después de la atrición y antes de contratar, como dicen las reglas 14 y 18. La hoja de fases cobra y contrata antes de la atrición: la mesa sigue el texto.',
  },
  {
    id: '18',
    label: 'Regla 18',
    title: 'Cuándo se cobra',
    page: 27,
    pdfPage: 45,
    summary: [
      'Después de la atrición, cada jugador cobra los GT de las ciudades y pueblos que controla, y los usa para pagar tropas o los guarda.',
      'En el primer turno se puede contratar antes de mover, con el tesoro inicial de 120 GT del Lord y 75 del Wizard; es la única vez que se contrata antes del movimiento.',
    ],
    note: 'Los ingresos de un mes que no se cobra no se acumulan: la mesa los cobra una vez, al acabar el mes.',
  },
  {
    id: '19',
    label: 'Regla 19',
    title: 'Diplomacia',
    page: 27,
    pdfPage: 45,
    summary: [
      'Se puede pactar con cualquiera, incluso con el alineamiento contrario, y conviene hablar antes de cada turno.',
      'Ningún pacto obliga: se puede prestar oro, comerciar con objetos y romper alianzas.',
    ],
  },
  {
    id: '21',
    label: 'Regla 21',
    title: 'Objetos mágicos',
    page: 28,
    pdfPage: 46,
    summary: [
      'Hay siete categorías: espadas, cuernos y tambores, anillos y joyas, túnicas, pergaminos, Magia y Anillos de Poder. La ficha dice la categoría y el alineamiento; un dado en la tabla de objetos dice cuál es.',
      'Solo los usa un líder de su mismo alineamiento; los de Magia, cualquier Wizard. Un líder usa un objeto por ronda de combate. Si muere quien lo lleva, el objeto pasa a quien lo venció.',
      'Al usarlo se tira su eficacia: de 1 a 3 funciona, 4 y 5 no hace nada y 6 se vuelve contra quien lo usa, como si lo usara el líder enemigo.',
    ],
    note: 'La mesa aplica en combate los objetos que cambian una batalla: suman niveles a un líder (túnicas, anillos y Anillo de Poder, por sí solos en los duelos), restan o suman fuerza a las fichas, dejan las fichas de un tipo en 1 (perdiciones), desplazan la columna, tiran por las fichas enemigas (cuernos, tambores y varitas), bajan el nivel de un líder (Bastón de Golpear) o detienen la batalla (Laúd de las Tormentas). El Sombrero Antimagia anula, mientras su líder esté en la batalla, todos los objetos del enemigo, incluidos los niveles de las túnicas y los anillos, pero no el combate mágico: los duelos se hacen igual. El Cuerno del Pánico tira un dado por todo el bando al que apunta y, con un 1, sus fichas se retiran de uno a tres hexes; lo anula un Cuerno de la Inspiración del bando al que apunta, y las fichas del castillo, las defensas de ciudad y los monstruos no se retiran. El Anillo de Poder se puede usar para que el Lord cuente como Wizard de nivel 3 en el duelo de Wizards, o el Wizard como Lord de nivel 3 en el de Lords; ese Wizard no hace entonces el duelo de Wizards, y quien lo usa así no sube de nivel. Fuera de la batalla, la mesa lleva invocar (cuernos, Pergamino de la Invocación y Anillo del Djinn), construir castillos con el pergamino, leer los pergaminos de control (antes de la primera ronda; la ficha arrebatada se quita al acabar el combate) y los objetos que dan más movimiento, vuelo o viaje por mar. También lleva la Poción de Poder (se bebe con 1 a 3 y vale como un Anillo de Poder en el próximo duelo; con un 6 baja al líder a nivel 1), la Jarra de los Elementales (una ficha 10-14 con el líder que solo cae en el combate mágico), el Anillo de la Riqueza (10 GT por turno), los Anillos del Constructor de Puentes (sin ventaja del río para quien defiende) y de Murallas (un castillo provisional para cinco fichas), la Túnica de los Barcos (lleva gratis por agua a toda la pila) y las guardias de roc y de halcón de las Túnicas de las Águilas y los Halcones. La Túnica de los Ojos explora una ciudad sin tirar, y la Túnica de la Astucia y el Anillo del Carisma suman 7 niveles al regatear (reglas 3 y 5 del Avanzado); la Túnica y el Anillo del Conocimiento (crear objetos) esperan a las Opcionales. Los objetos son del jugador, no de una ficha: los usa cualquier líder suyo que pueda usarlos; los de movimiento se asignan cada turno a un líder. Se interpreta que la Bola de Cristal suma 2 niveles de combate mágico a su Wizard, y que la eficacia de la hoja MIT (1 a 3 funciona, 4 y 5 no hace nada, 6 se vuelve contra quien lo usa) vale también para invocar, construir y leer pergaminos; los de movimiento, el Sombrero Antimagia y los que suman niveles no la tiran.',
  },
  {
    id: '22',
    label: 'Regla 22',
    title: 'Monstruos',
    page: 30,
    pdfPage: 48,
    summary: [
      'Un monstruo descubierto defiende su ciudad junto a las defensas de la ciudad. Su letra dice qué es en la tabla de monstruos.',
      'Los líderes locales (C, D, H, M y N) tiran un dado para saber si son Lord o Wizard y otro para su nivel, y no salen de la ciudad.',
    ],
    note: 'La mesa pone al monstruo como una ficha con su fuerza impresa (los "dos dragones" o "dos trolls" son una sola ficha) y apunta el tipo y el nivel del líder local. El líder local entra en los duelos con su tipo y su nivel como cualquier otro líder, y sube de nivel si el asterisco se lo da; la ficha sigue sin salir de su ciudad.',
  },
  {
    id: 'mit',
    label: 'Hoja MIT',
    title: 'Tabla de objetos mágicos',
    page: null,
    pdfPage: 71,
    summary: [
      'Para cada categoría y alineamiento, un dado del 1 al 6 dice qué objeto es. En la categoría Magia no puede haber dos iguales: si sale uno que ya tiene alguien, se vuelve a tirar.',
      'Los Anillos de Poder no se tiran: hay uno por alineamiento.',
    ],
  },
  {
    id: '23',
    label: 'Regla 23',
    title: 'Cómo empezar',
    page: 30,
    pdfPage: 48,
    summary: [
      'Con 2 a 5 jugadores, cada uno tira por un imperio (un grupo de ciudades con capital y castillo) y lleva un Lord y un Wizard. Con 6, cada uno recibe solo la capital.',
      'Antes del primer movimiento se contrata con el tesoro inicial, y cada jugador recibe una leyenda por cada ciudad que controla.',
    ],
    note: 'En esta mesa la partida de estreno es Delvor (Orden) contra Lavidian (Caos). Con *Partida nueva* en el panel *Partida* se juega de dos a seis: cada jugador pone su nombre, su alineamiento y su imperio (o se sortean), y las filas van en el orden de juego. Los castillos, las ciudades y el reparto de leyendas los hace la mesa al empezar.',
  },
  {
    id: 'crt',
    label: 'Hoja de combate',
    title: 'Tabla de combate (CRT)',
    page: null,
    pdfPage: 82,
    summary: [
      'Suma el ataque de todos los atacantes y resta la defensa de todos los defensores: la diferencia da la columna. El terreno, la ciudad, el castillo y el río la mueven a la izquierda. Tira un dado: a la izquierda de la barra, las fichas que pierde el atacante; a la derecha, las del defensor. Cada bando elige cuáles.',
    ],
    note: 'La hoja dice que, si los dos bandos se retiran, primero lo hace el atacante; la regla 8c2.1 dice que el defensor. La mesa sigue la regla.',
    table: 'crt',
  },
  {
    id: 'lvl',
    label: 'Hoja LvL',
    title: 'Lord contra Lord',
    page: null,
    pdfPage: 79,
    summary: [
      'Filas: nivel del atacante menos el del defensor. Columnas: el dado. A la izquierda de la barra, las fichas que pierde el atacante; a la derecha, las del defensor. El asterisco sube un nivel al Lord de ese lado.',
    ],
    note: 'El OCR del reglamento descuadra esta tabla: la de la mesa está transcrita de la imagen.',
    table: 'lvl',
  },
  {
    id: 'wvw',
    label: 'Hoja WvW',
    title: 'Wizard contra Wizard',
    page: null,
    pdfPage: 78,
    summary: [
      'Como la de Lord contra Lord, pero con resultados R y L: desplazan la tabla de combate normal a la derecha (a favor del atacante) o a la izquierda (a favor del defensor). Con R, el asterisco sube al Wizard atacante; con L, al defensor.',
    ],
    table: 'wvw',
  },
  {
    id: 'tec',
    label: 'Hoja de terreno',
    title: 'Tabla de efectos del terreno (TEC)',
    page: null,
    pdfPage: 83,
    summary: [
      'Coste en MP de entrar en cada terreno y ventaja del defensor. Las carreteras y caminos solo cuentan si se viene por ellos; para el combate cuenta el terreno de fondo.',
    ],
    note: 'Para el río, la tabla pone "+3" de defensa, pero la regla 8e.2 y su ejemplo dan una columna a la izquierda: la mesa sigue la regla. El pantano cuesta 3 "a lo que no es caballería": la caballería no entra, porque la regla de nieve (7c) solo la deja pisar pantano helado.',
    table: 'tec',
  },
  {
    id: 'tax',
    label: 'Avanzado, regla 1',
    title: 'Impuestos',
    page: 33,
    pdfPage: 51,
    summary: [
      'Al acabar el mes, después de la atrición y antes de contratar, un jugador puede cobrar el doble o el triple de GT a una ciudad propia. Tiene que decir cuál de los dos antes de tirar el dado, y tira en la columna de x2 o de x3 de la tabla.',
      'Un x2 o un x3 da dos o tres veces el valor de la ciudad; un x1 da lo normal y un x0 no da nada. Si el resultado lleva asterisco, la ciudad se rebela. Los GT cobrados son del jugador aunque haya rebelión.',
      'Una ciudad se cobra una sola vez por mes, y no se vuelve a cobrar el doble al mes siguiente para sumar cuatro veces: cada mes se parte del valor normal. Un pueblo no se cobra doble ni triple. No se cobran impuestos una vez cobrados los ingresos.',
    ],
    note: 'La mesa pone los impuestos en una fase propia, "Impuestos", entre la atrición y la contratación, solo en los turnos que acaban el mes, que es cuando se cobran los ingresos. La hoja de la tabla se ha transcrito de la imagen.',
  },
  {
    id: 'reb',
    label: 'Avanzado, regla 2',
    title: 'Rebelión',
    page: 34,
    pdfPage: 52,
    summary: [
      'Con un asterisco en la tabla, el jugador tira un dado: el dado por el valor de la ciudad es la fuerza de las tropas rebeldes, que son fichas de defensa de ciudad (las de 4 primero, y las de 1 y 2 las primeras en caer). Aparecen en la ciudad.',
      'Si no hay fichas en el hex, los rebeldes toman la ciudad: nadie entra ni pasa por ella y su dueño no cobra de ella hasta que la recupera. Con castillo y sin fichas, la rebelde más fuerte se pone bajo el castillo.',
      'Si hay guarnición, combate: se compara la diferencia de la guarnición contra los rebeldes y la de los rebeldes contra la guarnición, y ataca la mayor (con empate, la guarnición). La guarnición puede refugiarse en el castillo, hasta cinco fichas. Los rebeldes no se retiran y el terreno de la ciudad no cuenta, salvo que, con toda la guarnición en el castillo, los rebeldes reciben la ventaja de la ciudad.',
      'Una ciudad rebelde se ataca desde fuera como con fichas enemigas normales: no se tira el dado de las defensas.',
    ],
    note: 'Si las dos diferencias son negativas, nadie puede atacar y el dueño de la guarnición decide si ataca igualmente: la mesa le deja elegir. El ataque "en rosquilla" contra rebeldes no está hecho todavía.',
  },
  {
    id: 'tt',
    label: 'Hoja de impuestos',
    title: 'Tabla de impuestos y rebeliones',
    page: null,
    pdfPage: 80,
    summary: [
      'Por dado: lo que se cobra al declarar el doble (x2) o el triple (x3). El asterisco significa que hay rebelión. Un x1 es el valor normal de la ciudad y un x0, nada.',
    ],
    table: 'tax',
  },
  {
    id: 'nav',
    label: 'Avanzado, regla 6',
    title: 'Flotas de guerra y combate naval',
    page: 37,
    pdfPage: 55,
    summary: [
      'Una flota de guerra cuesta 20 GT, se construye en un puerto y se queda en el mapa hasta que la destruyen: no sufre la atrición ni cuenta para ella. No lleva fichas, no hace de balsa y no ataca fichas de tierra ni de aire. Tierra y aire sí la atacan si está en la costa o en un río: defiende con 4 y sin bonos de terreno.',
      'En su turno, una flota de guerra ataca a las flotas enemigas de su mismo hex. Contra otra flota de guerra tira un dado: con un 1 la destruye. Contra los transportes, el dado son las fichas que se pierden: las elige su dueño, y si el golpe es de tantas fichas como lleva o más, la flota se hunde con todo. Hasta que no quedan flotas de guerra enemigas no se atacan sus transportes.',
      'Si las dos partes tienen flotas de guerra, el combate es simultáneo: las enemigas también tiran, aunque caigan en ese mismo combate. Una flota de guerra no ataca más de una vez por turno. En el Avanzado se desembarca en cualquier tierra y no solo en puertos, pero no en una ciudad que guarda su leyenda, y en una con fichas enemigas solo si tiene castillo y están todas dentro.',
    ],
    note: 'La mesa no obliga a combatir cuando una flota entra en el hex de otra (regla 6c.2): se hace al atacar. Una flota que responde al ataque cuenta como que ha atacado ese turno, porque el reglamento dice que no se ataca más de una vez por turno. Los transbordadores de la regla 6d (transportes que hacen de puente) no están en la mesa.',
  },
  {
    id: 'bar',
    label: 'Avanzado, regla 3',
    title: 'Regatear con una ciudad',
    page: 36,
    pdfPage: 54,
    summary: [
      'En el Avanzado no hace falta atacar una ciudad para tenerla. Un líder junto a ella anuncia que regatea y tira un dado, en la fase de leyendas, después de mover y antes de combatir. Antes se sabe la fuerza de las defensas (el dado por el valor de la ciudad), sin atacarlas. El dado se cruza con el nivel del líder en la tabla.',
      'Una j: la ciudad se une. El líder entra con su pila, la ciudad es suya (con sus ingresos) y sus defensas se quedan, ahora como fichas del jugador. Un número: el líder paga las veces que diga la tabla la fuerza de las defensas, entra y las defensas desaparecen. Con un 6, no hay trato: nunca más con esa ciudad, para ese jugador.',
      'Un líder regatea una vez por turno; con una ciudad no se regatea y se ataca el mismo turno, ni se regatea el turno siguiente a haberlo hecho. Con dos líderes que quieren regatear, regatea el de más nivel. Con ciudades con monstruos no se regatea nunca. La Túnica de la Astucia y el Anillo del Carisma suman 7 niveles cada uno.',
    ],
    note: 'La mesa redondea hacia arriba lo que se paga cuando sale una fracción (el reglamento no lo dice) y, si el jugador no tiene con qué pagar, el trato no se cierra y el regateo cuenta igual. Un monstruo escondido hace que no haya trato sin descubrirlo. Si las defensas ya habían salido (al explorar), se regatea con esas fichas y no con otra tirada. Las defensas que se quedan con el jugador pueden sufrir atrición, como dice la regla 3a.1.',
    table: 'bargain',
  },
  {
    id: 'bt',
    label: 'Hoja de regateo',
    title: 'Tabla de regateo',
    page: null,
    pdfPage: 80,
    summary: [
      'Por dado (filas) y nivel del líder (columnas): j si la ciudad se une, o las veces que se paga la fuerza de sus defensas. Con un 6 no hay trato. El nivel pasa de 12 como 12.',
    ],
    table: 'bargain',
  },
  {
    id: 'sc',
    label: 'Avanzado, regla 5',
    title: 'Explorar una ciudad',
    page: 37,
    pdfPage: 55,
    summary: [
      'En el Avanzado cualquier ficha puede enterarse de lo que guarda una ciudad: al acabar su movimiento, junto a ella, tira un dado y con un 1 salen las defensas y se mira la leyenda. Con cualquier otro número, nada. Si la leyenda es un monstruo, no ataca al explorador.',
      'Una ciudad se explora una sola vez por turno, y no se explora y se ataca (ni se regatea) el mismo turno. La Túnica de los Ojos explora sin tirar, pero solo la usa un líder junto a la ciudad.',
      'Quien explora puede mirar la leyenda debajo de su ficha sin enseñársela a nadie: es lo que el reglamento llama espiar. La leyenda sigue boca abajo hasta que alguien conquista la ciudad.',
    ],
    note: 'La mesa deja las defensas sobre la ciudad a la vista de todos, y apunta quién ha mirado la leyenda: el botón de mirar en secreto está en el inspector de la ciudad.',
  },
  {
    id: 'terr',
    label: 'Avanzado, regla 4',
    title: 'Contratar por territorios',
    page: 37,
    pdfPage: 55,
    summary: [
      'En el Avanzado, orcos, elfos y enanos solo se contratan en ciertas ciudades, que sirven de depósito. Los hombres se contratan en cualquier ciudad que controles, como en el Básico.',
      'Orcos: Zestrad, Mukten, Bork y Xlmek. Elfos: Gesmarth, Staberstar, Tenmor y Asgarth. Enanos: Welkton, Adenburg, Illbridge y Egmar.',
    ],
  },
  {
    id: 'fases',
    label: 'Hoja de fases',
    title: 'Orden de las fases del turno',
    page: null,
    pdfPage: 76,
    summary: [
      'Movimiento (por tierra, mar y aire), investigación de leyendas y combate (objetos mágicos, duelos de Wizards y de Lords, combate normal, retirada y avance).',
      'Después, cada tres meses, atrición. Luego ingresos al acabar el mes, contratación y colocación de las tropas contratadas.',
    ],
    note: 'La hoja pone la atrición al final del turno, pero las reglas 14 y 18 la ponen después del combate y antes de cobrar y contratar. La mesa sigue las reglas.',
  },
];

const BY_ID = new Map(RULES.map((r) => [r.id, r]));

export const ALL_RULES: readonly RuleRef[] = RULES;

/** La regla con ese identificador, o undefined si no existe. */
export const findRule = (id: string): RuleRef | undefined => BY_ID.get(id);

export function rule(id: string): RuleRef {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Regla desconocida: ${id}`);
  return found;
}

/** En GitHub Pages (base ≠ "/") el PDF no se publica por derechos. */
export const rulebookPublished = (): boolean => import.meta.env.BASE_URL === '/';

const GUIDE_URL = 'https://github.com/JoseValverde/Lords-Wizards/blob/main/docs/guia-de-juego.md';

/** Enlace al reglamento escaneado en su página (lo sirve Vite, ver vite.config.ts); donde no se publica, a la guía en castellano. */
export const rulebookUrl = (r: RuleRef): string =>
  rulebookPublished() ? `${import.meta.env.BASE_URL}reglamento.pdf#page=${r.pdfPage}` : GUIDE_URL;
