import { account, accountsReady, initializeAccountForms, videoPlayback, watchMemberSession } from './account.js?v=2.7';
import { setupMemberMenu } from './member-menu.js?v=1.14';
import { setupSiteNavigation } from './site-navigation.js?v=2.0';
import { galleryItems } from './data/content.js?v=1.2';

const page = document.body.dataset.memberPage;
const status = document.querySelector('.member-page-status');
const protectedContent = document.querySelector('.member-private');
const signInLink = document.querySelector('.member-page-signin');
setupSiteNavigation(document.querySelector('.header'));
const menu = setupMemberMenu(document.querySelector('.members-link'), {
  onSignIn: () => { location.href = './#portal'; },
  onSignOut: () => { location.replace('./'); },
});
const date = new Intl.DateTimeFormat('es-PR', { dateStyle: 'medium', timeZone: 'UTC' });
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
let initialized = false;
let administrator = false;
let viewer;
let validating = false;

function node(tag, text = '', className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

async function showAvatar(avatar, member) {
  if (!member.has_avatar) return;
  try {
    const picture = await account.avatar(member.id);
    if (!avatar.isConnected || !imageTypes.has(picture.type)) return;
    const source = URL.createObjectURL(picture);
    const image = document.createElement('img');
    image.alt = '';
    image.addEventListener('load', () => { URL.revokeObjectURL(source); avatar.replaceChildren(image); }, { once: true });
    image.addEventListener('error', () => URL.revokeObjectURL(source), { once: true });
    image.src = source;
  } catch { /* El avatar de reserva queda visible. */ }
}

const avatarObserver = 'IntersectionObserver' in window && new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    avatarObserver.unobserve(target);
    showAvatar(target, { id: target.dataset.memberId, has_avatar: true });
  }
}, { rootMargin: '120px' });

