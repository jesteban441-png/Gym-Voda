# V51.4 — 4C.2 integración local del cliente

Fecha de cierre: 2026-11-14. Sólo local; sin publicación ni continuación a 4D.

## Cambios

- index.html: autoriza v514_capacidades en el transporte autenticado existente;
  impide crear nuevos especiales por V47 y muestra mensajes de bloqueo en el editor.
  Conserva recuperación de especiales V47 ya existentes.
- v48-lifecycle.js: consulta estricta de capacidad para especiales nuevos; consulta
  de estado por UUID antes de reenviar una solicitud especial durable. Reutiliza
  la validación de respuesta de reserva al recuperar una sesión confirmada.
- index.html y sw.js: resellado LOCAL de SRI, URLs hash, APP_BUILD y manifiesto de
  caché mediante v49-release.cjs. Sin cambio de protocolo SW ni versión visible.
- tests-v514-start.cjs y tests-v514-start-browser.cjs: cobertura ampliada.
- Este informe es nuevo. Los cambios locales anteriores se conservaron.

## Rutas revisadas y contrato

Editor -> startSession(day,{special:true}) -> nativeLifecycle.start -> adapter.reserve.
Recuperación desde modal -> startSession(...,{recoverStart:true}) -> lifecycle.recover.
Recarga -> loadProfileData -> reconciliador existente -> lifecycle.recover.
Sesión nativa existente -> abrir/recuperar misma sesión, sin nueva reserva.
Especial V47 existente -> recuperación heredada; nueva sesión V47 especial -> rechazo.
Los entrenamientos normales mantienen sus rutas y no consultan v514_capacidades.

ready exige metadata/rpc, schemaReady, clienteV48 y revisión entera. Para una nueva
solicitud especial se consulta v514_capacidades() con el transporte autenticado del
propietario; sólo version === 1 y persistencia_v514 === true habilitan el inicio.
Errores, función ausente, null, arrays, campos ausentes, tipos erróneos y versiones
incompatibles bloquean. No se consulta sesiones_planes ni se escriben snapshots.
No hay caché de autorización: cada nuevo intento consulta de nuevo.

La consulta ocurre antes de asignar UUID/persistir solicitud de inicio. El bloqueo
conserva el editor completo, orden, prescripciones y metadatos de edición en memoria;
permite corregir o reintentar sin generar un plan nuevo. Se vuelve a comprobar la
época de autenticación después de cada espera, incluida la consulta de capacidad.

Una vez creada __v48StartRequest, el snapshot queda congelado en el IndexedDB existente
con propietario, UUID, hora/zona y revisión originales. Ante error de reserva no se
borra ni se permite sustituirlo por otro plan. En recuperación se lee v48_estado por
UUID primero: si la sesión confirmada coincide, se recupera su estado actual sin
requerir capacidad V51.4 (compatibilidad histórica y respuesta perdida). Si no hay
sesión, se exige capacidad fresca antes de reenviar la misma solicitud. Un error,
terminal o respuesta divergente de estado conserva la solicitud y bloquea el reenvío.
CAS y vuelos por propietario conservan protección de concurrencia. confirmSession()
no se modificó. No se añadió un segundo sistema de sesión.

## Pruebas ejecutadas

| Comando | Resultado | Naturaleza |
|---|---|---|
| node tests-v514-start.cjs | 43 PASS, 0 FAIL | Módulos reales, RPC/cache sintéticos, sin red |
| node tests-v514-start-browser.cjs | 9 escenarios PASS | Edge headless real, IndexedDB/UI reales, Store sintético; red externa bloqueada |
| node tests-v514-generator.cjs | 14 PASS | Determinista local |
| node tests-v514-editor.cjs | 15 PASS | Determinista local |
| node tests-v513-confirmation.cjs | 8 PASS | Persistencia real con dobles de almacenamiento/transporte |
| node tests-v49-runner.cjs | 20 escenarios PASS, salida 0 | SW/cache/IndexedDB/navegador reales en loopback; servidor sintético |
| node v49-release.cjs | PASS | SRI, hashes, versiones y sintaxis |

