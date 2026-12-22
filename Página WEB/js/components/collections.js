import { captureVideoCover } from '../video-cover.js';

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function renderSquads(root, squads, loadMembers, avatarUrl) {
  if (!squads.length) return;
  root.replaceChildren();
  root.classList.add('has-content');
  for (const squad of squads) {
    const card = node('article', '', 'squad-card');
    const toggle = node('button', '', 'squad-card-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    const label = node('span');
    if (squad.badge || squad.photo) {
      const img = node('img');
      img.src = squad.badge || squad.photo;
      img.alt = `Insignia o fotografía de ${squad.name}`;
      img.loading = 'lazy';
      label.append(img);
    }
    label.append(node('span', squad.name || squad.code, 'squad-card-name'), node('span', squad.description, 'squad-card-count'));
    toggle.append(label);
    const roster = node('div', '', 'squad-roster');
    roster.id = `squad-roster-${squad.code}`;
    roster.inert = true;
    roster.setAttribute('aria-hidden', 'true');
    toggle.setAttribute('aria-controls', roster.id);
    const body = node('div', '', 'squad-roster-body');
    const status = node('p', '', 'squad-roster-status');
    status.setAttribute('role', 'status');
    const loading = node('span', '', 'sr-only');
    loading.setAttribute('role', 'status');
    const list = node('ul', '', 'squad-roster-list');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', `Integrantes de ${squad.name || squad.code}`);
    body.append(status, list);
    roster.append(body);
    card.append(toggle, loading, roster);
    let request = 0;
    toggle.addEventListener('click', async () => {
      const current = ++request;
      const open = roster.inert;
      toggle.setAttribute('aria-expanded', String(open));
      roster.inert = !open;
      roster.setAttribute('aria-hidden', String(!open));
      loading.textContent = open ? 'Cargando integrantes…' : '';
      toggle.toggleAttribute('data-loading', open);
      if (!open) return;

      roster.removeAttribute('data-ready');
      list.replaceChildren();
      status.textContent = '';
      try {
        const members = await loadMembers(squad.code);
        if (current !== request) return;
        list.replaceChildren(...members.map(member => rosterMember(member, squad.code, avatarUrl)));
        status.textContent = members.length ? '' : 'Este escuadrón no tiene integrantes activos.';
      } catch {
        if (current === request) status.textContent = 'No se pudo cargar la lista. Intenta de nuevo.';
      } finally {
        if (current === request) {
          toggle.removeAttribute('data-loading');
          loading.textContent = '';
          roster.setAttribute('data-ready', '');
        }
      }
    });
    root.append(card);
  }
}

function rosterMember(member, squad, avatarUrl) {
  const row = node('li', '', 'squad-roster-member');
  const avatar = node('span', '', 'avatar');
  const picture = document.createElement('img');
  const fallback = 'assets/images/branding/default-avatar.png';
  picture.alt = '';
  picture.loading = 'lazy';
  picture.decoding = 'async';
  if (member.has_avatar) {
    picture.addEventListener('error', () => { picture.src = fallback; }, { once: true });
    picture.src = avatarUrl(squad, member.callsign);
  } else {
    picture.src = fallback;
  }
  avatar.append(picture);
  row.append(avatar);
  row.append(node('strong', member.callsign));
  return row;
}

function setupDialogControls(dialog) {
  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
}

export function setupGallery(items) {
  const root = document.querySelector('#gallery-list');
  const emptyTemplate = root.firstElementChild.cloneNode(true);
  const dialog = document.querySelector('#media-dialog');
  const content = dialog.querySelector('.media-content');
  const approvedItems = items.filter(item => item.approved === true);
  const collapsed = new Set();
  let publishedContent = [];
  let filter = 'all';
  const coverSources = new Map();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target;
      observer.unobserve(image);
      const source = image.dataset.video;
      let cover = coverSources.get(source);
      if (!cover) {
        cover = captureVideoCover(source, true);
        coverSources.set(source, cover);
        cover.then(value => { if (!value) coverSources.delete(source); });
      }
      cover.then(value => { if (value && image.isConnected) image.src = value; });
    }
  }, { rootMargin: '150px' });
  function render(filter) {
    const visible = [...publishedContent, ...approvedItems].filter(item => filter === 'all' || item.type === filter);
    observer.disconnect();
    root.replaceChildren();
    root.classList.toggle('has-content', visible.length > 0);
    document.querySelector('#gallery-count').textContent = `${visible.length} ${visible.length === 1 ? 'publicación' : 'publicaciones'}`;
    if (!visible.length) {
      const empty = emptyTemplate.cloneNode(true);
      if (filter !== 'all') empty.querySelector('h3').textContent = filter === 'photo' ? 'Las fotografías están por llegar.' : 'Los videos están por llegar.';
      root.append(empty);
      return;
    }
    // La identidad de cada álbum se mantiene aunque un administrador lo renombre.
    const albums = new Map();
    const general = [];
    for (const item of visible) {
      if (!item.event_id || !item.event_name) {
        general.push(item);
        continue;
      }
      if (!albums.has(item.event_id)) albums.set(item.event_id, []);
      albums.get(item.event_id).push(item);
    }
    if (!albums.size) {
      renderCards(root, general);
      return;
    }
    if (general.length) albums.set(null, general);
    for (const [id, records] of albums) {
      const album = node('details', '', 'gallery-album');
      album.open = !collapsed.has(id);
      album.addEventListener('toggle', () => {
        if (album.open) collapsed.delete(id);
        else collapsed.add(id);
      });
      const summary = node('summary');
      const heading = node('h3', id ? records[0].event_name : 'Galería general');
      const photos = records.filter(item => item.type === 'photo').length;
      const videos = records.length - photos;
      const counts = [];
      if (photos) counts.push(photos === 1 ? '1 foto' : photos + ' fotos');
      if (videos) counts.push(videos === 1 ? '1 video' : videos + ' videos');
      const description = node('span', counts.join(' · '), 'album-count');
      if (id) description.prepend(node('span', 'Evento · ', 'album-label'));
      heading.append(description);
      summary.append(heading);
      const grid = node('div', '', 'album-grid');
      renderCards(grid, records);
      album.append(summary, grid);
      root.append(album);
    }
  }
  function renderCards(target, records) {
    for (const item of records) {
      const isVideo = item.type === 'video';
      const card = node('button', '', isVideo ? 'media-card media-card-video' : 'media-card');
      card.type = 'button';
      card.setAttribute('aria-label', isVideo ? `Abrir video: ${item.title}` : `Abrir fotografía: ${item.alt}`);
      if (isVideo || item.thumbnail || item.type === 'photo') {
        const image = node('img');
        image.alt = isVideo ? '' : item.alt;
        image.loading = 'lazy';
        image.width = 640;
        image.height = 360;
        card.append(image);
        if (isVideo) {
          image.dataset.video = item.src;
          if (item.thumbnail) {
            image.addEventListener('error', () => {
              image.removeAttribute('src');
              if (image.isConnected) observer.observe(image);
            }, { once: true });
            image.src = item.thumbnail;
          } else observer.observe(image);
        } else image.src = item.thumbnail || item.src;
      }
      if (isVideo) card.append(node('span', item.title, 'media-title'));
      card.addEventListener('click', () => {
        content.replaceChildren();
        const media = node(item.type === 'video' ? 'video' : 'img');
        media.src = item.src;
        if (item.type === 'video') {
          media.controls = true;
          media.preload = 'metadata';
          media.playsInline = true;
          const poster = card.querySelector('img')?.getAttribute('src');
          if (poster) media.poster = poster;
        } else media.alt = item.alt;
        content.append(media);
        const caption = [isVideo && item.title, item.event_id && item.event_name].filter(Boolean);
        if (caption.length) content.append(node('p', caption.join(' · ')));
        dialog.showModal();
      });
      target.append(card);
    }
  }
  document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    filter = button.dataset.filter;
    render(filter);
  }));
  setupDialogControls(dialog);
  dialog.addEventListener('close', () => { content.querySelector('video')?.pause(); content.replaceChildren(); });
  render('all');
  return items => {
    if (JSON.stringify(items) === JSON.stringify(publishedContent)) return;
    publishedContent = items;
    render(filter);
  };
}
