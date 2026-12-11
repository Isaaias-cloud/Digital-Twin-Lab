# DT04 — Autenticación y sincronización WSS

## Resultado

Se implementó un modo conectado observador para el gemelo digital. El visor conserva el modelo y la cinemática de DT03, pero ahora puede recibir eventos WSS del backend existente y reproducir comandos virtualmente aunque el dispositivo físico esté apagado o desconectado.

No se modificaron `Proyecto_carrito`, `IoT_Vision_Lab`, `IoT_Voice_Lab` ni `IoT_Motion_Lab`. No se modificaron AWS, backend, RDS, CORS ni firmware.

## Contratos auditados

La implementación reutiliza los contratos encontrados en los proyectos de referencia:

| Propósito | Contrato |
|---|---|
| API | `https://api-iot-26.duckdns.org` |
| Salud API | `GET /health` |
| Salud RDS | `GET /health/db` |
| Login | `POST /auth/login` con `{ email, password }` |
| Renovación | `POST /auth/refresh` con `{ refresh_token }` |
| Perfil | `GET /auth/me` |
| Vehículos | `GET /me/vehiculos` |
| Catálogo | `GET /comandos/vehiculo/{id}` |
| Estado físico | `GET /estado/vehiculo/{id}` |
| WSS | `wss://api-iot-26.duckdns.org/ws/vehiculo/{id}?token=ACCESS_TOKEN` |

El catálogo real devuelve `id_comando`, `id_vehiculo`, `codigo`, `nombre`, `descripcion` y `activo`. Los IDs se resuelven exclusivamente desde esa respuesta. No se utiliza el endpoint de comandos ni se fabrica `id_ejecucion`.

IA08 confirma que el evento estándar `nuevo_movimiento` se publica para clientes WSS aunque `entregado:false` y `estado_entrega:REGISTRADO_SIN_DISPOSITIVO`. IA09 confirma que las demostraciones de voz llegan como comandos individuales; el gemelo no duplica la coreografía.

## Arquitectura

- `src/remote/api.js`: cliente REST de autenticación, salud, vehículos, catálogo y estado. No contiene método de movimiento.
- `src/remote/auth.js`: JWT y refresh en memoria, renovación serializada y limpieza al cerrar sesión o expirar.
- `src/remote/catalog.js`: normalización y resolución del catálogo autorizado.
- `src/remote/wss.js`: WebSocket observador con JWT, filtro de vehículo, generaciones, backoff, deduplicación delegada al sincronizador y cierre limpio.
- `src/remote/sync.js`: separación entre sesión, transporte WSS, estado físico, comandos recibidos y movimiento virtual. Expone `attachSession()`/`ingestExternalEvent()` para integración con la aplicación principal.
- `src/remote/ui.js`: panel compacto de sesión, vehículo, disponibilidad y últimos eventos.

El flujo independiente es:

```text
login
  → JWT en memoria
  → vehículos autorizados
  → catálogo y estado del vehículo
  → WSS observador por vehículo
  → nuevo_movimiento
  → catálogo autorizado
  → motor VirtualCommandEngine de DT03
```

El flujo integrado no exige una segunda sesión ni otro WSS: la aplicación principal puede suministrar `accessToken`, usuario, vehículos, catálogo y eventos mediante `attachSession()` e `ingestExternalEvent()`.

## Reglas de sincronización

`estado_actual`, `device_connected`, `device_ready`, `device_disconnected`, telemetría, ACK y errores se muestran como observaciones. Solo `nuevo_movimiento` puede activar el motor virtual.

Los eventos se filtran por `id_vehiculo`. Si existe `id_ejecucion`, `id_movimiento`, `id_evento` o `id_historial`, se usa como clave de deduplicación. No se deduplican mensajes sin identificador inventando una clave.

La reproducción no depende del estado físico: `conectado:false`, falta de `device_ready` o `entregado:false` no bloquean un `nuevo_movimiento`. La entrega física se muestra por separado y nunca se presenta como ejecución real.

