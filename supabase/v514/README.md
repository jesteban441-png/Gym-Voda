# V51.4 — estado local consolidado (2026-11-14)

4C.2, 4D, 4E y Bloque 5 están completados localmente. La candidata SQL fue
probada sólo en PostgreSQL descartable; no se acredita instalación en Supabase real.
4C.2 integra capacidades e inicio/recuperación; 4D consulta planes y registros;
4E verifica el recorrido integrado; Bloque 5 permite repetir el plan final como
preparación nueva, sin copiar progreso ni descartar un entrenamiento activo.
Evidencia: [4C.2](../../docs/RESULTADOS-V514-4C2.md),
[4D](../../docs/RESULTADOS-V514-4D.md), [4E](../../docs/RESULTADOS-V514-4E.md)
y [verificación e inventario 6A.1](PREPARACION-6A1.md).
Las menciones siguientes a fases pendientes o «NO ejecutada» son antecedentes
de 4C.1-A/B, no el estado actual. Se conservan sus límites y precondiciones remotas.
Publicación, comparación del esquema real y autorización de acceso remoto siguen pendientes.

## Antecedente: V51.4 / 4C.1-A — preparación de candidata local

No aplicar en producción. Este paquete es preparación estática, no demuestra aceptación de 4C.1.

## Archivos y diseño
01 es una migración de una sola aplicación, transaccional, que falla si la tabla ya existe.
Crea sesiones_planes, RLS de lectura de archivos finalizados del propietario, protección de
inmutabilidad, proyección versionada de day y marcadores explícitos de transición.
Reemplaza los cuerpos de iniciar/finalizar/cancelar conservando sus firmas y grants.
El cuerpo de finalizar deriva de V48/12; inicio y cancelación de V48/02.
No modifica hash_cierre, confirmSession, objetos de sesión ni archivos del navegador.
Eliminar usa la FK en cascada ya enlazada al entrenamiento; conserva el comprobante terminal.
No existe una escritura posterior del navegador para completar el archivo.

El inicial se captura antes de actualizar rutinas dentro de la misma reserva. El final se
captura tras insertar los resultados pero antes de terminar la transacción: un error revierte
TODAS esas escrituras. Una sesión de transición admite final no_disponible solamente ante
errores de formato de archivo expresamente enumerados; no se silencian fallos de almacenamiento.
El hash de cierre anterior se mantiene: los reintentos terminales no recapturan planes.
El inicial proyectado se compara en reintentos de reserva nueva (orden de array significativo).
La proyección omite datos de ejecución y metadatos editoriales; conserva notas, selección muscular,
variante, series/reps, identidad, orden, omitido y extra. No añade un catálogo inventado.

## Precondiciones remotas pendientes
No se inspeccionó Supabase. Antes de cualquier aplicación futura comparar pg_get_functiondef,
propietarios, ACL, RLS, triggers, FKs y sobrecargas con V48/01,02,07,12. La candidata sólo verifica
algunas dependencias y NO garantiza ausencia de drift. No sustituir funciones remotas distintas.
La barrera ACCESS EXCLUSIVE en rutinas clasifica sesiones activas sin hueco; medir bloqueo y
planificar ventana. Tiempo límite produce rollback. No forzar ni desactivar triggers.
Los especiales V47 no adquieren snapshots: la guarda de nuevos especiales sólo V48 corresponde
al futuro 4C.2, sin perder el editor. No desplegar como garantía completa antes de esa guarda.
Cliente antiguo V48: firmas, resultados y día intactos; la captura ocurre en servidor.
No hay cambio de Service Worker en esta etapa. Futuro cliente: sellar V49/SRI y probar actualización
con pestañas antiguas ocupadas; no forzar recarga de sesiones.

## Ejecución FUTURA (requiere autorización; nada de esto fue ejecutado)
1. Crear un CLUSTER NUEVO descartable PostgreSQL 17 con rol postgres y pgcrypto disponible,
   en directorio exclusivo de pruebas. No usar la instalación/cluster con datos reales.
   El fixture crea roles de cluster: por eso una base vacía dentro de un cluster real NO alcanza.
2. Fijar manualmente host 127.0.0.1, puerto exclusivo verificado y nombre
   vodafit_v514_test_YYYYMMDD. No usar PGSERVICE ni DATABASE_URL ni credenciales remotas.
3. Antes de ejecutar scripts comprobar con consulta de solo lectura:
   current_database(), inet_server_addr(), inet_server_port(), current_user y data_directory.
   Confirmar que directorio/puerto son los del cluster descartable recién creado.
   El prefijo de base de los tests es una segunda guarda, NO prueba aislamiento por sí solo.
