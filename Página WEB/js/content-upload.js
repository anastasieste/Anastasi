import { account } from './account.js?v=2.3';
import { reviewOutro, uploadContent } from './content-transfer.js?v=2.3';
import { createEventPicker } from './event-picker.js?v=2.3';
import { captureVideoCover } from './video-cover.js';

const maxVideoDuration = 120;
const maxPhotos = 10;
const maxPhotoBytes = 10 * 1024 * 1024;

const types = new Map([
  ['mp4', 'video/mp4'], ['mov', 'video/quicktime'], ['webm', 'video/webm'],
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
]);

export function setupContentUpload() {
  const byId = id => document.getElementById('content-' + id);
  const input = byId('file');
  const drop = byId('drop');
  const pick = byId('pick');
  const remove = byId('remove');
  const photos = byId('photos');
  const video = byId('video');
  const status = byId('status');
  const progress = byId('progress');
  const send = byId('submit');
  const dialog = byId('confirm');
  const form = dialog.querySelector('form');
  const titleInput = form.elements.title;
  const notice = byId('notice');
  const eventPicker = createEventPicker();
  notice.before(eventPicker.root);
  let entries = [];
  let batchTitle = '';
  let busy = false;
  let preparing = false;

  function message(text, error = false) {
    status.textContent = text;
    status.toggleAttribute('data-error', error);
  }

  function controls() {
    send.disabled = busy || preparing || !entries.length || entries.some(entry => !entry.ready);
    remove.disabled = pick.disabled = busy || preparing;
    for (const button of photos.querySelectorAll('button')) button.disabled = busy || preparing;
  }

  function reflectSelection() {
    const entry = entries[0];
    const isVideo = entry?.isVideo;
    byId('selection').hidden = !entry;
    byId('video-preview').hidden = !isVideo;
    photos.hidden = !entry || isVideo;
    byId('count').textContent = !entry || isVideo ? '' : entries.length + ' de 10 fotos';
    controls();
  }

  function clear() {
    video.pause();
    video.removeAttribute('src');
    video.load();
    for (const entry of entries) URL.revokeObjectURL(entry.url);
    entries = [];
    batchTitle = '';
    eventPicker.reset();
    photos.replaceChildren();
    progress.hidden = true;
    reflectSelection();
  }

  function removePhoto(entry) {
    entries = entries.filter(item => item !== entry);
    URL.revokeObjectURL(entry.url);
    entry.card.remove();
    reflectSelection();
  }

  function showPhoto(entry) {
    const card = document.createElement('li');
    const image = document.createElement('img');
    const caption = document.createElement('div');
    const name = document.createElement('span');
    const button = document.createElement('button');
    image.alt = '';
    name.textContent = entry.file.name;
    button.type = 'button';
    button.className = 'content-quiet';
    button.textContent = 'Quitar';
    button.setAttribute('aria-label', 'Quitar ' + entry.file.name);
    button.addEventListener('click', () => {
      const next = card.nextElementSibling || card.previousElementSibling;
      removePhoto(entry);
      message('');
      (next?.querySelector('button') || pick).focus();
    });
    image.addEventListener('load', () => {
      entry.ready = true;
      controls();
    }, { once: true });
    image.addEventListener('error', () => {
      if (!entries.includes(entry)) return;
      removePhoto(entry);
      message('No se pudo abrir «' + entry.file.name + '».', true);
    }, { once: true });
    caption.append(name, button);
    card.append(image, caption);
    entry.card = card;
    photos.append(card);
    image.src = entry.url;
  }

  function select(files) {
    if (!files.length || busy || preparing) return;
    const next = Array.from(files, file => {
      const mime = types.get(file.name.split('.').at(-1).toLowerCase());
      return { file, mime, isVideo: mime?.startsWith('video/'), ready: false, transfer: {} };
    });
    if (next.length > maxPhotos) {
      message('Puedes seleccionar hasta 10 fotos por subida.', true);
      return;
    }
    if (next.length > 1 && next.some(entry => entry.isVideo)) {
      message('Selecciona un solo video o un grupo de fotos.', true);
      return;
    }
    const invalid = next.find(({ file, mime }) => !mime || !file.size);
    if (invalid) {
      message('«' + invalid.file.name + '» no es un archivo compatible.', true);
      return;
    }
    const oversized = next.find(({ file, isVideo }) => !isVideo && file.size > maxPhotoBytes);
    if (oversized) {
      message('«' + oversized.file.name + '» supera los 10 MB por foto.', true);
      return;
    }
    clear();
    message('');
    entries = next;
    for (const entry of entries) entry.url = URL.createObjectURL(entry.file);
    reflectSelection();
    if (entries[0].isVideo) {
      byId('name').textContent = entries[0].file.name;
      video.src = entries[0].url;
    } else {
      entries.forEach(showPhoto);
    }
  }

  video.addEventListener('loadedmetadata', () => {
    const entry = entries[0];
    if (!entry?.isVideo || video.src !== entry.url) return;
    if (!Number.isFinite(video.duration) || !video.videoHeight || video.duration > maxVideoDuration) {
      clear();
      message('Selecciona un video de hasta 2 minutos que se pueda reproducir en tu navegador.', true);
      return;
    }
    entry.ready = true;
    message('');
    controls();
  });
  video.addEventListener('error', () => {
    if (!entries[0]?.isVideo || video.src !== entries[0].url) return;
    clear();
    message('No se pudo abrir el video. Prueba con un MP4 compatible.', true);
  });
  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { select(input.files); input.value = ''; });
  remove.addEventListener('click', () => { clear(); message(''); pick.focus(); });
  drop.addEventListener('dragover', event => {
    event.preventDefault();
    if (!busy && !preparing) drop.classList.add('is-dragging');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-dragging'));
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.classList.remove('is-dragging');
    select(event.dataTransfer.files);
  });

  send.addEventListener('click', async () => {
    if (send.disabled) return;
    preparing = true;
    video.pause();
    controls();
    try {
      const resuming = entries.some(entry => entry.transfer.id);
      eventPicker.setLocked(resuming);
      eventPicker.load();
      notice.hidden = !await account.videoNotice().catch(() => true);
      form.elements.skip_notice.checked = false;
      titleInput.setCustomValidity('');
      titleInput.readOnly = resuming;
      titleInput.value = batchTitle || (entries.length > 1
        ? 'Fotos de Anástasi'
        : entries[0].file.name.replace(/\.[^.]+$/, '').slice(0, 100));
      dialog.showModal();
      titleInput.select();
    } finally {
      preparing = false;
      controls();
    }
  });
  byId('cancel').addEventListener('click', () => dialog.close());
  titleInput.addEventListener('input', () => titleInput.setCustomValidity(''));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !entries.length || entries.some(entry => !entry.ready)) return;
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.setCustomValidity('Escribe un título.');
      titleInput.reportValidity();
      return;
    }
    const videoEntry = entries[0].isVideo;
    const queue = [...entries];
    batchTitle = title;
    const galleryEvent = eventPicker.value();
    let completed = 0;
    busy = true;
    dialog.close();
    controls();
    try {
      if (!notice.hidden && form.elements.skip_notice.checked) await account.videoNotice(false).catch(() => {});
      const entry = queue[0];
      if (videoEntry && !entry.output) {
        message('Cargando el cierre de Anástasi…');
        const outro = await reviewOutro();
        const { renderVideo } = await import('./video-render.js?v=1.14');
        const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
        const width = Math.max(2, Math.round(video.videoWidth * scale / 2) * 2);
        const height = Math.max(2, Math.round(video.videoHeight * scale / 2) * 2);
        entry.output = await renderVideo(entry.file, [[0, video.duration * 1000]], height, message, { outro, width });
      }
      if (videoEntry && !('cover' in entry.transfer)) {
        message('Preparando carátula…');
        const url = URL.createObjectURL(entry.output);
        try { entry.transfer.cover = await captureVideoCover(url); }
        finally { URL.revokeObjectURL(url); }
      }
      progress.value = 0;
      progress.hidden = false;
      for (const item of queue) {
        const label = videoEntry ? 'Subiendo video' : `Subiendo foto ${completed + 1} de ${queue.length}`;
        message(label + '…');
        const payload = item.output || item.file.slice(0, item.file.size, item.mime);
        item.transfer.event = galleryEvent;
        await uploadContent(payload, title, item.transfer, percent => {
          progress.value = (completed * 100 + percent) / queue.length;
          message(`${label}… ${percent} %`);
        });
        completed++;
        if (!videoEntry) removePhoto(item);
      }
      clear();
      message(videoEntry ? 'Video enviado a revisión.' : queue.length === 1
        ? 'Foto enviada a revisión.' : `${queue.length} fotos enviadas a revisión.`);
    } catch (error) {
      const limit = !videoEntry && error.status === 429 && error.message?.includes('cinco envíos');
      const detail = limit ? 'Ya alcanzaste el límite de fotos en preparación o revisión.'
        : error.message || 'Intenta nuevamente.';
      const item = queue[completed];
      message(videoEntry ? detail : `Fotos enviadas: ${completed} de ${queue.length}. No se pudo enviar «${item.file.name}». ${detail}`, true);
    } finally {
      busy = false;
      controls();
    }
  });
  window.addEventListener('beforeunload', event => { if (busy) event.preventDefault(); });
}