function avatarFor(member, large = false) {
  const avatar = node('span', '', large ? 'avatar avatar-large' : 'avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const placeholder = document.createElement('img');
  placeholder.alt = '';
  placeholder.src = 'assets/images/branding/default-avatar.png';
  avatar.append(placeholder);
  if (member.has_avatar) {
    if (large || !avatarObserver) queueMicrotask(() => showAvatar(avatar, member));
    else {
      avatar.dataset.memberId = member.id;
      avatarObserver.observe(avatar);
    }
  }
  return avatar;
}

function memberCards(members) {
  const grid = node('div', '', 'member-grid');
  for (const member of members) {
    const card = node('a', '', 'member-tile');
    card.href = 'perfil.html?miembro=' + encodeURIComponent(member.id);
    card.append(avatarFor(member));
    card.append(node('strong', member.callsign));
    grid.append(card);
  }
  return grid;
}

function squadHeading(squad, count, name = squad.display_name || squad.code) {
  const title = node('span', '', 'squad-identity');
  if (squad.badge_file && /^[a-z\d_-]+\.(png|webp|jpe?g|avif)$/i.test(squad.badge_file)) {
    const badge = document.createElement('img');
    badge.alt = '';
    badge.src = 'assets/images/squads/' + squad.badge_file;
    title.append(badge);
  }
  title.append(node('strong', name), node('span', count + (count === 1 ? ' integrante' : ' integrantes')));
  return title;
}

async function renderDirectory() {
  const [members, squads] = await Promise.all([account.directory(), account.squads()]);
  const roster = new Map();
  for (const member of members) {
    if (!roster.has(member.squad)) roster.set(member.squad, []);
    roster.get(member.squad).push(member);
  }
  const directory = document.querySelector('#member-directory');
  for (const squad of squads) {
    const group = roster.get(squad.code);
    if (!group?.length) continue;
    const panel = node('details', '', 'squad-panel');
    const summary = node('summary');
    const name = (squad.display_name || squad.code).trim().replace(/^escuadr[oó]n(?:\s*[:·–—-]\s*|\s+|$)/iu, '');
    summary.append(squadHeading(squad, group.length, name || squad.code));
    panel.append(summary);
    if (squad.description) panel.append(node('p', squad.description, 'member-preformatted'));
    panel.append(memberCards(group));
    directory.append(panel);
  }
  if (!directory.children.length) directory.append(node('p', 'Todavía no hay miembros aprobados.'));
}

async function activity(container, memberId, own = false) {
  const staticItems = galleryItems.filter(item => item.approved === true && item.memberId === memberId && item.publishedAt && item.src);
  const published = await account.profileVideos(memberId).catch(() => []);
  const items = [...published.map(item => ({ ...item, publishedAt: item.published_at, src: videoPlayback(item.id) })), ...staticItems];
  if (!items.length) {
    container.replaceChildren(node('p', own ? 'Todavía no tienes actividad publicada.' : 'Todavía no hay actividad publicada.'));
    return;
  }
  const entries = node('ul', '', 'member-activity');
  for (const item of items) {
    const entry = node('li');
    const link = node('a', item.title);
    link.href = item.src;
    const time = node('time', date.format(new Date(item.publishedAt)));
    time.dateTime = item.publishedAt;
    entry.append(link, time);
    entries.append(entry);
  }
  container.replaceChildren(entries);
}

function displayAvatar(member) {
  document.querySelector('.profile-avatar').replaceChildren(avatarFor(member, true));
}

// Tanto el titular como los visitantes ven aquí los campos publicados en el directorio.
function presentProfile(member) {
  document.title = member.callsign + ' · Anástasi';
  displayAvatar(member);
  const callsign = document.querySelector('.profile-callsign');
  callsign.textContent = member.callsign;
  callsign.style.setProperty('--letters', member.callsign.length);
  document.querySelector('.profile-squad').textContent = member.squad;
  const biography = document.querySelector('.profile-bio');
  biography.textContent = member.biography || '';
  biography.hidden = !member.biography;
  const details = document.querySelector('#shared-details');
  const facts = details.querySelector('dl');
  facts.replaceChildren();
  for (const [label, value] of [['Nombre', member.full_name], ['Información adicional', member.profile_details]]) {
    if (!value) continue;
    const fact = node('div');
    fact.append(node('dt', label), node('dd', value, 'member-preformatted'));
    facts.append(fact);
  }
  details.hidden = !facts.children.length;
  document.querySelector('.profile-overview').hidden = biography.hidden && details.hidden;
  const shared = document.querySelector('#shared-activity');
  shared.hidden = !member.show_activity;
  const content = node('div');
  shared.querySelector('div').replaceWith(content);
  if (member.show_activity) activity(content, member.id);
  document.querySelector('#directory-profile').hidden = false;
}

async function displaySquad(code) {
  const message = document.querySelector('#squad-status');
  message.textContent = 'Cargando escuadrón…';
  const [members, squads] = await Promise.all([account.directory(code), account.squads()]);
  const squad = squads.find(item => item.code === code) || { code };
  const panel = document.querySelector('#own-squad');
  panel.replaceChildren(squadHeading(squad, members.length));
  if (squad.description) panel.append(node('p', squad.description, 'member-preformatted'));
  panel.append(memberCards(members));
  message.textContent = '';
}

async function renderProfile(id) {
  if (id !== null && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
    throw new Error('Ese perfil no está disponible.');
  }
  let self = id === null ? await account.ownProfile() : null;
  const target = id ?? self?.id;
  const member = target && await account.directoryProfile(target);
  if (!member) throw new Error('Ese perfil no está disponible.');
  // También se puede abrir la ficha propia desde el listado del escuadrón.
  if (id && viewer === member.callsign) self = await account.ownProfile();
  const own = member.id === self?.id;
  document.querySelector('#directory-return').hidden = !id;
  presentProfile(member);
  if (!own && !administrator) return;
  const { setupProfileEditor } = await import('./profile-editor.js?v=2.7');
  setupProfileEditor({
    member, own, administrator, presentProfile, displayAvatar, displaySquad,
    displayActivity: () => activity(document.querySelector('#member-activity'), member.id, true),
  });
}

async function start() {
  if (validating) return;
  validating = true;
  try {
    const profile = accountsReady ? await account.current() : null;
    menu.update(profile);
    if (profile?.status !== 'approved') {
      if (initialized) { location.replace('./#portal'); return; }
      protectedContent.hidden = true;
      status.textContent = 'Inicia sesión con una cuenta de miembro aprobada.';
      signInLink.hidden = false;
      return;
    }
    if (initialized) {
      if (administrator !== profile.is_admin || viewer !== profile.callsign) location.reload();
      return;
    }
    viewer = profile.callsign;
    administrator = profile.is_admin;
    const id = new URLSearchParams(location.search).get('miembro');
    if (page === 'directory') await renderDirectory();
    if (page === 'editor') {
      const access = await account.videoEditorAccess();
      if (!access.allowed) {
        status.textContent = 'El Editor requiere una membresía activa.';
        return;
      }
      (await import('./editor.js?v=2.3')).setupEditor(profile);
    }
    if (page === 'upload') (await import('./content-upload.js?v=2.3')).setupContentUpload();
    if (page === 'profile') await renderProfile(id);
    initializeAccountForms();
    initialized = true;
    signInLink.hidden = true;
    protectedContent.hidden = false;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  } finally { validating = false; }
}

start();
watchMemberSession(start);
window.addEventListener('pageshow', event => { if (event.persisted) start(); });