Al perder WSS se detiene la simulación virtual. Al reconectar no se solicita ni reproduce historial; únicamente se procesan eventos nuevos. Un cierre 4401/4403 provoca expiración de sesión y limpieza.

## Comandos

| Situación | Acción |
|---|---|
| Códigos 0–6 y 8 | Se resuelven por catálogo y se entregan al motor DT03, con duración/velocidad si el evento las trae. |
| Código 7 `DEMO` | Solo observación; no se inventa secuencia. |
| Código 11 `APAGAR` | Solo observación; no se inventa semántica remota. |
| Códigos 9, 10, 12 y 13 | Se muestran y se entregan al motor, que conserva el estado no mapeado de DT03 sin mover J1–J4. |
| Sin duración | Se usa el límite temporal de seguridad existente de DT03; queda documentado como parámetro virtual. |
| Sin velocidad | Se mantiene la velocidad virtual configurada; no se interpreta como medición física. |

Las coreografías de Voice Lab no se reproducen como una secuencia local: cada `nuevo_movimiento` recibido se procesa individualmente.

## Seguridad y privacidad

- No hay contraseñas en código ni `localStorage`.
- Access token y refresh token viven solo en memoria.
- El formulario borra la contraseña después del intento.
- No se usa `device_token` ni credencial de hardware.
- No se envía ACK ni mensaje por el WebSocket.
- No se hace POST a `/vehiculos/{id}/comando`, ni se escriben estados o historial.
- El modo conectado solo comienza tras login o una sesión suministrada por la aplicación principal.

## Pruebas

```powershell
npm test
npm run build
```

La suite cubre 13 pruebas: endpoint de login y consultas autorizadas, ausencia de POST de movimiento, refresh y logout, catálogo dinámico, URL WSS con JWT, prevención de sockets duplicados, eventos conocidos/desconocidos, `nuevo_movimiento` con dispositivo apagado, deduplicación, observación de `APAGAR`, pérdida de WSS y cierre de sesión.

La comprobación en navegador real cargó el modelo y mostró el panel de modo conectado. No se introdujeron credenciales ni se abrió el WSS productivo. Evidencia: [`dt04-captura-sesion-local.png`](dt04-captura-sesion-local.png).

## Prueba real posterior con credenciales del usuario

1. Ejecutar `npm install` y `npm run dev`.
2. Abrir `http://127.0.0.1:5173/`.
3. Introducir las credenciales autorizadas en el panel **Modo conectado · solo lectura**.
4. Confirmar que aparecen usuario, vehículo, API, RDS, WSS y catálogo.
5. Seleccionar el vehículo autorizado que se desea observar.
6. Apagar físicamente la excavadora, sin ejecutar comandos desde este visor.
7. Generar un comando desde Control IoT, Vision Lab, Voice Lab o Motion Lab y comprobar que aparece `Recibido nuevo_movimiento`, seguido de `Simulado ...`.
8. Confirmar que `Físico` permanece separado de `Virtual` y que no se muestra confirmación de ejecución física.
9. Cerrar sesión y comprobar que WSS pasa a estado cerrado y el movimiento virtual se detiene.

No pegar tokens en la consola ni guardarlos en archivos. Si el navegador informa bloqueo CORS o falla el handshake WSS, conservar el mensaje y documentarlo; no desactivar la seguridad del navegador ni modificar producción.

## Limitaciones pendientes

- No se realizó una prueba real con credenciales, producción, RDS, WSS ni hardware.
- La disponibilidad y CORS dependen del backend existente.
- Los eventos sin `duracion_ms` o velocidad no pueden reconstruir una medición física; usan parámetros virtuales documentados.
- `DEMO` y `APAGAR` se dejan en observación para no inventar semántica.
- El bundle principal queda por encima de 500 kB por Three.js; `npm run build` termina correctamente.

DT04 queda preparado para aprobación. No se inicia DT05.
