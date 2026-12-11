# IoT Digital Twin Lab — DT04

Preparación del modelo 3D de la excavadora 970 para exportación por componentes. El archivo aprobado `excavadora_970_top.scad` se conserva intacto en la raíz y en `models/source/`.

## Requisitos

- Python 3.10 o posterior.
- OpenSCAD 2021.01 o posterior. El script detecta `openscad.exe`, `openscad.com`, `OPENSCAD_PATH` y las rutas estándar de Windows.
- No se usa Blender, Three.js, WSS, AWS ni backend.

## Exportar

Desde la raíz del proyecto:

```powershell
python scripts/export_stl.py
```

Si OpenSCAD no está en PATH:

```powershell
python scripts/export_stl.py --openscad "C:\Program Files\OpenSCAD\openscad.exe"
```

El valor predeterminado de exportación es `$fn=16` para mantener tamaños adecuados para web. La fuente conserva `$fn=40`; para una exportación de mayor resolución se puede usar `--fn 40`. Las rutas con espacios se pasan como argumentos, sin concatenarlas en comandos de shell.

El script valida código de salida, existencia, tamaño y número de triángulos de cada STL. También genera `assets/models/excavator/manifest.json`, `assembled_preview.stl` y `assembled_preview.png`.

## Pruebas

```powershell
python -m unittest discover -s tests -v
```

Las pruebas comprueban el manifiesto, los cuatro joints, la conversión de coordenadas, la integridad de los STL, la previsualización y que el original y su copia archivada coinciden por SHA-256.

## Organización

- `models/parametric/excavadora_970_parametric.scad`: derivado exportable; `part` selecciona una sola familia geométrica.
- `assets/models/excavator/parts/`: STL independientes. Las tres mallas de la oruga se comparten mediante instancias izquierda/derecha para evitar duplicación.
- `assets/models/excavator/manifest.json`: unidades, materiales, jerarquía, pivotes, ejes, pose inicial, límites y estrategia de pistones.
- `docs/dt01-preparacion-modelo.md`: informe técnico y limitaciones.

La jerarquía cinemática y la conversión OpenSCAD → Three.js están definidas en el manifiesto.

## DT02 — Visor Three.js

El visor Vite/Three.js se inicia localmente con:

```powershell
npm install
npm run dev
```

Abrir `http://127.0.0.1:5173/`. La aplicación lee directamente `assets/models/excavator/manifest.json`, carga los STL mediante `STLLoader` y usa `OrbitControls`. El módulo reutilizable principal es `src/viewer.js`; expone `init()`, `setJoint()`, `resetPoseAndView()`, `resize()` y `destroy()`.

Pruebas:

```powershell
npm test
npm run build
```

DT02 no conecta WSS, backend, AWS, RDS ni firmware.

## DT03 — Animaciones y comportamiento local

El visor incorpora un motor de comandos local (`src/commands.js`) y un sistema de movimiento (`src/motion.js`) sin WSS ni backend. Los botones de desplazamiento controlan las dos orugas con delta time; los eslabones se desplazan continuamente sobre una trayectoria cerrada, las ruedas giran de forma independiente y los giros usan velocidades diferenciales. `DETENER` corta el movimiento inmediatamente y existe un límite temporal de seguridad.

El foco virtual usa la posición documentada en `manifest.json`. El comando de ruido conserva un estado virtual y usa Web Audio API después de la interacción local `Activar audio local`. Los pistones dinámicos siguen los pivotes de J2, J3 y J4 mediante el sistema hidráulico ya existente.

Para ejecutar la validación local:

```powershell
npm install
npm test
npm run build
npm run dev
```

Abrir `http://127.0.0.1:5173/` y usar el panel temporal de desplazamiento, velocidad, foco, DETENER y pose. DT04.4 añade el mapeo visual local de los códigos 9/10/12/13, respetando los límites del manifiesto y sin afirmar control físico. El comando 7 (`DEMO`) permanece reservado en el visor local.

La actualización de Vite se mantuvo dentro de la versión mayor: `vite@7.3.7` con `esbuild@0.28.2`. La comprobación instalada quedó sin vulnerabilidades; si `npm audit` no puede acceder al registro por red, se debe repetir en un entorno con acceso al registry. No se utilizó `npm audit fix --force`.

