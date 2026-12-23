import { account } from './account.js?v=2.4';
import { actionIcon } from './components/action-icon.js?v=2.7';

function eventAction(action, title, name, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'round-action event-action event-' + action;
  button.classList.toggle('round-primary', action === 'delete');
  button.title = title;
  button.setAttribute('aria-label', title + ' «' + name + '»');
  button.innerHTML = actionIcon(action);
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
          (disableNotice ? ' Puedes reactivar el aviso en Mi perfil → General → Avisos.' : ''));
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
