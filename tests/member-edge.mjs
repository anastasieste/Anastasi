import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const project = 'https://project.example.test';
const origin = 'https://anastasieste.github.io';
const mailUrl = project + '/functions/v1/member-mail';
const relay = 'https://script.google.com/macros/s/test-id/exec';
const hookSecret = Buffer.alloc(32, 8);
const environment = {
  SUPABASE_URL: project, SUPABASE_SERVICE_ROLE_KEY: 'test-service', SUPABASE_ANON_KEY: 'test-anon',
  PORTAL_AUTH_HOOK_SECRET: 'v1,whsec_' + hookSecret.toString('base64'),
  PORTAL_MAIL_JOB_SECRET: 'test-job', PORTAL_MAIL_RELAY_SECRET: 'test-relay', PORTAL_MAIL_URL: relay,
};

let now = Date.now();
class Clock extends Date {
  static now() { return now; }
}
const validTokens = new Set();
const verifications = [];
const attempts = [];
const mail = [];
let relayAvailable = true;

async function mockFetch(url, options) {
  url = String(url);
  if (url === project + '/rest/v1/rpc/reserve_callsign_login') {
    return Response.json([{ allowed: true, email: 'current@example.test' }]);
  }
  if (url === project + '/auth/v1/token?grant_type=password') {
    return Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 });
  }
  if (url === project + '/auth/v1/verify') {
    const body = JSON.parse(options.body);
    verifications.push({ method: options.method, apikey: new Headers(options.headers).get('apikey'), body });
    return validTokens.delete(body.token_hash)
      ? Response.json({ msg: 'Check the other mailbox' })
      : Response.json({ error_code: 'otp_expired' }, { status: 403 });
  }
  if (url === relay) {
    const message = JSON.parse(options.body);
    attempts.push(message);
    if (!relayAvailable) return Response.json({ sent: false });
    // El relay de Apps Script solo entrega una vez cada ID.
    if (!mail.some(previous => previous.id === message.id)) mail.push(message);
    return Response.json({ sent: true });
  }
  throw new Error('Unexpected fetch: ' + url);
}

async function loadFunction(name) {
  let handler;
  runInNewContext(await readFile(new URL('../supabase/functions/' + name + '/index.ts', import.meta.url), 'utf8'), {
    Deno: { env: { get: key => environment[key] }, serve: fn => { handler = fn; } },
    Date: Clock, Headers, Request, Response, URL, URLSearchParams, AbortSignal,
    TextEncoder, TextDecoder, crypto, atob, btoa, fetch: mockFetch,
  });
  return handler;
}

const login = await loadFunction('callsign-login');
const credentials = await login(new Request(project, {
  method: 'POST', headers: { Origin: origin },
  body: JSON.stringify({ callsign: 'TEST', password: 'Example9!' }),
}));
assert.equal(credentials.status, 200);
assert.deepEqual(await credentials.json(), { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 });

const send = await loadFunction('member-mail');
const currentHash = 'c'.repeat(64);
const newHash = 'n'.repeat(64);
const user = { email: 'current@example.test', new_email: 'new@example.test' };
const change = { token_hash: newHash, token_hash_new: currentHash };
const secrets = [environment.SUPABASE_SERVICE_ROLE_KEY, environment.PORTAL_MAIL_JOB_SECRET,
  environment.PORTAL_MAIL_RELAY_SECRET, hookSecret.toString('base64')];

function excludes(text, ...privateValues) {
  for (const value of [...secrets, ...privateValues]) assert.ok(!text.includes(value));
}

let sequence = 0;
async function hook(type, data, { signed = true, account = user, age = 0 } = {}) {
  const id = 'test-message-' + type + '-' + ++sequence;
  const timestamp = String(Math.floor(now / 1000) - age);
  const body = JSON.stringify({ user: account, email_data: { email_action_type: type, ...data } });
  const signature = createHmac('sha256', hookSecret).update(id + '.' + timestamp + '.' + body).digest('base64');
  return send(new Request(mailUrl, {
    method: 'POST', body,
    headers: { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': 'v1,' + (signed ? signature : 'invalid') },
  }));
}

async function authorize(data, from = origin, method = 'POST') {
  const result = await send(new Request(mailUrl + '/authorize', {
    method, headers: { Origin: from, 'Content-Type': 'application/json', apikey: 'test-anon' },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  }));
  excludes(await result.clone().text(), currentHash, newHash, user.email, user.new_email);
  return result;
}

function rejected(response) {
  assert.ok(response.status >= 400 && response.status < 500, 'Expected 4xx, got ' + response.status);
}

function opaque(ticket, firstHash) {
  assert.match(ticket, /^[A-Za-z0-9_-]+$/);
  const decoded = Buffer.from(ticket, 'base64url').toString();
  excludes(ticket + '\n' + decoded, firstHash, newHash, user.email, user.new_email);
}

async function issue(firstHash) {
  const before = attempts.length;
  const result = await hook('email_change', { ...change, token_hash_new: firstHash });
  assert.equal(result.status, 200);
  assert.equal(attempts.length, before + 1);
  const first = mail.at(-1);
  assert.equal(first.to, user.email);
  const link = first.text.match(/https:\/\/anastasieste\.github\.io\/Anastasi\/correo\.html#autorizar=(\S+)/);
  assert.ok(link && first.html.includes(link[0]));
  excludes(first.subject + first.html + first.text, firstHash, newHash, '#cambio=');
  const ticket = link[1];
  opaque(ticket, firstHash);
  return ticket;
}

assert.equal((await hook('email_change', change, { signed: false })).status, 401);
assert.equal((await hook('email_change', change, { age: 301 })).status, 401);
for (const data of [{ token_hash: newHash }, { token_hash_new: currentHash },
  { ...change, token_hash: currentHash }, { ...change, token_hash_new: 'bad' }]) {
  rejected(await hook('email_change', data));
}
for (const account of [{ email: user.email }, { new_email: user.new_email }, { ...user, new_email: 'invalid' }]) {
  rejected(await hook('email_change', change, { account }));
}
assert.equal(attempts.length, 0);

const preflight = await authorize(undefined, origin, 'OPTIONS');
assert.ok(preflight.ok);
assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
assert.match(preflight.headers.get('Access-Control-Allow-Methods'), /POST/i);
assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /apikey/i);
assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /content-type/i);