4. Con psql -X --set=ON_ERROR_STOP=1 -h 127.0.0.1 -p PUERTO -U postgres
   -d vodafit_v514_test_YYYYMMDD -f ARCHIVO ejecutar en orden:
   02_fixture_descartable.sql (incluye migraciones base y candidata),
   03_contratos_test.sql, 04_atomicidad_test.sql.
   El fixture modela un esquema mínimo sintético: NO reemplaza verificar esquema remoto.
5. Concurrencia: misma base, dos conexiones independientes. Ejecutar 05_concurrencia_A.sql;
   cuando solicite confirmación, ejecutar B. B debe verificar lock_timeout mientras A conserva
   su transacción. Confirmar A sólo después de terminar B. Ejecutar 06_concurrencia_retry.sql.
   A confirma datos sintéticos; usar cluster fresco para repetir la suite completa.
6. Conservar stdout, stderr, códigos de salida, versión PostgreSQL y evidencia del destino.
   Un PASS textual no basta si el proceso salió distinto de cero.
No se incluye comando destructivo ni automatismo que adivine host/credenciales.

## Cobertura preparada
03: reserva, orden/IDs, omitir/restaurar/extra, cero series realizadas, cierre, reintentos
idénticos/divergentes, revisión, inmutabilidad, slots, conteo de entrenamiento único,
eliminación sin resurrección, transición sin reps, RLS y denegación de escritura.
04: fallos inyectados en captura inicial/final, rollback incluyendo registros realizados,
cancelación sin huérfanos y rutina normal con firmas de 4/6 argumentos existentes.
05/06: dos conexiones reales, bloqueo durante reserva y reintento tras commit (respuesta perdida).
La métrica SQL comprueba conteos, no ejecuta funciones JavaScript de meta/racha.

## Matriz adicional pendiente de ampliar/ejecutar en PostgreSQL
- Migración cruzada con reserva/cierre en vuelo y clasificación de transición.
- Transición con final disponible; históricos sin fila; tamaños frontera 1 MiB y tipos inválidos.
- Competencia cierre/cierre, cierre/eliminar, propietarios independientes y misma UUID entre owners.
- Rollback por fallo de comprobante terminal, disco y cascada; lectura sin permisos/anon.
- Captura final con ejecución completada en camino exitoso y reintento después de perder conexión.
- Validar esquema sintético contra esquema real de sólo lectura y todos los tests V48 existentes.
Cambio A-B-A y Service Worker requieren posteriores pruebas de navegador; SQL usa auth.uid
por llamada y no conoce épocas del cliente. No afirmar cobertura de navegador desde estos tests.

## Verificación estática
node supabase/v514/static-check.cjs
Comprueba firmas, invariantes textuales, includes y pares de delimitadores. No parsea PL/pgSQL,
no conecta y no ejecuta SQL. Las pruebas PostgreSQL están PREPARADAS, NO APROBADAS.

## Ampliación 4C.1-B (preparada, NO ejecutada)
07 añade fronteras de entrada/salida 1 MiB, tipos inválidos, IDs duplicados, vacío,
inmutabilidad inicial, final histórico disponible, ejecución completada, RLS de archivo
pendiente/final, denegación INSERT/UPDATE/anon y cascada con registros reales.
08_setup/A/B/retry cubre reserva/cierre, cierre/cierre, cierre/eliminar y eliminar/cierre tardío.
Reutiliza cuerpos RPC y fixture; exige barrera manual entre conexiones, sin carreras por sleep.
Ver ENTORNO-4C1B.md para inventario de binarios y comandos FUTUROS de aislamiento.

Pendientes reales: ejecutar todo en PostgreSQL 17, verificar parser PL/pgSQL y privilegios del
fixture; migración simultánea con reservas/cierres; almacenamiento/caídas de proceso reales;
comparación con esquema desplegado; pruebas de navegador A-B-A/Service Worker en fase posterior.
No se declara compatibilidad ni aceptación PostgreSQL a partir de comprobaciones textuales.

## Ejecución 4C.1-C
La validación PostgreSQL 17.12 aislada ya se ejecutó. Consultar RESULTADOS-4C1C.md y
resultados-4c1c.json para resultados reales, correcciones del arnés, rutas de evidencia y límites.
Las notas anteriores de «NO ejecutada» describen el estado al preparar 4C.1-A/B; no sustituyen
el informe posterior. La candidata NO fue aplicada a producción ni a staging.

## Ampliación 4C.1-D
La candidata incluye v514_capacidades() con huellas fijas de implementación y una
comprobación independiente del INSERT inicial. Ver RESULTADOS-4C1D.md para contrato,
pruebas PostgreSQL ejecutadas y límites. El cliente 4C.2 sigue pendiente.
Antes de ejecutar: node supabase/v514/seal-capability.cjs --check.
