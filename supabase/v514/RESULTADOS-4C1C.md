# V51.4 / 4C.1-C — validación PostgreSQL local

Fecha: 2026-11-13. Sólo datos sintéticos. No se contactó Supabase ni una base existente.

## Procedencia
Fuente: https://www.enterprisedb.com/download-postgresql-binaries
Enlace Windows x64 17.12: https://sbp.enterprisedb.com/getfile.jsp?fileid=1260667
Redirección HTTPS: https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip
Checksum del proveedor: misma URL + .sha256
SHA-256 verificado: a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c
Tamaño verificado: 386263884 bytes. Versión de postgres/initdb/pg_ctl/psql: 17.12.
ZIP completo extraído en %USERPROFILE%\AppData\Local\VodaFit-pg-tools\17.12-7f32cedfca964519a3e1dcfd3fbf5321. Se conservaron ZIP, vendor.sha256 y provenance.json.
El fixture instaló pgcrypto con éxito. No se ejecutó instalador ni se registró servicio.
Dos intentos iniciales con Invoke-WebRequest fueron cancelados; la descarga completa se hizo
con curl --fail --location --proto '=https'. El hash y la procedencia HTTPS se comprobaron
antes de ejecutar binarios. La fuente y checksum proceden del mismo proveedor (no firma independiente).

## Aislamiento y comandos
Cada ejecución usó un directorio nuevo UUID bajo %USERPROFILE%\AppData\Local\VodaFit-pg-tests, credenciales aleatorias exclusivas,
SCRAM, -h 127.0.0.1 -p 55417, base vodafit_v514_test_main. Ningún cluster previo fue reutilizado.
Antes del fixture se comprobó por consulta host, puerto, versión y data_directory exacto;
la base se creó únicamente después de verificar el cluster. No se heredaron variables PG.
pg_hba.conf sólo contiene loopback/conexión local SCRAM. Escucha TCP efectiva 127.0.0.1.

Comandos de validación ejecutados desde el repo:
- node supabase/v514/run-isolated.cjs
- node supabase/v514/run-isolated.cjs reserve-reserve
- node supabase/v514/run-isolated.cjs reserve-close
- node supabase/v514/run-isolated.cjs close-close
- node supabase/v514/run-isolated.cjs close-delete
- node supabase/v514/run-isolated.cjs delete-close

Cada evidence.json conserva ejecutable, argumentos, códigos de salida y prueba de aislamiento;
los logs por paso conservan stdout/stderr. Las contraseñas NO están en el informe ni argumentos.
Los directorios contienen un archivo de contraseña únicamente sintética para revisión local.
El script run-isolated.cjs documenta también las invocaciones completas de initdb/pg_ctl/psql.

## Resultados ejecutados
| Escenario | Resultado | Detenido | Directorio de evidencia |
|---|---|---|---|
| close-close | PASS | Sí | v514-0feb75a0b20e46ebbcb6d9595d2ba1f7 |
| arranque inicial | FALLO de arnés, sin fixture | Sí | v514-2434281771b94372984adcc4ddecbf88 |
| basic | PASS | Sí | v514-b197cb25c8ea4395a7236d04b832c53d |
| reserve-reserve | PASS | Sí | v514-b809b8487f1f40e29a3dcf2f36cafa50 |
| reserve-close | PASS | Sí | v514-b8affc707b75444097303e4b45805364 |
| delete-close | PASS | Sí | v514-ea906d6fa69f4ac691b90406b4c178f7 |
| close-delete | PASS | Sí | v514-fcef5fc06e0149c6ba17bb063307ab40 |

La ejecución basic cargó 02_fixture_descartable.sql, que aplica 01 candidata una sola vez,
y ejecutó 03_contratos_test.sql, 04_atomicidad_test.sql y 07_limites_permisos_historicos.sql.
Todas terminaron con código 0 y sus aserciones PASS; sin errores SQL inesperados.

Verificado: inicial/final ordenados; instancias y prescripción; omitir/restaurar/extras;
ejercicios sin completar; resultados reales sin duplicación; reintento idéntico y divergente;
revisión; inmutabilidad; tamaño de entrada y salida 1 MiB; RLS y denegación de escritura;
histórico con final disponible y no disponible, siempre sin inventar inicial; normal V48 con
firmas existentes; conservación de slots y un único entrenamiento contado.

Atomicidad: los fallos INJECTED_ARCHIVE_FAILURE son esperados y atrapados por las pruebas.
Se comprobó ausencia de reserva parcial y rollback del cierre, incluidos resultados reales,
comprobante y cambios en sesión. No se simularon fallos físicos de disco.

Concurrencia: dos conexiones simultáneas. A conserva transacción abierta; B debe bloquearse
y producir lock_timeout esperado; A confirma y B reintenta en transacción nueva. Verificado
reserva/reserva, reserva/cierre, cierre/cierre, cierre/eliminar y eliminar/cierre tardío.
No hay dos commits simultáneos: la garantía comprobada es serialización y reintento correcto.
La pérdida de respuesta se modela descartando el resultado y repitiendo después del commit;
no se cortó físicamente la conexión durante un commit.
Se reutilizó 08 y el auxiliar act para reserva/reserva; no se ejecutaron por separado 05/06,
que cubren ese mismo escenario manualmente.

Eliminación: cascada de entrenamiento, registros reales y ambos snapshots; comprobante eliminado
conservado. Los reintentos de cierre devuelven eliminada y la nueva reserva de la UUID terminal
es rechazada. Cancelación elimina el archivo pendiente.

## Fallos y correcciones
1. Primer arnés: pg_ctl arrancó bien pero su descriptor heredado mantuvo abierta la captura
por pipes. Se detuvo controladamente ese cluster; la posterior consulta de aislamiento fue
rechazada por conexión cerrada. No se cargó fixture. Evidencia retenida, no se cuenta como PASS.
2. Se corrigió run-isolated.cjs para escribir stdout/stderr directamente a archivos; ejecución
completa repetida desde cluster nuevo. Se validó su sintaxis con node --check.
3. Prompt de 08_carreras_A.sql corregido para COMMIT sólo con true; false produce ROLLBACK.
4. No fue necesario corregir la migración SQL candidata ni los contratos de producto.

## Pendientes y límites
No se verificó esquema remoto ni compatibilidad con drift de funciones/grants productivos.
Fixture mínimo simula auth.uid; no prueba JWT/PostgREST reales. No se probó migración cruzada
con reservas/cierres en vuelo, ni apagón/disco lleno. No se ejecutaron pruebas de navegador,
Service Worker, épocas A-B-A, V47 ni integración de Historial en esta etapa.
Meta/racha se protegen por ausencia de doble entrenamiento SQL; no se ejecutó su JavaScript.
La guarda de nuevos especiales sólo V48 sigue pendiente de 4C.2. No desplegar todavía.

## Cierre
Todos los clusters registrados fueron detenidos con pg_ctl -m fast -w stop.
No se encontraron procesos postgres/listener 55417/servicios PostgreSQL al finalizar.
Se conservaron TODOS los directorios y logs; no se eliminaron carpetas.
Archivos cliente y Bloques 1–3 intactos (hashes contrastados con 4C.1-B).
Sin commits, push, deploy ni inicio de 4C.2.
