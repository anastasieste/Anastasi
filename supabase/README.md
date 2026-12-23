# Activación del Portal Miembros

GitHub Pages sirve el sitio y Supabase mantiene las cuentas, los permisos y las solicitudes. El registro requiere confirmar el correo antes de avisar a la administración. Los escuadrones muestran únicamente conteos de miembros aprobados. Las solicitudes, nombres y correos son privados.

## Conectar el servicio

- En un proyecto Supabase dedicado, aplica la migración con `supabase db push` y despliega `callsign-login` y `member-mail` con `supabase functions deploy`. Conserva la configuración de autenticación de las funciones del archivo `config.toml`.
- En Auth, configura como Site URL `https://anastasieste.github.io/Anastasi/` (incluye la barra final). Activa confirmación de correo y exige al menos 9 caracteres, mayúscula, minúscula, número y símbolo. La regla del formulario coincide con el ajuste disponible en Supabase.
- Desde el Gmail de Anástasi, crea un proyecto en [Google Apps Script](https://script.google.com/), copia el archivo `google-mail/Code.gs` y agrega en Configuración del proyecto una propiedad `PORTAL_MAIL_RELAY_SECRET` con un valor aleatorio de al menos 32 bytes. Publica como aplicación web que ejecuta con la cuenta propietaria y permite solicitudes a cualquiera. Autoriza MailApp para enviar correo. El script comprueba el secreto en cada solicitud y devuelve únicamente el resultado del envío.
- Configura `PORTAL_MAIL_URL` con la URL de la aplicación terminada en `/exec` y `PORTAL_MAIL_RELAY_SECRET` con el mismo valor en los secretos de Supabase. Gmail personal permite hasta 100 destinatarios por día mediante Apps Script. No hace falta un dominio propio.
- Para enviar mediante Brevo, verifica el remitente y crea una clave restringida a emails transaccionales. Guarda la clave en la propiedad `BREVO_API_KEY` de Apps Script. Si el remitente verificado usa otra dirección, guarda esa dirección en `BREVO_SENDER_EMAIL`. Las respuestas se dirigen a `anastasieste@gmail.com`. Autoriza las solicitudes externas de Apps Script y comprueba un envío antes de publicar la nueva versión en el despliegue existente. Quitar `BREVO_API_KEY` devuelve el envío a MailApp.
- En Supabase Auth Hooks, habilita **Send Email** con la URL `https://<PROYECTO>.supabase.co/functions/v1/member-mail`. Guarda el secreto de firma del hook como `PORTAL_AUTH_HOOK_SECRET` en Supabase. El hook valida la firma antes de enviar los correos de confirmación y recuperación.
- Genera otro secreto de al menos 32 bytes para `PORTAL_MAIL_JOB_SECRET`. Este secreto autoriza únicamente el procesamiento de la cola de notificaciones.
- Crea un trabajo de Supabase Cron que ejecute cada minuto un POST a `/functions/v1/member-mail` con el encabezado `Authorization: Bearer <secreto>`. Guarda el secreto en Vault y consulta su valor desde el trabajo. Comprueba la cola privada en `members_private.outbox`. Cada decisión se registra una sola vez y el envío reintenta hasta seis veces.
- Completa `Página WEB/js/data/account-config.js` con la URL del proyecto sin barra final y la clave **publicable**. Los secretos de correo y la clave service role pertenecen al servidor.

## Primer administrador

Crea y confirma una cuenta de Anástasi con su correo, nombre, callsign y clan. En el SQL Editor, verifica el ID de la cuenta y sustituye el UUID indicado en ambas instrucciones. Otorga acceso solo a las personas responsables de revisar solicitudes.

```sql
begin;
update members_private.profiles
set status = 'approved', decided_at = now()
where user_id = '<UUID_VERIFICADO>';
insert into members_private.administrators (user_id)
values ('<UUID_VERIFICADO>');
commit;
```

El administrador inicia sesión en Portal Miembros y entra en **Revisar solicitudes**. El aviso de una solicitud confirmada se dirige a `anastasieste@gmail.com`. La decisión se dirige al correo confirmado del solicitante.

## Comprobación antes de activar el sitio

Con cuentas de prueba autorizadas, verifica registro, confirmación, aviso, aprobación y rechazo, acceso por correo y callsign, recuperación e inclusión del escuadrón tras la aprobación. Verifica que un miembro normal no pueda listar ni decidir solicitudes. Comprueba que los mensajes lleguen a una dirección externa y que las respuestas se dirijan al Gmail de Anástasi.

## Perfiles y directorio

- Aplica `20261108000000_member_profiles.sql` después de la migración inicial. Crea el bucket privado `member-avatars` y limita cada cuenta aprobada a una imagen propia de hasta 2 MB. Mantén activada la confirmación segura de cambio de correo en Supabase Auth.
- Actualiza `callsign-login` para permitir la renovación de sesiones iniciadas por callsign. La función `member-mail` entrega las confirmaciones de cambio de correo mediante el relay existente. Los enlaces anteriores a `solicitudes.html` llevan al Panel Admin.
- Para habilitar el cambio de correo en dos pasos, verifica que **Secure email change** esté activo en Auth (`double_confirm_changes = true`). Publica primero el cliente compatible con ambas clases de enlace y luego actualiza `member-mail`. Mantén activo el hook **Send Email**, la clave de firma, la clave anónima y el relay. Si configuras `PORTAL_ORIGINS`, incluye el origen de GitHub Pages sin la ruta.
- El correo actual recibe un enlace de autorización válido como máximo una hora. Supabase genera los dos códigos a la vez y controla su vencimiento. Al pulsar **Autorizar y enviar enlace**, `member-mail/authorize` valida el primer código con Auth antes de enviar el segundo. Un fallo del relay permite reintentar desde la misma página, sin cambiar el destino ni extender el plazo. Rotar la clave del hook invalida las autorizaciones pendientes. Los enlaces anteriores con `#cambio=` siguen funcionando.
- Antes de activar el cambio, ejecuta `node tests/member-edge.mjs`. En un proyecto de prueba con dos buzones, comprueba que el segundo mensaje solo sale al autorizar el primero y que la dirección de la cuenta solo cambia tras confirmar el segundo.
- Antes de publicar el editor de perfiles, aplica `20261223142421_profile_save.sql` después de `20261223142419_event_deletion.sql`. La función `portal_save_profile` guarda en una transacción los cambios de datos, privacidad y avisos del titular. Las fotos y los cambios de contraseña y correo usan operaciones separadas de Storage y Auth. Si una de ellas falla, el editor indica qué quedó guardado y permite reintentar lo pendiente.
- El nombre, la biografía, el detalle y la actividad empiezan como privados. El correo se muestra al titular y se utiliza durante la revisión administrativa de su solicitud. Los administradores pueden corregir el callsign y el escuadrón de un miembro aprobado. Cada cambio queda registrado en `members_private.member_edits`.
- Las notas de decisión se conservan en el perfil privado y se consultan en el historial de solicitudes. El Editor y la fuente de publicaciones aprobadas quedan pendientes de una fase posterior. Las insignias y descripciones se muestran cuando existen en los datos del escuadrón.
- Ejecuta `tests/member-profiles.sql` y `tests/profile-save.sql` como postgres en un entorno de prueba después de las migraciones. Las cuentas de prueba, los avatares simulados y las decisiones se revierten al terminar.

## Panel Admin

- Aplica `20261109000000_member_management.sql` y `20261110000000_admin_panel_notes.sql`. La página `gestion.html` usa las funciones administrativas de Supabase. Los enlaces anteriores a `solicitudes.html` conducen al panel.
- Las solicitudes pendientes se deciden en la sección superior, junto al historial. Abre una cuenta en la lista de gestión para cambiar su rol, estado o nota privada. Cada guardado valida la versión de la cuenta y registra al administrador.
- Una suspensión exige motivo y bloquea acceso, directorio, avatar y conteo del escuadrón. Selecciona **Activa** para reactivar una suspensión gestionada en el panel. Las decisiones de ingreso se procesan en **Solicitudes**.
- El desplegable usa `members_private.portal_roles`. Define los permisos de cada rol nuevo antes de usarlo. Ejecuta `tests/member-management.sql` para comprobar permisos, estados y auditoría con datos revertibles.

## Editor de video

1. Aplica `20261112000000_member_videos.sql` y `20261113000000_video_gallery_covers.sql`. Despliega `member-video` con verificación de JWT en el gateway desactivada. La función verifica la sesión y el rol para las rutas privadas. La Galería y la reproducción pública requieren un video aprobado que siga en la carpeta `Videos Aprobados`.
2. En la cuenta de Anástasi, crea un proyecto de Apps Script con `google-video/Code.gs` y su manifiesto. Ejecuta `prepareVideoFolders` y autoriza Drive. El alcance `drive.file` limita el acceso a los archivos del conector. Conserva los tres IDs devueltos y evita compartir las carpetas.
3. Configura una propiedad de Apps Script `VIDEO_TOKEN_SECRET` aleatoria de al menos 32 caracteres. Implementa el script como aplicación web ejecutada por la cuenta propietaria y accesible para cualquiera. El secreto autentica cada solicitud al conector.
4. Configura los secretos de la función: `VIDEO_DRIVE_TOKEN_URL` con la URL `/exec`, `VIDEO_DRIVE_TOKEN_SECRET` con el mismo secreto del script, los tres IDs `VIDEO_DRIVE_PENDING`, `VIDEO_DRIVE_APPROVED`, `VIDEO_DRIVE_REJECTED` y dos secretos aleatorios e independientes `VIDEO_SERVICE_SECRET` y `VIDEO_CLEANUP_SECRET`. Nunca los incluyas en Pages.
5. En Vault crea `video_cleanup_url` con la URL de `member-video/cleanup` y `video_cleanup_secret` con el mismo valor que el secreto de la función. Ejecuta `video-cleanup.sql` con Cron y pg_net activos. El trabajo por hora elimina definitivamente los videos rechazados que cumplan siete días y conserva su auditoría. También retira subidas incompletas vencidas.
6. Ejecuta `npm ci --ignore-scripts` y `node scripts/package-pages.mjs` para preparar la versión publicable. Comprueba los permisos con `tests/member-videos.sql` y verifica el flujo completo con un montaje de prueba en Drive. Los miembros con cuenta aprobada pueden editar y enviar montajes. La revisión requiere una cuenta administradora.
7. Configura `VIDEO_OUTRO_FOLDER` con el ID de `Mi unidad/Editor/Aplicar a video`. Conserva un solo `FinalVideoLogo.mp4` en esa carpeta. La función `member-video` lee el archivo con el mismo conector de solo lectura de las fotografías. El Editor lo añade al enviar a revisión y conserva la exportación local por separado.

Aplica `20261115000000_member_content.sql` antes de desplegar la función `member-video` que admite fotos. Configura `PHOTO_GALLERY_PENDING`, `PHOTO_GALLERY_APPROVED` y `PHOTO_GALLERY_REJECTED` con los IDs de `Fotos/Galería/Revisión`, `Aprobadas` y `Rechazadas`. El mismo trabajo de limpieza procesa fotos y videos rechazados a partir del séptimo día. Ejecuta `tests/member-content.sql` para comprobar sus estados y permisos con datos revertibles.

## Fotografías del sitio

1. Crea el proyecto de Apps Script con `google-photo/Code.gs` y su manifiesto. Configura las propiedades `PHOTO_DRIVE_CAROUSEL` con el ID de `Mi unidad/Fotos/Carrusel` y `PHOTO_TOKEN_SECRET` con un secreto aleatorio de al menos 32 caracteres. Ejecuta `verifyPhotoFolder` con la cuenta de Anástasi y autoriza el acceso de solo lectura. Implementa el script como aplicación web ejecutada por el propietario y accesible para cualquiera. Solo una petición con el secreto recibe un token.
2. Despliega `site-photos` con la verificación JWT del gateway desactivada. Configura los secretos `PHOTO_TOKEN_URL` (la URL `/exec`), `PHOTO_TOKEN_SECRET` (el mismo valor del script), `PHOTO_DRIVE_CAROUSEL` y `PHOTO_DRIVE_ABOUT` (el ID de `Mi unidad/Fotos/Nosotros`).
3. Sube directamente a cada carpeta privada las imágenes que quieras mostrar. Inicio consulta las carpetas por nombre. La selección guardada en el panel decide qué fotos aparecen en el carrusel y en qué orden. Admite JPEG, PNG, WebP, AVIF, GIF y BMP. La función comprueba la carpeta de origen de cada imagen antes de servirla.

## Galería y carrusel

Si Pages se publica primero, el panel muestra la galería, el orden actual de la portada y las opciones de subida. La respuesta anterior de `member-video/photos?include=settings` es una lista. Con la migración y la función actualizadas, la respuesta incluye `photos` y `settings`. El panel habilita la selección y el borrado al volver a abrir la pestaña. El endpoint sin parámetros sigue devolviendo la lista para los clientes anteriores.

1. Aplica las migraciones en orden, incluida `20261222000000_gallery_management.sql`. La selección inicialmente nula conserva la carpeta de portada. El cambio no mueve archivos.
2. Despliega la función actualizada con `supabase functions deploy member-video` después de aplicar la migración. Utiliza los conectores existentes de Google. El token de fotografías solo lee Portada y Nosotros. El conector con alcance `drive.file` administra los archivos del portal en las carpetas aprobadas. No requiere ampliar permisos ni almacenar credenciales en la web.
3. Verifica con una cuenta administradora de prueba que se pueda seleccionar una foto, ordenarla, guardarla y quitarla sin alterar Drive. Con un archivo de prueba comprueba también la confirmación de borrado, la papelera y la retirada de la portada. La revisión de la selección protege frente a cambios simultáneos de otros administradores.
4. Ejecuta `tests/gallery-management.sql` en una base de prueba migrada y `node tests/media-edge.mjs` con Node 24. La prueba SQL revierte sus registros. La prueba de la función simula las llamadas de red.

El servidor valida la sesión, el rol, el estado aprobado y los metadatos de Drive antes de mover el archivo a la papelera. Tras confirmarlo registra la fecha y el administrador, retira la publicación y actualiza el carrusel en una transacción. Si Drive completó la operación y falla el registro en Supabase, reintentar desde Editar galería permite finalizarlo sin repetir el movimiento. El trabajo de limpieza de rechazos no elimina estos archivos de la papelera.

## Eventos de la galería

1. Después de configurar la galería, aplica las migraciones pendientes en orden. `20261222133552_gallery_events.sql` crea el catálogo privado con **OP Smile at Christmas 4**. `20261222183242_media_event_workflow.sql` incorpora los destinos a las publicaciones y define las operaciones de consulta y revisión. Comprueba el historial de migraciones antes de aplicar cada una.
2. Actualiza `member-video` después de la segunda migración y antes de publicar el cliente. Conserva la configuración de Drive. Los eventos agrupan los archivos mediante su identificador en la base de datos. Renombrarlos no mueve archivos en Drive.
3. Antes de publicar los botones de eventos, aplica `20261223142419_event_deletion.sql`. Añade la preferencia de confirmación por administrador y la operación que elimina el evento sin borrar archivos. Este cambio no requiere otra actualización de `member-video`.
4. Ejecuta `tests/gallery-events.sql` y `tests/event-deletion.sql` en una base de prueba con las migraciones aplicadas y `node tests/media-edge.mjs` con Node 24. En un servidor local del repositorio, abre `tests/gallery-albums.html`, `tests/event-actions.html` y `tests/media-manager.html` para verificar los filtros y controles.

El catálogo completo está reservado a miembros activos. Las sugerencias solo aparecen en la cola privada. Al aprobar, el servidor reserva la decisión y su destino juntos, comprueba el movimiento en Drive y solo entonces publica el contenido y crea el evento si hace falta. Las propuestas aceptadas con un mismo nombre normalizado reutilizan un único evento.