Los runners de navegador usaron Playwright ya disponible fuera del repo y msedge.
NODE_PATH utilizado:
%USERPROFILE%\AppData\Local\Temp\claude\C--Users-Voda-Documents-GitHub-Gym-Voda\ac7e4ee7-aca9-4884-8d66-c90f82273332\scratchpad\pw-temp\node_modules

Cobertura nueva: V48/V51.4 válido; V48 ausente; capacidad ausente, error o incompatible;
red antes de reserva; respuesta perdida tras commit simulado; doble clic y CAS entre
controladores; recarga con RPC en vuelo y UUID compartida; recuperación histórica sin
capacidad; cambio A-B y A-B-A en consulta/reserva/almacenamiento/recuperación; borrador
manual intacto; no fallback V47; inicio normal V47/V48. En navegador se repitió todo el
recorrido especial: edición, inicio, omitir/restaurar/extra, recarga y finalización.

SW: actualización normal, descargas corruptas, pestañas legacy/nativa/unresolved/timer
ocupadas, formularios sucios, múltiples pestañas, clientes sin respuesta, borradores y
cierres durables offline, guardados en vuelo, reconexión, LF/CRLF y cambio de contenido
con misma versión visible. No fuerza actualización de un cliente antiguo ocupado.

Fallos observados y resueltos del arnés:
- Durante la edición del runner se omitió temporalmente su invocación final; una salida
  vacía NO se contó como prueba. Se restauró y se ejecutaron los nueve escenarios.
- El fixture nuevo de normal V47 intentó iniciar un día ajeno a su rutina y obtuvo
  SESSION_CHANGED. Se corrigió el fixture para usar su día existente; aplicación intacta.
- Intento adicional de tests-v48ca-runner.cjs no arrancó: falta su Chromium headless
  predeterminado. No se cuenta como aprobado; no se instaló otro navegador. Las suites
  enumeradas arriba sí ejecutaron con msedge cuando correspondía.
No se detectaron regresiones del producto en las pruebas ejecutadas.

## Límites y pendientes

No hubo integración Supabase/PostgREST/JWT real ni pruebas contra ninguna base de datos
en esta etapa. Los fallos de red/reserva/commit están simulados; las garantías SQL son
las de 4C.1-D, sin modificación ni reejecución. Se contrastaron hashes de TODOS los
archivos de supabase/v514 con el inicio de esta etapa: idénticos.

La preparación anterior a una solicitud durable sigue siendo memoria del modal, como
en Bloques 1-2. Se conserva ante los errores y bloqueos mientras el editor permanece
abierto; cerrar/recargar la página antes de crear la solicitud durable no es un guardado
persistente del editor. No se añadió autosave del editor ni se amplió ese contrato.
Las pruebas de recarga durante reserva comienzan cuando existe la solicitud durable.

Un terminal encontrado por lookup se conserva para reconciliación, no se convierte en
permiso para otra reserva. No se fuerza cierre ni se descarta una sesión.
La comprobación de capacidad no impide cambios administrativos posteriores del servidor;
la garantía atómica independiente pertenece a v48_iniciar aprobado. Antes de un futuro
despliegue habrá que coordinar SQL, permisos/caché de esquema y distribución del cliente.
Los shells antiguos pueden seguir abiertos y tienen su comportamiento anterior; esta
entrega local no los sustituye ni implica que todos los clientes desplegados estén protegidos.

## Estado final

Sin migraciones nuevas ni cambios al SQL aprobado. Sin cambios a confirmSession, Timer,
meta, racha, slots, Coach, Historial o Bloque 5. Sin commits/push/merge/deploy.
Git conserva modificados index.html, sw.js, tests-v31.html y v48-lifecycle.js (tests-v31
es preexistente y no se tocó aquí). Las pruebas V51.4, docs y supabase/v514 siguen sin
seguimiento, como antes. No se eliminaron ni revirtieron modificaciones del usuario.
