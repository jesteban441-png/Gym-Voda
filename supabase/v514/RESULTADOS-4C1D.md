# V51.4 / 4C.1-D — capacidad verificable (local)

> Actualización 2026-11-14: 4C.2, 4D, 4E y Bloque 5 están completados localmente;
> ver README.md y PREPARACION-6A1.md. Las referencias al «futuro cliente» y a
> 4C.2 pendiente describen el cierre histórico de 4C.1-D. Supabase real sigue sin verificar.

Fecha: 2026-11-13. Implementado y probado sólo con PostgreSQL 17.12 descartable.
No se modificó ningún archivo del cliente ni se contactó Supabase remoto.

## Contrato público

`public.v514_capacidades()` sin argumentos devuelve JSONB:

```json
{"version":1,"persistencia_v514":true}
```

`version` versiona este protocolo de capacidades. `persistencia_v514` sólo es true
si las comprobaciones de implementación pasan. Un false significa que no se puede
acreditar este contrato. Respuesta mínima, sin identificadores, planes ni datos de usuarios.
Sólo EXECUTE para authenticated; sin EXECUTE para PUBLIC, anon o service_role.
Función STABLE, SECURITY DEFINER, search_path vacío; sólo consulta catálogos pg_catalog.
No llama a bloquear(), no crea rutina y no lee tablas de usuarios.

Regla para el FUTURO cliente: aceptar exclusivamente version numérica 1 y booleano
persistencia_v514 true. Función ausente, versión desconocida, respuesta malformada,
false, error SQL o fallo de transporte deben bloquear nuevos especiales conservando
el borrador. No cachear indefinidamente esta capacidad. Esta regla está probada como
especificación SQL, NO está implementada todavía en el navegador (4C.2 pendiente).

## Vínculo con la implementación

La consulta contrasta SHA-256 fijos de los cuerpos de iniciar, finalizar, cancelar,
archivar_plan, cerrar_plan y planes_inmutables. Verifica también propietario postgres,
lenguaje PL/pgSQL, SECURITY DEFINER esperado y search_path vacío. Las huellas se
calculan offline desde el SQL candidato revisado; NO se toman de la base al instalar.
No existe tabla/flag de configuración que pueda activar la capacidad.
Normaliza únicamente CRLF a LF para tolerar Git/Windows.

Comprueba además tabla real sesiones_planes con RLS, trigger de inmutabilidad habilitado
con función/tipo esperados, ausencia de triggers de usuario adicionales en esa tabla
y ausencia de triggers de usuario deshabilitados en ella o en rutinas.
Reemplazar la RPC por un cuerpo antiguo aunque la tabla siga presente devuelve false.

`seal-capability.cjs --check` verifica que las huellas fijas coincidan con el fuente.
Sin --check resella el bloque SQL; usar sólo tras revisión de un cambio deliberado y
repetir pruebas. No forma parte del runtime, ni consulta una base de datos.

La seguridad de reserva NO depende de llamar a capacidades: v48_iniciar conserva el
INSERT del plan antes de UPDATE rutinas en la misma transacción y ahora comprueba
explícitamente la existencia del snapshot inicial igual a la proyección esperada.
También falla si un BEFORE INSERT devuelve NULL y suprime silenciosamente la fila.
Un fallo aborta reserva, revisión y archivo juntos. No hay escrituras del navegador.

## Compatibilidad y migración

Firmas y respuestas públicas previas de inicio/cierre/cancelación intactas. Clientes
anteriores no necesitan invocar capacidades. Entrenamientos normales y transición
histórica conservan su ruta; reintentos conservan UUID y comparación del plan inicial.
Se amplía 01_planes_candidata.sql, aún candidata local de aplicación única; incluye la
capacidad en la misma transacción. NO volver a aplicar 01 sobre una base ya migrada.
Si existiera tal destino, requeriría una migración incremental explícita y revisión.
No se ejecutó ninguna migración remota. No se avanzó a 4C.2.

## Pruebas ejecutadas

- node supabase/v514/static-check.cjs: PASS (estática, no parser SQL).
- node supabase/v514/seal-capability.cjs --check: PASS.
- node supabase/v514/run-isolated.cjs: PASS, dos ejecuciones; la segunda añade
  respuesta real de versión 2 y fallo de archivo con capacidad true.
