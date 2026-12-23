const project = Deno.env.get('SUPABASE_URL');
const publicKey = Deno.env.get('SUPABASE_ANON_KEY');
const origins = (Deno.env.get('PORTAL_ORIGINS') || 'https://anastasieste.github.io').split(',').map(value => value.trim());
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const jobSecret = Deno.env.get('PORTAL_MAIL_JOB_SECRET');
const relayUrl = Deno.env.get('PORTAL_MAIL_URL');
const relaySecret = Deno.env.get('PORTAL_MAIL_RELAY_SECRET');
const hookSecret = Deno.env.get('PORTAL_AUTH_HOOK_SECRET')?.replace(/^v1,whsec_/, '');

const site = 'https://anastasieste.github.io/Anastasi/';
const logo = site + 'assets/icons/icon-192.png';

const messages = {
  application: {
    subject: 'Anástasi · Nueva solicitud de membresía',
    title: 'Nueva solicitud',
    copy: 'Hay una solicitud pendiente en el Portal Miembros. Inicia sesión con tu cuenta de administrador para revisarla.',
    action: 'Revisar solicitudes',
    href: site + 'solicitudes.html',
  },
  approved: {
    subject: 'Anástasi · Tu solicitud fue aprobada',
    title: 'Bienvenido a Anástasi',
    copy: 'Tu solicitud de membresía fue aprobada. Ya puedes iniciar sesión con tu correo electrónico o callsign.',
    action: 'Abrir Portal Miembros',
    href: site + '#portal',
  },
  rejected: {
    subject: 'Anástasi · Decisión sobre tu solicitud',
    title: 'Solicitud de membresía',
    copy: 'Un administrador revisó tu solicitud y decidió rechazarla. Gracias por tu interés en Anástasi.',
    action: 'Visitar Anástasi',
    href: site,
  },
};

function layout({ title, copy, action, href }) {
  const safeCopy = copy.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#050505;color:#f5f2ec;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050505"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#151312;border:1px solid #78412f;border-top:4px solid #d14a2b"><tr><td style="padding:30px"><img src="' + logo + '" width="64" height="64" alt="Anástasi" style="display:block"><p style="color:#f08063;letter-spacing:2px;font-size:12px">ANÁSTASI · PUERTO RICO</p><h1 style="color:#f5f2ec;font-size:30px;line-height:1.15">' + title + '</h1><p style="color:#d2c8bf;line-height:1.6">' + safeCopy + '</p><p style="margin:24px 0"><a href="' + href + '" style="display:inline-block;background:#9e3523;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 18px">' + action + '</a></p><p style="color:#b4ada7;font-size:12px;border-top:1px solid #342d2a;padding-top:16px">Portal Miembros · Comunidad de Airsoft Anástasi</p></td></tr></table></td></tr></table></body></html>';
}

async function rpc(name, body) {
  const response = await fetch(project + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('No se pudo procesar la cola.');
  return response.json().catch(() => null);
}

const authenticationMessages = {
  signup: {
    subject: 'Anástasi · Confirma tu correo',
    title: 'Confirma tu correo',
    copy: 'Confirma tu dirección para enviar tu solicitud a revisión. Te avisaremos por correo cuando haya una decisión.',
    action: 'Confirmar mi correo',
    route: 'registro.html#confirmacion=',
  },
  recovery: {
    subject: 'Anástasi · Restablece tu contraseña',
    title: 'Restablece tu contraseña',
    copy: 'Abre el enlace para elegir una nueva contraseña. Si no pediste este cambio, puedes ignorar este mensaje.',
    action: 'Restablecer contraseña',
    route: 'restablecer.html#recuperacion=',
  },
  email_change: {
    subject: 'Anástasi · Confirma el cambio de correo',
    title: 'Confirma el cambio de correo',
    copy: 'Ya autorizaste el cambio desde tu correo anterior. Confirma esta dirección para terminar.',
    action: 'Confirmar mi nuevo correo',
    route: 'correo.html#cambio=',
  },
};

async function sendMail(id, recipient, message) {
  if (!relaySecret || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(relayUrl ?? '')) return false;
  const response = await fetch(relayUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: relaySecret, id, to: recipient, subject: message.subject,
      html: layout(message), text: message.copy + '\n\n' + message.href,
    }),
    signal: AbortSignal.timeout(10000),
  });
  return response.ok && (await response.json()).sent === true;
}

async function verifiedHook(request, payload) {
  const id = request.headers.get('webhook-id');
  const timestamp = request.headers.get('webhook-timestamp');
  const signatures = request.headers.get('webhook-signature');
  if (!hookSecret || !id || !timestamp || !signatures || !/^\d+$/.test(timestamp)
      || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(hookSecret), x => x.charCodeAt(0)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(id + '.' + timestamp + '.' + payload);
  for (const signature of signatures.split(' ')) {
    if (!/^v1,[A-Za-z0-9+/]+={0,2}$/.test(signature)) continue;
    const bytes = Uint8Array.from(atob(signature.slice(3)), x => x.charCodeAt(0));
    if (await crypto.subtle.verify('HMAC', key, bytes, signed)) return true;
  }
  return false;
}

// El enlace de autorización no debe revelar el segundo código al primer buzón.
// Se separa la clave de cifrado de la firma del hook, sin guardar datos en tablas.
const encoder = new TextEncoder();
async function ticketKey() {
  const secret = Uint8Array.from(atob(hookSecret), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(project), info: encoder.encode('anastasi/email-change/v1'),
  }, key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await ticketKey(),
    encoder.encode(JSON.stringify(data)));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(ciphertext)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function openTicket(ticket) {
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{40,2400}$/.test(ticket)) return null;
  const bytes = Uint8Array.from(atob(ticket.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) },
    await ticketKey(), bytes.subarray(12));
  const request = JSON.parse(new TextDecoder().decode(data));
  return request.expires > Date.now() ? request : null;
}

