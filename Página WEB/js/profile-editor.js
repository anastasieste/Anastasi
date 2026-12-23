import { account, formMessage, validPassword } from './account.js?v=2.7';
import { setupAvatarCrop } from './avatar-crop.js?v=2.7';
import { actionIcon } from './components/action-icon.js?v=2.7';

const find = selector => document.querySelector(selector);
const privateFields = ['show_biography', 'show_full_name', 'show_details', 'show_activity', 'show_avatar'];

function ownerEditor({ member, administrator, displayAvatar, displaySquad, displayActivity }) {
  const root = find('#own-profile');
  const sections = [...root.querySelectorAll('[data-section]')];
  const tabs = [...root.querySelectorAll('.profile-navigation a')];
  const profile = find('#profile-form');
  const privacy = find('#privacy-form');
  const email = find('#email-form').elements.email;
  const password = find('#password-form');
  const photo = find('#avatar-form');
  const input = photo.elements.avatar;
  const remove = photo.querySelector('[data-remove-avatar]');
  const notices = [
    { row: find('#video-privacy-form'), key: 'show_video_notice', load: account.videoNotice },
  ];
  if (administrator) {
    notices.push({ row: find('#event-delete-notice'), key: 'show_event_delete_notice', load: account.eventDeleteNotice });
  }

  let initial;
  let previewURL;
  let avatarChange;
  let squadLoaded = false;
  let activityLoaded = false;

  function select(id) {
    const panel = sections.find(item => item.id === id) || sections[0];
    if (!root.hidden && location.hash !== '#' + panel.id) history.replaceState(null, '', '#' + panel.id);
    for (const item of sections) item.hidden = item !== panel;
    for (const tab of tabs) {
      if (tab.hash === '#' + panel.id) tab.setAttribute('aria-current', 'location');
      else tab.removeAttribute('aria-current');
    }
    if (panel.id === 'escuadron' && !squadLoaded) {
      squadLoaded = true;
      displaySquad(initial.squad).catch(error => {
        squadLoaded = false;
        find('#squad-status').textContent = error.message;
      });
    }
    if (panel.id === 'actividad' && !activityLoaded) {
      activityLoaded = true;
      displayActivity();
    }
  }

  for (const tab of tabs) {
    tab.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      select(tab.hash.slice(1));
    });
  }

  function clearPreview() {
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = undefined;
    avatarChange = undefined;
  }

  setupAvatarCrop(input, find('.avatar-crop'), file => {
    clearPreview();
    avatarChange = file;
    previewURL = URL.createObjectURL(file);
    const image = new Image();
    image.alt = 'Vista previa de la foto';
    image.src = previewURL;
    find('.profile-avatar').replaceChildren(image);
    remove.hidden = false;
    formMessage(photo, 'Foto lista para guardar.');
  }, message => formMessage(photo, message, true));

  remove.addEventListener('click', () => {
    clearPreview();
    if (initial.has_avatar) avatarChange = null;
    displayAvatar({ ...initial, has_avatar: false });
    remove.hidden = true;
    formMessage(photo, initial.has_avatar ? 'La foto se eliminará al guardar.' : '');
  });

  root.addEventListener('input', event => event.target.setCustomValidity?.(''));

  async function open() {
    const [self, ...values] = await Promise.all([
      account.ownProfile(), ...notices.map(item => item.load().catch(() => null)),
    ]);
    if (self?.id !== member.id) throw new Error('Tu sesión cambió. Vuelve a abrir Mi perfil.');
    initial = self;
    profile.elements.full_name.value = self.full_name;
    profile.elements.biography.value = self.biography;
    profile.elements.details.value = self.profile_details;
    find('[data-self=email]').textContent = self.email;
    displayAvatar(self);
    remove.hidden = !self.has_avatar;
    for (const key of privateFields) privacy.elements[key].checked = self[key];
    notices.forEach(({ row, key }, index) => {
      const control = row.querySelector('input');
      row.hidden = false;
      initial[key] = values[index];
      control.disabled = typeof initial[key] !== 'boolean';
      control.checked = initial[key] !== false;
      formMessage(row, control.disabled ? 'No se pudo cargar este aviso. Vuelve a abrir el editor.' : '', control.disabled);
    });
    select(location.hash.slice(1));
  }

  function validate() {
    if (input.disabled) {
      select('general');
      formMessage(photo, 'Espera a que se abra el recorte de la foto.');
      return false;
    }
    const name = profile.elements.full_name;
    name.setCustomValidity(name.value.trim().length < 3 ? 'Escribe un nombre de al menos 3 caracteres.' : '');
    if (!profile.checkValidity()) {
      select('general');
      return profile.reportValidity();
    }
    email.setCustomValidity(email.value && email.value.toLowerCase() === initial.email.toLowerCase()
      ? 'Esta dirección ya está asociada a tu cuenta.' : '');
    if (!email.checkValidity()) {
      select('seguridad');
      return email.reportValidity();
    }
    if (password.elements.password.value || password.elements.confirmation.value) {
      select('seguridad');
      return validPassword(password);
    }
    return true;
  }

  // Solo se envían diferencias. Las preferencias que no se tocaron pueden
  // haber cambiado desde otra pestaña o desde el aviso de una publicación.
  function changes() {
    const next = {
      full_name: profile.elements.full_name.value.trim(),
      biography: profile.elements.biography.value.trim(),
      profile_details: profile.elements.details.value.trim(),
    };
    for (const key of privateFields) next[key] = privacy.elements[key].checked;
    for (const { row, key } of notices) {
      const control = row.querySelector('input');
      if (!control.disabled) next[key] = control.checked;
    }
    return Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== initial[key]));
  }

  async function save(done) {
    const edits = changes();
    if (Object.keys(edits).length) {
      await account.saveProfile(member.id, edits);
      Object.assign(initial, edits);
      done.push('perfil');
    }
    // Storage y Auth tienen operaciones propias. No repetir una ya confirmada
    // si falla una de las siguientes y el titular vuelve a pulsar Guardar.
    if (avatarChange !== undefined) {
      if (avatarChange) await account.uploadAvatar(member.id, avatarChange);
      else await account.removeAvatar(member.id);
      initial.has_avatar = Boolean(avatarChange);
      avatarChange = undefined;
      formMessage(photo, 'Foto actualizada.');
      done.push('foto');
    }
    if (password.elements.password.value || email.value) {
      if ((await account.ownProfile())?.id !== member.id) throw new Error('Tu sesión cambió. Vuelve a abrir Mi perfil.');
    }
    if (password.elements.password.value) {
      await account.changePassword(password.elements.password.value);
      password.reset();
      done.push('contraseña');
    }
    if (email.value) {
      await account.changeEmail(email.value.trim());
      email.value = '';
      done.push('solicitud de correo');
    }
  }

  function reset() {
    clearPreview();
    for (const form of root.querySelectorAll('form')) form.reset();
    for (const field of root.querySelectorAll('input, textarea')) field.setCustomValidity('');
    for (const { row, key } of notices) row.querySelector('input').checked = initial[key] !== false;
    find('[data-self=email]').textContent = '';
    formMessage(photo, '');
    squadLoaded = activityLoaded = false;
    initial = undefined;
  }

  return { root, open, select, validate, save, reset, sections };
}

