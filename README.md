# Anástasi — Plataforma web v1.0

**Sitio publicado:** [anastasieste.github.io/Anastasi](https://anastasieste.github.io/Anastasi/) · Publicación inicial: 1 de noviembre de 2026.

Sitio público de la comunidad de airsoft Anástasi, Puerto Rico. Una primera versión ligera en español con identidad terracota, blanco cálido y negro, carrusel cinematográfico y fundamentos PWA. Sin frameworks, dependencias de producción ni servicios de pago.

## Ejecutar localmente

Con Python 3 instalado, abre una terminal en esta carpeta:

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

Abre <http://127.0.0.1:4173/P%C3%A1gina%20WEB/>. No abras `index.html` mediante doble clic: los módulos JavaScript necesitan HTTP. Detén el servidor con Ctrl+C.

## Archivos

```text
Página WEB/
  index.html                  Contenido, navegación y secciones
  css/styles.css              Diseño responsive y variables visuales
  js/app.js                   Inicialización, menú y navegación
  js/components/carousel.js   Carrusel reutilizable
  js/components/collections.js  Escuadrones y galería
  js/data/content.js          Datos y configuración
  assets/images/branding/Chango2.png  Copia exacta del logo recibido
  assets/images/carousel/    Retrato provisional y futuras fotos
  assets/images/gallery/     Contenido público aprobado
  assets/images/squads/      Insignias y fotografías de escuadrones
  assets/icons/              Iconos PWA derivados, sin recorte del escudo
  manifest.webmanifest       Metadatos de instalación
  sw.js                      Caché mínima de la estructura
scripts/package-pages.mjs     Prepara dist/ con los archivos publicables
tests/carousel.html           Pruebas del componente en navegador
tests/profile-editor.html     Perfiles de prueba con datos en memoria
.github/workflows/pages.yml   Publicación con GitHub Actions
```

Los originales de referencia PNG y PSD permanecen fuera de `dist/`. El Editor del Portal Miembros adapta las reglas y el exportador web de BAT Montaje.

## Publicar en GitHub Pages

1. Crea o utiliza el repositorio **Anastasi** y sube esta estructura completa a su rama `main`. La carpeta `.github` debe quedar en la raíz del repositorio, junto a `Página WEB`.
2. En el repositorio, abre **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. Ejecuta el flujo **Publicar Anástasi en GitHub Pages**, o realiza un cambio en `Página WEB` y súbelo a `main`.
4. El flujo prepara `dist/` y publica únicamente el sitio. La URL aparece en el despliegue de GitHub Pages; normalmente tiene la forma `https://USUARIO.github.io/Anastasi/`.

La configuración sigue la [documentación oficial de flujos de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). GitHub Free permite Pages en repositorios públicos. No es necesario contratar un servicio. Si tu rama tiene otro nombre, ajusta `branches` en el flujo.

Todas las rutas del sitio son relativas y el manifest y Service Worker están limitados a la subruta del sitio. Para probar el Editor localmente, ejecuta `npm ci --ignore-scripts` y `node scripts/package-pages.mjs`, y sirve `dist/` con un servidor estático.

Repositorio oficial: [anastasieste/Anastasi](https://github.com/anastasieste/Anastasi). El estado de publicación se puede consultar en [GitHub Actions](https://github.com/anastasieste/Anastasi/actions).

## Fotografías del carrusel

Entra al **Panel Admin → Galería y carrusel → Editar carrusel**. Elige de 1 a 10 fotos. Puedes combinar fotos publicadas en la galería con las imágenes de las carpetas de Portada y Nosotros y la foto grupal del sitio. Las flechas cambian el orden. **Guardar carrusel** publica esa selección en Inicio. **Quitar** solo la saca del carrusel. Puedes deshacer los cambios antes de guardar.

**Subir fotos** acepta JPG, PNG y WebP de hasta 10 MB cada una. Al confirmar, el administrador publica las fotos en la galería. Si se suben desde Editar carrusel, también se añaden a la selección sin guardar. Se recomienda una proporción horizontal de 2:1 y un ancho de unos 1600 px.

Hasta el primer guardado se muestran las primeras 10 fotos de la carpeta de portada en orden de nombre. Si falta una foto se omite. Si faltan todas se muestra la foto grupal local. El carrusel funciona con una sola imagen y con dos repite el ciclo. Se recomiendan al menos tres. El componente renderiza como máximo cinco posiciones y precarga las cercanas.

### Velocidad y movimiento

En `carouselSettings`, `interval: 5000` indica los milisegundos de permanencia antes de avanzar y `duration: 850` la duración de la transición. El intervalo se reinicia al terminar cada transición. Se evitan movimientos simultáneos.

Hay flechas, teclado (izquierda/derecha), clic en laterales, arrastre con mouse, gesto táctil y pausa manual. El autoplay se detiene con foco de teclado, durante el arrastre, al ocultar la pestaña o al salir de la pantalla. Mantener el ratón sobre el carrusel permite que siga avanzando. Se desactiva con `prefers-reduced-motion`, conservando navegación manual sin animación.

## Textos y estilo

Edita los textos de las secciones en `index.html`. Los colores globales están en `:root` de `css/styles.css`. Se utilizan fuentes del sistema para evitar descargas y servicios externos.

El archivo `assets/images/branding/Chango2.png` es una copia exacta del original, verificada con SHA-256. Los iconos PNG son copias redimensionadas para instalación; el icono maskable añade un margen negro. No se redibujó ni recortó el diseño. No aplicar filtros al logo.

## Escuadrones y galería

Los códigos oficiales se definen en `squadCodes`. En la web se muestran solo los escuadrones con miembros aprobados. No incluyas datos personales ni material privado en el repositorio público.

En **Panel Admin → Galería y carrusel → Editar galería** puedes publicar fotos o abrir la subida de videos. Para retirar una publicación, usa **Borrar de Drive**. Revisa la vista previa y confirma **Mover a la papelera**. Al hacerlo, el archivo sale de la galería y de cualquier carrusel o perfil que lo muestre. Recuperar un archivo en Drive no vuelve a publicarlo automáticamente. La foto grupal provisional pertenece al sitio y solo se puede ocultar de la galería.

### Eventos de la galería

En **Subir contenido** y al enviar un montaje desde el **Editor**, elige un evento antes de confirmar. También puedes dejar **Sin evento** o pulsar **Sugerir evento** y escribir un nombre de hasta 100 caracteres. La elección se aplica a todas las fotos del envío.

En **Panel Admin → Contenido para revisión**, abre el envío y pulsa **Aprobar**. Si hay una propuesta, elige **Aceptar propuesta** y ajusta el nombre, escoge un evento existente o selecciona **Galería general** para aprobar solo el contenido. **Rechazar** descarta el envío y su propuesta. Cada archivo se revisa por separado.

En **Panel Admin → Galería y carrusel → Editar galería → Eventos** puedes crear eventos y editar su nombre con el lápiz. Pulsa **Asignar evento** o el nombre del evento en una publicación para cambiar su grupo. Los cambios de nombre se reflejan en todo el grupo. Un evento aparece en la galería cuando tiene contenido aprobado disponible.

El zafacón elimina el evento y conserva las fotos y los videos en la galería general. Los archivos de Drive y el orden del carrusel se mantienen. Si marcas **No volver a mostrar este aviso** al confirmar, puedes reactivarlo en **Mi perfil → Editar → General → Avisos**. Cada administrador tiene su propia preferencia.

Los envíos de miembros siguen en **Contenido para revisión**. Consulta la [configuración del servidor](supabase/README.md#galería-y-carrusel) antes de activar los nuevos controles.

### Mi perfil

Al entrar ves la presentación que compartes con los demás miembros. Pulsa el lápiz para editar. Puedes cambiar de sección sin perder los cambios. Pulsa **✓** para guardarlos o **×** para descartar lo pendiente y volver a la presentación. Los administradores también ven el lápiz en los perfiles de otros miembros y pueden corregir su callsign y escuadrón.

En **General → Avisos** puedes activar o desactivar el aviso antes de enviar contenido a revisión. Los administradores también pueden elegir si se les pide confirmación al eliminar eventos. En **Privacidad** puedes configurar la visibilidad de tu perfil.

En **Seguridad** puedes cambiar la contraseña o introducir un correo nuevo. Al guardar, recibirás un enlace en tu dirección actual. Autoriza el cambio y confirma el segundo enlace en tu correo nuevo.

## PWA y actualizaciones

El manifest declara nombre, inicio relativo, colores e iconos. La instalación depende del navegador y requiere HTTPS (o localhost para pruebas). En Safari de iPhone se utiliza la opción de compartir y añadir a la pantalla de inicio.

El Service Worker guarda únicamente HTML, CSS, módulos y manifest. Consulta primero la red y usa la caché si falla la conexión. No guarda imágenes ni videos: sin conexión pueden faltar estos recursos. La página funciona aunque no se registre el Service Worker.

Al publicar cambios, incrementa `VERSION` en `sw.js`. Las actualizaciones esperan al cierre de pestañas anteriores para no forzar una recarga en plena navegación. Las cachés de otras aplicaciones no se eliminan. No existe una promesa de modo offline completo en esta fase.

## Comprobaciones

Con el servidor local activo, abre <http://127.0.0.1:4173/tests/carousel.html>. La página ejecuta pruebas reales del componente con 0, 1, 2, 3, 7 y 10 imágenes: ciclos, navegación inversa, teclado, gestos sintéticos, foco, pausa, autoplay con el ratón sobre el carrusel y movimiento reducido. Mantén esa pestaña visible hasta que muestre el resultado (unos 11 segundos). No se publica con el sitio.

Para comprobar sintaxis y preparar el sitio:

```powershell
node --check "Página WEB/js/app.js"
node --check "Página WEB/js/components/carousel.js"
node --check "Página WEB/js/components/collections.js"
node --check "Página WEB/sw.js"
npm ci --ignore-scripts
node scripts/package-pages.mjs
```

Revisa también en dispositivos reales: iPhone/Safari, Android, teclado y movimiento reducido. Las pruebas en un navegador de escritorio con tamaño móvil no sustituyen las pruebas físicas de rendimiento táctil e instalación PWA.

## Siguiente fase

1. Incorporar fotografías autorizadas, escuadrones y enlaces sociales oficiales.
2. Validar la web publicada en dispositivos reales.
3. Conectar y verificar el servicio del Portal Miembros.
4. Validar el Editor de video con grabaciones reales en iOS y Android.

El **Portal Miembros** tiene inicio de sesión, registro, recuperación y revisión administrativa. Para activar las solicitudes y los correos, sigue [la guía de Supabase](supabase/README.md).
