# DT03 — Animaciones y comportamiento de la excavadora virtual

## Alcance

DT03 añade comportamiento dinámico local al visor de DT02. El modelo OpenSCAD aprobado, sus STL y el manifiesto no se rediseñaron. No se conectan WSS, backend, AWS, RDS ni firmware, y no se modifica `Proyecto_carrito`.

## Auditoría del control físico

Se inspeccionó en modo solo lectura `Proyecto_carrito/python-apis/app/control_policy.py` y `protocol_v2.py`. La fuente encontrada contiene el catálogo y la política de prioridad, pero no el firmware del vehículo ni una tabla fiable que relacione los actuadores físicos con J1–J4. Por ello no se inventó una correspondencia para pala, cámara o implementos.

| Código | Nombre físico | Comportamiento DT03 |
|---:|---|---|
| 0 | `DETENER` | Detiene ambas orugas y cancela el movimiento virtual de inmediato. |
| 1 | `AVANZAR` | Ambas orugas avanzan. |
| 2 | `GIRAR_IZQUIERDA` | Oruga izquierda atrás, derecha adelante. |
| 3 | `RETROCEDER` | Ambas orugas retroceden. |
| 4 | `GIRAR_DERECHA` | Oruga izquierda adelante, derecha atrás. |
| 5 | `ACTIVAR_RUIDO` | Estado lógico temporal; no hay audio en DT03. |
| 6 | `VELOCIDAD` | Velocidad virtual acotada entre 0 y 100 %. |
| 7 | `DEMO` | Reservado; no se ejecuta una secuencia ficticia. `protocol_v2.py` lo rechaza. |
| 8 | `LUZ` | Alterna el foco virtual documentado en el manifiesto. |
| 9–10 | `GIRAR_PALA_*` | Sin mapeo seguro a J1–J4 con la fuente disponible; se registra como no mapeado. |
| 11 | `APAGAR` | Apaga foco y ruido lógico; no cancela por sí solo el movimiento. |
| 12–13 | `MIRAR_*` | Sin cámara/actuador virtual especificado; se registra como no mapeado. |

El panel temporal usa los códigos 0–8 que tienen representación local. La tabla completa permanece en `COMMAND_CATALOG` para que una futura integración pueda consumir el mismo contrato sin renumerar comandos.

## Motor de comandos

`src/commands.js` es independiente de Three.js. `VirtualCommandEngine` mantiene:

- signos independientes `motion.left` y `motion.right`;
- velocidad, foco y ruido lógico;
- último comando, evento visible y comandos no mapeados;
- `update(deltaSeconds)` con delta limitado a 100 ms;
- parada inmediata y límite temporal de seguridad de 3 s para movimiento continuo.

`src/motion.js` convierte los signos y la velocidad en desplazamiento local de la base y giro diferencial alrededor del eje vertical. El sistema no gira la malla completa de la oruga como si fuera una rueda.

## Orugas

Los STL de DT01 contienen instantáneas combinadas de ruedas y eslabones. Para poder mostrar desplazamiento continuo sin duplicar cada STL, `src/tracks.js` oculta esas instantáneas durante la animación y crea una representación procedural compartida mediante `InstancedMesh`: 40 eslabones por lado, trayectoria tipo cápsula y ruedas independientes. La geometría base de bastidor se conserva.

Esta es una limitación visual conocida: los eslabones procedurales son proxies de validación y no una reexportación individual de cada eslabón del SCAD. Una versión de fidelidad industrial necesitaría exportar un eslabón unitario con su pivote y repetirlo con dimensiones verificadas contra el modelo original.

## Articulaciones e hidráulicos

Se conservan J1–J4 y los límites del manifiesto:

| Joint | Pivote OpenSCAD | Eje OpenSCAD | Inicial | Límites |
|---|---|---|---:|---:|
| J1 · torreta | `[0, 0, 33]` | `[0, 0, 1]` | 0° | -180° … 180° |
| J2 · pluma | `[23, 5, 12]` | `[0, 1, 0]` | 55° | 0° … 85° |
| J3 · brazo | `[51, 0, 0]` | `[0, 1, 0]` | -110° | -145° … -15° |
| J4 · cucharón | `[43, 0, 0]` | `[0, 1, 0]` | -35° | -100° … 70° |

Los pistones se recalculan a partir de sus endpoints cada vez que cambia la pose. La conversión de puntos es `Three.js = [OpenSCAD.x, OpenSCAD.z, -OpenSCAD.y]`; los ejes se transforman con la misma convención y los pivotes se aplican en coordenadas locales de la jerarquía.

## Foco y sonido

El foco virtual se crea como `SpotLight` hijo de la torreta usando el ancla del manifiesto: posición OpenSCAD `[12, -28, 45]`, objetivo `[18, 0, 20]`. El ruido solo modifica estado y muestra una leyenda; no se añade un archivo de audio ni reproducción.

## Auditoría de dependencias

La instalación inicial reportó una vulnerabilidad alta. El árbol era `vite@7.1.7 → esbuild@0.25.12`. La alerta corresponde al rango de esbuild anterior a `0.28.1`, asociado a la falta de verificación de integridad del binario descargado por el módulo Deno: [GHSA-gv7w-rqvm-qjhr](https://github.com/evanw/esbuild/security/advisories/GHSA-gv7w-rqvm-qjhr).

Se actualizó Vite dentro de la misma versión mayor a `vite@7.3.7`, que resuelve `esbuild@0.28.2`. La instalación final indicó `found 0 vulnerabilities`. En el entorno aislado, una ejecución posterior de `npm audit --json` no pudo consultar `registry.npmjs.org` por DNS; `npm audit --offline --json` sí mostró cero vulnerabilidades con el árbol instalado. No se ejecutó `npm audit fix --force`.

## Pruebas y validación

Pruebas automatizadas:

```powershell
npm test
npm run build
```

`npm test` cubre el manifiesto DT02, existencia de los 17 STL, instanciación de orugas, cuatro signos de conducción, parada inmediata, delta clamp, timeout de seguridad, foco, ruido lógico, velocidad, comando reservado y comandos no mapeados. `npm run build` produce el bundle web; Vite advierte que el bundle principal supera 500 kB debido a Three.js (aprox. 535 kB sin comprimir, 137 kB gzip), pero la compilación termina correctamente.

La comprobación de navegador real debe hacerse con `npm run dev` y `http://127.0.0.1:5173/`. El panel permite mantener pulsado Avanzar/Retroceder/Girar, modificar velocidad, encender el foco, detener y restablecer pose. Las capturas de evidencia se guardan junto a este informe cuando se ejecuta esa validación.

Evidencia generada en la comprobación real:

- [`dt03-captura-inicial.png`](dt03-captura-inicial.png)
- [`dt03-captura-movimiento.png`](dt03-captura-movimiento.png)

## Limitaciones y siguiente aprobación

- No se implementa todavía WSS, backend, autenticación, audio real ni control de firmware.
- No se ejecuta la secuencia `DEMO` porque la especificación física la reserva y el protocolo inspeccionado la rechaza.
- No se asignan los códigos 9/10/12/13 a J1–J4 sin una tabla de actuadores validada.
- El movimiento de la base se expresa en el plano local XZ de Three.js; el modelo conserva su altura inicial.
- Los proxies procedurales de oruga deben sustituirse por un eslabón unitario exportado si se requiere fidelidad de fabricación.

DT03 queda listo para revisión. No se inicia DT04 hasta la aprobación explícita del usuario.
