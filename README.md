# ConectaLSCh

Prototipo web (PWA) para comunicación con lengua de señas chilena: **señas → texto y voz**, **voz → subtítulos**, y **deletreo con el alfabeto manual**.
Estado: alfa. El reconocimiento aprende de los ejemplos que grabas tú; aún no hay un modelo LSCh entrenado.

## v2.2.1: todo automático

- Al abrir **Señas** (o volver a la app) con señas grabadas, la **cámara y el reconocimiento parten solos**. «Iniciar reconocimiento» enciende la cámara con un solo toque.
- «Parar» y «Cámara OFF» se respetan al cambiar de pestaña. La pantalla no se apaga mientras la cámara está encendida.
- La voz necesita un primer toque en la página (iPhone y Chrome): aparece «🔇 Toca aquí para activar la voz» sobre la cámara.
- Detalle: `docs/REVISION-v2.2.1.md`.

## v2.2.0: redacción (señas seguidas → una frase)

- Las señas que haces una tras otra forman **una frase** (`sentence.js`): HOLA + CÓMO ESTÁS → «Hola, ¿cómo estás?». La frase se va armando en pantalla («Hola …») y termina tras **2 s quieto**; la voz la dice entera una vez. Opción «Habla cada seña» para el modo anterior.
- **Señas encadenadas sin pausa** (`early-recognition.js`): después de decir una seña, sigue su movimiento hasta que termina y busca la siguiente desde ahí. Una seña no grabada en medio ya no bloquea la siguiente (`sign-matcher.js`, opción `spot`).
- Orden de las palabras: el de las señas (no se reordena la gramática de la LSCh).
- Detalle y mediciones: `docs/REVISION-v2.2.0.md`.

## v2.1.0: durante el movimiento y tono de la cara

- La seña se dice **mientras la haces** (`early-recognition.js`), sin esperar a que pares o bajes las manos. No se repite si sigues haciendo la misma seña sin pausa.
- **Tono de la cara** (`face-expression.js`): 😊 sonrisa → «¡HOLA!», 🤨 cejas arriba → «¿HOLA?». La cara no cambia la palabra.
- Detalle y mediciones: `docs/REVISION-v2.1.0.md`.

## Reconocimiento v2.0.0

Comparador nuevo en `sign-matcher.js` (detalle y mediciones en `docs/REVISION-v2.0.0.md`):

- **Espejo**: una seña con la mano izquierda se compara como si fuera con la derecha. Los ejemplos de ambas manos se suman.
- **Forma + posición respecto a los hombros + dirección del movimiento**, en una sola alineación temporal (DTW).
- **Inicio y final flexibles**: tolera un poco de movimiento extra antes o después de la seña.
- **Decisión**: promedio de los 2 ejemplos más parecidos de cada seña; ventaja mínima de 20 % sobre la segunda seña; el ejemplo más parecido de todos debe ser de la seña elegida; los ejemplos «no es seña» bloquean.
- **Final natural**: la seña también termina al bajar las manos fuera de la cámara (`motion-event.js`).
- **Manos borrosas**: `hand-recovery.js` mantiene la mano hasta 300 ms y suaviza el temblor. `camera-coach.js` avisa poca luz o manos fuera del cuadro.
- **Mis señas**: «Probar mis señas» (`self-test.js`) y grabar 3 o 5 repeticiones seguidas.

Con las 18 grabaciones reales de `audit/` (una sola sesión): 18 de 18 reconocidas sin confusiones (antes 5 de 18). No es una medida general de precisión.

## Deletreo (v1.7.0)

`deletreo.html`: enseñas cada letra escaneando 4 segundos mientras giras un poco la mano (unos 120 cuadros por escaneo). Después, al mantener una letra quieta, el círculo se llena y la letra se escribe. Funciona con letras de forma fija; las letras con movimiento conviene enseñarlas con la forma final.

## Estructura

- Raíz: archivos de la app. GitHub Pages los sirve desde aquí.
- `tests/`: pruebas automáticas (`node --test tests/*.test.mjs` y `node --experimental-vm-modules tests/app-integration.mjs`).
- `training/`: entrenamiento Python (PyTorch → ONNX).
- `adapters/`: adaptador ONNX (aún no conectado a la app).
- `audit/`: datos y reportes de revisión.
- `docs/`: arquitectura, validación, revisiones. `docs/historial/`: versiones antiguas.
- `material/`: videos y fotos de grabaciones (no los usa la app; no se suben en el ZIP liviano).

---

# Entrenar el primer modelo en PC

Las herramientas incluidas preparan un **clasificador de señas aisladas**, no un traductor de conversación continua. No hay pesos LSCh en este paquete. El entrenador PyTorch/ONNX está preparado pero no ejecutado en esta entrega: faltan las dependencias y, sobre todo, datos reales etiquetados.