const ticket = await issue(currentHash);
validTokens.add(currentHash);
rejected(await authorize({ ticket }, 'https://other.example.test'));
rejected(await authorize(undefined, origin, 'GET'));
rejected(await authorize('{'));
rejected(await authorize({}));
rejected(await authorize({ ticket: '!!!' }));
const i = Math.floor(ticket.length / 2);
rejected(await authorize({ ticket: ticket.slice(0, i) + (ticket[i] === 'A' ? 'B' : 'A') + ticket.slice(i + 1) }));
assert.equal(verifications.length, 0);
assert.equal(attempts.length, 1);

const authorized = await authorize({ ticket });
assert.equal(authorized.status, 200);
assert.equal(authorized.headers.get('Access-Control-Allow-Origin'), origin);
assert.match(authorized.headers.get('Cache-Control'), /no-store/i);
assert.deepEqual(await authorized.json(), { sent: true });
assert.deepEqual(verifications, [{ method: 'POST', apikey: 'test-anon', body: { type: 'email_change', token_hash: currentHash } }]);
assert.equal(mail.length, 2);
assert.notEqual(mail[0].id, mail[1].id);
assert.equal(mail[1].to, user.new_email);
excludes(mail[1].subject + mail[1].text + mail[1].html, currentHash, user.email, ticket);
for (const content of [mail[1].text, mail[1].html]) {
  assert.ok(content.includes(origin + '/Anastasi/correo.html#cambio=' + newHash));
}
rejected(await authorize({ ticket }));
assert.equal(attempts.length, 2);

const invalid = await issue('x'.repeat(64));
rejected(await authorize({ ticket: invalid }));
assert.equal(attempts.length, 3);

// Ningún dato del navegador puede cambiar el destinatario firmado por Supabase.
const original = 'o'.repeat(64);
const sealed = await issue(original);
validTokens.add(original);
const other = 'other@example.test';
const injected = await authorize({ ticket: sealed, to: other, new_email: other });
if (!injected.ok) rejected(injected);
else assert.equal(mail.at(-1).to, user.new_email);
assert.ok(attempts.every(message => message.to === user.email || message.to === user.new_email));

const retryHash = 'r'.repeat(64);
const pending = await issue(retryHash);
validTokens.add(retryHash);
relayAvailable = false;
const failed = await authorize({ ticket: pending });
assert.equal(failed.status, 200);
assert.equal(verifications.at(-1).body.token_hash, retryHash);
const { retry, ...status } = await failed.json();
assert.deepEqual(status, { sent: false });
opaque(retry, retryHash);
assert.notEqual(retry, pending);
assert.equal(attempts.at(-1).to, user.new_email);
const failedId = attempts.at(-1).id;
const consumed = verifications.length;
const delivered = mail.length;
relayAvailable = true;
const resent = await authorize({ ticket: retry });
assert.equal(resent.status, 200);
assert.deepEqual(await resent.json(), { sent: true });
assert.equal(verifications.length, consumed);
assert.equal(mail.length, delivered + 1);
assert.equal(mail.at(-1).id, failedId);
assert.equal(mail.at(-1).to, user.new_email);
assert.ok(mail.at(-1).text.includes('correo.html#cambio=' + newHash));

const expired = await issue('e'.repeat(64));
const beforeExpiry = attempts.length;
now += 3601 * 1000;
rejected(await authorize({ ticket: expired }));
rejected(await authorize({ ticket: retry }));
assert.equal(verifications.length, consumed);
assert.equal(attempts.length, beforeExpiry);

assert.equal((await hook('signup', { token_hash: newHash })).status, 200);
assert.equal(mail.at(-1).to, user.email);
assert.match(mail.at(-1).html, /registro\.html#confirmacion=/);
assert.equal((await hook('recovery', { token_hash: newHash })).status, 200);
assert.equal(mail.at(-1).to, user.email);
assert.match(mail.at(-1).html, /restablecer\.html#recuperacion=/);
console.log('OK: callsign renovable, firma, cambio de correo en dos pasos, reintento, registro y recuperación.');
