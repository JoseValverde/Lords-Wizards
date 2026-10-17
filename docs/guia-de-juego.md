# Guía de juego

Cómo se juega a *Lords & Wizards* en esta mesa digital. No sustituye al reglamento: explica qué hace la mesa por ti, qué tienes que hacer a mano y dónde está cada cosa.

## Qué hace la mesa y qué no

La mesa lleva el mapa, las fichas, el oro, los turnos, los dados, las leyendas y los objetos mágicos. Del reglamento, hace cumplir el **movimiento**: cuenta los puntos de movimiento (MP) de cada ficha y no deja ir más allá de donde llega. Y te guía en el **combate**: calcula la columna, tira y te dice las bajas, y lleva la retirada y el avance.

Lo demás lo decidís los jugadores, con ayuda de la mesa:

- **Ingresos y contratación:** se apuntan a mano en la pista de oro.
- **Duelos de líderes, objetos mágicos en combate y defensas de ciudad:** todavía a mano.
- **Bajas y atrición:** se quitan las fichas desde el inspector.

Si algo sale mal, **Deshacer** quita la última acción, sea la que sea.

## La partida de estreno

Al abrir la mesa por primera vez empieza la partida de estreno, para dos jugadores:

| | Orden (verde) | Caos (rojo) |
| --- | --- | --- |
| Capital, con castillo | Delvor, abajo a la izquierda | Lavidian, arriba a la izquierda |
| Fichas | Lord, Wizard, 3 de infantería ligera y 2 de ballesteros | Las mismas |
| Oro | 195 GT | 195 GT |
| Leyendas | 4, una por ciudad de su imperio | 4 |

Cada jugador se queda los objetos mágicos de sus leyendas; los monstruos y las leyendas en blanco salen de la partida. Las ciudades neutrales y las dos ruinas tienen una leyenda boca abajo (la ficha morada con "?").

Cada partida nueva baraja de nuevo, así que el reparto cambia.

## La pantalla

- **Barra de arriba:** el último mensaje de la mesa, el hex que tienes bajo el puntero y su terreno, y las casillas *Ayuda*, *Registro* y *Cuadrícula*. A la derecha, **Deshacer**.
- **Izquierda, el registro:** todo lo que ha pasado, de lo más nuevo a lo más antiguo, con enlaces a las reglas de cada acción.
- **Centro, el mapa.**
- **Derecha, los paneles:**
  - *Qué puedes hacer*: las fases del turno y pistas sobre lo que tienes seleccionado.
  - El inspector del hex tocado.
  - Turno, dados, Talentos de Oro (GT), objetos mágicos y partida.

### Moverse por el mapa

| Para | Haz |
| --- | --- |
| Acercar o alejar | Rueda del ratón, pellizco, botones + y − del mapa, o teclas `+` y `-` |
| Ver el mapa entero | Botón ⤢ o tecla `0` |
| Desplazarte | Arrastra el mapa (fuera de las fichas) |
| Ver los hexes | Casilla *Cuadrícula* |

## Un turno, paso a paso

Juega primero un jugador su turno entero y después el otro. Cuando habéis jugado los dos, se pasa el turno con el botón del panel *Turno*.

El panel **Qué puedes hacer** lista las fases en orden. Toca una para marcar por dónde vas; la marca se borra al pasar el turno.

1. **Movimiento.** Mueve tus pilas (ver abajo).
2. **Leyendas.** Si tienes fichas junto a una ciudad con leyenda, tócala y, en el inspector, pulsa *Darle la vuelta*.
   - Si es un objeto, elige quién se lo queda y pulsa *Coger*.
   - Si es un monstruo o nada, *Retirar del mapa* cuando corresponda.