El detalle de la auditoría física, el catálogo de comandos, la arquitectura, las limitaciones y la evidencia de validación está en [`docs/dt03-animaciones.md`](docs/dt03-animaciones.md).

## DT04.4 — Cinemática y DEMOs

La hidráulica ahora hereda correctamente la transformación del chasis y convierte
los extremos de los cilindros de mundo a local antes de orientarlos. Los códigos
9/10/12/13 controlan la pala en el visor local con ciclo continuo, inversión,
límite articular y detención segura. El frontend recupera DEMOs almacenadas y
puede reproducir sus pasos por REST → WSS cuando el ESP está apagado, sin bloquear
los selectores por falta de hardware.

La implementación, las pruebas, las capturas de validación local y las
instrucciones para una prueba real están en [`docs/dt04.4-cinematica-y-demos.md`](docs/dt04.4-cinematica-y-demos.md).

## DT04 — Autenticación y sincronización WSS

DT04 añade un modo conectado observador. La sesión usa `POST /auth/login`, conserva JWT y refresh token únicamente en memoria, renueva la sesión, consulta `/auth/me`, `/me/vehiculos`, `/comandos/vehiculo/{id}`, `/health` y `/health/db`, y cierra sesión limpiando los recursos. El catálogo remoto resuelve los `id_comando` reales; el visor no inventa IDs.

El adaptador WSS conecta a `wss://api-iot-26.duckdns.org/ws/vehiculo/{id}?token=JWT`, valida vehículo y envelope, deduplica identificadores reales, reconecta con backoff y detiene la simulación si pierde el transporte. Solo `nuevo_movimiento` entrega comandos al motor DT03. El gemelo nunca hace POST de comandos, no envía ACK, no se registra como ESP8266 y no depende de `device_ready`, `device_conectado` ni `entregado:true`.

La interfaz tiene un panel separado para login, vehículo autorizado, API, RDS, WSS, estado físico, último comando, origen, estado virtual, foco y cinco eventos. Para una aplicación principal se puede usar `window.__DT04_REMOTE__.attachSession({ accessToken, user, vehicles, selectedVehicleId, catalog, eventsProvided: true })` y alimentar eventos con `ingestExternalEvent(event)` sin abrir otro WSS.

Pruebas aisladas:

```powershell
npm test
npm run build
```

DT04 no usa credenciales reales durante las pruebas. La prueba real requiere que el usuario introduzca sus credenciales en el formulario local; la contraseña se borra después del intento y no se guarda. No se realiza ninguna publicación de comandos. El detalle de contratos, seguridad, pruebas y limitaciones está en [`docs/dt04-sincronizacion-wss.md`](docs/dt04-sincronizacion-wss.md).

## DT04.6 — Ciclo continuo de excavación

El ciclo coordinado de J2, J3 y J4 conserva fase entre renovaciones, invierte el
sentido en los extremos y se detiene de forma segura por DETENER, expiración o
pérdida de WSS. La validación de 12/13 mediante transporte simulado y la
grabación WebM están documentadas en [`docs/dt04.6-ciclo-excavacion.md`](docs/dt04.6-ciclo-excavacion.md).

## DT04.7 — Validación aislada del ciclo local

El panel de validación incluye `Ciclo continuo de pala` y `Detener ciclo`. Estos
controles activan una trayectoria local cerrada de J2/J3/J4, sin REST, WSS,
renovaciones ni comandos físicos. La fase persiste al cruzar sus extremos, los
pistones se actualizan con cada pose y la detención conserva la posición
alcanzada.

La prueba reproducible de navegador está en
[`tests/dt04.7-browser.html`](tests/dt04.7-browser.html); la evidencia de 60
segundos y 19 ciclos está en [`docs/dt04.7-ciclo-local.webm`](docs/dt04.7-ciclo-local.webm).
El análisis y los resultados están en
[`docs/dt04.7-validacion-ciclo-local.md`](docs/dt04.7-validacion-ciclo-local.md).

## DT04.8 — Activación sostenida mediante WSS

La ruta remota reutiliza la trayectoria de DT04.7 para los códigos 12/13 y
mantiene la fase únicamente mientras llegan renovaciones WSS válidas. `DETENER`,
la pérdida de WSS y la expiración detienen el movimiento conservando la pose.
La regresión de integración está en `tests/dt04.8-sustained.test.mjs`.