Primero confirma sistema operativo, RAM y modelo de tarjeta gráfica. El modelo pequeño permite comenzar con CPU. La grabación puede hacerse en iPhone; exporta los JSON al PC. La elección de CUDA se hará después de comprobar GPU/controlador.

## Datos y separación

En «Mis señas» cada ejemplo nuevo necesita código de persona, sesión y variante. Cambia la sesión cada vez; no uses nombres reales. Marca los componentes obligatorios y usa «No es una seña» para negativos. Exporta «Datos para entrenar en PC».

Con Python instalado, prepara un entorno virtual e instala `training/requirements.txt` con su Python. En Windows se puede ejecutar directamente `\.venv\Scripts\python.exe`; en Linux/macOS, `.venv/bin/python`. Conserva las versiones exactas de dependencias del entorno después de validar la instalación.

```sh
python -m venv .venv
# Usa el Python del entorno virtual en los comandos siguientes.
python -m pip install -r training/requirements.txt
python training/dataset.py ConectaLSCh-dataset-v1.json --out dataset-review --group-by session
```

`summary.json` muestra las capturas/grupos y `splits.json` inicia todos como `UNASSIGNED`. Edita este último para asignar **grupos completos** a `train`, `validation` o `test`.

- `--group-by session`: agrupa por persona y sesión. Sirve para evaluar un modelo personal en otra sesión; no demuestra reconocimiento de personas nuevas.
- `--group-by person`: cada persona aparece en un único conjunto. Es la evaluación apropiada para generalización a personas nuevas.
- El entrenamiento requiere al menos dos etiquetas de señas más negativos, cuatro clips por seña en entrenamiento y dos por seña en cada conjunto de validación/prueba. Exige además 20 negativos en validación y 20 en prueba. Son mínimos técnicos; una evaluación profesional requerirá más variedad y tamaño.
- Se detectan IDs repetidos contradictorios y secuencias idénticas repartidas entre conjuntos. No se garantiza detectar duplicados editados o todas las formas de fuga; los metadatos deben ser correctos.

## Entrenamiento y exportación

```sh
python training/train.py --data ConectaLSCh-dataset-v1.json --splits dataset-review/splits.json --out model-pilot --device cpu
```

La CNN temporal tiene tres capas de convolución y clasifica 48 observaciones de 216 valores. El entrenador usa validación para detener el aprendizaje y elegir rechazo; evalúa la prueba una vez al final. Si la validación no ofrece un umbral útil dentro de los objetivos, no exporta un modelo que acepte palabras arbitrariamente.

Produce:

- `recognizer.onnx`: clasificador, incluida normalización calculada con entrenamiento.
- `manifest.json`: etiquetas, contrato, requisitos de canales y umbrales de rechazo.
- `evaluation.json`: métricas de validación/prueba y matriz de confusión.
- `weights.pt`: estado del modelo PyTorch para continuar investigación.

Verifica logits de PyTorch frente a ONNX Runtime con hasta diez clips de prueba, exigiendo error absoluto máximo ≤1e-4. Este control de conversión todavía no se ejecutó aquí. El modelo se marca siempre `experimental`: las métricas de clips no validan automáticamente uso con cámara continua ni todas las plataformas.

## Integración web posterior

`adapters/onnx-recognizer.js` es la interfaz preparada. No se ha conectado a la PWA ni se incluye ONNX Runtime Web en su caché actual. En una aplicación con dependencias empaquetadas:

```js
import * as ort from 'onnxruntime-web';
import {OnnxRecognizer} from './adapters/onnx-recognizer.js';

const manifest = await (await fetch('./models/manifest.json')).json();
const bytes = new Uint8Array(await (await fetch('./models/recognizer.onnx')).arrayBuffer());
const recognizer = await OnnxRecognizer.load(ort, bytes, manifest, {
  allowExperimental: true, // Solo piloto de desarrollo con evaluación pendiente.
  executionProviders: ['wasm']
});
const match = await recognizer.predict(event.frames.map(f => f.multimodal), {
  eventComplete: true,
  eventId: event.id
});
// Consumir match con SignGate y la misma transcripción/voz.
```

Antes de conectarlo: fijar la versión ORT/archivos WASM, preparar Worker y ciclo de vida, rechazar resultados de una cámara/sesión anterior, medir equivalencia web/nativo y rendimiento, y verificar falsos positivos de la cámara continua. El adaptador actual se invoca al final de eventos: para posturas fijas habrá que añadir ventanas estables y su control de repetición. Cambiar el extractor requiere nuevo ensayo de equivalencia.

Los entrenamientos grandes necesitarán más datos, mejor anotación y comparación de modelos. Añadir miles de nombres a un diccionario no enseña miles de señas.
