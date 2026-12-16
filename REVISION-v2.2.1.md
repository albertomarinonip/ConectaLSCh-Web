# ConectaLSCh v2.2.1 alfa — cámara y reconocimiento automáticos

Fecha: 16 de diciembre de 2026. Base: v2.2.0.

## Pedido

«También hay problema con Iniciar reconocimiento; es mejor que activar la cámara sea automático.»

Antes había que tocar «Cámara ON», esperar el detector y después «Iniciar reconocimiento». Si se tocaba «Iniciar» con la cámara apagada, solo aparecía «Primero activa la cámara y espera el detector». Al cambiar de pestaña o salir de la app, la cámara se apagaba y había que repetir los dos pasos.

## Qué cambió (`app.js`, `index.html`, `style.css`)

- **Automático**: al abrir la pestaña Señas, al volver a ella o al volver a la app, si hay señas grabadas, la cámara se enciende y el reconocimiento empieza solo.
- **Un toque**: «Iniciar reconocimiento» enciende la cámara si está apagada, espera el detector y empieza («⏳ Encendiendo la cámara…» mientras tanto). «Cámara ON» también empieza a reconocer.
- **Lo que eliges se respeta** durante la sesión: después de «Parar reconocimiento», la cámara vuelve sola pero no reconoce hasta tocar «Iniciar». Después de «Cámara OFF», la cámara no se enciende sola hasta tocar «Cámara ON» o «Iniciar». Al cerrar y abrir la app, vuelve a ser automático.
- **Permiso de cámara negado**: no se vuelve a pedir solo; el mensaje explica que hay que permitirlo y tocar «Iniciar reconocimiento».
- **Pantalla encendida**: mientras la cámara está encendida se pide que la pantalla no se apague (Wake Lock; en iPhone depende de la versión de iOS). Antes, al hacer señas sin tocar el teléfono, la pantalla se podía apagar.
- **Voz**: el iPhone (Safari) y Chrome no dejan que una página hable hasta que la persona la toca una vez. Como ahora todo empieza solo, sobre la cámara aparece «🔇 Toca aquí para activar la voz» mientras falte ese toque. Cualquier toque en la página la activa (con una frase vacía, sin sonido) y el aviso desaparece.
- Sin señas grabadas no se enciende nada solo (la primera vez no aparece el permiso de cámara sin explicación).

## Pruebas

- `node --test tests/*.test.mjs`: 93 pruebas, todas pasan.
- `node --experimental-vm-modules tests/app-integration.mjs`: 7 escenarios. Nuevos: la cámara y el reconocimiento parten solos al ir a Señas; aviso y desbloqueo de la voz; «Parar» y «Cámara OFF» se respetan al cambiar de pestaña; un toque enciende cámara y reconocimiento; al salir y volver a la app, vuelve a partir.
- Navegador real (Chromium simulando iPhone 15, cámara y detector simulados, 4 señas reales guardadas): al abrir, sin tocar nada, la cámara queda activa y el reconocimiento en marcha en menos de 1 s; el aviso de voz se ve en Conversación y Cara a cara; desaparece con el primer toque; sin errores.

Límites: no se probó en un iPhone real. En iPhone, Safari puede volver a pedir el permiso de cámara al abrir la app; eso lo decide el sistema.