3. **Combate.** Mira cómo se resuelve en [Combate](#combate).
4. **Atrición**, solo en los turnos 6, 12 y 18 de cada año, y antes de cobrar y contratar: las tropas que contrates ese turno no la sufren. La pista de turnos marca esas casillas y el panel lo avisa.
5. **Contratación.** Si el turno cierra el mes, suma los ingresos de tus ciudades en la pista de oro. Después paga las tropas que contrates y colócalas en tus ciudades desde el inspector (*Añadir ficha aquí*). La mesa no cobra el coste sola: réstalo tú.

Debajo de las fases, el panel avisa de lo que trae el turno siguiente: si se cobran ingresos, si hay atrición o si empieza año.

## Mover fichas

### Ver hasta dónde llega una pila

Toca una pila. El inspector muestra sus fichas, de arriba abajo, y el mapa marca:

- **En verde:** los hexes donde puede acabar con los MP que le quedan este turno.
- **En ámbar:** los que solo alcanza usando la regla 7b.5. Una ficha que aún no se ha movido en el turno siempre puede avanzar un hex, aunque no le lleguen los MP, pero entonces gasta todo su movimiento.

La zona tiene en cuenta:

- El terreno de cada hex.
- Los ríos y los puentes.
- Las carreteras y los caminos, que solo cuentan si vienes por ellos.
- Los acantilados de la costa.
- Las fichas enemigas: no se entra en su hex ni se pasa por él.
- Las ciudades que aún tienen leyenda: no se entra hasta conquistarlas.
- Los pantanos, en los que la caballería no puede entrar.

### Mover

Arrastra la pila y suéltala en el hex de destino. Mientras arrastras, una etiqueta encima del hex te dice qué pasará:

- "Quedan 1 y medio MP": llega, y le quedarán esos puntos.
- "Sin MP de sobra": llega justo.
- "Solo este hex (regla 7b.5)": llega, pero gasta todo su movimiento.
- "No llega": si la sueltas ahí, vuelve a su sitio. Ninguna ficha puede gastar más MP de los que tiene.

Al soltarla, la mesa cobra el camino más barato hasta ese hex. Da igual por dónde la hayas arrastrado: no hace falta ir hex a hex, aunque también puedes.

Puedes mover una pila en varios tramos: cada tramo gasta MP y la zona verde encoge con lo que queda. Al pasar el turno, todas las fichas recuperan sus MP.

### Pilas con fichas distintas

Cada ficha lleva sus propios MP. Una pila llega donde llega **su ficha más justa**: la más lenta, o la que más ha gastado. El inspector muestra lo que le queda a cada una ("quedan 1,5 de 3 MP"; en rojo, las que ya no tienen).

- **Para dividir una pila,** toca su hex y, en el inspector, deja marcadas solo las fichas que quieres mover. Al arrastrar esa pila se mueven solo las marcadas; las demás se quedan.
- **Para seguir con las fichas rápidas** cuando la lenta ya no puede, márcalas solas. El panel *Qué puedes hacer* te avisa cuando pasa esto.
- **Las pilas que no están abiertas en el inspector** se mueven enteras.
- **Puedes juntar en un hex todas las fichas propias que quieras.** Al juntarse, cada una conserva lo que le quedaba.

### Si el mapa se equivoca

El terreno del mapa se ha sacado del escaneo de forma automática y puede tener algún error: una carretera que no está, un río de más, un bosque que es claro. La mesa no deja saltarse el límite de movimiento, ni siquiera en ese caso.

Si encontráis un error, apuntad el hex (sale en la barra de arriba al pasar el puntero) y qué tiene de verdad, para corregirlo en el mapa. Mientras tanto, la jugada se puede hacer en dos turnos, o con *Añadir ficha aquí* y la ✕ del inspector si estáis de acuerdo los dos.

### Lo que cuesta moverse

| Al entrar en… | Cuesta |
| --- | --- |
| Claro | 1 MP |
| Bosque o desierto | 2 MP |
| Montaña | 3 MP |
| Pantano | 3 MP; la caballería no puede entrar |
| Ciudad | ½ MP, vengas de donde vengas |
| Un hex por la misma carretera por la que vienes | ½ MP |
| Un hex por el mismo camino por el que vienes | 1 MP, sea cual sea el terreno |
| Cruzando un río | 2 MP más |
| Cruzando un río por un puente (donde lo cruza una carretera o un camino) | Nada más |
| Mar o lago | Solo en barco. Un hex de costa cuesta lo de su terreno |
| Pasando un acantilado entre dos costas | No se puede, salvo por carretera o camino |

Con el modo ayuda activado, al dejar el puntero sobre un hex verás su terreno, sus carreteras, ríos y acantilados, y si tu pila llega ahí.

### Volar y navegar

- **Rocs, skorres, narques y dragones vuelan.** Pagan 1 MP por hex sea cual sea el terreno y pueden cruzar el agua, pero no acabar en ella.
- **Las flotas de transporte** van por mar, lagos y hexes de costa, a 1 MP por hex. Todavía no pueden subir por los ríos.

## Combate

Se ataca después de mover, a hexes vecinos con fichas de otro jugador.

1. **Empezar.** Toca el hex que quieres atacar. Si tienes fichas al lado, el inspector muestra **Atacar este hex**; se abre el panel de combate arriba a la derecha.
2. **Elegir quién ataca.** El panel marca todas tus fichas vecinas; desmarca las que no quieras usar. Todas atacan con una sola fuerza, aunque vengan de hexes distintos. A través de un acantilado no se ataca.
3. **Ver la columna.** El panel suma el ataque y la defensa (las cifras de la ficha: ataque, defensa y movimiento, como en 4-3-3) y te dice la columna de la tabla de combate. Te explica qué la ha movido a favor del defensor:
   - El terreno del hex atacado: bosque, montaña o pantano, una columna.
   - Una ciudad: +1 de defensa por ficha y una columna.
   - Un castillo: +1 por ficha y dos columnas. Si en el hex hay castillo, marca si los defensores están dentro (caben cinco).
   - Un río entre el defensor y **todos** los atacantes: una columna más, aunque haya puente. Si alguno ataca sin río de por medio, no cuenta.

   Debajo verás los seis resultados posibles, uno por cara del dado.
4. **Tirar.** *Tirar la ronda 1* tira el dado; el resultado queda marcado y en el registro.
5. **Bajas.** El panel dice cuántas fichas pierde cada bando. Cada uno marca las suyas (el atacante primero) y pulsa *Quitar las bajas*. Si toca perder más de las que hay, caen todas. Tras las bajas, la fuerza se recalcula.
6. **Seguir o retirarse.** Si quedan los dos bandos, el atacante dice primero si sigue o intenta retirarse (lo consigue con 1 o 2); después, el defensor. Las fichas dentro de un castillo y las defensas de ciudad no pueden retirarse. Si los dos quieren irse, *Los dos se retiran* acaba la batalla sin tirar.
7. **Retirada.** Quien se retira arrastra sus pilas a un hex de la zona verde, de uno a tres hexes, sin gastar MP. Con los dos, va primero el defensor, y el atacante no puede entrar en el hex que deja. Las fichas que no tienen adónde ir caen. Pulsa *Retirada hecha* al terminar.
8. **Avance.** Si un bando cae o se retira solo, el otro puede avanzar **un hex** al que ha quedado libre: marca las fichas y pulsa *Avanzar*. El avance no gasta MP.

Cada paso es una acción normal: queda en el registro y se puede deshacer. La ✕ del panel lo cierra cuando queráis.

Lo que el panel aún no hace: los duelos de Lords y Wizards, los objetos mágicos en combate, las defensas y monstruos de una ciudad con leyenda (añádelos desde el inspector con *Añadir ficha aquí*), y el ataque "en rosquilla" desde el castillo y desde fuera a la vez.

Las tiradas salen de la semilla de la partida: si deshaces una y vuelves a tirar, sale lo mismo. Así nadie puede repetir una tirada que no le gusta.

## Oro, objetos mágicos y castillos

- **Talentos de Oro:** elige una cantidad y súmala (+) o réstala (−) a cada jugador. *Dar* pasa oro de un jugador a otro: préstamos, pagos, rescates.
- **Objetos mágicos:** el panel muestra los de cada jugador. Boca abajo solo se sabe la categoría. *Identificar* tira en la tabla de objetos y dice cuál es, qué hace y si tus líderes pueden usarlo. *Dar* lo pasa a otro jugador.
- **Castillos:** la insignia en la esquina del hex, con el color del dueño. Todavía no se distingue qué fichas están dentro del castillo y cuáles fuera.

## Ayuda y reglas

- **Modo ayuda:** activa la casilla *Ayuda* de la barra. Deja el puntero quieto sobre cualquier cosa (un hex, una pila, un castillo, una leyenda, un panel) y aparece una ficha con qué es y botones a sus reglas. Escape la cierra.
- **Ventanas de reglas:** cada botón de regla abre una ventana flotante con un resumen, avisos cuando el reglamento se contradice y un enlace a la página del reglamento escaneado. Se arrastran por la cabecera y se cierran con ✕ o Escape.
- **Registro:** cada acción viene explicada, con sus reglas.

## Guardar y jugar a distancia

- **La partida se guarda sola** en tu navegador con cada acción. Puedes cerrar y volver.
- **Guardar copia** crea una copia con nombre que puedes cargar después. Antes de cargar otra partida o empezar una nueva, la mesa guarda la tuya como copia automática.
- **Para jugar a distancia,** por turnos, como la partida por correo:
  1. Al acabar tu turno, pulsa **Exportar fichero** y envía el fichero al otro jugador.
  2. Él lo abre con **Importar fichero**, juega su turno y te devuelve su fichero.
  3. Al importarlo, la mesa te dice cuántas acciones nuevas trae y las marca como "Nuevo" en el registro.
- **La mesa comprueba el fichero al importarlo.** Si alguien ha retocado una tirada o el reparto de leyendas, lo rechaza. Si el fichero no continúa tu partida, te avisa y guarda la tuya como copia.

## Atajos

| Tecla o gesto | Qué hace |
| --- | --- |
| `+` / `-` | Acercar / alejar |
| `0` | Ver el mapa entero |
| Escape | Cerrar la ficha de ayuda, la ventana de regla activa o la selección |
| Rueda o pellizco | Zoom en el punto del puntero |

## Reglas que la mesa interpreta

El reglamento de 1977 tiene algún hueco y alguna contradicción. No hay erratas publicadas, así que la mesa sigue el texto de las reglas cuando una hoja resumen dice otra cosa:

- **La caballería no entra en pantanos.** La tabla de terreno solo da el coste del pantano a "lo que no es caballería", y la regla de nieve deja claro que los caballos solo pisan pantano helado. El resto de fichas paga 3 MP.
- **La atrición va después del combate y antes de cobrar y contratar,** como dicen las reglas 14 y 18. La hoja de fases la pone al final del turno.
- **Si los dos bandos se retiran, primero lo hace el defensor,** como dice la regla 8c2.1. La hoja de la tabla de combate dice que el atacante.
- **En las ruinas con leyenda se puede entrar.** Solo las ciudades con leyenda bloquean el paso (regla 7b.61).
- **El río en combate desplaza una columna, y solo si todos los atacantes lo cruzan,** como dice la regla 8e.2. La tabla de terreno dice "+3".

Si en vuestra mesa preferís otra cosa, acordadlo antes de empezar.
