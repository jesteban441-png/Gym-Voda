# 4C.1-B — entorno propuesto, NO autorizado para ejecutar todavía

## Inventario observado
No se encontraron postgres.exe, initdb.exe, pg_ctl.exe ni psql.exe en
C:\Program Files\PostgreSQL\17\bin, PATH, Program Files, Program Files (x86),
C:\usr, C:\Temp, Local\Programs ni carpetas temporales postgres consultadas.
Registro: PostgreSQL\Installations\postgresql-x64-17 indica Branding PostgreSQL 17,
CLT_Version 17.11.5, pero no Base Directory/Data Directory/Service ID.
No se detectaron servicios Win32_Service ni procesos postgres. Los puertos consultados
5432/5433/55417 no mostraron listeners. Son observaciones puntuales, no garantía futura.
No se instaló software ni se ejecutaron binarios PostgreSQL.

## Comandos propuestos para una autorización posterior
NO ejecutar este procedimiento hasta localizar y verificar los cuatro binarios 17.x.
Revalidar el puerto inmediatamente antes del arranque. Cluster NUEVO, no sólo base nueva.
No usar servicios Windows, tareas programadas ni instalaciones existentes de datos.

PowerShell, desde el repositorio:

```powershell
$pgTestBin = 'C:\Program Files\PostgreSQL\17\bin' # reemplazar sólo por ruta verificada
foreach ($exe in 'postgres.exe','initdb.exe','pg_ctl.exe','psql.exe') {
  if (!(Test-Path -LiteralPath (Join-Path $pgTestBin $exe))) { throw "Falta $exe" }
}
$pgTestRoot = Join-Path $env:LOCALAPPDATA ('VodaFit-pg-tests\v514-' + [guid]::NewGuid().ToString('N'))
$pgTestData = Join-Path $pgTestRoot 'data'
$pgTestPort = 55417
$pgTestDb = 'vodafit_v514_test_main'
if (Test-Path -LiteralPath $pgTestRoot) { throw 'El destino debe ser nuevo' }
if (Get-NetTCPConnection -State Listen -LocalPort $pgTestPort -ErrorAction SilentlyContinue) { throw 'Puerto ocupado' }
# No heredar conexión/credenciales de otros entornos.
'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSERVICE','PGSERVICEFILE','PGOPTIONS' |
  ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_) -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Path $pgTestRoot | Out-Null
$env:PGPASSFILE = Join-Path $pgTestRoot 'unused-password-file'
& (Join-Path $pgTestBin 'initdb.exe') -D $pgTestData -U postgres -W --auth-host=scram-sha-256 --auth-local=scram-sha-256 --encoding=UTF8
if ($LASTEXITCODE -ne 0) { throw 'initdb falló' }
# Contraseña nueva EXCLUSIVA de este cluster; no reutilizar la de VodaFit.
# Revisar pg_hba.conf generado: sólo loopback, sin trust, sin redes externas.
Get-Content (Join-Path $pgTestData 'pg_hba.conf')
& (Join-Path $pgTestBin 'pg_ctl.exe') -D $pgTestData -l (Join-Path $pgTestRoot 'server.log') -o "-h 127.0.0.1 -p $pgTestPort" -w start
if ($LASTEXITCODE -ne 0) { throw 'Arranque falló' }
$pgTestPsql = Join-Path $pgTestBin 'psql.exe'
$pgTestArgs = @('-X','-W','-h','127.0.0.1','-p',"$pgTestPort",'-U','postgres','-v','ON_ERROR_STOP=1')
& $pgTestPsql @pgTestArgs -d postgres -c 'SELECT version(),current_user,current_database(),inet_server_addr(),inet_server_port(); SHOW data_directory;'
# DETENERSE si versión !=17.x, puerto/directorio no coinciden EXACTAMENTE.
& $pgTestPsql @pgTestArgs -d postgres -c "CREATE DATABASE $pgTestDb;"
if ($LASTEXITCODE -ne 0) { throw 'Crear base falló' }
& $pgTestPsql @pgTestArgs -d $pgTestDb -f supabase/v514/02_fixture_descartable.sql
if ($LASTEXITCODE -ne 0) { throw 'Fixture falló' }
foreach ($test in '03_contratos_test.sql','04_atomicidad_test.sql','07_limites_permisos_historicos.sql') {
  & $pgTestPsql @pgTestArgs -d $pgTestDb -f (Join-Path 'supabase/v514' $test)
  if ($LASTEXITCODE -ne 0) { throw "Falló $test" }
}
```

