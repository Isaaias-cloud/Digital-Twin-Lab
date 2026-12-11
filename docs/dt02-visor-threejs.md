# DT02 — Visor 3D Three.js

## Resultado

Se implementó una aplicación Vite/Three.js local que lee `assets/models/excavator/manifest.json` y carga directamente los 17 STL de DT01 mediante `STLLoader`. No se modificó el modelo OpenSCAD ni se convirtieron los STL a otro formato.

Inicio reproducible:

```powershell
npm install
npm run dev
```

Abrir `http://127.0.0.1:5173/`.

## Arquitectura

- `src/manifest.js`: carga e interpreta el manifiesto.
- `src/coordinates.js`: aplica `Three.js = [OpenSCAD.x, OpenSCAD.z, -OpenSCAD.y]` y la conversión de ejes articulares.
- `src/geometryLoader.js`: carga STL con caché por ruta; no duplica las tres geometrías compartidas de las orugas.
- `src/materials.js`: aplica materiales WebGL a partir de las familias descritas por el manifiesto y los colores originales de DT01.
- `src/model.js`: construye la jerarquía base, orugas, torreta, pluma, brazo y cucharón.
- `src/hydraulics.js`: genera cuerpos y vástagos entre endpoints actuales; los STL de pistones de DT01 se cargan como referencias iniciales ocultas porque están combinados en una sola instantánea.
- `src/scene.js`: suelo, cuadrícula, luz ambiental, hemisférica, direccional y sombras.
- `src/camera.js`: perspectiva orbital, zoom, pan, encuadre y restablecimiento.
- `src/ui.js`: panel temporal de validación para J1–J4.
- `src/viewer.js`: módulo reutilizable con `init`, `setJoint`, `resetPoseAndView`, `resize` y `destroy`.

No se usan iframes ni estado global para la integración; `window.__DT02_VIEWER__` sólo facilita inspección manual durante esta página independiente.

## Validación automatizada

```text
npm test       3 pruebas correctas
npm run build  Vite 7.1.7 correcto
```

Las pruebas comprueban los 17 componentes, J1–J4, la conversión de coordenadas, la existencia de todos los STL y la reutilización de las mallas de oruga.

## Validación real en navegador

Se verificó en Chrome sobre localhost:

1. Carga del visor con estado `Listo para validar`.
2. Presencia visible de los 17 componentes STL y los cuatro sliders.
3. J2 cambiado de `55°` a `75°`; la pluma cambió de postura.
4. J3 cambiado a `-45°` y J4 a `40°`; brazo, cucharón y pistones dinámicos acompañaron la jerarquía.
5. Botón `Restablecer pose y vista`; la pose volvió a J1=`0°`, J2=`55°`, J3=`-110°`, J4=`-35°` y la cámara se reencuadró.
6. Capturas visuales de la postura inicial y de posturas articuladas realizadas desde el navegador real.

Artefactos de esa prueba:

- [Captura inicial](dt02-captura-inicial.png)
- [Captura articulada J1=90°, J2=75°](dt02-captura-articulada.png)

La interfaz es responsiva: en anchos reducidos el visor se apila sobre el panel de validación. El cálculo de cámara deja margen adicional para esa disposición y para cambios de articulación.

## Limitaciones

- Los STL de `hydraulic_bodies`, `hydraulic_rods` y `hydraulic_pins` son snapshots combinados de DT01. Se cargan para comprobar que forman parte del conjunto, pero la representación visible se reconstruye con cilindros y esferas dinámicos para que siga J2–J4.
- Los materiales se asignan por componente/familia porque STL no conserva color ni material por cara.
- El panel no representa comandos físicos y no hace solicitudes a WSS ni backend.
- La compilación muestra el aviso habitual de tamaño de chunk de Three.js; el build es correcto y la dependencia está versionada en `package.json`/`package-lock.json`.
- No se implementó todavía control de avance de orugas, WSS, autenticación, backend, AWS, firmware, GitHub Pages ni DT03.
