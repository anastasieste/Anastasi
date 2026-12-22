import { account } from './account.js?v=2.3';

export function createEventPicker({ admin = false } = {}) {
  const root = document.createElement('fieldset');
  root.className = 'account-form event-picker';
  root.innerHTML = `
    <legend class="sr-only">Evento de la galería (opcional)</legend>
    <div class="event-picker-heading">
      <span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="4"/>
          <path d="M7.5 3v4M16.5 3v4M3 10h18M8 15h3"/>
        </svg>Evento
      </span>
      <button type="button" class="event-picker-toggle"></button>
    </div>
    <select aria-label="Evento de la galería"><option value="">Sin evento</option></select>
    <input aria-label="Nombre del evento" placeholder="Nombre del evento" maxlength="100" autocomplete="off" required disabled hidden>
    <small class="event-picker-hint" hidden></small>
    <div class="event-picker-status" role="status">
      <small></small>
      <button type="button" hidden>Reintentar</button>
    </div>`;
  const select = root.querySelector('select');
  const input = root.querySelector('input');
  const toggle = root.querySelector('.event-picker-toggle');
  const hint = root.querySelector('.event-picker-hint');
  const status = root.querySelector('.event-picker-status small');
  const retry = root.querySelector('.event-picker-status button');
  let version = 0;
  hint.textContent = admin ? 'El evento se creará al publicar.'
    : 'Un administrador revisará tu propuesta. Si aprueba solo el contenido, se publicará sin evento.';

  function mode(writing) {
    input.hidden = input.disabled = hint.hidden = !writing;
    select.hidden = select.disabled = writing;
    toggle.textContent = writing ? 'Volver a la lista' : admin ? 'Crear evento' : 'Sugerir evento';
    toggle.setAttribute('aria-expanded', String(writing));
  }
  toggle.addEventListener('click', () => {
    mode(input.hidden);
    (input.hidden ? select : input).focus();
  });
  input.addEventListener('input', () => {
    input.setCustomValidity(input.value && !input.value.trim() ? 'Escribe el nombre del evento.' : '');
  });

  async function load() {
    if (root.disabled) return;
    const current = ++version;
    retry.hidden = true;
    status.textContent = 'Cargando eventos…';
    try {
      const events = await account.events();
      if (current !== version) return;
      const previous = select.value;
      select.replaceChildren(new Option('Sin evento', ''), ...events.map(event => new Option(event.name, event.id)));
      select.value = events.some(event => event.id === previous) ? previous : '';
      status.textContent = '';
    } catch {
      if (current !== version) return;
      status.textContent = 'No se pudo actualizar la lista de eventos.';
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', load);
  function reset() {
    version++;
    root.disabled = false;
    select.value = input.value = status.textContent = '';
    input.setCustomValidity('');
    retry.hidden = true;
    mode(false);
  }
  reset();
  return {
    root, load, reset,
    setLocked(locked) { root.disabled = locked; },
    value() {
      if (!input.hidden) return { name: input.value.trim().replace(/\s+/g, ' ') };
      return select.value ? { id: select.value } : null;
    },
  };
}
