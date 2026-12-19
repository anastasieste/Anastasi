const modulo = (value, length) => ((value % length) + length) % length;

export class CinematicCarousel {
  constructor(root, images, settings = {}) {
    this.root = root;
    this.images = images;
    this.interval = Math.max(1500, settings.interval ?? 4800);
    this.duration = Math.max(0, settings.duration ?? 850);
    this.index = 0;
    this.busy = false;
    this.resumeAt = 0;
    this.reasons = new Set();
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.abort = new AbortController();
    this.cards = [];
    this.stage = root.querySelector('.carousel-stage');
    this.arrows = [...this.stage.querySelectorAll('.carousel-arrow')];
    this.status = root.querySelector('.carousel-status');
    root.style.setProperty('--transition', `${this.duration}ms`);
    this.build();
    if (images.length) this.buildViewer();
    if (images.length > 1) this.buildControls();
    this.bind();
    this.schedule();
  }

  on(element, event, handler, options = {}) {
    element.addEventListener(event, handler, { ...options, signal: this.abort.signal });
  }

  build() {
    // Empieza por el centro y recicla las mismas tarjetas, incluso con una sola foto.
    const positions = this.images.length ? [0, 1, -1, 2, -2] : [];
    for (const position of positions) {
      const element = document.createElement('figure');
      element.className = 'carousel-card';
      element.setAttribute('role', 'group');
      element.setAttribute('aria-roledescription', 'diapositiva');
      const img = document.createElement('img');
      img.className = 'slide-image';
      img.width = 1600;
      img.height = 900;
      img.draggable = false;
      img.decoding = 'async';
      const frame = document.createElement('div');
      frame.className = 'slide-frame';
      frame.append(img);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'slide-select';
      element.append(frame, button);
      this.stage.append(element);
      const card = { element, img, button, position };
      this.cards.push(card);
      this.fill(card, modulo(position, this.images.length));
      this.position(card);
      this.on(button, 'click', () => {
        if (performance.now() < (this.suppressClickUntil ?? 0)) return;
        this.move(Math.sign(card.position), true);
      });
    }
    this.root.hidden = !this.images.length;
    this.root.removeAttribute('aria-busy');
    this.arrows.forEach(button => { button.hidden = !this.images.length; });
  }

  buildViewer() {
    this.expand = document.createElement('button');
    this.expand.type = 'button';
    this.expand.className = 'carousel-expand';
    this.expand.setAttribute('aria-label', 'Ampliar fotografía');
    this.expand.setAttribute('aria-haspopup', 'dialog');
    this.stage.append(this.expand);

    this.viewer = document.createElement('dialog');
    this.viewer.className = 'carousel-viewer';
    this.viewer.setAttribute('aria-label', 'Visor de fotografías');
    this.viewer.innerHTML = `
      <button type="button" class="carousel-viewer-close" aria-label="Cerrar visor de fotografías" autofocus></button>
      <img class="carousel-viewer-photo" alt="">
      <div class="carousel-viewer-controls">
        <button type="button" class="carousel-viewer-arrow" data-carousel="previous" aria-label="Fotografía anterior"></button>
        <span class="carousel-viewer-count" aria-live="polite" aria-atomic="true"></span>
        <button type="button" class="carousel-viewer-arrow" data-carousel="next" aria-label="Fotografía siguiente"></button>
      </div>`;
    const close = this.viewer.querySelector('.carousel-viewer-close');
    this.viewerPhoto = this.viewer.querySelector('.carousel-viewer-photo');
    this.viewerCount = this.viewer.querySelector('.carousel-viewer-count');
    for (const arrow of this.viewer.querySelectorAll('.carousel-viewer-arrow')) {
      arrow.hidden = this.images.length <= 1;
      this.on(arrow, 'click', () => this.move(arrow.dataset.carousel === 'previous' ? -1 : 1, true));
    }
    this.root.append(this.viewer);
    this.on(this.expand, 'click', () => {
      this.setReason('viewer', true);
      this.finishMove?.();
      this.expand.focus({ preventScroll: true });
      this.viewer.showModal();
      this.updateViewer();
    });
    this.on(close, 'click', () => this.viewer.close());
    this.on(this.viewer, 'click', event => {
      if (event.target === this.viewer) this.viewer.close();
    });
    this.on(this.viewer, 'close', () => {
      if (this.viewer.open) return;
      if (document.activeElement === document.body || this.viewer.contains(document.activeElement)) {
        this.expand.focus({ preventScroll: true });
      }
      this.setReason('viewer', false);
    });
  }

