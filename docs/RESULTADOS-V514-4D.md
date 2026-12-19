# V51.4 — Bloque 4D: consulta de planes y registros de Día especial

Fecha: 2026-11-14. Implementación y pruebas locales. Bloque 4D completado; sin avanzar a otro bloque.

## Archivos y comportamiento

- `index.html`: lectores de Store para `entrenos` y `sesiones_planes`, filtrados por propietario y entrenamiento, mediante el cliente autenticado existente. Son SELECT; no hay RPC nueva ni escrituras de snapshots.
- El botón de Día especial en el detalle del Calendario abre tres secciones verticales: Plan inicial, Plan final y Registros realizados. El Historial enlaza al mismo modal por `entrenoId` cuando el entrenamiento cargado está identificado como especial. El detalle normal conserva su ruta.
- Los planes muestran orden, nombres archivados, prescripción, notas, selección muscular/variante, omitidos y extras. No se obtienen del catálogo ni de la rutina vigente. La prescripción se identifica explícitamente como distinta de las series realizadas.
- Los registros reutilizan la consulta paginada `listSessionRegistros` y el render existente. La agrupación del nuevo detalle usa exclusivamente `ejercicio_instancia`; cada fila sin instancia se muestra separada. La correspondencia con el plan final compara esa instancia con el ID archivado. No se atribuyen registros por nombre o fecha.
- Sin fila de archivo, se informa ausencia histórica; en transición puede faltar sólo el inicial o también el final. Los errores de consulta/verificación y los formatos incompatibles tienen mensajes distintos. Las series vinculadas siguen disponibles aunque fallen los planes.
- Cada sección tiene carga y reintento independientes. Se verifican propietario, época de autenticación y conexión del modal después de cada espera del controlador. Una segunda lectura del entrenamiento detecta eliminación durante la carga; al confirmarla se retiran todas las secciones y se ignoran respuestas tardías. Se comprueba también identidad de sesión y cantidad de registros nativos.
- `sw.js`: sólo resellado de hashes/BUILD con `v49-release.cjs --seal`; sin cambio del protocolo de actualización ni de versión visible.
- `tests-v514-history.cjs`: nuevo runner de navegador con SDK sintético, Store y DOM reales; servidor loopback y bloqueo de toda petición externa.

## Pruebas ejecutadas

| Comando | Resultado |
|---|---|
| `node tests-v514-history.cjs` | 11 escenarios PASS, salida 0 |
| `node tests-v514-start.cjs` | 43 PASS, 0 FAIL |
| `node tests-v514-start-browser.cjs` | 9 escenarios PASS, salida 0 |
| `node tests-v513-confirmation.cjs` | 8 PASS, 0 FAIL |
| `node tests-v49-runner.cjs` | 20 escenarios PASS, salida 0 |
| `node v49-release.cjs` | PASS: SRI, hashes, versiones y sintaxis |
| `git diff --check` | Sin errores de espacios; avisos de conversión LF/CRLF de Git |

Los navegadores usaron Edge headless y Playwright ya disponible mediante NODE_PATH:
`%USERPROFILE%\AppData\Local\Temp\claude\C--Users-Voda-Documents-GitHub-Gym-Voda\ac7e4ee7-aca9-4884-8d66-c90f82273332\scratchpad\pw-temp\node_modules`.

Cobertura específica: filtros por propietario/ID, entradas desde Calendario e Historial, históricos sin fila y de transición, versiones desconocidas, IDs duplicados, escape HTML, errores de tabla/red y reintentos independientes, más de 1000 registros, cero registros, discrepancia de cantidad, borrado concurrente, cierre/reapertura de modal, cambio A-B-A y V47 sin asociaciones inferidas.
Verificación visual a 360 × 780 px, sin desborde horizontal; capturas locales en `%TEMP%\vodafit-4d-mobile.png` y `%TEMP%\vodafit-4d-records.png`.

Las primeras corridas del runner nuevo fallaron porque su fixture no montaba la pantalla completa de Registro y luego no expandía el grupo del Historial. Se corrigió el arnés; no se alteró comportamiento del producto para satisfacerlo. La corrida completa final pasó. La captura inicial coincidía con el splash; el runner ahora espera su cierre y captura sin animaciones.

## Límites y alcance preservado

- Sin acceso remoto ni verificación de PostgREST/JWT/RLS real: los SELECT dependen del contrato y permisos existentes de `supabase/v514`. Tabla o permisos ausentes se muestran como error recuperable, no como ausencia histórica.
- No hace falta una migración nueva para 4D; no se modificó ni ejecutó SQL. La disponibilidad remota de la migración anterior no se presume.
- Las consultas separadas no constituyen una transacción de lectura ni una suscripción en tiempo real. Una eliminación posterior a la última comprobación se detecta al actualizar/reabrir, no instantáneamente.
- Se conserva la ventana existente de listas de Historial/entrenamientos; el enlace requiere que `state.entrenos` contenga el entrenamiento especial. El detalle de registros sí pagina todas las filas vinculadas. V47 sin `entreno_id` fiable conserva su Historial general; no se reconstruye una sesión.
- Sin cambios a módulos V48, Timer, meta, sesiones activas, rutina/persistencia, finalización ni entrenamientos normales. Los cambios preexistentes de `v48-lifecycle.js`, `tests-v31.html` y demás archivos del usuario se conservaron.
- Sin commits, push, despliegue ni decisiones pendientes para completar este bloque local.
