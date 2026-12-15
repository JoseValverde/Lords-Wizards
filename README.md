# Lords & Wizards

## Cómo arrancarlo en tu Mac

Abre la Terminal y pega esto, línea a línea:

```bash
cd "/Users/josevalverde/Documents/Creatividad/001 El Pozo/App Wargame Lords-&-Wizards-[1977]"
```

```bash
source ~/.nvm/nvm.sh && nvm use
```

```bash
npm run dev
```

Vite dice en la Terminal en qué dirección está (normalmente <http://localhost:5173/>): ábrela en el navegador. Se para con `Ctrl+C`.

- **Por qué el `nvm use`:** la Terminal trae Node 16 y la mesa pide Node 22 o más; `nvm use` lee el `.nvmrc` y pone el 24. Hay que hacerlo en cada Terminal nueva. Sin él, `npm run dev` y las pruebas fallan al arrancar.
- **La primera vez**, o si no existe la carpeta `node_modules`, antes de `npm run dev` ejecuta `npm install`.
- **La partida se guarda sola** en ese navegador, así que al volver a abrir la dirección sigues donde lo dejaste.
- **Comprobar que todo va bien:** `npm test` pasa las pruebas y `npm run typecheck` revisa los tipos.
- **Si dice que el puerto 5173 está ocupado,** ya hay otra mesa abierta en otra Terminal: ciérrala con `Ctrl+C` o usa esa misma pestaña.

Webapp para jugar a *Lords & Wizards* (Adam L. Gruen, Fantasy Games Unlimited, 1977). La idea y el plan viven en Confluence, en el espacio "Pozo ciego": páginas *Ideación* y *Desarrollo*.

Uso personal y entre amigos. El reglamento, el arte y el mapa son de sus autores.

Para empezar rápido, mira las [instrucciones con capturas](docs/instrucciones.md). Para jugar, lee la [guía de juego](docs/guia-de-juego.md): qué hace la mesa por ti, cómo se mueven las fichas y cómo se juega a distancia.

## Estructura

```
packages/engine/     motor de reglas: puro, sin interfaz
  src/hex.ts         coordenadas axiales, vecinos, distancias, hex ↔ píxel
  src/rng.ts         dado con semilla (sfc32), serializable
  src/calendar.ts    3 años × 18 turnos, meses élficos, atrición
  src/state.ts       estado de partida
  src/events.ts      eventos (lo que pasó) y órdenes (lo que se pide)
  src/game.ts        validar, aplicar, reproducir y deshacer
  src/units.ts       catálogo de unidades (tabla de costes del reglamento)
  src/stacks.ts      pilas de fichas por hex
  src/file.ts        fichero de partida: guardar, leer y comprobar
  src/legends.ts     leyendas: monstruos, tabla de objetos mágicos y mezcla de la caja
  src/deal.ts        reparto de leyendas e identificación de objetos con el dado
  src/combat.ts      tabla de combate (CRT)
  src/terrain.ts     tabla de efectos del terreno (TEC): coste de mover y ventaja del defensor
  src/movement.ts    terreno del mapa y alcance de una pila en el turno (regla 7)
  src/battle.ts      batalla: fuerzas, columna, bajas y hexes de retirada (regla 8)
  src/places.ts      ciudades, pueblos y ruinas con su hex, valor e imperio
  src/economy.ts     atrición, ingresos, contratación y unidades especiales (reglas 13, 14, 17 y 18)
  src/cities.ts      castillos (dentro y fuera), defensas de ciudad y monstruos de leyenda (reglas 9, 10 y 22)
  src/items.ts       objetos mágicos en combate: niveles, perdiciones, fuerza, columna, bajas por dado (reglas 8i y 21)
  src/flow.ts        modo de la mesa (consejo o árbitro), turno de cada jugador, fases y cómo se gana (reglas 15 y 16)
  src/transport.ts   mar y aire: puertos, embarcar y desembarcar con una flota, transporte por aire (reglas 7c y 7d)
  src/world.ts       el mapa del mundo para las órdenes que dependen de dónde está algo
  src/leaders.ts     niveles, duelos de Lord contra Lord y de Wizard contra Wizard, experiencia y estudio (reglas 5, 8f a 8h y 23g a 23i)
  test/              pruebas con Vitest
packages/web/        mesa digital (Vite + React)
  src/viewport.ts    zoom y desplazamiento (cálculo puro)
  src/mapArt.ts      el mapa en vector, dibujado desde data/map
  src/MapView.tsx    mapa, gestos y fichas que encajan en los hexes
  src/Counter.tsx    fichas y pilas en SVG
  src/muestras.tsx   hoja de muestras del estilo (muestras.html, solo en desarrollo)
  src/panels/        inspector, combate, economía, turnos, dados, Talentos de Oro, objetos mágicos, partida y registro
  src/Markers.tsx    castillos y fichas de leyenda en el mapa
  src/scenario.ts    preparación de la partida (estreno de dos o de dos a seis jugadores)
  src/storage.ts     partidas guardadas en el navegador y descarga del fichero
  src/log.ts         registro: cada orden contada en español, con sus reglas
  src/rules.ts       referencias de reglas: resúmenes propios y página del reglamento
  src/RuleWindows.tsx  ventanas flotantes de reglas
  src/Tables.tsx     tablas de combate y de terreno para las ventanas
  src/help.ts        textos del modo ayuda
  src/HelpLayer.tsx  ficha de ayuda que sale al dejar el puntero sobre algo
  src/battleFlow.ts  curso de una batalla en la mesa: rondas, bajas, retirada y avance
  src/economyFlow.ts lo que falta de la economía en el turno, para el panel de fases
  src/App.tsx        barra superior, paneles y mesa inicial
data/map/grid.json   cuadrícula del mapa girado y recortado (generado)
data/map/places.json ciudades, pueblos y ruinas con su hex, valor e imperio
data/map/terrain.json terreno de cada hex, ríos, carreteras, caminos y acantilados (generado)
data/map/terrain-fixes.json correcciones a mano del terreno y los caminos
docs/calibracion/    imágenes para comprobar la calibración (generadas)
tools/               herramientas de preparación de datos (Python)
documentacion/       reglamento, mapa escaneado y fotos originales
```

## Motor

Cada orden (`joinPlayer`, `placeUnit`, `rollDice`…) se valida contra el estado y se convierte en eventos. El historial de eventos es la partida: el estado se reconstruye aplicándolos en orden, así que guardar es guardar el historial, y deshacer es quitar las últimas órdenes y reconstruir.

El estado del dado va dentro del estado de partida. Por eso una tirada deshecha sale igual al repetirla, y cada evento `DiceRolled` lleva apuntados los valores que salieron.

El motor es una mesa con las reglas que han ido llegando por bloques en la Fase 3: movimiento, combate, economía, ciudades y líderes. Cada ficha que llega a un hex se pone encima de la pila, y `moveUnits` mueve varias fichas de un hex como una sola orden.

**Ciudades** (`cities.ts`, `battle.ts`): cada ficha está dentro o fuera del castillo de su hex (`setCastle`; caben cinco de combate, los líderes aparte). Atacar una ciudad con leyenda (`attackCity`) tira dentro del motor el dado de las defensas, descubre la leyenda y pone las fichas de defensa de 4, 2 y 1, y el monstruo como una ficha con su fuerza impresa; si es un líder local, tira también su tipo y su nivel. Quien acaba un movimiento en una ciudad o pueblo sin leyenda ni enemigos pasa a controlarlo, sin orden aparte. `battleOdds` calcula el combate con las fichas de dentro y de fuera, el +1 que no recibe el monstruo y la elección entre atacar la ciudad o todo el hex (regla 9h).

**Ciudades compartidas** (`cities.ts`, `battle.ts`): una ciudad con castillo puede tener fichas de dos jugadores si uno está dentro del castillo y el otro en la ciudad (reglas 9d y 9e). `sharableHex` dice si un jugador puede pasar por un hex con fichas enemigas solo en el castillo (`blockedFor` lo respeta) y quien llega con fichas a la ciudad la conquista aunque el enemigo siga en el castillo. `canAttackFrom` deja atacar también desde el mismo hex, las fichas de la ciudad al castillo y las del castillo a la ciudad (regla 9f); `battleOdds` ataca a todo lo de enfrente, con el +1 y las dos columnas del castillo o el +1 y la columna de la ciudad, y calcula la rosquilla (9i) cuando a la vez atacan fichas de fuera (`inside` y `doughnut` en el resultado, y `against` para elegir contra qué jugador si hay dos). `cityDefenseLossProblem` y `weakestDefenses` llevan el orden de bajas de las defensas de ciudad (10d). Un movimiento no mezcla fichas de dos jugadores.

**Economía** (`economy.ts`, órdenes en `game.ts`): quién controla cada ciudad y pueblo vive en el estado (`control`, orden `setControl`). Los ingresos (`collectIncome`) suman el valor de lo que controla un jugador y solo se cobran al acabar el mes, una vez. La atrición (`rollAttrition` y `applyAttrition`) tira el dado dentro del motor y exige quitar exactamente las fichas que dice, solo de tropas que cuentan. Contratar (`hireUnits`) cobra el coste en una ciudad propia; las unidades especiales (`searchSpecial`, `rollDragonPrice` y `hireSpecial`) las busca un líder, una vez por turno. Al importar un fichero se rehacen el dado y los ingresos, así que un fichero con lo uno o lo otro retocado se rechaza.

**Líderes** (`leaders.ts`, órdenes en `game.ts`): cada Lord y cada Wizard lleva su nivel en la ficha (sin él, es de nivel 1, así que las partidas anteriores siguen valiendo). `fightLeaders` tira el duelo de Lord contra Lord o de Wizard contra Wizard con los líderes de cada bando: resta los niveles, tira dentro del motor el dado de la tabla (transcrita de la imagen del reglamento, no del OCR), apunta lo que pierde cada bando, los niveles que suben por el asterisco y, en Wizard contra Wizard, las columnas que desplaza la tabla de combate (`battleOdds` las acepta como `leaderShift`). Al acabar cada atrición, `advanceTurn` sube un nivel a cada Lord (23h) y a cada Wizard que cumple cuatro turnos seguidos estudiando (`startStudy`, `stopStudy`; moverse o combatir interrumpe el estudio). `setLevel` corrige un nivel a mano. El líder local de una ciudad lleva su tipo y su nivel en la ficha. Al importar un fichero se rehace el dado de cada duelo y se comprueba quién sube de nivel; una subida de más o a destiempo se rechaza.

**Flujo y victoria** (`flow.ts`, órdenes en `game.ts`): la mesa tiene dos modos (`setMode`): en **consejo** calcula, sugiere y avisa; en **árbitro** hace cumplir el orden. El estado lleva a quién le toca (`turnPlayer`, posición en `playerOrder`) y en qué fase está (`phase`: movimiento, leyendas, combate, atrición en los turnos 6, 12 y 18, contratación, y `done` cuando han acabado todos). `phaseProblem` dice por qué una orden no toca ahora: en árbitro `decide` la rechaza y en consejo la mesa la deja hacer con un aviso. `nextPhase` y `endTurn` avanzan (en árbitro no se sale de la atrición sin haberla hecho, ni se acaba el turno sin cobrar los ingresos del mes), `setPhase` marca la fase a mano solo en consejo, y `advanceTurn` en árbitro espera a que acaben todos. El primer turno se contrata antes de mover. Cómo se gana (regla 16): `standings` ordena por niveles, ingresos, objetos del alineamiento y oro; `endCondition` dice si queda un solo líder, uno solo de los jugadores o se llegó al turno 54; `endGame` cierra la partida (también por voto unánime) y en árbitro deja la mesa quieta. Una partida de antes de los modos es de consejo.

**Mar y aire** (`transport.ts`, `movement.ts`, órdenes en `game.ts`): una flota de transporte va por el mar, los lagos, la costa y los ríos (1 MP por hex o lado de río; el río se acaba donde acaba su dibujo, que es donde nace) y no cruza Wasserton ni Pelendior si las controla otro jugador. `embark` y `debark` meten y sacan fichas de la flota en un puerto (`isPort`: una ciudad en la costa o en un río; `world.ts` carga el terreno del mapa para saberlo): embarcar cuesta 1 GT por ficha, y las dos órdenes gastan todo el movimiento de las fichas y de la flota, y piden la flota y las fichas sin mover. Cada ficha embarcada lleva en el estado la flota que la lleva (`carrier`): se mueve con ella sin gastar MP, no combate ni se puede mover sola, y si cae la flota caen con ella. Una flota en el mar o en un lago no se ataca por tierra; en un puerto defiende sin la ventaja de la ciudad. Las fichas aéreas pasan por encima de fichas enemigas, sin parar en ellas, y un roc, un narque o un skorre con una ficha de su jugador (hombres, elfos, orcos o líderes) la lleva hasta siete hexes: `moveUnits` con esas dos fichas lo reconoce y produce un `AirTransported`.

**Objetos mágicos en combate** (`items.ts`, `useItem` en `game.ts`): los objetos son del jugador, no de una ficha, y los usa cualquier líder suyo que combata y pueda usarlos (regla 20a). Cada objeto con efecto en una batalla tiene el suyo en una tabla por categoría y código de la MIT. Los que suman niveles (túnicas y anillos de Lord o Wizard, el Anillo de Poder, la Bola de Cristal) valen por sí solos en los duelos: `duelBetween` los suma al nivel de cada líder y el duelo apunta el nivel con objetos. El resto se usa con `useItem`: el motor tira el dado de eficacia de la hoja MIT (1 a 3 funciona, 4 y 5 nada, 6 se vuelve contra quien lo usa) y, en los cuernos, tambores y varitas, un dado por ficha enemiga (o propia, si se pervierte); los monstruos no caen por magia, y solo el Tambor del Terremoto tira también por los líderes. El Bastón de Golpear tira por el líder enemigo de más nivel y, con un 1, lo baja a nivel 1. Lo que cambia la fuerza (espadas, túnicas de hielo y fuego, cuernos del valor y del miedo, perdiciones) o la columna (capas) entra en `battleOdds` como `items` para esa ronda. Al importar un fichero se rehacen los dados de cada uso y se comprueban los niveles de los duelos; una tirada retocada se rechaza.

**Rondas y duelos en árbitro** (`rollRound`, `fightLeaders`, `state.battles`): una ronda de combate es una orden del motor (`rollRound`, que tira el mismo dado que `rollDice` y apunta la ronda en el evento); el estado guarda por hex la última batalla (turno, atacante, rondas y duelos hechos). En árbitro la ronda 1 no se tira mientras falte algún duelo de líderes (`pendingDuels`: Lord contra Lord antes que Wizard contra Wizard, cada uno una vez, solo con la batalla sin empezar). En consejo calcula y deja hacer.

**Sombrero Antimagia, Cuerno del Pánico y Anillo de Poder** (`items.ts`, `leaders.ts`): `antimagicOf` dice si un bando lleva un Sombrero Antimagia; con él, `levelBonus` no suma y `itemUseProblem` no deja usar objetos. El Cuerno del Pánico (`panic`) tira la eficacia y un solo dado para todo el bando (`ItemUsed.panic`), salvo que `hasInspiration` lo anule (`ItemUsed.negated`). La opción del Anillo de Poder (`ringProblem`, `fightLeaders` con `power`) hace que un líder cuente como del otro tipo con nivel 3 (`POWER_RING_LEVEL`); el Wizard que cuenta como Lord queda fuera del duelo de Wizards (`BattleRecord.asLord`). Al importar un fichero se rehacen todos los dados y se comprueba que quien usa el anillo lo lleva.

**Cierre de los objetos** (`items.ts`, `battle.ts`, `game.ts`): la Poción de Poder (`potion`, `Unit.potion`) se gasta al beberla y vale como un Anillo de Poder en el siguiente duelo; los Elementales de la Jarra son una ficha `elementals` con `Unit.immune`, que solo cae con `removeUnits` con `duel` (y entonces la jarra se quita); las guardias (`eagle-guard`, `hawk-guard`) llevan `guardOf` y se van en `TurnAdvanced`; la Túnica de los Barcos (`ship`) pone `moveBoost` por agua a todas las fichas apiladas (`MoveItemSet.carry`); el Anillo de la Riqueza se cobra con `claimWealth`; y los Anillos del Constructor de Puentes (`bridgeBuilderOf`) y de Murallas (`walledUnits` y la opción `wall` de `battleOdds`) cambian el cálculo de la batalla.

**Objetos fuera de una batalla** (`itemAction` en `items.ts`, `summon`, `buildCastle`, `controlUnit`, `releaseControlled` y `setMoveItem` en `game.ts`): la hoja MIT dice qué hace cada objeto (`ItemAction`). Invocar, construir y leer pergaminos tiran la eficacia (`ItemActed`) y producen `UnitPlaced`, `CastlePlaced` o `UnitControlled`; los pergaminos se queman con `LegendRemoved`, y el resto de objetos, una vez por turno (`Legend.usedTurn`). La ficha arrebatada lleva `controlled` y se quita con `releaseControlled` (`UnitRemoved` con motivo `control`); en árbitro no se sale del combate sin quitarlas. Los objetos de movimiento ponen `moveBoost` al líder (`MoveItemSet`): `movePoints`, `unitMoveMode` y el alcance de la pila lo tienen en cuenta, y desaparece al pasar de turno.

El catálogo de unidades sale de la tabla de costes del reglamento. Sus pruebas comprueban los ejemplos de coste, mantenimiento y misiles del propio reglamento.

## Cuadrícula

El escaneo tiene los rótulos de lado y lleva impresas encima la pista de oro, el año y el turno. La calibración gira el mapa 90° en sentido horario, para que se lea en horizontal, y lo recorta a la zona de hexes (8.601 × 6.814 px). Las pistas quedan fuera porque ya están en los paneles.

Girado, el mapa tiene 1.760 hexes de punta lateral: 51 columnas que alternan 35 y 34, en coordenadas "odd-q" (las columnas impares bajan medio hex). La columna 0 está a la izquierda y la fila 0 arriba. Lavidian está en la columna 8, fila 1, y Delvor en la 7, fila 30.

`data/map/grid.json` guarda el giro y el recorte aplicados al escaneo, la transformación afín que lleva un hex a su centro en píxeles del mapa girado (`origin + q·qVector + r·rVector`) y la lista de hexes. El radio de hex es de unos 112 px. El escaneo se deforma un poco: el desvío medido por zonas es de hasta 6 px, y de unos 10 px en una esquina. No cambia qué hex es cada punto.

El ajuste se hace sobre el escaneo sin girar y después se transforma, así que las dos imágenes de `docs/calibracion/` ya muestran el mapa girado.

Para regenerarla (las herramientas de `tools/` necesitan Python con numpy, OpenCV y scipy):

```bash
python3 -m pip install -r tools/requirements.txt
npm run calibrate
```

## Terreno

`tools/extract_terrain.py` saca del escaneo el terreno de cada hex por el color (claro, bosque, desierto, montaña, pantano, mar y lagos) y, en los lados, los ríos, las carreteras y los acantilados de la regla 7b.4. Los caminos punteados se confunden con los árboles dibujados, así que están transcritos a mano en `data/map/terrain-fixes.json`, junto con las demás correcciones. Las carreteras sueltas que no llevan a ninguna ciudad o pueblo se podan: suelen ser sombras de montañas o zigzags de acantilado.

Lo automático no es perfecto. Para revisarlo, `--preview` dibuja el resultado sobre el mapa en cuatro cuartos:

```bash
python3 tools/extract_terrain.py --preview /tmp/terreno
```

## Mesa digital

Es una mesa sin reglas sobre el mapa, preparada para la partida de estreno:

- **Partida nueva de dos a seis jugadores** (panel *Partida*): cada uno con nombre, alineamiento e imperio (reglas 20 y 23); `scenario.ts` la prepara (`setupGame`) y el motor da a cada jugador un juego de fichas (`Player.set`: el segundo del mismo alineamiento usa el color pálido), admite hasta `MAX_PLAYERS` = 6 y en el Básico salta el turno de quien se queda sin líderes (`isOut`, `firstToPlay`).
- Por defecto, el estreno: en Delvor (Orden) y en Lavidian (Caos): un Lord, un Wizard, 3 de infantería ligera y 2 de ballesteros, 195 GT por bando y un castillo en la capital.
- Leyendas repartidas según las reglas 11 y 23: cada bando recibe una por ciudad de su imperio (4) y se queda los objetos mágicos; las 20 ciudades neutrales y las 2 ruinas reciben una boca abajo. Cada partida nueva usa una semilla al azar, así que el reparto cambia.

- **Mapa:** zoom con la rueda, el pellizco, los botones + y − o las teclas `+`, `-` y `0` (mapa entero). Se desplaza arrastrándolo. "Cuadrícula" marca los 1.760 hexes y pone en cada uno su columna y fila.
- **Pilas:** las fichas de un hex se apilan, con la de arriba centrada y una cifra con cuántas hay. Al arrastrar una pila se mueve entera y encaja en el hex donde se suelta; fuera del mapa vuelve a su sitio.
- **Movimiento y alcance:** cada ficha tiene sus MP del turno. Al tocar o arrastrar una pila, el mapa marca en verde hasta dónde llega desde donde está con los MP que le quedan, según el terreno, los ríos, las carreteras y caminos, las fichas enemigas y las ciudades que aún tienen leyenda. En ámbar, los hexes que solo alcanza moviendo ese único hex (regla 7b.5), que gasta todo su movimiento. Cada paso cobra el camino más barato y queda apuntado en el fichero; al pasar el turno vuelven todos los MP. Una pila llega donde llega su ficha más justa: para seguir con las que aún tienen MP, se marcan solas en el inspector, que muestra lo que le queda a cada una. Al arrastrar, una etiqueta dice los MP que quedarán; soltar fuera del alcance devuelve la pila a su sitio. Nunca se gasta más movimiento del que queda: ni la mesa ni el motor lo aceptan, tampoco desde un fichero.
- **Cartela del turno:** arriba y siempre a la vista: bando que juega con su emblema, tesoro e ingresos, las fases de su turno con la de ahora marcada (tocando una se marca a mano en consejo), *Siguiente fase*, *Acabo mi turno*, el punto del año y *Pasar al turno*.
- **Archivador de la izquierda:** en espejo del de la derecha, con las solapas *Hex* (inspector) y *Registro*; al tocar un hex salta a *Hex*.
- **Archivador de la derecha:** solapas verticales con icono (Turno, Combate, Economía, Leyendas, Flotas con el Avanzado, Reglas, Ajustes y Partida); solo se ve la hoja abierta y tocar la solapa abierta pliega el archivador, y al abrirse un combate salta a su solapa.
- **Cómo se juega:** en la solapa *Turno*. Explica la fase de ahora con sus reglas, da pistas sobre lo seleccionado (cuánto mueve, enemigos o ciudades con leyenda al lado) y lo que trae el turno siguiente; las demás fases y los ajustes de la mesa van plegados.
- **Ayuda:** con la casilla "Ayuda" de la barra, al dejar el puntero quieto sobre un hex, una pila, un castillo, una leyenda o un panel aparece una ficha con qué es y enlaces a sus reglas. Sobre un hex cuenta su terreno, sus lados y si llegan ahí las fichas marcadas.
- **Inspector:** al tocar un hex se abre su pila, de arriba abajo. Se pueden marcar fichas (al arrastrar ese hex se mueven solo las marcadas), retirar fichas y añadir fichas de cualquier tipo del catálogo.
- **Combate:** desde el inspector, *Atacar este hex* abre la ventana de combate. Calcula ataque, defensa, columna y los seis resultados posibles con terreno, ciudad, castillo y río (`battle.ts`); tira cada ronda, propone las bajas y lleva la retirada (de uno a tres hexes, arrastrando, sin MP) y el avance de un hex. En una ciudad con leyenda se declara el ataque primero (con todas las fichas) y salen sus defensas; con fichas dentro y fuera del castillo se elige a quién se ataca. Cada paso es una orden normal (`rollDice`, `removeUnits`, `moveUnits` con `reason`) que queda en el registro y se deshace.
- **Indicadores por fase:** en el movimiento, una barrita bajo cada pila del jugador al que le toca, con un trozo por MP de la ficha más justa (verde si queda más de la mitad, ocre si queda menos, vacía si no queda nada), para ver sin seleccionar quién aún puede moverse. En la fase de leyendas, las ciudades con leyenda se señalan con la forma de su ficha: halo verde con un 1 si se puede explorar ahora, violeta con marca si ya está explorada y borde rojo si aún queda lejos. En la de combate, solo los hexes que se pueden atacar llevan fondo y borde rojos, con un aspa y flechas desde cada pila que puede atacar; los que no se pueden atacar no se marcan, y la ciudad con leyenda sigue marcada mientras no se conquiste (`indicators.ts`).
- **Ventana de combate:** el combate se abre en una ventana flotante, por encima de los paneles y de la cartela del turno (en la retirada se encoge arriba para no tapar el mapa). El atacante va a la izquierda y el defensor a la derecha, cada uno con su insignia, su fuerza total y sus fichas; en el centro, la diferencia, la columna y el dado, que gira un momento y se queda a la vista (sin animación si el sistema pide menos movimiento). Los duelos y objetos mágicos van bajo una franja de *Magia*. Tras cada ronda, *Seguir combatiendo* e *Intentar retirarse* son dos botones grandes con su regla debajo. Las bajas se eligen tocando las fichas, con un resumen de cuántas quedan, y en el avance las fichas llegan marcadas todas, con *Todas* y *Ninguna*. Si caen o se retiran los atacantes y quienes quedan son defensas de ciudad, monstruos o rebeldes, nadie avanza: no salen de su hex (regla 10b).
- **Ciudades compartidas:** el inspector ofrece *Atacar el castillo desde la ciudad* o *Atacar la ciudad desde el castillo* cuando hay fichas de dos jugadores en el mismo hex; el panel de combate explica la rosquilla, deja retirarse al castillo, y las defensas de ciudad caen de las más débiles a las más fuertes.
- **Economía:** panel con la atrición (tira el dado y el jugador elige las bajas), los ingresos del mes, la contratación de tropas en ciudades propias y la búsqueda de unidades especiales por un líder. Cada paso es una orden normal. Propone el control de las ciudades donde hay fichas, y el inspector deja cambiar quién controla cada ciudad y pueblo.
- **Turnos:** pista de año y turno, con los meses del calendario élfico. Avisa de los turnos que cierran mes (ingresos) y de los de atrición, y el panel de fases dice quién tiene pendiente cobrar o tirar la atrición.
- **Dados:** 1d6 o 2d6, con motivo opcional y las últimas tiradas.
- **Talentos de Oro:** la pista del tablero, con un marcador por jugador en centenas, decenas y unidades. Sumar, restar y dar oro entre jugadores a mano; los ingresos y las compras van por el panel de economía.
- **Deshacer:** quita la última acción, sea un movimiento, una tirada, un cambio de oro o un cambio de turno.
- **Registro:** columna a la izquierda que cuenta cada acción en español, de la más reciente a la más antigua. Explica lo que toca según el reglamento (por ejemplo, que al cerrar un mes se cobran ingresos) y enlaza a las reglas de cada acción. Se oculta con la casilla "Registro".
- **Líderes:** cada ficha de Lord o de Wizard lleva su nivel (esquina de arriba a la izquierda, y en el inspector). El panel de combate tira antes de la primera ronda los duelos de Lord contra Lord y de Wizard contra Wizard, con sus bajas y el desplazamiento de la tabla de combate. Los Lords suben solos al acabar cada atrición; un Wizard sube estudiando cuatro turnos seguidos en una ciudad o unas ruinas (botón *Estudiar* del inspector). Los botones − y + corrigen un nivel a mano.
- **Modos, turnos y victoria:** la cartela del turno dice a quién le toca y en qué fase está y trae *Siguiente fase* y *Acabo mi turno*; el selector consejo/árbitro está en la solapa *Ajustes*; el panel *Victoria* lleva la tabla de niveles, ingresos, objetos y oro, y acaba la partida. Un líder que defiende solo cae si le atacan.
- **Mar y aire:** en un puerto con una flota, el inspector embarca y desembarca las fichas marcadas (1 GT por ficha); las fichas embarcadas se ven como tales y viajan con la flota. Un roc, un narque o un skorre arrastrado junto a una ficha de su jugador la lleva hasta siete hexes. Las fichas aéreas sobrevuelan a las enemigas.
- **Objetos en combate:** antes de cada ronda (y antes de los duelos), el panel de combate lista los objetos identificados de cada bando que un líder suyo puede usar; *Usar con…* tira su eficacia y, si toca, las fichas que caen. Lo que cambia la fuerza o la columna vale para esa ronda y el panel lo explica entre las razones. Un líder usa un objeto por ronda. El Sombrero Antimagia actúa solo y anula los objetos del enemigo; el Cuerno del Pánico hace retirarse a un bando (lo anula un Cuerno de la Inspiración); el Anillo de Poder se marca en el duelo para que un líder cuente como del otro tipo; y los pergaminos de control se leen antes de la primera ronda y arrebatan una ficha hasta el final del combate.
- **Objetos fuera de una batalla:** en el panel de objetos, invocar (cuernos, Pergamino de la Invocación, Anillo del Djinn), construir un castillo con el pergamino y moverse más, volar o navegar con las flautas, sandalias, arpas, anillos y túnicas de la hoja MIT. También llevan la mesa la Poción de Poder, la Jarra de los Elementales, las guardias de roc y de halcón, la Túnica de los Barcos, el Anillo de la Riqueza y los Anillos del Constructor de Puentes y de Murallas. La Túnica de los Ojos explora sin tirar y la Túnica de la Astucia y el Anillo del Carisma suman 7 niveles al regatear (Avanzado); queda para las Opcionales crear objetos.
- **Impuestos y rebeliones (Avanzado):** el interruptor *Básico / Avanzado* del panel de fases añade la fase de impuestos al acabar el mes. El panel *Economía* cobra el doble o el triple a cada ciudad, tira en la hoja de impuestos y, si hay rebelión, pone las fichas rebeldes y abre el combate contra la guarnición. Una ciudad rebelde no da ingresos ni deja contratar. El fichero de la partida guarda y rehace las tiradas.
- **Explorar, regatear y territorios (Avanzado):** el panel *Ciudades con leyenda* explora (un 1 saca las defensas y deja mirar la leyenda en secreto) o regatea con un líder según la tabla de regateo: la ciudad se une, se le paga o no hay trato. Orcos, elfos y enanos solo se contratan en sus ciudades. Todo va al fichero y se rehace al importarlo.
- **Flotas de guerra (Avanzado):** se contratan en un puerto por 20 GT, y el panel *Flotas de guerra* ataca a las flotas enemigas de su hex (con un 1 destruye una de guerra; contra los transportes, el dado son las fichas que se pierden). Se desembarca en cualquier tierra. Todo va al fichero y se rehace al importarlo.
- **Ventanas de reglas:** cada enlace abre una ventana flotante que se arrastra por la cabecera. Trae un resumen propio de la regla, una nota cuando el reglamento se contradice y un enlace a la página del reglamento escaneado.

- **Leyendas:** fichas moradas con "?" en las ciudades. Al tocar la ciudad, el inspector permite darle la vuelta; si es un objeto, un jugador se lo queda, y si es un monstruo o nada, se retira del mapa.
- **Objetos mágicos:** panel con los objetos de cada jugador. "Identificar" tira en la tabla de objetos mágicos (en Magia no se repiten) y muestra el nombre y un resumen del efecto. Dice si los líderes del jugador lo pueden usar, y se puede dar a otro jugador.
- **Castillos:** insignia con el color de quien lo controla en la esquina del hex. El inspector dice cuántas fichas hay dentro (cinco de combate como mucho) y las mete o las saca.
- **Partida:** panel para guardar, cargar, exportar e importar (ver abajo).

Los símbolos de las fichas son versiones sencillas de los originales. Los resúmenes de reglas están escritos para la mesa, no copiados del reglamento.

El servidor de desarrollo sirve el reglamento escaneado en `/reglamento.pdf` sin copiarlo (ver `packages/web/vite.config.ts`).

### El mapa en vector

El mapa ya no usa el escaneo: `packages/web/src/mapArt.ts` lo dibuja en SVG a partir de `data/map` (cuadrícula, terreno, ríos, carreteras, caminos, acantilados y lugares), con un estilo propio de hex plano con trama. Cada hex lleva el color de su terreno y un signo en el centro (árboles, picos, punteado de arena, juncos, olas), hecho con patrones SVG alineados con la cuadrícula. La costa y los ríos se suavizan para que no parezcan escaleras, con líneas de agua junto a la orilla; las carreteras van de centro a centro, con un puente donde cruzan un río. El dibujo se genera al cargar la página (unos 20 ms) y no añade ningún fichero: la web construida pesa unos 560 KB.

Para revisar el estilo sin montar una partida, con `npm run dev` abre `/muestras.html`: paleta, trozos del mapa, todas las fichas, pilas y marcadores. Si cambias `data/map`, el mapa cambia solo.

Las teselas del escaneo de antes (`packages/web/public/map/`, fuera del control de versiones) ya no se usan y se pueden borrar. El escaneo sigue sirviendo para calibrar y sacar el terreno (`tools/`).

## Guardar y jugar a distancia

- **En el navegador:** la partida en curso se guarda sola con cada acción (en `localStorage`), así que recargar la página no pierde nada. "Guardar copia" añade una copia con nombre a la lista, desde donde se carga o se borra.
- **Copias automáticas:** antes de cargar otra partida, importar una que no continúa la tuya o empezar una nueva, la que estabas jugando se guarda sola como copia. Se conservan las 5 más recientes; las copias manuales no se borran nunca solas.
- **Fichero de partida:** "Exportar fichero" descarga un JSON con el historial completo (`file.ts` en el motor). "Importar fichero" lo abre.
- **Jugar a distancia:** al acabar tu turno exportas el fichero y se lo envías a quien juega después. Lo importa, juega su turno y te lo devuelve. Al importar, la mesa dice cuántas acciones nuevas trae y las marca como "Nuevo" en el registro. Si el fichero no continúa tu partida (es otra, o deshace acciones tuyas), lo avisa y guarda la tuya como copia.
- **Comprobación al importar:** se valida la forma de cada evento y se rehace la partida entera. Todo lo que depende del azar (tiradas, reparto de leyendas, identificación de objetos, atrición, búsqueda de unidades especiales, defensas de ciudad y líderes locales) tiene que salir del dado con semilla en el punto en que se hizo, así que un fichero retocado se rechaza. Los ingresos se recalculan con lo que controla cada jugador en ese punto y la atrición con sus tropas. Tampoco se aceptan saltos de turno ni movimientos de fichas que no existen.

Lo que el fichero no evita: la semilla va dentro, así que alguien con conocimientos podría calcular de antemano qué saldrá en las próximas tiradas, o mirar qué leyenda hay en cada ciudad. Entre amigos no debería importar; si importara, la solución es que un servidor tire los dados (Fase 6).

## Desarrollo

Hace falta Node 22 o superior (hay un `.nvmrc` con la 24).

```bash
nvm use
npm install
npm run dev
```

Pruebas y tipos:

```bash
npm test
npm run typecheck
```
