import { carouselSettings, squadCodes } from './data/content.js?v=1.8';
import { carouselPhotos, galleryPhoto, galleryVideo, groupPhoto, sitePhotos } from './media-library.js?v=2.1';
import { CinematicCarousel } from './components/carousel.js?v=2.0';
import { renderSquads, setupGallery } from './components/collections.js?v=1.14';
import { account, formMessage, initializeAccountForms, publicSquadAvatar, submitAccountForm, watchMemberSession } from './account.js?v=2.1';
import { setupMemberMenu } from './member-menu.js?v=1.14';
import { setupSiteNavigation } from './site-navigation.js?v=2.0';

const showPublishedContent = setupGallery([]);
let carousel;
let galleryVersion = 0;
let settings;
let site;
function showAbout(photos) {
  const container = document.querySelector('.about-photos');
  container.replaceChildren(...photos.map(photo => {
    const image = document.createElement('img');
    image.alt = photo.alt;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.fetchPriority = 'low';
    if (photo.width && photo.height) {
      image.width = photo.width;
      image.height = photo.height;
    }
    image.src = photo.src;
    return image;
  }));
  container.hidden = !photos.length;
}

async function refreshGallery(reloadSite = false) {
  const version = ++galleryVersion;
  const gallery = account.publicPhotos().then(rows => rows.map(galleryPhoto)).catch(() => []);
  const videos = account.publicVideos().then(rows => rows.map(galleryVideo)).catch(() => []);
  const siteRequest = site && !reloadSite ? site : sitePhotos().catch(() => site || []);
  const config = await account.mediaSettings().catch(() => settings);
  if (version !== galleryVersion) return;
  settings = config;

  // La galería no necesita esperar a las carpetas de Portada y Nosotros.
  Promise.all([videos, gallery]).then(([clips, images]) => {
    if (version !== galleryVersion) return;
    const published = [...clips, ...images];
    if (config?.show_group !== false) published.push(groupPhoto);
    showPublishedContent(published);
  });

  const photos = await siteRequest;
  if (version !== galleryVersion) return;
  if (site !== photos) showAbout(photos.filter(photo => photo.key.startsWith('about:')));
  site = photos;
  const needsGallery = settings?.selection?.some(key => key.startsWith('gallery:'));
  const slides = carouselPhotos(settings, [groupPhoto, ...site, ...(needsGallery ? await gallery : [])]);
  if (version !== galleryVersion) return;
  if (!carousel || JSON.stringify(slides) !== JSON.stringify(carousel.images)) {
    carousel?.destroy();
    carousel = new CinematicCarousel(document.querySelector('.carousel'), slides, carouselSettings);
  }
}
refreshGallery();
window.addEventListener('hashchange', () => { if (location.hash === '#galeria') refreshGallery(); });
window.addEventListener('pageshow', event => { if (event.persisted) refreshGallery(true); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash === '#galeria') refreshGallery(); });
window.addEventListener('storage', event => { if (event.key === 'anastasi.media.updated') refreshGallery(true); });

account.squadCounts().then(counts => {
  const squads = squadCodes.flatMap(code => {
    const count = counts.get(code);
    if (!Number.isSafeInteger(count) || count < 1) return [];
    return [{ code, name: code, description: count === 1 ? '1 miembro' : count + ' miembros' }];
  });
  renderSquads(document.querySelector('#squad-list'), squads, account.publicSquadRoster, publicSquadAvatar);
}).catch(() => {});
document.querySelector('#year').textContent = new Date().getFullYear();

const { nav, toggle, desktop, closeMenu } = setupSiteNavigation(document.querySelector('.header'));
// La galería y el reclutamiento tienen un orden distinto en el menú y en la portada.
const sectionLinks = [...nav.querySelectorAll('a[href^="#"]')];
const sections = [...document.querySelectorAll('main > section[id]')]
  .filter(section => sectionLinks.some(link => link.hash === '#' + section.id));
const header = document.querySelector('.header');
let currentSection;
let activeAnchor = false;
let anchorTimer;
let scrollFrame;

function setActiveSection(section) {
  if (section === currentSection) return;
  currentSection = section;
  for (const link of sectionLinks) {
    if (link.hash === '#' + section.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function releaseAnchor() {
  clearTimeout(anchorTimer);
  activeAnchor = false;
}

function finishAnchorAfterScroll() {
  clearTimeout(anchorTimer);
  anchorTimer = setTimeout(releaseAnchor, 160);
}

function selectAnchor(hash) {
  const section = sections.find(item => '#' + item.id === hash);
  if (!section) return;
  setActiveSection(section);
  activeAnchor = true;
  finishAnchorAfterScroll();
}

function updateSectionFromScroll() {
  if (activeAnchor) finishAnchorAfterScroll();
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = null;
    header.classList.toggle('is-scrolled', scrollY > 28);
    if (activeAnchor) return;
    const page = document.documentElement;
    const atBottom = scrollY > 0 && page.scrollHeight - (scrollY + innerHeight) <= 2;
    const offset = parseFloat(getComputedStyle(page).scrollPaddingTop) + 2;
    const index = atBottom ? sections.length - 1 : sections.findLastIndex(section => section.getBoundingClientRect().top <= offset);
    setActiveSection(sections[Math.max(index, 0)]);
  });
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (link && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) selectAnchor(link.hash);
});
window.addEventListener('hashchange', () => selectAnchor(location.hash));
window.addEventListener('scroll', updateSectionFromScroll, { passive: true });
window.addEventListener('scrollend', releaseAnchor);
window.addEventListener('wheel', releaseAnchor, { passive: true });
window.addEventListener('touchmove', releaseAnchor, { passive: true });
window.addEventListener('resize', updateSectionFromScroll);
selectAnchor(location.hash);
updateSectionFromScroll();

