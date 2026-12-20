# Primera activación controlada

El CMD normal solo ensaya. El modo --prepare necesita acceso efímero independiente de lectura de producción por VF_PRODUCTION_READ_TOKEN, inyectado en el proceso por un lanzador de confianza. No persistirlo ni pasarlo por argumentos. La conexión OAuth del asistente permite la misma consulta por separado. El modo de preparación no otorga permiso para publicar.

1. Exigir rama protegida, PR sobre ab7bf42, sin fusión automática, Actions verify verde para la revisión y Preview verificada. Comprobar en Vercel la vinculación al proyecto, rama, hooks, permisos de promoción y exclusión del despliegue Git automático de main. Si no puede excluirse un despliegue prematuro, detenerse antes de fusionar.
2. Comparar en vivo con preflight.live. Si hay divergencia, historial parcial o migraciones nuevas detenerse. La adopción solo reconoce el estado V51.4 verificado. No atribuye ejecuciones históricas sin evidencia.
3. Obtener permiso explícito de fusión para el SHA completo del PR, base exacta y árbol. Antes de cambiar nada generar respaldo de producción nuevo en carpeta exclusiva con el mecanismo local, verificar origen, verifyCopy y restauración aislada con el mismo hash. Revisar integridad y compatibilidad. Nunca usar el respaldo sintético. Mantener exclusión durante toda la operación.
4. Usar merge commit del PR con SHA condicionado, sin squash ni rebase. Comprobar ambos padres, árbol y main remoto. Preparar bundle del SHA resultante en directorio nuevo fuera del repositorio. Registrar despliegue estable previo. Repetir lectura en vivo y comprobar respaldo. Exigir autorización independiente de ejecución para el challenge exacto, incluido destino, SQL de adopción, artefacto y vencimiento. El resumen por sí solo no autoriza. Consumir una sola vez y volver a validar los controles inmediatamente antes de escribir.
5. Solo con ejecutor habilitado y autorizado, aplicar adoption en una transacción, releer baseline e historial vacío, validar permisos y compatibilidad. Publicar únicamente el paquete estático verificado por vía explícita de Vercel. Nunca promover Preview porque usa Testing. Comprobar dominio, ID de despliegue, verifyPublished y apertura sin guardar datos. Registrar hashes, PR, Actions, tiempos y resultado fuera de Git.

## Incidentes

- Antes de COMMIT, abortar la transacción y confirmar ausencia del historial nuevo. Si main ya cambió, dejar el sitio anterior y corregir por PR.
- Si se pierde la respuesta, no reintentar. Reconciliar esquema, historial y estado remoto. Si se confirmó COMMIT, conservarlo y mantener la web anterior hasta resolver. Cualquier corrección SQL requiere otro plan autorizado.
- Tras desplegar, congelar cambios, verificar qué despliegue sirve el dominio y, con autorización de recuperación, reasignar al despliegue estable registrado tras comprobar compatibilidad. Verificar de nuevo el contenido y la PWA. No restaurar automáticamente datos ni forzar Git.
- Persistir fase antes de cada efecto externo. Ante estado desconocido bloquear nuevos intentos hasta reconciliar. GitHub, PostgreSQL y Vercel no forman una transacción única.
