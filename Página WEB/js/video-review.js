import { account, videoPlayback } from './account.js?v=2.3';

function eventChoice(record, events) {
  const box = document.createElement('div');
  box.className = 'account-form review-event';
  box.innerHTML = `
    <div class="review-event-origin"></div>
    <label>Destino en la galería
      <select required aria-describedby="review-event-help"></select>
    </label>
    <label>Nombre del evento
      <input type="text" required maxlength="100" autocomplete="off" enterkeyhint="done">
    </label>
    <small id="review-event-help" role="status"></small>`;
  const origin = box.querySelector('.review-event-origin');
  const select = box.querySelector('select');
  const name = box.querySelector('input');
  const help = box.querySelector('small');
  const proposal = record.suggested_event;
  const locked = !!record.decision;
  origin.hidden = !proposal && !record.event_id;
  origin.textContent = locked ? 'Publicación en curso' : proposal ? 'Evento sugerido' : 'Evento elegido';
  const title = document.createElement('strong');
  title.textContent = proposal || record.event_name;
  origin.append(title);

  if (proposal && !locked) {
    const pending = new Option('Elige un destino', '');
    pending.disabled = true;
    select.add(pending);
  }
  select.add(new Option('Galería general · Sin evento', 'general'));
  select.add(new Option(proposal ? 'Aceptar propuesta' : 'Crear evento', 'new'));
  const group = document.createElement('optgroup');
  group.label = 'Eventos existentes';
  for (const event of events || []) group.append(new Option(event.name, event.id));
  if (record.event_id && !events?.some(event => event.id === record.event_id)) {
    group.append(new Option(record.event_name, record.event_id));
  }
  if (group.childElementCount) select.append(group);
  select.value = record.event_id || (proposal ? (locked ? 'new' : '') : 'general');
  name.value = proposal || '';
  select.disabled = name.readOnly = locked;

  function update() {
    name.parentElement.hidden = name.disabled = select.value !== 'new';
    help.textContent = locked ? 'Se conservará la decisión anterior al reintentar.'
      : !select.value ? 'Elige si aceptas la propuesta o publicas el contenido en otro lugar.'
      : select.value === 'new' ? 'Puedes ajustar el nombre antes de aprobar. Si ya existe, se usará ese evento.'
      : proposal ? 'Se publicará el contenido sin crear el evento sugerido.'
      : '';
    help.hidden = !help.textContent;
  }
  update();
  select.addEventListener('change', update);
  name.addEventListener('input', () => name.setCustomValidity(name.value.trim() ? '' : 'Escribe un nombre para el evento.'));
  name.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (name.reportValidity()) document.getElementById('video-decision-confirm').focus();
    }
  });
  if (!events && !locked) {
    const warning = document.createElement('small');
    warning.textContent = 'No se pudo cargar la lista de eventos. Vuelve a abrir la sección para actualizarla.';
    box.append(warning);
  }
  return {
    box,
    value() {
      if (select.value === 'new') return { name: name.value.trim().replace(/\s+/g, ' ') };
      return select.value === 'general' ? null : { id: select.value };
    },
  };
}

