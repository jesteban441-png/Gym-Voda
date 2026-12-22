# Actualizaciones de VodaFit

## Operación habitual

Abrir **Actualizar VodaFit.cmd** de la copia revisada de main en Windows. El acceso directo debe apuntar a `deploy/Actualizar VodaFit.cmd`. La copia anterior del escritorio no se reemplaza al aprobar un PR. Durante la instalación del nuevo motor el operador debe actualizar ese acceso y conservar los archivos de auditoría del perfil Windows.

1. Esperar los controles automáticos. Debe haber un único PR de versión listo para revisión desde una rama codex del repositorio, con la base actual, sin fusión automática, con la protección estricta, Actions y Preview correctos. El desarrollo, la revisión del SQL y la validación previa en Testing corresponden al equipo que entrega el PR.
2. Ingresar la contraseña de PostgreSQL únicamente en la ventana de respaldo. El programa comprueba el archivo y restaura una copia de ensayo en un clúster temporal de loopback.
3. Revisar el destino, PR, árbol, SHA, huellas de SQL, paquete y respaldo. Confirmar una vez. Cancelar no autoriza operaciones nuevas. El consentimiento vence en diez minutos. Solo **VERIFIED** acredita que la publicación terminó.

El permiso cubre una fusión con padres y árbol definidos. GitHub asigna el SHA de fusión después de confirmar. El programa verifica esa topología y registra el SHA resultante. La revisión servida corresponde al head aprobado. En reanudaciones también se incluyen las identidades ya conocidas de la fusión y el despliegue. El recibo local impide repetir el consentimiento bajo la misma cuenta Windows. No protege frente al control malicioso de esa cuenta.

## Preparación técnica

- Node, Git Credential Manager, PowerShell 7, PostgreSQL 17.12 y CLI de Vercel del perfil local. El motor no instala servicios. La rama de versión debe conservar el motor, el filtro, la configuración de Vercel, el sellador y los workflows de main. Los cambios de infraestructura requieren revisión independiente.
- Los contenidos web admitidos son el shell, scripts vN, imágenes de raíz, vendor y ejercicios. Las nuevas familias de archivos requieren revisar el empaquetador. Preview usa Testing. El paquete de producción se reconstruye desde objetos Git del candidato y se compara con el inventario remoto y los bytes servidos.
- La CA pública de [Supabase](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) está incluida en el motor. Se comprueban huella DER, firma y vigencia antes de invocar libpq con verify-full. No depende del almacén global. La rotación de la raíz requiere un cambio revisado de certificado y huella. Los ensayos desechables solo admiten loopback.
- Para cada migración nueva, entregar un par de archivos SQL con el mismo nombre en supabase/migrations y supabase/checks. El identificador tiene 14 dígitos, guion bajo y nombre en minúscula. El segundo archivo contiene una condición booleana. Entregar también supabase/profiles/ID.json con signature, items, extended y total verificados en Testing con las consultas de preflight. Usar cambios aditivos compatibles con la aplicación anterior. No usar metacomandos, control transaccional ni efectos externos. El SQL se considera código privilegiado y requiere revisión. Testing debe tener el historial exacto aprobado antes de publicar. El actualizador no aplica SQL desconocido en Testing.
- La referencia histórica de vf_release identifica la instalación inicial. No equivale a la versión publicada. El historial debe ser un prefijo exacto de las migraciones, y los perfiles antes y después deben coincidir. Las pendientes se ensayan tras la aprobación en la restauración aislada y se aplican bajo bloqueo en una sentencia transaccional con comprobaciones. El contrato heredado es un mínimo técnico. Para nuevas funciones ampliar los controles de compatibilidad en el PR correspondiente.

## Incidentes y credenciales

Los respaldos, recibos y eventos quedan fuera de Git, en VodaFit-Actualizaciones del usuario. No borrar manualmente current-update.json, unresolved.json, recibos ni bloqueos. Conservar el último respaldo válido. Los registros incluyen fase, código, salida numérica y fragmentos reconocidos del diagnóstico. El resto se clasifica como UNCLASSIFIED para evitar filtrar secretos. Los errores remotos que no incluyen causa segura conservan su código de control.

Al reabrir el CMD, el motor contrasta GitHub, el historial y los esquemas de ambos proyectos, el dominio y los metadatos de Vercel. Una respuesta perdida después de un efecto confirmado permite continuar sin repetirlo. Una publicación ya activa solo requiere verificación. Las operaciones pendientes requieren consentimiento nuevo. Si el resultado sigue incierto, falta evidencia o hay varios despliegues, se detiene para revisión. Nunca se restaura producción automáticamente. Revertir el dominio o corregir SQL requiere un plan expresamente autorizado.

El incidente de la primera activación tiene un tratamiento independiente. El modo de auditoría revisa solo en lectura el despliegue, los recibos, los datos y el historial. El modo de cierre exige el motor incorporado a main, autorización independiente, confirmación local y segunda comprobación. Archiva el incidente sin promover ni modificar SQL. Si hubo actividad legítima que cambió las huellas históricas se exige conciliación humana.

Un 403 solo se admite para el mapa exacto de jsPDF 2.5.1 cuya huella está fijada, si el shell no lo exige, el inventario coincide y los dos accesos autenticados por dominio y URL inmutable devuelven los bytes esperados. Se registra como privado. Cualquier otro 403 o falta de evidencia detiene el cierre.

Renovar accesos únicamente en la interfaz del proveedor y en el configurador local cifrado DPAPI. Para Supabase usar Database Read only limitado al proyecto respectivo. Para Preview usar el acceso de automatización de Vercel, para CLI la sesión del equipo y para GitHub Git Credential Manager. Hay aviso anticipado si el proveedor entrega vencimiento legible. Los tokens opacos se validan mediante solicitudes reales de lectura. No pegar secretos en mensajes ni en Git.

## Pruebas

El modo --acceptance del CMD crea Git temporal, PostgreSQL aislado y HTTP local. Simula los proveedores y la aprobación, parte de datos ficticios, realiza cuatro ciclos, restaura respaldos y recupera una carga interrumpida. No recibe rutas o destinos externos. El workflow verifica sintaxis, regresiones del producto, rechazos, TLS, integridad y reconciliación. Las pruebas Windows y la comprobación autenticada de Preview se realizan fuera de Actions, sin secretos en GitHub.
