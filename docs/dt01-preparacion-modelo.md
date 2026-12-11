# DT01 — Preparación del modelo 3D

## Resultado

Se creó una variante paramétrica a partir de `excavadora_970_top.scad` sin modificar el archivo original. La variante mantiene las primitivas, proporciones, colores y pose iniciales del modelo aprobado, pero permite seleccionar una familia de geometría mediante `-D part="..."`.

La previsualización ensamblada está en [assembled_preview.png](../assets/models/excavator/assembled_preview.png) y el STL de comparación en [assembled_preview.stl](../assets/models/excavator/assembled_preview.stl).

## Componentes y materiales

Se exportaron:

- chasis inferior;
- bastidor, ruedas y eslabones de oruga; una malla por familia se instancia a izquierda y derecha;
- torreta, cabina, ventanas y detalles exteriores;
- pluma, brazo secundario y cucharón;
- pasadores de cada subconjunto articulado;
- cuerpos, vástagos y pasadores de los tres pistones hidráulicos.

Los colores OpenSCAD se convierten en metadatos de materiales en el manifiesto porque STL no conserva materiales. Las piezas articuladas se exportan en su marco local; los pistones y sus pasadores son una instantánea de la pose inicial y llevan estrategia explícita para reconstruirse entre endpoints en Three.js.

## Articulaciones

El código fuente identifica directamente:

| Joint | Función | Pivote OpenSCAD | Eje OpenSCAD | Inicial | Límites |
|---|---|---:|---:|---:|---:|
| J1 | rotación de torreta | `[0, 0, 33]` | `[0, 0, 1]` | `0°` | `[-180°, 180°]` |
| J2 | elevación de pluma | `[23, 5, 12]` | `[0, 1, 0]` | `55°` | `[0°, 85°]` |
| J3 | flexión del brazo | `[51, 0, 0]` | `[0, 1, 0]` | `-110°` | `[-145°, -15°]` |
| J4 | rotación del cucharón | `[43, 0, 0]` | `[0, 1, 0]` | `-35°` | `[-100°, 70°]` |

## Conversión de coordenadas

Las unidades son milímetros y grados. La convención explícita es:

```text
Three.js = [OpenSCAD.x, OpenSCAD.z, -OpenSCAD.y]
```

Por lo tanto, `OpenSCAD Rz` se convierte en `Three.js Ry` con el mismo ángulo. Las rotaciones locales `rotate([0,-J,0])` usadas por J2–J4 se convierten en rotaciones `Three.js Rz` con el mismo valor de joint. Esto evita aplicar transformaciones duplicadas: el STL local no contiene el pivot de su padre; el pivot se aplica una sola vez en la jerarquía indicada por `manifest.json`.

## Tren de rodaje

Las tres mallas (`track_frame`, `track_wheels`, `track_links`) tienen dos instancias en el manifiesto:

- izquierda: `[0, -15, 13]`;
- derecha: `[0, 15, 13]`.

El manifiesto marca `independent_drive`, `continuous_links`, `wheel_rotation` y `differential_steering` como capacidades previstas. No se añadieron animaciones JavaScript, tal como exige DT01.

## Iluminación

Se registró un ancla provisional de foco en `[12, -28, 45]`, orientada hacia `[18, 0, 20]` en OpenSCAD. Es una referencia de metadatos para Three.js y no modifica la geometría ni incorpora sonido.

## Validación

La exportación ejecutada produjo STL binarios no vacíos, un STL ensamblado y un PNG. El script valida el encabezado/contador de triángulos, y las pruebas comprueban que todos los componentes del manifiesto existen, que la copia archivada del original coincide y que J1–J4 tienen pivotes, ejes y límites.

## Limitaciones conocidas

1. STL no transporta colores ni materiales; la separación se conserva como piezas y como listas `materials` en el manifiesto.
2. Los pistones se exportan en la pose inicial. Para movimiento continuo deberán generarse o reorientarse entre endpoints en el runtime.
3. La resolución de exportación predeterminada es `$fn=16` por compatibilidad con uso web. El original conserva `$fn=40` y se puede usar `--fn 40` si se prioriza fidelidad sobre tamaño.
4. No se ha implementado todavía la traslación continua de eslabones; sólo se dejó separada la geometría y se documentaron las capacidades necesarias.
5. No se han creado conexiones de producción, WSS, AWS, backend, firmware, Three.js ni repositorio remoto. El siguiente paso requiere aprobación explícita del resultado DT01.