export function setupVideoReview() {
  const list = document.querySelector('#admin-video-list');
  const status = document.querySelector('#admin-video-status');
  const panel = document.querySelector('#admin-video-section');
  const confirmation = document.querySelector('#video-decision');
  const form = confirmation.querySelector('form');
  form.querySelector('[value="cancel"]').formNoValidate = true;
  const date = new Intl.DateTimeFormat('es-PR', { dateStyle: 'medium', timeStyle: 'short' });
  let version = 0;
  let confirmDecision;

  confirmation.addEventListener('close', () => {
    const action = confirmDecision;
    confirmDecision = undefined;
    form.querySelector('.review-event')?.remove();
    confirmation.querySelector('p').textContent = '';
    if (!panel.hidden && confirmation.returnValue === 'confirm') action?.();
  });

  function clearPlayback() {
    for (const video of list.querySelectorAll('video')) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }
  function setVisible(visible) {
    if (visible) return load();
    version++;
    confirmDecision = undefined;
    if (confirmation.open) confirmation.close('cancel');
    confirmation.querySelector('p').textContent = '';
    clearPlayback();
    list.replaceChildren();
    status.textContent = '';
  }
  function create(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function row(record, events) {
    const isPhoto = record.mime_type?.startsWith('image/');
    const kind = isPhoto ? 'foto' : 'video';
    const details = create('details', '', 'admin-member');
    const summary = create('summary');
    const identity = create('span', '', 'review-identity');
    const metadata = [isPhoto ? 'Foto' : 'Video', record.callsign, date.format(new Date(record.submitted_at))];
    identity.append(create('strong', record.title), create('span', metadata.join(' · ')));
    if (record.suggested_event || record.event_name) {
      const label = record.decision ? 'Evento en revisión' : record.suggested_event ? 'Evento sugerido' : 'Evento elegido';
      identity.append(create('span', label + ' · ' + (record.suggested_event || record.event_name), 'review-event-summary'));
    }
    summary.append(identity);
    const player = create(isPhoto ? 'img' : 'video', '', 'video-review-player');
    player.hidden = true;
    if (isPhoto) player.alt = 'Foto enviada a revisión';
    else {
      player.controls = true;
      player.playsInline = true;
      player.preload = 'metadata';
    }
    const actions = create('div', '', 'video-actions');
    const view = create('button', 'Cargar ' + kind, 'account-submit review-view');
    const approve = create('button', 'Aprobar', 'account-submit');
    const reject = create('button', 'Rechazar', 'account-submit review-reject');
    view.type = approve.type = reject.type = 'button';
    const message = create('p', '', 'form-message');
    message.setAttribute('role', 'status');
    view.addEventListener('click', async () => {
      view.disabled = true;
      message.textContent = `Cargando ${kind}…`;
      try {
        const { ticket } = await account.videoPreview(record.id);
        if (!details.isConnected || !details.open) return;
        player.src = videoPlayback(record.id, ticket);
        player.hidden = false;
        message.textContent = '';
      } catch (error) { message.textContent = error.message; }
      finally { view.disabled = false; }
    });
    player.addEventListener('error', () => {
      if (player.hasAttribute('src')) message.textContent = `Pulsa Cargar ${kind} para renovar el acceso.`;
    });
    if (!isPhoto) details.addEventListener('toggle', () => { if (!details.open) player.pause(); });
    function updateDecisionButtons(busy) {
      approve.disabled = busy || record.decision === 'rejected';
      reject.disabled = busy || record.decision === 'approved';
    }
    updateDecisionButtons(false);
    for (const [button, decision] of [[approve, 'approved'], [reject, 'rejected']]) {
      button.addEventListener('click', () => {
        confirmation.returnValue = '';
        const label = button.textContent;
        confirmation.querySelector('h2').textContent = label + ' ' + kind;
        const choice = decision === 'approved' ? eventChoice(record, events) : null;
        if (choice) form.prepend(choice.box);
        confirmation.querySelector('p').textContent = record.title +
          (decision === 'rejected' && record.suggested_event ? ' · La sugerencia de evento quedará sin publicar.' : '');
        confirmation.querySelector('#video-decision-confirm').textContent = label;
        confirmDecision = async () => {
          if (!details.isConnected) return;
          updateDecisionButtons(true);
          message.textContent = 'Guardando decisión…';
          try {
            await account.videoDecision(record.id, decision, choice?.value() ?? null);
            if (decision === 'approved') {
              try { localStorage.setItem('anastasi.media.updated', String(Date.now())); }
              catch { /* La galería también se actualiza al volver a su pestaña. */ }
            }
            if (details.isConnected && !panel.hidden) await load(decision === 'approved'
              ? (isPhoto ? 'Foto aprobada y publicada.' : 'Video aprobado y publicado.')
              : (isPhoto ? 'Foto rechazada.' : 'Video rechazado.'));
          } catch (error) {
            message.textContent = error.message;
            // Drive puede fallar después de reservar la decisión y su evento.
            // Al reintentar se debe mostrar el destino que ya aceptó el servidor.
            if (details.isConnected && !panel.hidden && (!error.status || error.status === 409 || error.status >= 500)) {
              await load(error.message, record.id);
            }
          } finally { updateDecisionButtons(false); }
        };
        confirmation.showModal();
      });
    }
    actions.append(view, approve, reject);
    details.append(summary, player, actions, message);
    return details;
  }
  async function load(feedback = '', retryId = null) {
    const current = ++version;
    status.textContent = 'Cargando contenido…';
    try {
      const records = await account.contentQueue();
      if (current !== version || panel.hidden) return;
      const events = records.length ? await account.events().catch(() => null) : [];
      if (current !== version || panel.hidden) return;
      clearPlayback();
      const rows = records.map(record => row(record, events));
      list.replaceChildren(...rows);
      const retry = retryId && rows[records.findIndex(record => record.id === retryId)];
      if (retry) {
        retry.open = true;
        retry.querySelector('.form-message').textContent = feedback;
        retry.querySelector('summary').focus();
        feedback = '';
      }
      status.textContent = [feedback, records.length ? '' : 'No hay contenido pendiente.'].filter(Boolean).join(' ');
    } catch (error) { if (current === version) status.textContent = error.message; }
  }
  return { setVisible };
}