async function authorizeChange(request) {
  const origin = request.headers.get('Origin');
  const headers = {
    'Access-Control-Allow-Origin': origins.includes(origin) ? origin : 'null',
    'Access-Control-Allow-Headers': 'apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store', 'Vary': 'Origin',
  };
  const reply = (status, body = {}) => Response.json(body, { status, headers });
  if (!origins.includes(origin)) return reply(403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405);
  if (!hookSecret || !publicKey || !relaySecret || !relayUrl) return reply(503);

  let change;
  try {
    const body = await request.text();
    if (body.length > 2600) return reply(413);
    change = await openTicket(JSON.parse(body).ticket);
    if (!change) return reply(400);
  } catch { return reply(400); }

  try {
    if (change.current) {
      // Auth consume el primer código. Nunca se devuelve una sesión al navegador.
      const response = await fetch(project + '/auth/v1/verify', {
        method: 'POST', headers: { apikey: publicKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'email_change', token_hash: change.current }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return reply(response.status === 429 ? 429 : response.status >= 500 ? 503 : 400);
      const result = await response.json();
      if (result.access_token || !result.msg) return reply(409);
    }
    const { id, address, token, expires } = change;
    const message = authenticationMessages.email_change;
    const sent = await sendMail(id, address, { ...message, href: site + message.route + encodeURIComponent(token) })
      .catch(() => false);
    if (sent) return reply(200, { sent: true });
    // El relay deduplica por ID. Al reintentar no se reutiliza el código ya
    // consumido ni se amplía la vigencia del enlace de Supabase.
    return reply(200, { sent: false, retry: await seal({ id, address, token, expires }) });
  } catch { return reply(503); }
}

function validAddress(address) {
  return typeof address === 'string' && address.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address);
}

function validToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}

async function sendAuthMail(request) {
  const payload = await request.text();
  if (payload.length > 16000 || !await verifiedHook(request, payload)) return new Response(null, { status: 401 });
  const { user, email_data } = JSON.parse(payload);
  const message = Object.hasOwn(authenticationMessages, email_data?.email_action_type)
    ? authenticationMessages[email_data.email_action_type] : null;
  if (!message || !user) return new Response(null, { status: 400 });
  const id = 'auth-' + request.headers.get('webhook-id');
  if (!validAddress(user.email) || !validToken(email_data.token_hash)) return new Response(null, { status: 400 });

  let outgoing = { ...message, href: site + message.route + encodeURIComponent(email_data.token_hash) };
  if (email_data.email_action_type === 'email_change') {
    // Supabase envía el hash del correo actual en token_hash_new.
    const { token_hash: token, token_hash_new: current } = email_data;
    if (!validToken(current) || token === current || !validAddress(user.new_email)
        || user.email.toLowerCase() === user.new_email.toLowerCase()) return new Response(null, { status: 400 });
    const ticket = await seal({
      id: id + '-new', address: user.new_email, token, current,
      expires: (Number(request.headers.get('webhook-timestamp')) + 3600) * 1000,
    });
    outgoing = {
      subject: 'Anástasi · Autoriza el cambio de correo',
      title: '¿Solicitaste cambiar tu correo?',
      copy: 'Si solicitaste cambiar tu correo a ' + user.new_email +
        ', autoriza el envío del segundo enlace a esa dirección. Si no lo solicitaste, ignora este mensaje.',
      action: 'Revisar cambio',
      href: site + 'correo.html#autorizar=' + ticket,
    };
  }
  const sent = await sendMail(id, user.email, outgoing);
  return sent ? Response.json({}) : new Response(null, { status: 503 });
}

Deno.serve(async request => {
  if (new URL(request.url).pathname.endsWith('/authorize')) return authorizeChange(request);
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  try {
    if (request.headers.has('webhook-signature')) return await sendAuthMail(request);
    if (!jobSecret || request.headers.get('Authorization') !== 'Bearer ' + jobSecret) {
      return new Response(null, { status: 401 });
    }
    if (!relaySecret || !relayUrl) return new Response(null, { status: 503 });

    let sent = 0;
    for (const job of await rpc('claim_member_mail', {})) {
      let delivered = false;
      try {
        delivered = await sendMail('member-' + job.id, job.recipient, messages[job.kind]);
      } catch {
        // El correo permanece en cola para el próximo intento.
      }
      await rpc('finish_member_mail', { job: job.id, claim: job.claim_id, delivered });
      if (delivered) sent++;
    }
    return Response.json({ sent });
  } catch {
    return new Response(null, { status: 503 });
  }
});