function adminEditor(member) {
  const root = find('#admin-edit');
  const form = find('#admin-edit-form');
  const { callsign, squad } = form.elements;
  callsign.addEventListener('input', () => callsign.setCustomValidity(''));
  async function open() {
    const squads = await account.squads();
    callsign.value = member.callsign;
    squad.replaceChildren(...squads.map(item => new Option(item.display_name || item.code, item.code)));
    squad.value = member.squad;
  }
  function validate() {
    callsign.setCustomValidity(/^[a-z\d][a-z\d._-]{1,31}$/i.test(callsign.value.trim())
      ? '' : 'Usa de 2 a 32 letras, números, puntos, guiones o guiones bajos.');
    return form.reportValidity();
  }
  async function save(done) {
    const name = callsign.value.trim();
    if (name === member.callsign && squad.value === member.squad) return;
    try {
      await account.editMember(member.id, name, squad.value);
      Object.assign(member, { callsign: name, squad: squad.value });
      done.push('identidad');
    } catch (error) {
      if (error.code === '23505') throw new Error('Ese callsign ya está en uso.');
      throw error;
    }
  }
  return { root, open, validate, save, reset() { form.reset(); callsign.setCustomValidity(''); } };
}

export function setupProfileEditor(options) {
  const { member, own, presentProfile } = options;
  const editor = own ? ownerEditor(options) : adminEditor(member);
  const actions = find('.profile-actions');
  const edit = find('#profile-edit');
  const save = find('#profile-save');
  const cancel = find('#profile-cancel');
  const feedback = find('#profile-feedback');
  const completed = [];
  let busy = false;

  for (const [name, button] of Object.entries({ edit, save, cancel })) {
    button.innerHTML = actionIcon(name);
  }
  function labelEdit() {
    edit.setAttribute('aria-label', own ? 'Editar mi perfil' : 'Editar perfil de ' + member.callsign);
  }
  labelEdit();
  actions.hidden = edit.hidden = false;
  editor.root.addEventListener('submit', event => event.preventDefault());

  function message(text, error = false) {
    feedback.textContent = text;
    feedback.toggleAttribute('data-error', error);
  }
  function lock(value) {
    busy = edit.disabled = save.disabled = cancel.disabled = value;
    editor.root.inert = value;
    actions.setAttribute('aria-busy', String(value));
  }
  function setMode(editing) {
    find('.profile-banner').classList.toggle('is-editing', editing);
    find('#directory-profile').hidden = edit.hidden = editing;
    editor.root.hidden = save.hidden = cancel.hidden = !editing;
  }

  async function enter() {
    if (busy || !editor.root.hidden) return;
    lock(true);
    message('');
    try {
      await editor.open();
      setMode(true);
    } catch (error) { message(error.message, true); }
    finally {
      lock(false);
      if (!editor.root.hidden) save.focus({ preventScroll: true });
    }
  }

  async function finish(accept) {
    if (busy || editor.root.hidden || find('.avatar-crop').open) return;
    if (accept && !editor.validate()) return;
    lock(true);
    message('');
    try {
      if (accept) await editor.save(completed);
      let refreshFailed = false;
      if (completed.length) {
        const updated = await account.directoryProfile(member.id).catch(() => null);
        refreshFailed = !updated;
        // Una lectura fallida no debe repetir el envío ni mostrar datos que se acaban de ocultar.
        Object.assign(member, updated || {
          has_avatar: false, full_name: null, biography: null, profile_details: null, show_activity: false,
        });
        labelEdit();
      }
      editor.reset();
      if (own && location.hash) history.replaceState(null, '', location.pathname + location.search);
      setMode(false);
      presentProfile(member);
      if (completed.includes('solicitud de correo')) {
        message('Revisa tu correo actual para autorizar el cambio. Después, confirma el enlace en tu nuevo correo.');
      } else if (completed.length) {
        message(accept ? 'Cambios guardados.' : 'Se descartaron los cambios pendientes.');
      }
      if (refreshFailed) {
        const reload = document.createElement('a');
        reload.href = location.href;
        reload.className = 'account-return';
        reload.textContent = 'Recargar el perfil';
        feedback.append(' No se pudo actualizar la vista. ', reload);
      }
      completed.length = 0;
      find('.profile-banner').scrollIntoView({ block: 'nearest' });
    } catch (error) {
      const saved = completed.length ? 'Cambios ya guardados en ' + completed.join(', ') + '. ' : '';
      message(saved + error.message, true);
      feedback.scrollIntoView({ block: 'center' });
    } finally {
      lock(false);
      if (editor.root.hidden) edit.focus({ preventScroll: true });
    }
  }

  edit.addEventListener('click', enter);
  save.addEventListener('click', () => finish(true));
  cancel.addEventListener('click', () => finish(false));
  if (own) {
    function openSection() {
      const id = location.hash.slice(1);
      if (!editor.sections.some(panel => panel.id === id)) return;
      if (editor.root.hidden) enter();
      else editor.select(id);
    }
    window.addEventListener('hashchange', openSection);
    openSection();
  }
}