  updateViewer() {
    if (!this.viewer?.open) return;
    const image = this.images[this.index];
    this.viewerPhoto.src = image.src;
    this.viewerPhoto.alt = image.alt;
    const format = number => String(number).padStart(2, '0');
    this.viewerCount.textContent = `${format(this.index + 1)} / ${format(this.images.length)}`;
  }

  buildControls() {
    const controls = document.createElement('div');
    controls.className = 'carousel-controls';
    const positions = document.createElement('div');
    positions.className = 'carousel-positions';
    positions.setAttribute('role', 'group');
    positions.setAttribute('aria-label', 'Elegir fotografía');
    this.dots = this.images.map((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `${index + 1} de ${this.images.length}: ${item.alt}`);
      const progress = document.createElement('span');
      progress.setAttribute('aria-hidden', 'true');
      button.append(progress);
      this.on(button, 'click', () => this.select(index));
      return button;
    });
    positions.append(...this.dots);
    this.pause = document.createElement('button');
    this.pause.type = 'button';
    this.pause.className = 'carousel-pause';
    this.on(this.pause, 'click', () => {
      this.setReason('manual', !this.reasons.has('manual'));
      this.updatePause();
    });
    controls.append(this.pause, positions);
    this.root.append(controls);
    this.controls = controls;
    this.updateControls();
    this.updatePause();
  }

  updatePause() {
    if (!this.pause) return;
    const paused = this.reasons.has('manual');
    this.pause.dataset.paused = String(paused);
    this.pause.hidden = this.motion.matches;
    this.pause.setAttribute('aria-label', paused ? 'Reanudar reproducción' : 'Pausar reproducción');
  }

  updateControls() {
    if (!this.dots) return;
    this.dots.forEach((button, index) => {
      if (index === this.index) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    const active = this.dots[this.index];
    const positions = active.parentElement;
    positions.scrollTo({
      left: active.offsetLeft - (positions.clientWidth - active.offsetWidth) / 2,
      behavior: this.motion.matches ? 'auto' : 'smooth',
    });
  }

  select(index) {
    if (this.busy || index === this.index) return;
    const direction = [1, -1].find(step => modulo(this.index + step, this.images.length) === index);
    if (direction) {
      this.move(direction, true);
      return;
    }
    this.index = index;
    for (const card of this.cards) {
      this.fill(card, modulo(index + card.position, this.images.length));
    }
    this.updateControls();
    this.status.textContent = this.images[index].alt;
    this.schedule();
  }

  fill(card, index) {
    const item = this.images[index];
    card.img.alt = item.alt;
    card.element.style.setProperty('--photo-focus', item.focus ?? 'center');
    card.element.style.setProperty('--photo-zoom', item.focus ? '1.24' : '1');
    card.img.loading = Math.abs(card.position) < 2 ? 'eager' : 'lazy';
    card.img.fetchPriority = card.position === 0 ? 'high' : 'auto';
    if (card.img.getAttribute('src') !== item.src) card.img.src = item.src;
  }

  position(card) {
    card.element.dataset.position = String(card.position);
    const offscreen = Math.abs(card.position) > 1;
    card.element.setAttribute('aria-hidden', String(offscreen));
    card.element.inert = offscreen;
    card.button.hidden = card.position === 0 || offscreen;
    card.button.tabIndex = offscreen || card.position === 0 ? -1 : 0;
    card.button.setAttribute('aria-label', card.position < 0 ? 'Ver fotografía anterior' : 'Ver fotografía siguiente');
  }

  move(direction, manual = false) {
    if (!direction || this.busy || !this.images.length) return;
    clearTimeout(this.timer);
    this.busy = true;
    direction = Math.sign(direction);
    this.index = modulo(this.index + direction, this.images.length);
    // Evita que el foco quede atrapado en una diapositiva que pasa a estar oculta.
    if (this.cards.some(card => card.button === document.activeElement)) this.root.focus({ preventScroll: true });
    for (const card of this.cards) {
      card.position -= direction;
      this.position(card);
    }
    this.updateControls();
    this.updateViewer();
    if (manual) this.status.textContent = this.images[this.index].alt;
    const finish = () => {
      clearTimeout(this.finishTimer);
      this.finishMove = null;
      for (const card of this.cards) {
        if (Math.abs(card.position) <= 2) continue;
        card.element.classList.add('recycling');
        card.position = direction > 0 ? 2 : -2;
        this.fill(card, modulo(this.index + card.position, this.images.length));
        this.position(card);
        // La posición reciclada permanece invisible; la transición vuelve en el siguiente cuadro.
        card.element.getBoundingClientRect();
        card.element.classList.remove('recycling');
      }
      this.busy = false;
      this.schedule();
    };
    if (this.motion.matches || this.viewer?.open || !this.duration) finish();
    else {
      this.finishMove = finish;
      this.finishTimer = setTimeout(finish, this.duration + 35);
    }
  }

  schedule() {
    clearTimeout(this.timer);
    this.progress?.cancel();
    if (this.motion.matches || this.reasons.size || this.busy || !this.images.length) return;
    const delay = this.resumeAt ? Math.max(0, this.resumeAt - performance.now()) : this.interval;
    this.progress = this.dots?.[this.index].firstElementChild.animate([
      { clipPath: 'inset(0 100% 0 0)' },
      { clipPath: 'inset(0)' },
    ], { duration: delay });
    this.timer = setTimeout(() => {
      this.resumeAt = 0;
      this.move(1);
    }, delay);
  }

  setReason(reason, active) {
    if (active) this.reasons.add(reason);
    else this.reasons.delete(reason);
    this.schedule();
  }

  resumeAfterInteraction(reason) {
    this.resumeAt = performance.now() + 3000;
    this.setReason(reason, false);
  }

  bind() {
    for (const button of this.arrows) {
      this.on(button, 'click', () => this.move(button.dataset.carousel === 'previous' ? -1 : 1, true));
      this.on(button, 'pointerenter', event => { if (event.pointerType === 'mouse') this.setReason(button, true); });
      this.on(button, 'pointerleave', event => { if (event.pointerType === 'mouse') this.resumeAfterInteraction(button); });
    }
    this.on(this.root, 'focusin', event => this.setReason('focus', event.target.matches(':focus-visible')));
    this.on(this.root, 'focusout', event => { if (!this.root.contains(event.relatedTarget)) this.setReason('focus', false); });
    this.on(document, 'visibilitychange', () => this.setReason('hidden', document.hidden));
    this.setReason('hidden', document.hidden);
    this.on(this.motion, 'change', () => {
      if (this.motion.matches) this.finishMove?.();
      this.updatePause();
      this.schedule();
    });
    this.on(this.root, 'keydown', event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        this.setReason('focus', true);
        this.move(event.key === 'ArrowRight' ? 1 : -1, true);
      }
    });
    this.on(this.stage, 'pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || this.busy || !this.images.length || event.target.closest('.carousel-arrow, .carousel-expand')) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.setReason('drag', true);
    });
    this.on(window, 'pointermove', event => {
      if (event.pointerId !== this.drag?.id || this.motion.matches) return;
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      if (!this.drag.horizontal && (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.3)) return;
      this.drag.horizontal = true;
      this.stage.classList.add('is-dragging');
      this.stage.style.setProperty('--carousel-drag', `${Math.max(-120, Math.min(120, dx * .65))}px`);
    });
    this.on(window, 'pointerup', event => {
      if (event.pointerId !== this.drag?.id) return;
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      this.endDrag();
      if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        this.suppressClickUntil = performance.now() + 400;
        this.move(dx < 0 ? 1 : -1, true);
      }
    });
    this.on(window, 'pointercancel', event => {
      if (event.pointerId !== this.drag?.id) return;
      this.endDrag();
    });
    this.on(window, 'blur', () => {
      if (this.drag) this.endDrag();
    });
    if ('IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(([entry]) => this.setReason('offscreen', !entry.isIntersecting), { threshold: .1 });
      this.observer.observe(this.root);
    }
  }

  endDrag() {
    this.drag = null;
    this.stage.classList.remove('is-dragging');
    this.stage.style.removeProperty('--carousel-drag');
    this.resumeAfterInteraction('drag');
  }

  destroy() {
    clearTimeout(this.timer);
    clearTimeout(this.finishTimer);
    this.progress?.cancel();
    this.abort.abort();
    this.observer?.disconnect();
    this.cards.forEach(card => card.element.remove());
    this.controls?.remove();
    this.expand?.remove();
    this.viewer?.remove();
  }
}