El diagnóstico confirmó que Control IoT no inicia renovaciones cuando la
respuesta inicial no contiene `id_ejecucion`; el backend solo emite ese token
si el comando fue entregado al dispositivo físico. Con el ESP apagado, el
gemelo mantiene correctamente el timeout de seguridad y no inventa una
concesión infinita. El detalle y la modificación mínima pendiente están en
[`docs/dt04.8-activacion-sostenida.md`](docs/dt04.8-activacion-sostenida.md).

## DT04.9 — Animación virtual sostenida

La ruta WSS separa ahora la concesión observada de la animación virtual. Una
sola activación remota de 12 o 13 mantiene la trayectoria aprobada de DT04.7
hasta recibir `DETENER`, perder WSS, cerrar sesión o cambiar de vehículo. La
concesión física puede llegar a cero sin detener el gemelo; las renovaciones no
reinician la fase. La implementación y las instrucciones de validación están
en [`docs/dt04.9-animacion-virtual-sostenida.md`](docs/dt04.9-animacion-virtual-sostenida.md).

## DT04.10 — Auxiliares persistentes

Los códigos 5, 6 y 8 alternan ruido, velocidad y luz como estados virtuales
independientes. `DETENER` conserva esos estados y solo detiene movimiento y
pala. La pérdida de WSS, logout y cambio de vehículo detienen audio y
movimiento y reinician los auxiliares para evitar replay histórico. La prueba
WSS simulada y la grabación están documentadas en
[`docs/dt04.10-ruido-velocidad-luz.md`](docs/dt04.10-ruido-velocidad-luz.md).

## DT04.11 — Foco localizado y audio

El código 8 modifica únicamente el lente virtual del foco; no cambia los
materiales de la carrocería ni añade iluminación auxiliar al escenario. El
código 5 desbloquea Web Audio desde la interacción local y usa un sintetizador
como fallback. Si se proporciona una grabación autorizada, puede colocarse en
`assets/audio/excavator-engine.mp3` para reproducirla en bucle. El diagnóstico,
las pruebas y la validación de señal están en
[`docs/dt04.11-iluminacion-audio.md`](docs/dt04.11-iluminacion-audio.md).

## DT04.12 — Reubicación del foco

El foco visual se ubicó sobre el cilindro negro de la esquina superior trasera,
junto a la rejilla del motor. Solo la tapa superior recibe el emisivo; la base
y la carrocería conservan sus materiales. Las capturas y la validación están
en [`docs/dt04.12-reubicacion-foco.md`](docs/dt04.12-reubicacion-foco.md).

## DT04.13 — Posición exacta del foco

DT04.12 fue corregido porque el ancla del cilindro ya estaba en marco local de
torreta y se le restó la traslación una segunda vez. DT04.13 usa las
coordenadas exactas del cilindro original (`r=1.6`, `z=29..35`) y documenta la
conversión a Three.js junto con capturas superior, lateral, inferior y general
en [`docs/dt04.13-posicion-exacta-foco.md`](docs/dt04.13-posicion-exacta-foco.md).

## DT05 — Publicación en GitHub Pages

La aplicación publicada está disponible en
[`https://isaaias-cloud.github.io/Digital-Twin-Lab/`](https://isaaias-cloud.github.io/Digital-Twin-Lab/).
Vite usa `/Digital-Twin-Lab/` en GitHub Actions y `/` en desarrollo local.
El plugin de build copia el manifiesto, los 17 STL y la previsualización desde
`assets/models/excavator/` a `dist/`; `npm run verify:dist` comprueba ese
contenido antes de generar el artefacto de Pages. El workflow publica solo si
las pruebas, la compilación y esa verificación terminan correctamente.

```powershell
npm ci
npm test
npm run build
npm run verify:dist
npm run preview -- --host 0.0.0.0
```

El gemelo funciona como observador pasivo WSS: reproduce comandos recibidos y
no publica movimientos ni telemetría física. La simulación no sustituye las
mediciones del dispositivo real. `assets/audio/excavator-engine.mp3` se
mantiene fuera del repositorio público, de `dist` y de los artefactos de
Actions; sin ese archivo se utiliza el sintetizador Web Audio. Para añadir un
audio posteriormente, use un archivo con licencia compatible, colóquelo solo
en esa ruta local y valide explícitamente la licencia antes de cambiar la
política de publicación.
