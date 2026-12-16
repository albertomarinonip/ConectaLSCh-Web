# ConectaLSCh v2.2.0 alfa — redacción: señas seguidas forman una frase

Fecha: 16 de diciembre de 2026. Base: v2.1.0.

## Pedido

«¿Cómo funciona la redacción? Por ejemplo, hago una seña y dice HOLA, y otra seña dice CÓMO ESTÁS. Redacción: Hola, ¿cómo estás?»

Antes cada seña era una línea (o una burbuja) aparte y la voz decía cada seña por separado.

## Cómo funciona ahora

1. Cada seña reconocida se agrega a la frase en curso. En pantalla se ve armándose: «Hola …», luego «Hola, ¿cómo estás …».
2. La frase termina cuando pasan **2 segundos quieto** (sin señas nuevas y sin movimiento). Los 2 s se cuentan desde que dejas de moverte, no desde que se reconoció la seña: una seña larga reconocida antes de terminar no corta la frase.
3. Al terminar, la voz dice la frase completa **una sola vez**: «Hola, ¿cómo estás?».
4. Opción en «Opciones»: «Habla al terminar la frase» (por defecto) o «Habla cada seña» (como antes).

Reglas de escritura (`sentence.js`):

- Saludos y fórmulas al inicio van separados con coma: HOLA + CÓMO ESTÁS → «Hola, ¿cómo estás?»; POR FAVOR + AGUA → «Por favor, agua.».
- Palabras de pregunta (qué, cómo, dónde, cuándo, cuánto, quién, cuál) llevan tilde y signos de pregunta aunque el nombre de la seña no los tenga.
- Cara: cejas arriba → pregunta; sonrisa en el saludo → «¡Hola! ¿Cómo estás? 😊» (el emoji solo en pantalla, la voz no lo lee).
- La misma seña dos veces seguidas cuenta una vez.
- **El orden es el de las señas.** La gramática de la LSCh no se reordena: TÚ NOMBRE QUÉ → «¿Tú nombre qué?». Para frases frecuentes conviene grabar la frase completa como una sola seña con su nombre en español, con tildes y signos: «¿CÓMO TE LLAMAS?».

## Señas encadenadas sin pausa

Problema encontrado al probar con las grabaciones reales: si se hacía la segunda seña sin pausa, la app reconocía la primera durante el movimiento y después ya no buscaba nada hasta que el movimiento terminaba. La segunda seña se perdía (21 de 162 combinaciones con dos señas; 20 de 81 con tres).

- `early-recognition.js`: después de decir una seña, sigue su movimiento mientras se parezca igual de bien (si el parecido empeora más de 15 %, ya es otra seña). Cuando termina, busca la siguiente seña desde donde terminó la anterior. Al final del movimiento compara el trozo que quedó sin decir. La misma seña pegada a la anterior (saludar largo rato) se dice una vez.
- `sign-matcher.js`: el comparador informa dónde empieza y termina la seña dentro del movimiento. Opción `spot`: si el movimiento en vivo es bastante más largo que un ejemplo, compara solo el final, del largo de ese ejemplo (+20 % y 0,25 s). Así una seña no grabada en medio no bloquea la siguiente.
- `motion-event.js`: el límite de 4,5 s por movimiento cuenta desde la última seña reconocida (máximo 15 s), para frases largas sin pausas.

## Error corregido

Al apagar y volver a encender la cámara (cambiar de pestaña, salir de la app, girar la cámara), el reloj interno volvía a cero pero la confirmación de señas seguía esperando en el reloj anterior. El reconocimiento podía quedar **mudo tanto tiempo como se había usado antes**. Ahora la confirmación se reinicia junto con el reloj (`app.js`).

## Mediciones (18 grabaciones reales: 9 HOLA y 9 GRACIAS)

Cada combinación se compara con los ejemplos que quedan sin las grabaciones usadas. Mismo camino que la app: detector de inicio y fin, reconocimiento durante el movimiento, confirmación y frase.

| Prueba | v2.1.0 | v2.2.0 |
|---|---|---|
| Dos señas sin pausa: las dos reconocidas | 141 de 162 | **162 de 162** |
| Dos señas sin pausa: una sola frase exacta («Hola, gracias.») | — | **162 de 162** |
| Dos señas con pausa corta (0,13 s) | 162 de 162 | 162 de 162 |
| Dos señas con pausa de 0,33 s: una sola frase | — | 156 de 162 (\*) |
| Tres señas sin pausa (más de 4,5 s de movimiento) | 61 de 81 | **81 de 81** |
| Seña no grabada y luego HOLA | 74 de 81 | 80 de 81 |
| HOLA, seña no grabada, HOLA | 75 de 81 | 79 de 81 |
| Seña no grabada y luego GRACIAS | 70 de 81 | 73 de 81 |
| Una seña sola (termina quieto o bajando las manos) | 18 de 18 | 18 de 18 |
| Sin ejemplos de su propia seña: dice algo | 0 de 18 | 0 de 18 |
| Lado a lado lento | 0 de 18 | 0 de 18 |
| Subir y bajar la mano en forma de HOLA | 1 de 18 | 1 de 18 (\*\*) |

(\*) En 6 casos la grabación de GRACIAS termina con 2,3 s quieta: con la pausa suma más de 2 s y la frase se cierra antes de HOLA, como indica la regla.

(\*\*) Mismo caso que en v2.1.0 con este camino completo (la revisión v2.1.0 medía solo durante el movimiento): distancia 0,299 con límite 0,30.

Comparador sin cambios en su precisión: 18 de 18, 0 confusiones, 0 falsas aceptaciones; 18 de 18 en las 7 variantes (más rápido, más lento, más lejos, temblor, bajar manos, entrada larga, quieto). Velocidad: 17 ms por seña contra 300 ejemplos; con `spot` en un movimiento de 4 s, 17 ms (sin `spot`, 15 ms).

Límites: una sola persona y sesión, dos señas; transiciones entre señas simuladas (interpolación de 0,13–0,26 s). No se probó con cámara real ni en iPhone. Saludar largo: HOLA una vez en 8 de 9 grabaciones; en la otra la mano se detiene en cada vuelta y se reconoce cada vez (en la frase cuenta una vez).

## Pruebas

- `node --test tests/*.test.mjs`: 93 pruebas, todas pasan (nuevas: `chain-v220`, `sentence-v220`).
- `node --experimental-vm-modules tests/app-integration.mjs`: 5 escenarios; nuevo: la frase se arma en pantalla y la voz habla una vez al terminar.
