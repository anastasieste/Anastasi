import { account } from './account.js?v=2.4';

const icons = {
  edit: '<path d="M12 20.5H6a2.5 2.5 0 0 1-2.5-2.5V5.5A2.5 2.5 0 0 1 6 3h9a2.5 2.5 0 0 1 2.5 2.5V6M2 7h3M2 11.75h3M2 16.5h3M8.5 7h5M8.5 10.5h3"/>' +
    '<path d="M10.5 17.5 11.2 14.5l7.6-7.6a1.6 1.6 0 0 1 2.3 0l.4.4a1.6 1.6 0 0 1 0 2.3l-7.6 7.6-3.4.7ZM17.5 8.2l2.7 2.7" transform="translate(0 2)"/>',
  delete: '<path d="M3.5 6.5h17m-11.9 0 .6-2.3A1.6 1.6 0 0 1 10.75 3h2.5a1.6 1.6 0 0 1 1.55 1.2l.6 2.3M5.6 6.5l.85 12a2.6 2.6 0 0 0 2.6 2.5h5.9a2.6 2.6 0 0 0 2.6-2.5l.85-12M10 10.5l.25 6.5M14 10.5l-.25 6.5"/>',
};

function eventAction(action, title, name, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'event-action event-' + action;
  button.title = title;
  button.setAttribute('aria-label', title + ' «' + name + '»');
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none"
    stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[action]}</svg>`;
  button.addEventListener('click', handler);
  return button;
}

// El catálogo no depende de cuántas fotos o videos tenga cada evento.
export function setupGalleryEvents(root, { ask, run, message, update }) {
  root.innerHTML = `
    <summary>Eventos <span>Administrar</span></summary>
    <div class="event-list"></div>
    <p role="status"></p>
    <button type="button" class="media-quiet event-create">Crear evento</button>`;
  const list = root.querySelector('.event-list');
  const status = root.querySelector('p');
  let version = 0;

  async function refresh() {
    const current = ++version;
    list.replaceChildren();
    if (!root.open) return;
    status.textContent = 'Cargando eventos…';
    try {
      const events = await account.events();
      if (current !== version) return;
      status.textContent = events.length ? '' : 'Aún no hay eventos.';
      for (const event of events) {
        const row = document.createElement('div');
        const name = document.createElement('span');
        name.textContent = event.name;
        const edit = eventAction('edit', 'Editar evento', event.name, () => editName(event));
        const remove = eventAction('delete', 'Eliminar evento', event.name, () => deleteEvent(event, remove));
        row.append(name, edit, remove);
        list.append(row);
      }
    } catch {
      if (current === version) status.textContent = 'Vuelve a abrir Eventos para cargar la lista.';
    }
  }

  async function editName(event) {
    const label = document.createElement('label');
    label.textContent = 'Nombre del evento';
    const input = document.createElement('input');
    input.type = 'text';
    input.required = true;
    input.maxLength = 100;
    input.value = event?.name || '';
    input.addEventListener('input', () => input.setCustomValidity(input.value.trim() ? '' : 'Escribe un nombre.'));
    label.append(input);
    const info = event ? 'El cambio se verá en todas las publicaciones de este evento.'
      : 'Los miembros podrán elegirlo al subir fotos o videos. Aparecerá en la galería cuando tenga contenido aprobado.';
    if (!await ask(event ? 'Renombrar evento' : 'Crear evento', info, event ? 'Guardar' : 'Crear', { control: label })) return;
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (name === event?.name) return;
    await run(async active => {
      let saved;
      try {
        saved = await account.saveEvent(event?.id ?? null, name, event?.name ?? null);
      } catch (error) {
        if (error.code === '23505') throw new Error('Ya existe un evento con ese nombre.');
        throw error;
      }
      if (!active()) return;
      refresh();
      if (!saved) return message('El evento cambió. Revisa el nombre actualizado.', true);
      update(saved);
      message(event ? 'Nombre actualizado.' : 'Evento creado.');
    });
  }

  async function deleteEvent(event, trigger) {
    await run(async active => {
      // Consultar la preferencia de esta cuenta en cada intento, incluso si
      // se acaba de reactivar en otra pestaña o dispositivo.
      const showNotice = await account.eventDeleteNotice().catch(() => true);
      if (!active() || root.closest('[hidden]')) return;
      let result = 'confirm_required';
      let disableNotice = false;
      if (showNotice === false) {
        result = await account.deleteEvent(event.id, event.name, false, false);
        if (!active()) return;
      }
      if (result === 'confirm_required') {
        const label = document.createElement('label');
        label.className = 'event-skip-notice';
        const skip = document.createElement('input');
        skip.type = 'checkbox';
        label.append(skip, 'No volver a mostrar este aviso');
        const accepted = await ask('¿Eliminar «' + event.name + '»?',
          'Las fotos y los videos se conservarán en la galería general.', 'Sí, eliminar',
          { destructive: true, control: label, cancel: 'No' });
        if (!accepted || !active()) return;
        disableNotice = skip.checked;
        result = await account.deleteEvent(event.id, event.name, true, disableNotice);
        if (!active()) return;
      }
      if (result === 'deleted') {
        update({ id: event.id, name: null });
        message('Evento eliminado. Las fotos y los videos se conservaron.' +
          (disableNotice ? ' Puedes reactivar el aviso en Mi perfil → Privacidad.' : ''));
      } else if (result === 'changed') {
        message('El evento cambió o ya se eliminó. Revisa la lista actualizada.', true);
      } else {
        throw new Error('No se pudo eliminar el evento. Intenta de nuevo.');
      }
      await refresh();
    });
    if (!root.closest('[hidden]') && root.open) {
      (trigger.isConnected ? trigger : root.querySelector('.event-create')).focus({ preventScroll: true });
    }
  }

  function assign(item) {
    run(async active => {
      const events = await account.events();
      if (!active() || root.closest('[hidden]')) return;
      const label = document.createElement('label');
      label.textContent = 'Evento';
      const select = document.createElement('select');
      select.add(new Option('Galería general · Sin evento', ''));
      for (const event of events) select.add(new Option(event.name, event.id));
      select.value = item.event_id || '';
      label.append(select);
      if (!await ask('Cambiar evento', item.title, 'Guardar', { control: label }) || !active()) return;
      const event = events.find(entry => entry.id === select.value);
      const previous = item.event_id ?? null;
      const next = event?.id ?? null;
      if (previous === next) return;
      const saved = await account.assignEvent(item.id, next, previous);
      if (!active()) return;
      if (!saved) throw Object.assign(new Error('La publicación cambió. Actualiza la lista.'), { status: 409 });
      item.event_id = next;
      item.event_name = event?.name ?? null;
      update();
      message(event ? 'Publicación asignada a «' + event.name + '».' : 'Publicación en la galería general.');
    });
  }

  root.addEventListener('toggle', refresh);
  root.querySelector('.event-create').addEventListener('click', () => editName());
  return {
    refresh, assign,
    reset() {
      version++;
      root.open = false;
      list.replaceChildren();
      status.textContent = '';
    },
  };
}
