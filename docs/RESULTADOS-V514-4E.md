# V51.4 — Bloque 4E: validación integral local

Fecha: 2026-11-14. Bloque completado; no se continúa a Bloque 5.

## Alcance y reutilización

Se leyeron RESULTADOS-V514-4C2.md, RESULTADOS-V514-4D.md y supabase/v514/README.md.
Se conserva como antecedente la cobertura aprobada de generación/editor, capacidad,
recuperación, concurrencia, aislamiento de autenticación, Historial y Service Worker.
No se repitieron esas suites: faltaba unir el recorrido de inicio/cierre con la consulta
de los datos producidos por ese mismo recorrido, en lugar de un Historial preconstruido.

tests-v514-start-browser.cjs admite --integration-history y reutiliza su recorrido UI.
tests-v514-flow.cjs añade exclusivamente el puente sintético de servidor y las aserciones
de integración. Sin el flag, el runner conserva sus nueve escenarios anteriores.
El nuevo módulo es un complemento del runner, no un ejecutable independiente.

## Ejecución y resultado

`node tests-v514-start-browser.cjs --integration-history`: salida 0, dos mensajes PASS
correspondientes a un recorrido integral y sus comprobaciones de Historial.
Edge headless real; DOM, aplicación, lifecycle e IndexedDB reales; SDK/RPC sintéticos,
servidor exclusivamente loopback, Service Worker deshabilitado y red externa bloqueada.
Se utilizó el mismo Playwright externo y NODE_PATH documentados en 4C.2/4D.

Recorrido: generar pecho/bíceps → editar a dos series → doble clic en iniciar con
V48/capacidad V51.4 → omitir y recargar → restaurar → añadir extra y recargar →
registrar 12 kg × 8 → finalizar → cargar datos → abrir desde Historial.
Se verifican una sesión/cierre, rutinas sin alteración, is_special, identidad de sesión,
orden e IDs iniciales, siete ejercicios iniciales y ocho finales, extra sólo en el final,
una serie realizada y correspondencia por ejercicio_instancia. Los lectores de detalle
de Store son reales y consultan el SDK sintético con propietario/entreno obligatorios.
La UI distingue prescripción inicial/final y registros, sin mensajes de incompatibilidad.

`node --check` sobre ambos archivos de prueba: salida 0.
`git diff --check`: salida 0; avisos Git de conversión LF/CRLF preexistentes.
No hubo fallos en la ejecución nueva ni cambios de producto para satisfacer pruebas.

## Límites, riesgos y próximos pasos

El doble produce snapshots/filas desde los payloads efectivos de reserva, guardado y cierre.
Esto verifica el encadenamiento cliente/Historial, no atomicidad SQL ni equivalencia total
de la proyección sintética con PostgreSQL. No se ejecutó SQL ni se accedió a Supabase,
PostgREST, JWT/RLS o producción. Las garantías SQL siguen siendo las documentadas en
4C.1-C/D; su disponibilidad remota no se presume. Tampoco se revalidó el SW en esta etapa.

Cambios sólo en pruebas y este informe. Se preservaron los cambios locales anteriores;
sin cambios nuevos en aplicación, Timer, meta, finalización, sesiones, SQL o migraciones.
Sin commits, push, despliegue ni acceso remoto. No quedan decisiones para cerrar 4E local.
Antes de un despliegue futuro y con autorización separada: verificar drift, permisos y
contratos reales del servidor, coordinar la migración existente y distribución del cliente.
