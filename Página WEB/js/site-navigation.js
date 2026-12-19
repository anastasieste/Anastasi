export function setupSiteNavigation(header) {
  let nav = header.querySelector('nav');
  let toggle = header.querySelector('.menu-toggle');
  if (!nav) {
    const accountButton = header.querySelector('.members-link');
    nav = document.createElement('nav');
    nav.id = 'navegacion';
    nav.setAttribute('aria-label', 'Navegación principal');
    nav.innerHTML = `<div class="nav-track"><a href="./#inicio">Inicio</a><a href="./#nosotros">Nosotros</a>
      <a href="./#filosofia">Filosofía</a><a href="./#escuadrones">Escuadrones</a><a href="./#galeria">Galería</a></div>`;
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'menu-toggle';
    toggle.setAttribute('aria-controls', nav.id);
    toggle.innerHTML = '<span aria-hidden="true"></span><span aria-hidden="true"></span>';
    accountButton.before(toggle, nav);
    nav.append(accountButton);
  }
  document.querySelectorAll('.nav-track, .filter-track, .profile-navigation').forEach(setupSelection);
  setupHighlights();
  const desktop = matchMedia('(min-width: 768px)');
  function setOpen(open) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    nav.classList.toggle('is-open', open);
  }
  function closeMenu() { setOpen(false); }
  setOpen(false);
  toggle.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
  nav.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('is-open')) {
      closeMenu();
      toggle.focus();
    }
  });
  document.addEventListener('click', event => { if (!header.contains(event.target)) closeMenu(); });
  header.addEventListener('focusout', event => { if (!header.contains(event.relatedTarget)) closeMenu(); });
  desktop.addEventListener('change', closeMenu);
  return { nav, toggle, desktop, closeMenu };
}

// El indicador sigue el estado accesible del menú, de los filtros y del perfil.
function setupSelection(track) {
  if (!('ResizeObserver' in window)) return;
  function positionLens() {
    const selected = track.querySelector('[aria-current], [aria-pressed="true"]');
    if (!selected || !selected.offsetWidth) return;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = selected;
    track.style.setProperty('--lens-x', offsetLeft + 'px');
    track.style.setProperty('--lens-y', offsetTop + 'px');
    track.style.setProperty('--lens-width', offsetWidth + 'px');
    track.style.setProperty('--lens-height', offsetHeight + 'px');
    track.classList.add('has-lens');
  }
  new ResizeObserver(positionLens).observe(track);
  new MutationObserver(positionLens).observe(track, {
    attributes: true, subtree: true, attributeFilter: ['aria-current', 'aria-pressed'],
  });
}

function setupHighlights() {
  const active = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let frame;
  function follow(event) {
    if (frame) return;
    const control = event.target.closest('.members-link, .hero-actions a, .community-link, .dialog-close, .account-submit');
    if (!control) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const bounds = control.getBoundingClientRect();
      control.style.setProperty('--shine-x', event.clientX - bounds.left + 'px');
      control.style.setProperty('--shine-y', event.clientY - bounds.top + 'px');
    });
  }
  function listen() {
    if (active.matches) document.addEventListener('pointermove', follow, { passive: true });
    else document.removeEventListener('pointermove', follow);
  }
  active.addEventListener('change', listen);
  listen();
}
