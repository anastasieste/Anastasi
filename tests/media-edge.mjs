import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../supabase/functions/member-video/index.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source, { mode: 'transform' });
const project = 'https://project.example.test';
const rpc = project + '/rest/v1/rpc/';
const drive = 'https://www.googleapis.com/drive/v3/files/';
const environment = {
  SUPABASE_URL: project, SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  VIDEO_DRIVE_TOKEN_URL: 'https://script.google.com/macros/s/write/exec', VIDEO_DRIVE_TOKEN_SECRET: 'write',
  PHOTO_TOKEN_URL: 'https://script.google.com/macros/s/read/exec', PHOTO_TOKEN_SECRET: 'read',
  VIDEO_DRIVE_PENDING: 'pending-videos', VIDEO_DRIVE_APPROVED: 'public-videos', VIDEO_DRIVE_REJECTED: 'rejected-videos',
  PHOTO_GALLERY_PENDING: 'pending-photos', PHOTO_GALLERY_APPROVED: 'public-photos', PHOTO_GALLERY_REJECTED: 'rejected-photos',
  PHOTO_DRIVE_ABOUT: 'about-folder', PHOTO_DRIVE_CAROUSEL: 'carousel-folder',
};
const actor = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const driveId = 'gallery-file-01';
const trash = 'trash/' + id;
const confirm = { confirm: true };
const local = 'local:grupal-provisional';
const photo = 'gallery:' + id;
const selection = ['about:about-file-1', photo, local, 'carousel:carousel-file-1'];
const carousel = { selection, revision: 0 };

