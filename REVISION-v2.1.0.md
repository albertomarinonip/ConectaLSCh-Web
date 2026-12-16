# ConectaLSCh v2.1.0 alfa — reconocer durante el movimiento y tono de la cara

Fecha: 16 de diciembre de 2026. Base: v2.0.0 publicada en GitHub (15 de diciembre).

## Problema informado (iPhone, Safari)

«Cuando hago HOLA con movimiento no sale; cuando paro la mano en la forma de HOLA, dice hola.»

Causa: el reconocimiento de señas con movimiento solo decidía al **terminar** el movimiento (manos quietas 200 ms o manos que bajan y salen de la cámara). Mientras la mano se movía, la app esperaba. Si se saludaba sin parar, después de 4,5 s el evento se cortaba («La seña no tuvo un final estable») y no se decía nada.

## Qué cambió

- `early-recognition.js` (nuevo): durante el movimiento, cada 150 ms se compara lo hecho hasta ahora con los ejemplos. Si la misma seña gana 3 veces seguidas y está bajo el 95 % del límite normal, se dice en ese momento. Al terminar ese movimiento no se repite. Si el movimiento sigue sin pausa y se corta por tiempo, la parte siguiente no repite la misma seña. Si se para y se vuelve a hacer, sí se dice otra vez.
- `recognition-state.js`: `hold()` deja la seña dicha durante el movimiento «activa» hasta que la mano cambie o salga, para que la postura final no se lea como otra seña.
- `sign-matcher.js`:
  - Banda temporal (0,35): la alineación no puede usar un pedacito de la seña en vivo para toda la plantilla.
  - Movimientos en línea en direcciones opuestas (más de ~107°) no son la misma seña. No se aplica a movimientos de ida y vuelta (saludar), cuya dirección neta varía entre ejemplos.
  - Si no se ven hombros ni cara, la dirección del movimiento se mide con la trayectoria propia de la mano (antes solo se comparaba la forma).
- `face-expression.js` (nuevo): lee sonrisa y cejas arriba respecto al nivel base de la propia cara (lo más bajo de los últimos 30 s). Muestra 😊 Sonrisa, 🤨 Cejas arriba (pregunta) o 😐 Normal sobre la cámara. El tono de una seña es la expresión presente en al menos 35 % de sus fotogramas: sonrisa → «¡HOLA! 😊» y voz «¡Hola!»; cejas arriba → «¿HOLA? 🤨» y voz «¿Hola?». La cara no cambia qué palabra se reconoce. «Serio» se muestra como Normal: en las grabaciones el detector ve las cejas «bajas» (~0,85) todo el tiempo.
- `app.js` / `sw.js`: el aviso «Hay una versión nueva disponible» ya no aparece en la primera visita (antes aparecía y el botón no hacía nada). Al activar una versión se borran las copias antiguas guardadas.

## Mediciones (18 grabaciones reales, cada una contra las otras 17)

| Prueba | v2.0.0 | v2.1.0 |
|---|---|---|
| Dicha durante el movimiento (antes de terminar) | 0 de 18 | 18 de 18, a los ~3/4 de la seña (mediana) |
| Dicha en total, sin errores | 18 de 18 | 18 de 18 |
| Sin ejemplos de su propia seña: dice algo | 0 | 0 |
| Saludar más de 4,5 s sin pausa | nada | HOLA una sola vez |
| Parar y volver a hacer la seña | — | se dice las dos veces |
| Movimientos falsos (postura quieta, subir y bajar, lado a lado lento) | 0 de 18 | 0 de 18 |
| Tono: HOLA con sonrisa | — | 9 de 9 |
| Tono: GRACIAS sin sonrisa | — | 7 de 9 (en 2 sonreía) |

Límites: una sola persona y sesión; no se probó con cámara real ni en iPhone (Safari/WebKit no está disponible en el entorno de pruebas). La expresión de la cara depende del detector de MediaPipe y de la luz.

## Pruebas

- `node --test tests/*.test.mjs`: 78 pruebas, todas pasan (nuevas: `early-v210`, `expression-v210` y 2 en `sign-matcher-v200`).
- `node --experimental-vm-modules tests/app-integration.mjs`: 4 escenarios; el de la cámara ahora exige que cada seña se diga una sola vez.
