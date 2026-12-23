import { createEventPicker } from './event-picker.js?v=2.3';
import { setupGalleryEvents } from './gallery-events.js?v=2.5';
import { account } from './account.js?v=2.4';
import { uploadContent } from './content-transfer.js?v=2.3';
import { carouselPhotos, galleryPhoto, galleryVideo, groupPhoto, maxSlides, sitePhotos } from './media-library.js?v=2.3';

const photoTypes = new Map([['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]);

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, className, action, accessibleLabel) {
  const node = element('button', label, className);
  node.type = 'button';
  if (accessibleLabel) node.setAttribute('aria-label', accessibleLabel);
  node.addEventListener('click', action);
  return node;
}

function thumbnail(item) {
  const image = element('img');
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = item.thumbnail || item.src;
  return image;
}

function announceUpdate() {
  try { localStorage.setItem('anastasi.media.updated', String(Date.now())); }
  catch { /* Otra pestaña podrá consultar la selección al recargar. */ }
}

// El teclado puede reducir o desplazar solo el área visible, sin cambiar el
// alto que usa el navegador para centrar el <dialog> nativo.
function fitEventDialog(dialog, input) {
  const viewport = window.visualViewport || window;
  let frame;
  function position() {
    frame = 0;
    const height = viewport.height || window.innerHeight;
    const offset = (viewport.offsetTop || 0) + (height - document.documentElement.clientHeight) / 2;
    dialog.style.setProperty('--visible-height', height + 'px');
    dialog.style.setProperty('--center-shift', offset + 'px');
    dialog.classList.toggle('media-compact', height < 335);
    if (input !== document.activeElement || dialog.scrollHeight <= dialog.clientHeight) return;
    const top = input.getBoundingClientRect().top - dialog.getBoundingClientRect().top;
    if (top < 8 || top + input.offsetHeight > dialog.clientHeight - 8) {
      dialog.scrollTop += top - (dialog.clientHeight - input.offsetHeight) / 2;
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(position);
  }
  dialog.classList.add('media-typing');
  position();
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  input.addEventListener('focus', schedule);
  dialog.addEventListener('close', () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    input.removeEventListener('focus', schedule);
    dialog.classList.remove('media-typing', 'media-compact');
    dialog.style.removeProperty('--visible-height');
    dialog.style.removeProperty('--center-shift');
  }, { once: true });
}

export function setupMediaManager(panel) {
  panel.innerHTML = `
    <div class="media-heading">
      <h2 id="media-title">Galería y carrusel</h2>
      <div class="admin-views" role="group" aria-label="Qué editar">
        <button type="button" data-edit="carousel" aria-pressed="true">Editar carrusel</button>
        <button type="button" data-edit="gallery" aria-pressed="false">Editar galería</button>
      </div>
    </div>
    <p class="media-availability" hidden></p>
    <p class="media-feedback" role="status"></p>
    <button type="button" class="media-quiet media-retry" hidden>Actualizar lista</button>
    <div class="media-work" hidden>
      <details class="media-events" hidden></details>
      <div class="media-sequence">
        <div class="media-row">
          <h3>Orden de aparición <span class="media-count"></span></h3>
          <div class="media-buttons">
            <button type="button" class="media-quiet media-undo">Deshacer cambios</button>
            <button type="button" class="account-submit media-save">Guardar carrusel</button>
          </div>
        </div>
        <p>Elige de 1 a 10 fotos. Recomendamos al menos 3. Quitar una foto aquí conserva el archivo en Drive.</p>
        <ol class="media-slides" aria-label="Fotos del carrusel"></ol>
      </div>
      <div class="media-row">
        <h3 class="media-library-title"></h3>
        <div class="media-buttons">
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>
          <button type="button" class="media-quiet media-upload">Subir fotos</button>
          <a class="media-quiet media-more" href="subir.html">Subir video</a>
        </div>
      </div>
      <p class="media-help"></p>
      <div class="media-grid"></div>
    </div>
    <dialog class="video-notice media-dialog" aria-labelledby="media-confirm-title" aria-describedby="media-confirm-info">
      <h2 id="media-confirm-title"></h2>
      <div class="media-preview"></div>
      <p id="media-confirm-info"></p>
      <form method="dialog" class="media-buttons">
        <div class="account-form media-field" hidden></div>
        <button class="media-quiet" type="button" value="cancel" autofocus>Cancelar</button>
        <button class="account-submit" value="confirm"></button>
      </form>
    </dialog>`;

  const find = selector => panel.querySelector(selector);
  const tabs = [...panel.querySelectorAll('[data-edit]')];
  const work = find('.media-work');
  const feedback = find('.media-feedback');
  const availability = find('.media-availability');
  const retry = find('.media-retry');
  const slides = find('.media-slides');
  const grid = find('.media-grid');
  const save = find('.media-save');
  const undo = find('.media-undo');
  const pick = find('.media-upload');
  const input = find('input[type=file]');
  const dialog = find('dialog');
  dialog.querySelector('[value="cancel"]').addEventListener('click', () => dialog.close('cancel'));
  const preview = find('.media-preview');
  const field = find('.media-field');
  const events = setupGalleryEvents(find('.media-events'), {
    ask, run, message,
    update(event) {
      if (event) {
        for (const item of library) {
          if (item.event_id !== event.id) continue;
          item.event_name = event.name;
          if (event.name === null) item.event_id = null;
        }
      }
      announceUpdate();
      render();
    },
  });
  let version = 0;
  let busy = false;
  let editing = true;
  // Mantener los nodos de imagen evita volver a descargar originales de Drive
  // en cada cambio de posición o de vista. Los diálogos usan una imagen propia.
  const cards = new WeakMap();
  const strip = new WeakMap();
  function picture(item, cache = cards) {
    if (!cache.has(item)) cache.set(item, thumbnail(item));
    return cache.get(item);
  }

  let draftKey;
  let settings;
  let library = [];
  let siteUnavailable = false;
  const canManage = () => Number.isSafeInteger(settings?.revision);
  let saved = [];
  let draft = [];
  const changed = () => draft.join() !== saved.join();
  const canPublish = () => canManage() && !siteUnavailable;

  // Solo guardar referencias a fotos públicas en la pestaña del administrador.
  // Un borrador recuperado nunca se publica sin pulsar Guardar carrusel.
  function readDraft() {
    try {
      const keys = JSON.parse(sessionStorage.getItem(draftKey));
      if (Array.isArray(keys) && keys.length <= maxSlides) return keys;
    } catch { /* El editor también funciona en memoria. */ }
    return null;
  }

  function rememberDraft() {
    if (!draftKey) return;
    try {
      if (!changed()) sessionStorage.removeItem(draftKey);
      else if (!canPublish() || sessionStorage.getItem(draftKey)) sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch { /* El aviso al salir protege la edición en memoria. */ }
  }

  // Un fallo temporal de Drive no indica que la foto haya sido eliminada.
  // Conserva su posición hasta poder contrastarla con la lista del sitio.
  function pendingSitePhotos(previous) {
    const isSiteKey = key => typeof key === 'string' && /^(?:carousel|about):[a-zA-Z0-9_-]{10,128}$/.test(key);
    const cached = new Map(library.filter(item => isSiteKey(item.key)).map(item => [item.key, item]));
    for (const key of [...(settings?.selection || []), ...(previous || [])]) {
      if (isSiteKey(key) && !cached.has(key)) {
        cached.set(key, { key, type: 'photo', title: 'Foto pendiente', pending: true });
      }
    }
    return [...cached.values()];
  }

  function updateTabs() {
    for (const tab of tabs) tab.setAttribute('aria-pressed', String((tab.dataset.edit === 'carousel') === editing));
  }

  function showAvailability() {
    availability.hidden = editing ? canPublish() : canManage();
    if (availability.hidden) return;
    availability.textContent = !editing
      ? 'Puedes subir contenido. El servidor aún no permite borrar archivos de Drive.'
      : siteUnavailable
        ? 'No se pudieron cargar las fotos de portada. Puedes preparar el orden y volver a intentar antes de publicar.'
        : 'Puedes preparar el carrusel en esta pestaña. El servidor aún no permite publicar los cambios en Inicio.';
  }

  function message(text, error = false) {
    feedback.textContent = text;
    feedback.toggleAttribute('data-error', error);
  }

  function lock(value) {
    busy = value;
    work.inert = value;
    work.setAttribute('aria-busy', String(value));
    // Permitir elegir vista mientras llegan las fotos. Durante una escritura
    // sí se bloquea el cambio para no alterar el destino de la operación.
    for (const tab of tabs) tab.disabled = value && !work.hidden;
    if (!value && !work.hidden && !canPublish()) retry.hidden = false;
    retry.disabled = value;
  }

  function ask(title, text, label, { contents = [], destructive = false, control = null, cancel = 'Cancelar' } = {}) {
    field.hidden = !control;
    field.replaceChildren(...(control ? [control] : []));
    find('#media-confirm-title').textContent = title;
    find('#media-confirm-info').textContent = text;
    find('[value="cancel"]').textContent = cancel;
    const confirm = find('[value="confirm"]');
    confirm.textContent = label;
    confirm.classList.toggle('media-destructive', destructive);
    preview.replaceChildren(...contents);
    dialog.returnValue = '';
    dialog.showModal();
    const textInput = control?.querySelector('input:is([type=text], :not([type]))');
    if (textInput) fitEventDialog(dialog, textInput);
    if (control && !destructive) control.querySelector('input:enabled, select:enabled')?.focus({ preventScroll: true });
    return new Promise(resolve => dialog.addEventListener('close', () => {
      field.replaceChildren();
      preview.querySelector('video')?.pause();
      preview.replaceChildren();
      resolve(dialog.returnValue === 'confirm' && !panel.hidden);
    }, { once: true }));
  }

  async function load(preserve = true) {
    const current = ++version;
    const previous = preserve ? (changed() ? draft : readDraft()) : null;
    retry.hidden = work.hidden = availability.hidden = true;
    retry.textContent = 'Actualizar lista';
    updateTabs();
    lock(true);
    message('Cargando fotos y videos…');
    try {
      // Al volver de una revisión, renovar la biblioteca sin adoptar la
      // revisión de otro administrador sobre un borrador sin guardar.
      const keepDraft = previous && changed() && canPublish();
      const [feed, photos] = keepDraft
        ? [{ settings }, library.filter(item => /^(carousel|about):/.test(item.key))]
        : await Promise.all([account.mediaFeed(), sitePhotos().catch(() => null)]);
      if (current !== version) return;
      const items = Number.isSafeInteger(feed.settings?.revision)
        ? (await account.mediaLibrary()).map(record => record.mime_type === 'video/mp4' ? galleryVideo(record) : galleryPhoto(record))
        : [...feed.photos.map(galleryPhoto), ...(await account.publicVideos()).map(galleryVideo)];
      if (current !== version) return;
      settings = feed.settings;
      siteUnavailable = !photos;
      events.refresh();
      library = [...items, ...(photos ?? pendingSitePhotos(previous)), groupPhoto];
      saved = carouselPhotos(settings, library).map(item => item.key);
      const available = new Set(library.filter(item => item.type === 'photo').map(item => item.key));
      draft = previous ? [...new Set(previous.filter(key => available.has(key)))] : [...saved];
      const missing = previous && draft.length !== previous.length;
      message(missing ? 'Algunas fotos del borrador ya no están disponibles. Revisa el orden antes de guardar.'
        : changed() ? 'Borrador recuperado. Revisa el orden antes de publicar.' : '', missing);
      if (!canPublish()) retry.textContent = 'Comprobar conexión';
      render();
      work.hidden = false;
    } catch (error) {
      if (current !== version) return;
      message(error.message || 'No se pudo cargar la galería.', true);
      retry.hidden = false;
    } finally {
      if (current === version) lock(false);
    }
  }

  const moveArrow = `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 12h16m-7-7 7 7-7 7"/>
  </svg>`;

  function move(index, step) {
    const next = index + step;
    if (next < 0 || next >= draft.length) return;
    [draft[index], draft[next]] = [draft[next], draft[index]];
    change();
    const actions = slides.children[next].querySelectorAll('button');
    const target = actions[step < 0 ? 0 : 1];
    (target.disabled ? actions[step < 0 ? 1 : 0] : target).focus();
  }

  function toggle(key) {
    const index = draft.indexOf(key);
    if (index >= 0) draft.splice(index, 1);
    else if (draft.length < maxSlides) draft.push(key);
    change();
  }

  function change() {
    message(!draft.length ? 'Elige al menos una foto para guardar.' : changed() && canPublish() ? 'Cambios sin guardar.' : '');
    renderSequence();
  }

  function renderSequence() {
    rememberDraft();
    save.disabled = !canPublish() || !draft.length || (!changed() && settings.selection !== null);
    undo.hidden = !changed();
    pick.disabled = editing && draft.length === maxSlides;
    find('.media-count').textContent = draft.length + ' / ' + maxSlides;
    slides.replaceChildren(...draft.map((key, index) => {
      const item = library.find(entry => entry.key === key);
      const li = element('li');
      const preview = item.pending ? element('div', item.title, 'media-pending') : picture(item, strip);
      li.append(preview, element('span', String(index + 1)));
      const description = (index + 1) + ', ' + item.title;
      const left = button('', 'media-left', () => move(index, -1), 'Adelantar foto ' + description);
      const right = button('', 'media-right', () => move(index, 1), 'Atrasar foto ' + description);
      left.innerHTML = right.innerHTML = moveArrow;
      const remove = button('×', '', () => {
        toggle(key);
        (slides.children[Math.min(index, draft.length - 1)]?.lastElementChild || grid.querySelector('button'))?.focus();
      }, 'Quitar del carrusel la foto ' + description);
      left.disabled = index === 0;
      right.disabled = index === draft.length - 1;
      li.append(left, right, remove);
      return li;
    }));
    for (const card of grid.querySelectorAll('[data-choice]')) {
      const index = draft.indexOf(card.dataset.choice);
      card.setAttribute('aria-pressed', String(index !== -1));
      card.disabled = index === -1 && draft.length === maxSlides;
      card.querySelector('.media-check').textContent = index === -1 ? '+' : String(index + 1);
    }
  }

  function choice(item) {
    const card = button('', 'media-choice', () => toggle(item.key), item.source + ' · ' + item.title);
    card.dataset.choice = item.key;
    const badge = element('span', '', 'media-check');
    badge.setAttribute('aria-hidden', 'true');
    card.append(picture(item), badge, element('span', item.title, 'media-caption'));
    return card;
  }

  function publication(item) {
    const card = element('article', '', 'media-publication');
    const isVideo = item.type === 'video';
    const onCover = saved.includes(item.key);
    const label = isVideo ? 'Video' : item === groupPhoto ? 'Foto del sitio' : 'Foto';
    const image = isVideo && !item.thumbnail ? element('span', '▶', 'media-no-cover') : picture(item);
    card.append(image, element('span', label + (onCover ? ' · En carrusel' : ''), 'media-kind'), element('strong', item.title));
    if (!canManage()) return card;
    if (item === groupPhoto) {
      card.append(button(settings.show_group ? 'Ocultar de la galería' : 'Mostrar en la galería', 'media-quiet', toggleGroup));
    } else {
      const destination = button(item.event_name || 'Asignar evento', 'media-assign', () => events.assign(item),
        'Cambiar evento de «' + item.title + '» · ' + (item.event_name || 'Galería general'));
      destination.title = item.event_name || 'Asignar evento';
      card.append(destination);
      card.append(button('Borrar de Drive', 'media-quiet media-delete', () => trash(item), 'Borrar de Drive «' + item.title + '»'));
    }
    return card;
  }

  function render() {
    updateTabs();
    showAvailability();
    find('.media-events').hidden = editing || !canManage();
    find('.media-sequence').hidden = !editing;
    find('.media-more').hidden = editing;
    find('.media-library-title').textContent = editing ? 'Fotos disponibles' : 'Fotos y videos';
    find('.media-help').textContent = editing
      ? 'Toca una foto para añadirla o quitarla. Las flechas cambian el orden.'
      : canManage() ? 'Borrar mueve el archivo a la papelera de Google Drive y lo retira de la página. La foto del sitio solo se puede ocultar.' : '';
    const items = library.filter(item => editing ? item.type === 'photo' && !item.pending : item.key.startsWith('gallery:') || item === groupPhoto);
    grid.replaceChildren(...items.map(editing ? choice : publication));
    renderSequence();
  }

  async function run(task) {
    if (busy || panel.hidden) return;
    const current = version;
    lock(true);
    retry.hidden = true;
    try {
      await task(() => current === version);
    } catch (error) {
      if (current !== version) return;
      message(error.message || 'No se pudo completar el cambio.', true);
      if (error.status === 409) retry.hidden = false;
    } finally {
      if (current === version) lock(false);
    }
  }

  async function trash(item) {
    const isVideo = item.type === 'video';
    const media = isVideo ? element('video') : thumbnail(item);
    if (isVideo) {
      media.controls = media.playsInline = true;
      media.preload = 'metadata';
      media.src = item.src;
      if (item.thumbnail) media.poster = item.thumbnail;
    }
    const text = '«' + item.title + '» se moverá a la papelera de Google Drive y se quitará de la galería. ' +
      (isVideo ? 'También se quitará del perfil del autor.' :
        saved.length === 1 && saved[0] === item.key
          ? 'Es la única foto del carrusel. En su lugar se mostrará la foto grupal del sitio.'
          : 'Si aparece en el carrusel, también se quitará de allí.');
    if (!await ask('¿Borrar ' + (isVideo ? 'este video' : 'esta foto') + '?', text, 'Mover a la papelera', { contents: [media], destructive: true })) return;
    await run(async active => {
      message('Moviendo a la papelera…');
      const result = await account.trashMedia(item.id);
      if (!active()) return;
      if (!result.trashed) throw new Error('Drive no confirmó el cambio.');
      library = library.filter(entry => entry !== item);
      draft = draft.filter(key => key !== item.key);
      if (saved.includes(item.key)) {
        saved = saved.filter(key => key !== item.key);
        if (!saved.length) saved = [groupPhoto.key];
        if (!draft.length) draft = [...saved];
        // Solo avanza la revisión si la portada coincide con la que esperábamos.
        // Un guardado de otro administrador tendrá que resolverse al actualizar.
        const fresh = await account.mediaSettings().catch(() => null);
        if (!active()) return;
        if (fresh?.revision === settings.revision + 1 && fresh.selection?.join() === saved.join()) {
          settings = fresh;
        }
      }
      announceUpdate();
      render();
      message('Archivo enviado a la papelera de Google Drive.');
    });
  }

  function toggleGroup() {
    run(async active => {
      const visible = await account.showGroup(!settings.show_group);
      if (!active()) return;
      settings.show_group = visible;
      announceUpdate();
      render();
      message(visible ? 'Foto grupal visible en la galería.' : 'Foto grupal oculta en la galería.');
    });
  }

  async function upload(files) {
    const space = editing ? maxSlides - draft.length : maxSlides;
    if (files.length > space) {
      message(editing ? 'Solo quedan ' + space + ' espacios en el carrusel.' : 'Sube hasta 10 fotos por vez.', true);
      return;
    }
    const batch = files.map(file => {
      const mime = photoTypes.get(file.name.split('.').pop().toLowerCase());
      const title = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || 'Foto de Anástasi';
      return { file, mime, title };
    });
    if (batch.some(({ file, mime }) => !mime || !file.size || file.size > 10 * 1024 * 1024)) {
      message('Elige fotos JPG, PNG o WebP de hasta 10 MB cada una.', true);
      return;
    }
    const images = batch.map(({ file }) => thumbnail({ src: URL.createObjectURL(file) }));
    const title = batch.length === 1 ? '¿Publicar esta foto?' : '¿Publicar estas ' + batch.length + ' fotos?';
    const note = 'Las fotos se publicarán ahora en la galería.' + (editing ? ' También se añadirán al borrador del carrusel.' : '');
    const picker = createEventPicker({ admin: true });
    picker.load();
    try {
      if (!await ask(title, note, 'Publicar en galería', { contents: images, control: picker.root })) return;
    } finally {
      images.forEach(image => URL.revokeObjectURL(image.src));
    }
    await run(async active => {
      let count = 0;
      let event = picker.value();
      let eventName = event?.name || (event && picker.root.querySelector('select').selectedOptions[0]?.textContent);
      for (const { file, mime, title } of batch) {
        const transfer = { event };
        const label = 'Foto ' + (count + 1) + ' de ' + batch.length;
        message(label + ' · Preparando…');
        try {
          const blob = file.slice(0, file.size, mime);
          const url = URL.createObjectURL(blob);
          try {
            const check = new Image();
            check.src = url;
            await check.decode();
          } catch { throw new Error('No se pudo abrir «' + file.name + '».'); }
          finally { URL.revokeObjectURL(url); }
          if (!active()) return;
          await uploadContent(blob, title, transfer, percent => { if (active()) message(label + ' · ' + percent + ' %'); });
          if (!active()) return;
          const approved = await account.videoDecision(transfer.id, 'approved', event);
          if (event?.name && approved.event_id) {
            // Las siguientes fotos del lote reutilizan el ID confirmado.
            event = { id: approved.event_id };
            const catalog = await account.events().catch(() => []);
            if (!active()) return;
            eventName = catalog.find(entry => entry.id === event.id)?.name || eventName;
            events.refresh();
          }
        } catch (error) {
          if (!active()) return;
          if (count) {
            render();
            announceUpdate();
          }
          message(count + ' de ' + batch.length + ' publicadas. ' + error.message +
            (transfer.id ? ' Revisa «Contenido para revisión» antes de volver a subir la foto.' : ''), true);
          return;
        }
        if (!active()) return;
        const item = galleryPhoto({ id: transfer.id, title, event_id: event?.id, event_name: eventName });
        library.unshift(item);
        if (editing) draft.push(item.key);
        count++;
      }
      render();
      announceUpdate();
      message((count === 1 ? 'Foto publicada en la galería.' : count + ' fotos publicadas en la galería.') +
        (editing && canPublish() ? ' Guarda el carrusel para actualizar Inicio.' : ''));
    });
  }

  for (const tab of tabs) tab.addEventListener('click', () => {
    editing = tab.dataset.edit === 'carousel';
    if (work.hidden) { updateTabs(); return; }
    message(editing && canPublish() && changed() ? 'Cambios sin guardar.' : '');
    render();
  });
  undo.addEventListener('click', () => { draft = [...saved]; change(); });
  retry.addEventListener('click', async () => {
    const discard = canPublish() && changed() && !work.hidden;
    if (discard && !await ask('¿Actualizar la lista?', 'Se descartarán los cambios sin guardar del carrusel.', 'Actualizar')) return;
    load(!discard);
  });
  save.addEventListener('click', () => run(async active => {
    if (!canPublish() || !draft.length) return;
    message('Guardando carrusel…');
    const result = await account.saveCarousel(draft, settings.revision);
    if (!active()) return;
    settings = result;
    saved = [...draft];
    renderSequence();
    announceUpdate();
    message('Carrusel guardado. El orden ya está disponible en Inicio.');
  }));
  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = Array.from(input.files);
    input.value = '';
    if (files.length) upload(files);
  });
  window.addEventListener('beforeunload', event => {
    if (changed() || (busy && !work.hidden)) event.preventDefault();
  });
  return {
    setVisible(visible, administrator) {
      if (visible) draftKey = 'anastasi.carousel.draft.' + administrator;
      if (visible && !busy) load();
      if (!visible && dialog.open) dialog.close('cancel');
    },
    reset() {
      version++;
      try { if (draftKey) sessionStorage.removeItem(draftKey); } catch { /* Sesión cerrada. */ }
      draftKey = undefined;
      events.reset();
      if (dialog.open) dialog.close('cancel');
      siteUnavailable = false;
      lock(false);
      settings = undefined;
      library = [];
      saved = [];
      draft = [];
      editing = true;
      retry.hidden = work.hidden = availability.hidden = true;
      updateTabs();
      grid.replaceChildren();
      slides.replaceChildren();
      message('');
    },
  };
}