Los comandos SQL anteriores son documentación para autorización futura, no fueron ejecutados.
Guardar transcripción sin contraseñas. El rol postgres es propio del nuevo cluster.
El fixture crea roles de cluster una vez: para cada escenario de concurrencia crear OTRO cluster
nuevo mediante el mismo procedimiento; no intentar repetir roles sobre la instalación real.

## Concurrencia reproducible, sin sleeps de coordinación
Una base fixture fresca por fila. Dos terminales psql apuntando al MISMO cluster descartable:

| Caso | setup first | A action | B action | retry action | expected |
|---|---|---|---|---|---|
| Reserva/cierre | reserve | reserve | finish | finish | finalizada |
| Dos cierres mismo UUID | finish | finish | finish | finish | finalizada |
| Cierre/eliminación | finish | finish | remove | remove | eliminada |
| Eliminación/cierre tardío | remove | remove | finish | finish | eliminada |

Plantillas exactas (sustituir VALOR por la celda correspondiente):
```powershell
& $pgTestPsql @pgTestArgs -d $pgTestDb -v first=VALOR -f supabase/v514/08_carreras_setup.sql
& $pgTestPsql @pgTestArgs -d $pgTestDb -v action=VALOR -f supabase/v514/08_carreras_A.sql
# Segunda terminal, mismas variables de conexión explícitas, mientras A espera:
& $pgTestPsql @pgTestArgs -d $pgTestDb -v action=VALOR -f supabase/v514/08_carreras_B.sql
# B debe salir 0; si no, responder false al prompt A para ROLLBACK.
# Responder true al prompt A sólo tras PASS B, después:
& $pgTestPsql @pgTestArgs -d $pgTestDb -v action=VALOR -v expected=VALOR -f supabase/v514/08_carreras_retry.sql
```
B exige lock_timeout antes del commit de A. Su reintento se hace en transacción nueva.
Los escenarios comprueban serialización + resultado tras reintento, no simulan dos commits
simultáneos. La reserva/reserva previa permanece en 05/06, también sobre fixture fresco.

## Parada y eliminación posteriores (autorización explícita)
```powershell
& (Join-Path $pgTestBin 'pg_ctl.exe') -D $pgTestData -m fast -w stop
if ($LASTEXITCODE -ne 0) { throw 'No borrar: parada no confirmada' }
$pgTestAllowed = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'VodaFit-pg-tests')) + '\'
$pgTestResolved = [IO.Path]::GetFullPath($pgTestRoot)
if (!$pgTestResolved.StartsWith($pgTestAllowed,[StringComparison]::OrdinalIgnoreCase) -or
    (Split-Path $pgTestResolved -Leaf) -notmatch '^v514-[0-9a-f]{32}$') { throw 'Destino inseguro' }
if (Test-Path -LiteralPath (Join-Path $pgTestData 'postmaster.pid')) { throw 'Cluster posiblemente activo' }
# Revisar $pgTestResolved y archivar logs antes de autorizar este último comando.
Remove-Item -LiteralPath $pgTestResolved -Recurse -Force
```
No DROP DATABASE, no eliminación de servicios, no rutas obtenidas desde instalaciones previas.
Si aparecen reparse points/junctions en el directorio, detenerse y revisar antes de eliminar.