async function post(path, payload, options = {}) {
  const { admin = true, video = false, status = 'approved', metadata = {} } = options;
  const record = { id, drive_id: driveId, status, bytes: 1234, mime_type: video ? 'video/mp4' : 'image/jpeg' };
  const calls = [];
  const writes = [];
  const reads = [];
  let handler, mockFailure;

  function respond(url, { method = 'GET', headers, body } = {}) {
    const auth = new Headers(headers).get('Authorization');
    const data = body && JSON.parse(body);
    if (url === project + '/auth/v1/user') {
      calls.push('identify');
      assert.equal(method, 'GET');
      assert.equal(auth, 'Bearer session');
      return Response.json({ id: actor });
    }
    if (url.startsWith(rpc)) {
      assert.equal(method, 'POST');
      assert.equal(auth, 'Bearer test-service');
      if (url === rpc + 'portal_content_service') {
        calls.push(data.operation);
        if (data.operation === 'eligible') return Response.json(true);
        if (data.operation === 'can_review') {
          assert.deepEqual(data.input, { actor });
          return Response.json(admin);
        }
        assert.deepEqual(data, { operation: 'get', input: { id } });
        return Response.json(options.missing ? null : record);
      }
      if (url === rpc + 'portal_event_review') {
        assert.equal(data.operation, 'claim');
        assert.deepEqual(data.input, { id, actor, decision: payload.decision, ...options.destination });
        calls.push('claim');
        return Response.json(options.conflict ? null : options.invalid ? { invalid_event: true }
          : { ...record, status: payload.decision, event_id: options.destination?.event_id || null });
      }
      if (url === rpc + 'portal_media_settings') {
        assert.deepEqual(data, {});
        return options.noMigration ? new Response(null, { status: 404 }) : Response.json({ revision: 1 });
      }
      if (url === rpc + 'portal_finish_trash') {
        writes.push('finish');
        assert.deepEqual(data, { actor, media_id: id, expected_drive_id: driveId });
        return Response.json(!options.conflict);
      }
      if (url === rpc + 'portal_save_carousel') {
        writes.push('save');
        assert.deepEqual(data, { actor, selection: payload.selection, expected_revision: payload.revision });
        return Response.json(options.conflict ? null : {
          revision: data.expected_revision + 1, selection: data.selection, show_group: true,
        });
      }
    }
    if (url === environment.VIDEO_DRIVE_TOKEN_URL || url === environment.PHOTO_TOKEN_URL) {
      calls.push('token');
      assert.equal(method, 'POST');
      const token = url === environment.PHOTO_TOKEN_URL ? 'read' : 'write';
      assert.deepEqual(data, { secret: token });
      return Response.json({ token });
    }
    if (url.startsWith(drive)) {
      const file = url.slice(drive.length).split('?')[0];
      const params = new URL(url).searchParams;
      const gallery = file === driveId;
      assert.equal(auth, gallery ? 'Bearer write' : 'Bearer read');
      if (method === 'PATCH') {
        writes.push('patch');
        assert.equal(file, driveId);
        assert.deepEqual([...params], [['fields', 'id,trashed']]);
        assert.deepEqual(data, { trashed: true });
        if (options.patchFailed) return new Response(null, { status: 403 });
        return Response.json({ id: file, trashed: !options.patchIgnored });
      }
      assert.equal(method, 'GET');
      assert.ok(gallery || /^(about|carousel)-file-\d+$/.test(file));
      assert.deepEqual(params.get('fields').split(',').sort(),
        gallery ? ['id', 'mimeType', 'parents', 'size', 'trashed'] : ['id', 'mimeType', 'parents', 'trashed']);
      reads.push(file);
      if (options.notFound) return new Response(null, { status: 404 });
      const folder = gallery ? (video ? 'public-videos' : 'public-photos') : file.split('-')[0] + '-folder';
      return Response.json({
        id: file, size: '1234', parents: [folder], mimeType: record.mime_type, trashed: false, ...metadata,
      });
    }
    assert.fail('Llamada inesperada: ' + method + ' ' + url);
  }

  runInNewContext(code, {
    Deno: { env: { get: key => environment[key] }, serve: fn => { handler = fn; } },
    Response, Headers, URL, URLSearchParams, AbortSignal, TextEncoder, SyntaxError,
    // El manejador convierte las excepciones en respuestas HTTP. Conservamos los fallos del simulador.
    fetch: async (...args) => {
      try { return respond(...args); } catch (error) { mockFailure = error; throw error; }
    },
  });
  const response = await handler(new Request(project + '/functions/v1/member-video/' + path, {
    method: 'POST', headers: options.anonymous ? {} : { Authorization: 'Bearer session' },
    body: JSON.stringify(payload),
  }));
  if (mockFailure) throw mockFailure;
  return { status: response.status, body: await response.json(), calls, reads, writes };
}

for (const [path, payload] of [[trash, confirm], ['carousel', carousel]]) {
  for (const [options, expected, calls] of [
    [{ anonymous: true }, 401, []],
    [{ admin: false }, 403, ['identify', 'can_review']],
  ]) {
    const result = await post(path, payload, options);
    assert.equal(result.status, expected);
    assert.deepEqual(result.calls, calls);
    assert.deepEqual(result.reads, []);
    assert.deepEqual(result.writes, []);
  }
}

async function denied(path, payload, expected, options = {}) {
  const result = await post(path, payload, options);
  const label = JSON.stringify({ path, payload, options, result });
  assert.equal(result.status, expected, label);
  assert.deepEqual(result.writes, [], label);
}

for (const body of [null, {}, { confirm: false }, { confirm: 'true' }]) await denied(trash, body, 400);
await denied('trash/' + driveId, confirm, 404);
await denied(trash, confirm, 503, { noMigration: true });
for (const options of [{ missing: true }, { status: 'pending' }, { status: 'rejected' }]) {
  await denied(trash, confirm, 404, options);
}
for (const options of [
  { notFound: true },
  { metadata: { id: 'other-file-1' } }, { metadata: { size: '42' } }, { metadata: { mimeType: 'image/png' } },
  { metadata: { parents: ['pending-photos'] } }, { video: true, metadata: { parents: ['public-photos'] } },
]) await denied(trash, confirm, 409, options);

