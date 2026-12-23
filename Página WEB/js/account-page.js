import { account, accountsReady, formMessage, initializeAccountForms, submitAccountForm, validPassword } from './account.js?v=2.5';
import { squadCodes } from './data/content.js?v=1.2';

initializeAccountForms();
const fragment = new URLSearchParams(location.hash.slice(1));
const signup = document.querySelector('#registration-form');

function passwordValidation(form) {
  for (const field of [form.elements.password, form.elements.confirmation]) {
    field.addEventListener('input', () => {
      form.elements.password.setCustomValidity('');
      form.elements.confirmation.setCustomValidity('');
    });
  }
}

if (signup) {
  const confirmation = document.querySelector('#confirmation-form');
  const resend = document.querySelector('#resend-confirmation');
  const resendForm = resend.querySelector('form');
  const token = fragment.get('confirmacion');
  const resendEmail = resendForm.elements.email;
  resend.hidden = !accountsReady;
  resendForm.addEventListener('submit', event => {
    event.preventDefault();
    submitAccountForm(resendForm, 'Solicitando el enlace…', async ({ email }) => {
      try {
        await account.resendSignup(email.trim());
        formMessage(resendForm, 'Si hay una solicitud pendiente de confirmación, recibirás un nuevo enlace. Revisa también el correo no deseado.');
      } catch (error) {
        if (!(error.status >= 500)) throw error;
        throw new Error('No se pudo enviar el correo de confirmación. Intenta más tarde o comunícate con la administración.');
      }
    });
  });
  if (token) {
    signup.hidden = true;
    confirmation.hidden = false;
    document.querySelector('h1').textContent = 'Confirma tu correo';
    document.querySelector('.account-intro').textContent = 'Confirma tu dirección para enviar tu solicitud a revisión.';
    confirmation.addEventListener('submit', event => {
      event.preventDefault();
      submitAccountForm(confirmation, 'Confirmando tu correo…', async () => {
        try {
          await account.verify('signup', token);
        } catch (error) {
          if (error.code === 'otp_expired' || error.code === 'validation_failed') {
            resend.open = true;
            throw new Error('Este enlace venció, ya se utilizó o no es válido. Si tu correo sigue pendiente de confirmar, solicita otro enlace abajo.');
          }
          if (error.status >= 500) {
            throw new Error('El servicio no pudo confirmar tu correo. Intenta más tarde o comunícate con la administración.');
          }
          throw error;
        }
        history.replaceState(null, '', location.pathname);
        confirmation.querySelector('button[type="submit"]').hidden = true;
        resend.hidden = true;
        formMessage(confirmation, 'Correo confirmado. Tu solicitud quedó pendiente de revisión. Te avisaremos por correo cuando haya una decisión.');
      });
    });
  } else {
    for (const code of squadCodes) signup.elements.squad.add(new Option(code, code));
    passwordValidation(signup);
    signup.addEventListener('submit', event => {
      event.preventDefault();
      if (!validPassword(signup)) return;
      submitAccountForm(signup, 'Creando tu cuenta…', async data => {
        data.full_name = data.full_name.trim();
        data.callsign = data.callsign.trim();
        data.email = data.email.trim();
        resendEmail.value = data.email;
        try {
          await account.register(data);
        } catch (error) {
          if (error.status >= 500) {
            throw new Error('El servicio no pudo completar la solicitud. Si ya recibiste un correo de Anástasi, usa el enlace más reciente. Si el problema continúa, comunícate con la administración.');
          }
          throw error;
        }
        signup.reset();
        formMessage(signup, 'Si la solicitud es válida, recibirás un correo para confirmar tu cuenta.');
      });
    });
  }
}

const reset = document.querySelector('#reset-form');
if (reset) {
  const token = fragment.get('recuperacion');
  let recoveryAccess;
  passwordValidation(reset);
  if (!token && accountsReady) {
    reset.querySelector('button[type="submit"]').disabled = true;
    formMessage(reset, 'Abre el enlace que recibiste por correo para cambiar tu contraseña.', true);
  }
  reset.addEventListener('submit', event => {
    event.preventDefault();
    if (!token || !validPassword(reset)) return;
    submitAccountForm(reset, 'Guardando tu contraseña…', async ({ password }) => {
      if (!recoveryAccess) {
        const session = await account.verify('recovery', token);
        recoveryAccess = session.access_token;
        if (!recoveryAccess) throw new Error('El enlace no es válido o ha caducado. Solicita otro desde el portal.');
      }
      await account.updatePassword(recoveryAccess, password);
      recoveryAccess = undefined;
      history.replaceState(null, '', location.pathname);
      reset.reset();
      location.replace('./#portal');
    });
  });
}

const emailChange = document.querySelector('#email-change-confirmation');
if (emailChange) {
  // Algunos clientes de correo reutilizan la pestaña y solo cambian el fragmento.
  window.addEventListener('hashchange', () => {
    if (/^#(autorizar|cambio)=/.test(location.hash)) location.reload();
  });
  let ticket = fragment.get('autorizar');
  const token = fragment.get('cambio');
  const submit = emailChange.querySelector('button[type="submit"]');
  const intro = document.querySelector('.account-intro');
  const title = document.querySelector('h1');

  if (ticket) {
    title.textContent = 'Autoriza el cambio de correo';
    intro.textContent = 'Si solicitaste este cambio, autoriza el envío del enlace a tu nuevo correo.';
    submit.textContent = 'Autorizar y enviar enlace';
  } else if (!token) {
    submit.disabled = true;
    formMessage(emailChange, 'Abre el enlace que recibiste por correo.', true);
  }

  emailChange.addEventListener('submit', event => {
    event.preventDefault();
    if ((!ticket && !token) || submit.hidden) return;
    submitAccountForm(emailChange, ticket ? 'Enviando enlace…' : 'Confirmando el cambio…', async () => {
      let result;
      try {
        result = ticket ? await account.authorizeEmail(ticket) : await account.verify('email_change', token);
      } catch (error) {
        if ([400, 403, 409, 422].includes(error.status)) {
          throw new Error('El enlace ya no es válido. Si el cambio sigue pendiente, vuelve a solicitarlo en Mi perfil → Seguridad.');
        }
        throw error;
      }
      if (ticket && result.sent !== true && !result.retry) {
        throw new Error('No pudimos comprobar el envío. Revisa tu correo nuevo antes de volver a intentarlo.');
      }
      history.replaceState(null, '', location.pathname);
      intro.hidden = true;
      if (ticket && !result.sent && result.retry) {
        ticket = result.retry;
        title.textContent = 'Cambio autorizado';
        submit.textContent = 'Reintentar envío';
        formMessage(emailChange, 'No pudimos enviar el segundo enlace. Vuelve a intentarlo desde aquí.', true);
        return;
      }
      submit.hidden = true;
      if (ticket) {
        title.textContent = 'Revisa tu nuevo correo';
        formMessage(emailChange, 'Te enviamos el segundo enlace. Ábrelo para confirmar tu nueva dirección.');
      } else if (result.access_token) {
        title.textContent = 'Correo actualizado';
        formMessage(emailChange, 'Ya puedes iniciar sesión con tu nueva dirección.');
      } else {
        // Los enlaces enviados antes de activar el nuevo flujo pueden llegar en otro orden.
        formMessage(emailChange, 'Confirmación registrada. Abre el enlace del otro buzón para completar el cambio.');
      }
    });
  });
}
