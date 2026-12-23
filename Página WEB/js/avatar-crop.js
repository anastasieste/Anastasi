const maxBytes = 2 * 1024 * 1024;

async function encodeCrop(canvas) {
  for (const quality of [.92, .8, .65, .5]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.size && blob.size <= maxBytes) return new File([blob], 'avatar.jpg', { type: blob.type });
  }
  throw new Error('No se pudo preparar la foto. Prueba con otra imagen.');
}

export function setupAvatarCrop(input, dialog, onCrop, onError) {
  const frame = dialog.querySelector('.avatar-crop-frame');
  const canvas = frame.querySelector('canvas');
  const [zoom, horizontal, vertical] = dialog.querySelectorAll('input');
  const accept = dialog.querySelector('[data-use-crop]');
  const message = dialog.querySelector('.form-message');
  let image;
  let drag;

  function crop() {
    const size = Math.min(image.width, image.height) / zoom.valueAsNumber;
    return [(image.width - size) * horizontal.valueAsNumber / 1000,
      (image.height - size) * vertical.valueAsNumber / 1000, size];
  }

  function paint(target) {
    const [x, y, size] = crop();
    const context = target.getContext('2d', { alpha: false });
    context.fillStyle = '#000';
    context.fillRect(0, 0, target.width, target.height);
    context.drawImage(image, x, y, size, size, 0, 0, target.width, target.height);
  }

  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    input.disabled = true;
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    input.form.addEventListener('reset', cancel);
    try {
      image = await createImageBitmap(file);
      if (cancelled) {
        image.close();
        image = undefined;
        return;
      }
      zoom.value = '1';
      horizontal.value = vertical.value = '500';
      message.textContent = '';
      paint(canvas);
      dialog.showModal();
    } catch {
      image?.close();
      image = undefined;
      if (!cancelled) onError('No se pudo abrir la foto en este navegador. Prueba con otra imagen.');
    } finally {
      input.form.removeEventListener('reset', cancel);
      input.disabled = false;
    }
  });

  for (const control of [zoom, horizontal, vertical]) {
    control.addEventListener('input', () => paint(canvas));
  }

  frame.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    frame.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });

  frame.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const [, , size] = crop();
    const scale = size / frame.clientWidth;
    const move = (control, delta, overflow) => {
      if (!overflow) return;
      control.value = String(Math.max(0, Math.min(1000, control.valueAsNumber - delta * scale * 1000 / overflow)));
    };
    move(horizontal, event.clientX - drag.x, image.width - size);
    move(vertical, event.clientY - drag.y, image.height - size);
    drag.x = event.clientX;
    drag.y = event.clientY;
    paint(canvas);
  });

  frame.addEventListener('lostpointercapture', () => { drag = undefined; });
  dialog.querySelector('[data-cancel-crop]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    drag = undefined;
    image?.close();
    image = undefined;
    input.focus();
  });

  accept.addEventListener('click', async () => {
    const original = image;
    accept.disabled = true;
    try {
      const output = document.createElement('canvas');
      output.width = output.height = Math.max(1, Math.min(1024, Math.floor(crop()[2])));
      paint(output);
      const file = await encodeCrop(output);
      if (!dialog.open || image !== original) return;
      onCrop(file);
      dialog.close();
    } catch (error) {
      if (dialog.open && image === original) message.textContent = error.message;
    } finally {
      accept.disabled = false;
    }
  });
}