const portalButton = nav.querySelector('.members-link');
const portal = document.querySelector('#miembros');
const loginForm = portal.querySelector('#login-form');
const recoveryForm = portal.querySelector('#recovery-form');
const titles = { login: 'portal-title', recover: 'recovery-title' };
const menu = setupMemberMenu(portalButton, {
  onSignIn: () => openPortal(),
  onSignOut: () => { if (portal.open) portal.close(); },
  loginDialog: true,
});
let managementAfterSignIn = false;
let memberVersion = 0;
initializeAccountForms(portal);

function showPortalView(view, moveFocus = true) {
  for (const panel of portal.querySelectorAll('[data-portal-panel]')) {
    panel.hidden = panel.dataset.portalPanel !== view;
  }
  portal.setAttribute('aria-labelledby', titles[view]);
  if (moveFocus) document.getElementById(titles[view]).focus();
}

function openPortal(management = false) {
  closeMenu();
  managementAfterSignIn = management;
  showPortalView('login', false);
  if (!portal.open) portal.showModal();
  if (management) formMessage(loginForm, 'Inicia sesión con una cuenta de administrador para abrir el Panel Admin.');
}

portal.querySelector('.dialog-close').addEventListener('click', () => portal.close());
portal.addEventListener('close', () => {
  if (portal.open) return;
  loginForm.reset();
  recoveryForm.reset();
  formMessage(loginForm, '');
  formMessage(recoveryForm, '');
  // El evento close puede llegar después de que el usuario haya enfocado otro control.
  const active = document.activeElement;
  if (active === document.body || active === portalButton || portal.contains(active)) {
    (desktop.matches ? portalButton : toggle).focus({ preventScroll: true });
  }
});
for (const button of portal.querySelectorAll('[data-portal-view]')) {
  button.addEventListener('click', () => showPortalView(button.dataset.portalView));
}
loginForm.addEventListener('submit', event => {
  event.preventDefault();
  submitAccountForm(loginForm, 'Iniciando sesión…', async ({ identifier, password }) => {
    const profile = await account.signIn(identifier.trim(), password);
    memberVersion++;
    loginForm.reset();
    menu.update(profile);
    if (portal.open) portal.close();
    if (managementAfterSignIn) location.href = 'gestion.html';
    else if (!desktop.matches) toggle.click();
  });
});
recoveryForm.addEventListener('submit', event => {
  event.preventDefault();
  submitAccountForm(recoveryForm, 'Solicitando enlace…', async ({ email }) => {
    await account.recover(email.trim());
    recoveryForm.reset();
    formMessage(recoveryForm, 'Si el correo está asociado a una cuenta, recibirás un enlace para restablecer tu contraseña.');
  });
});
async function syncMember() {
  const version = ++memberVersion;
  let profile;
  try { profile = await account.current(); }
  catch { /* Los controles públicos siguen disponibles si Auth no responde. */ }
  if (version === memberVersion) menu.update(profile);
  return profile;
}

async function handlePortalRoute() {
  const hash = location.hash;
  if (!['#portal', '#solicitudes', '#gestion'].includes(hash)) return;
  history.replaceState(null, '', location.pathname + location.search);
  const profile = await syncMember();
  if (hash === '#solicitudes' || hash === '#gestion') {
    if (profile?.status === 'approved') location.href = 'gestion.html';
    else openPortal(true);
  }
  else if (!profile || profile.status !== 'approved') openPortal();
  else if (!desktop.matches && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
}

if (['#portal', '#solicitudes', '#gestion'].includes(location.hash)) handlePortalRoute();
else syncMember();
window.addEventListener('hashchange', handlePortalRoute);
watchMemberSession(syncMember);
window.addEventListener('pageshow', event => { if (event.persisted) syncMember(); });

const motion = matchMedia('(prefers-reduced-motion: reduce)');
if (!motion.matches && 'IntersectionObserver' in window) {
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      reveal.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px 44px' });
  document.querySelectorAll('.reveal').forEach(element => reveal.observe(element));
  document.documentElement.classList.add('js-motion');
  motion.addEventListener('change', () => {
    reveal.disconnect();
    document.documentElement.classList.remove('js-motion');
  }, { once: true });
}

// El sitio funciona sin SW. La caché conserva únicamente la estructura básica.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(error => console.info('El modo sin conexión no está disponible.', error));
  });
}