for (const video of [true, false]) {
  const result = await post(trash, { ...confirm, drive_id: 'other-file-1' }, { video });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { trashed: true });
  assert.deepEqual(result.calls.slice(0, 3), ['identify', 'can_review', 'get']);
  assert.deepEqual(result.reads, [driveId]);
  assert.deepEqual(result.writes, ['patch', 'finish']);
}
for (const options of [{ patchFailed: true }, { patchIgnored: true }]) {
  const result = await post(trash, confirm, options);
  assert.equal(result.status, 502);
  assert.deepEqual(result.writes, ['patch']);
}
const unfinished = await post(trash, confirm, { conflict: true });
assert.equal(unfinished.status, 503);
assert.deepEqual(unfinished.writes, ['patch', 'finish']);
const retry = await post(trash, confirm, { metadata: { trashed: true } });
assert.equal(retry.status, 200);
assert.deepEqual(retry.writes, ['finish']);

const ten = Array.from({ length: 10 }, (_, i) => 'carousel:carousel-file-' + i);
for (const invalid of [[], [...ten, local], [local, local], [photo, photo], [null], local,
  ['local:otro'], ['gallery:' + driveId], ['about:../file'], ['video:' + id]]) {
  await denied('carousel', { revision: 0, selection: invalid }, 400);
}
for (const revision of [undefined, '0', -1, 1.5]) await denied('carousel', { revision, selection: [local] }, 400);
for (const options of [
  { missing: true }, { status: 'pending' }, { video: true }, { notFound: true },
  { metadata: { trashed: true } }, { metadata: { parents: ['pending-photos'] } },
]) await denied('carousel', { revision: 0, selection: [local, photo] }, 409, options);
for (const entry of ['about:carousel-file-1', 'carousel:about-file-1']) {
  await denied('carousel', { revision: 0, selection: [entry] }, 409);
}
for (const metadata of [{ mimeType: 'video/mp4' }, { trashed: true }]) {
  await denied('carousel', { revision: 0, selection: [selection[0]] }, 409, { metadata });
}
for (const entries of [[local], ten, selection]) {
  const result = await post('carousel', { revision: 7, selection: entries });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { revision: 8, selection: entries, show_group: true });
  assert.deepEqual(result.writes, ['save']);
  const expected = entries.filter(key => key !== local).map(key => key === photo ? driveId : key.split(':')[1]);
  assert.deepEqual(result.reads.sort(), expected.sort());
}
const conflict = await post('carousel', carousel, { conflict: true });
assert.equal(conflict.status, 409);
assert.deepEqual(conflict.writes, ['save']);
const decide = 'decide/' + id;
const upload = { title: 'Subida de prueba', mime_type: 'image/png', bytes: 1024 };
for (const event of ['texto', {}, [], { name: '   ' }, { name: 'a'.repeat(101) }, { id: 'falso' }, { id, name: 'extra' }]) {
  await denied(decide, { decision: 'approved', event }, 400);
  await denied('start', { ...upload, event }, 400);
}
const existing = { decision: 'approved', event: { id } };
const destination = { event_id: id };
await denied(decide, existing, 403, { admin: false });
await denied(decide, existing, 409, { destination, conflict: true });
await denied(decide, existing, 409, { destination, invalid: true });
for (const [body, expected] of [
  [existing, destination],
  [{ decision: 'approved', event: { name: '  OP   Smile at Christmas 4  ' } }, { suggested_event: 'OP Smile at Christmas 4' }],
  [{ decision: 'approved', event: null }, {}],
  [{ decision: 'rejected', event: { name: 'Descartado' } }, {}],
]) {
  const result = await post(decide, body, { destination: expected });
  assert.equal(result.status, 200);
  assert.deepEqual(result.calls, ['identify', 'can_review', 'claim']);
  assert.deepEqual(result.writes, []);
}
console.log('OK · permisos, papelera, carpetas, revisiones del carrusel y decisiones de eventos.');
