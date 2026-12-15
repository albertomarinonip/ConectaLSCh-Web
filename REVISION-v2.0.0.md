# ConectaLSCh v2.0.0 alfa — reconocimiento nuevo

Fecha: 15 de diciembre de 2026. Base: v1.9.0 publicada en GitHub (10 de diciembre).

## Por qué

Con la v1.9.0, al reproducir las 18 grabaciones reales (`audit/dataset-original.json`: HOLA y GRACIAS, 9 cada una, una persona, una sesión) cada una contra las otras 17, solo 5 se reconocían. No había confusiones, pero sí muchos rechazos. Causas medidas:

1. Cada seña estaba grabada con la mano derecha (3), la izquierda (3) y ambas (3). El motor trataba cada mano como una variante separada y exigía 2 coincidencias dentro de la misma variante: al dejar una fuera, quedaban solo 2 y bastaba que una fallara.
2. La trayectoria se comparaba en tamaño absoluto: el mismo HOLA hecho más amplio o más corto quedaba lejos.
3. Forma, trayectoria y contexto se alineaban por separado y se exigían límites fijos a cada uno.
4. Terminar la seña bajando las manos (el final natural) abortaba el evento: «Se perdieron las manos durante la seña».

## Qué cambió

- `sign-matcher.js` (nuevo): espejo de la mano izquierda; forma de la mano, posición respecto a los hombros (un solo punto de referencia por secuencia, la mediana) y dirección local del movimiento en una sola alineación DTW; inicio y final abiertos (hasta 20 % de la seña en vivo puede sobrar); decisión con el promedio de los 2 ejemplos más cercanos por seña, límite 0,30, ventaja de 20 % sobre la segunda seña, el ejemplo más cercano de todos debe ser de la seña elegida, veto de «no es seña». Una mano quieta junto a otra que hace la seña no impide compararla con ejemplos de una mano. Ajustes elegidos con las 18 grabaciones (búsqueda en rejilla) y comprobados con variaciones y movimientos falsos.
- `temporal-multimodal.js`: `matchPersonalWindow` usa el comparador nuevo. `matchMultimodal` (v1.6) se conserva solo para pruebas.
- `motion-event.js`: la quietud final usa la mediana de los últimos 3 fotogramas (un salto del detector ya no impide terminar), 200 ms de quietud. Una seña también termina cuando las manos bajan o llegan al borde inferior y salen de la cámara; se recorta la bajada rápida y los fotogramas solo predichos.
- `recognition-state.js`: una seña completa que termina sin manos visibles se confirma una vez.
- `hand-recovery.js` y `camera-coach.js`: vienen de la versión del 2 de noviembre (v1.8.0), que quedó desconectada al subir la v1.7.0. Se reconectaron: mantener la mano hasta 300 ms si el detector la pierde (borrosa) y suavizado One Euro; avisos de poca luz y de manos fuera del cuadro.
- «Mis señas»: grabar 3 o 5 repeticiones seguidas (se ignoran los movimientos que no se parecen a la seña) y «Probar mis señas» (`self-test.js`).

## Mediciones (18 grabaciones reales, cada una contra las otras 17)

| Prueba | v1.9.0 | v2.0.0 |
|---|---|---|
| Comparación directa | 5 de 18 | 18 de 18 |
| Confusiones (dice la otra seña) | 0 | 0 |
| Sin ejemplos de su propia seña: aceptada como la otra | 0 | 0 de 18 |
| En vivo simulado, terminando con las manos quietas | 6 de 18 | 18 de 18 |
| En vivo simulado, terminando al bajar las manos | 3 de 18 | 18 de 18 |
| Postura quieta / solo subir y bajar la mano | — | 0 de 18 aceptadas |
| Más lento ×1,5, más rápido ×0,7, cámara más lejos, temblor, bajar manos al final | — | 18 de 18 en cada caso |

Velocidad (computador): una seña contra 300 ejemplos ≈ 20 ms (la primera vez ≈ 130 ms, mientras prepara los ejemplos); «Probar mis señas» con 300 ejemplos ≈ 6 s (en celular puede tardar 3 a 5 veces más).

Límites: es una sola persona y una sola sesión. Otros días, luces y personas darán distancias mayores; el resultado en vivo será menor. No hay grabaciones reales de movimientos que no son señas. Una seña hecha al revés suele aceptarse (en HOLA es lo mismo). No se probó con cámara real ni en iPhone (el modelo de MediaPipe no se puede descargar en este entorno de pruebas).

## Pruebas

- `node --test tests/*.test.mjs`: 68 pruebas, todas pasan (incluye la de v1.6.2 que fallaba desde antes, reescrita para el motor actual).
- `node --experimental-vm-modules tests/app-integration.mjs`: 4 escenarios con la app real y cámara simulada, incluida la grabación de 3 repeticiones seguidas.
- Navegador (Chromium): importar las 18 grabaciones y «Probar mis señas» → 18 de 18.