- Repetidas las cinco carreras: reserve-reserve, reserve-close, close-close,
  close-delete y delete-close: todas PASS.

Basic ejecutó fixture + 03 contratos + 04 atomicidad/normal + 07 límites/permisos/
históricos + 09 capacidades; todos los procesos terminaron con código 0.
09 comprueba éxito en transacción READ ONLY como authenticated, respuesta exacta y
estable, permisos, función ausente mediante rename, versión incompatible mediante
reemplazo temporal, fallo real de permisos al consultar, drift de reserva/archivador,
trigger deshabilitado, tabla retirada, entrada no archivable y supresión de INSERT.
Las mutaciones de prueba se revierten con savepoints/ROLLBACK.
04 repite los fallos inyectados de almacenamiento y el rollback de reserva/cierre.
03/07 repiten planes, históricos, RLS, inmutabilidad, idempotencia y normal V48.
Las carreras usan dos conexiones reales y barreras de locks, no sleeps para ordenar.
No hubo fallos de pruebas SQL. El primer intento de edición con Python no ejecutó
código por ausencia del intérprete; la edición se hizo con apply_patch y Node.

Evidencia bajo %USERPROFILE%\AppData\Local\VodaFit-pg-tests:

| Escenario | Directorio |
|---|---|
| basic inicial | v514-04743459be6a40358e294b67e4df7ef5 |
| basic final | v514-51eae044463c4df4acf076c63d441a32 |
| reserve-reserve | v514-e98e5cbaca724cfa9eb930e4221f74d8 |
| reserve-close | v514-7075dee9a2d34724a5b4f9d3d6cd51e5 |
| close-close | v514-79e51a3661404cc08a34b8e57211ce08 |
| close-delete | v514-7a94b9fff55b4391b634922341e02a98 |
| delete-close | v514-bbf91d101b4b42c1bb1d3cd0ba4a187a |

Cada cluster nuevo UUID usó SCRAM, contraseña sintética, variables PG ambientales
eliminadas, 127.0.0.1:55417 y base vodafit_v514_test_main. Antes de crear la base y
cargar fixture, el arnés contrastó host/puerto/data_directory/version/base postgres.
Cada evidence.json registra comandos, aislamiento, códigos y parada. Todos detenidos.
Se conservaron logs y directorios, sin eliminar datos.

## Límites y riesgos pendientes

Esto identifica la implementación revisada; no es un diagnóstico de disponibilidad
de disco, permisos de todas las dependencias, ni una auditoría completa del esquema.
Un error operacional sigue siendo posible después de recibir true: la transacción
es la garantía contra confirmaciones parciales. Cambios legítimos incluso de comentarios
en esos cuerpos invalidan la huella hasta revisión/resellado; se bloquea conservadoramente.
No protege contra un administrador que sustituya la propia capacidad o reselle código
incorrecto. No se debe hacer rollback concurrente del contrato entre consulta y reserva:
la consulta no bloquea futuras migraciones. Gestionar ese cambio como despliegue coordinado.

No se probó PostgREST/JWT real, caché de esquema, caída física de red/disco ni Service
Worker/navegador. Ausencia y fallos de consulta son SQL reales; la regla de versión es
una especificación SQL del futuro consumidor, no una prueba de integración cliente.
Fixture sintético, sin comprobación del esquema remoto. Persisten las precondiciones
remotas del README y los límites de 4C.1-C. V47 permanece sin cambios ni pruebas nuevas.

## Archivos y Git

Modificados en esta etapa: 01_planes_candidata.sql, run-isolated.cjs y README.md.
Nuevos: seal-capability.cjs, 09_capacidades_test.sql y este informe.
El arnés actualiza además .pg-last-run.local.txt (puntero local ignorado).
El directorio supabase/v514 sigue sin seguimiento en Git, como al comenzar.
Los cambios preexistentes de index.html, sw.js, tests-v31.html, v48-lifecycle.js y
los demás archivos sin seguimiento se conservaron. Sin commits/push/merge/deploy.
