let toastTimer = null;

export function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

let active = null;
let previousFocus = null;
const queue = [];

function els() {
  return {
    backdrop: document.getElementById('appDialogBackdrop'),
    form: document.getElementById('appDialogForm'),
    titleEl: document.getElementById('appDialogTitle'),
    eyebrowEl: document.getElementById('appDialogEyebrow'),
    iconEl: document.getElementById('appDialogIcon'),
    messageEl: document.getElementById('appDialogMessage'),
    inputWrap: document.getElementById('appDialogInputWrap'),
    inputEl: document.getElementById('appDialogInput'),
    cancelBtn: document.getElementById('appDialogCancel'),
    submitBtn: document.getElementById('appDialogSubmit'),
  };
}

function getFocusable(container) {
  return [...container.querySelectorAll('button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null);
}

function settle(result) {
  if (!active) return;
  const { backdrop } = els();
  const current = active;
  active = null;
  backdrop.hidden = true;
  document.body.style.overflow = '';
  document.removeEventListener('keydown', onKeyDown, true);
  if (previousFocus && previousFocus.isConnected) {
    try { previousFocus.focus({ preventScroll: true }); } catch { previousFocus.focus(); }
  }
  previousFocus = null;
  current.resolve(result);
  const next = queue.shift();
  if (next) openDialog(next.config, next.resolve);
}

function onKeyDown(ev) {
  if (!active) return;
  const { backdrop } = els();
  if (ev.key === 'Escape') {
    if (active.config.cancelable === false) return;
    ev.preventDefault();
    ev.stopPropagation();
    settle(active.config.kind === 'prompt' ? null : false);
    return;
  }
  if (ev.key === 'Tab') {
    const focusables = getFocusable(backdrop);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }
}

function openDialog(config, resolve) {
  const {
    backdrop, titleEl, eyebrowEl, iconEl, messageEl,
    inputWrap, inputEl, cancelBtn, submitBtn,
  } = els();

  if (active) {
    queue.push({ config, resolve });
    return;
  }
  active = { config, resolve };
  previousFocus = document.activeElement;
  const promptMode = config.kind === 'prompt';
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  eyebrowEl.textContent = config.eyebrow || (promptMode ? 'INPUT DATA' : 'KONFIRMASI');
  titleEl.textContent = config.title || (promptMode ? 'Masukkan informasi' : 'Konfirmasi tindakan');
  iconEl.textContent = config.icon || (promptMode ? '✎' : (config.tone === 'danger' ? '!' : '?'));
  messageEl.textContent = String(config.message ?? '');
  inputWrap.hidden = !promptMode;
  inputEl.type = config.inputType || 'text';
  inputEl.placeholder = config.placeholder || '';
  inputEl.value = promptMode ? String(config.value ?? '') : '';
  inputEl.maxLength = Number(config.maxLength) || 500;
  cancelBtn.textContent = config.cancelText || 'Batal';
  submitBtn.textContent = config.confirmText || (promptMode ? 'Simpan' : 'Lanjutkan');
  submitBtn.classList.toggle('danger', config.tone === 'danger');
  submitBtn.classList.toggle('app-dialog-primary', true);
  cancelBtn.style.display = config.cancelable === false ? 'none' : '';
  document.addEventListener('keydown', onKeyDown, true);
  requestAnimationFrame(() => {
    if (!backdrop.hidden) {
      if (promptMode) { inputEl.focus(); inputEl.select(); }
      else if (config.cancelable === false) submitBtn.focus();
      else cancelBtn.focus();
    }
  });
}

function requestDialog(config) {
  return new Promise((resolve) => openDialog(config, resolve));
}

export function initDialogs() {
  const { backdrop, form, inputEl, cancelBtn } = els();
  if (!backdrop || !form) return;
  cancelBtn.addEventListener('click', () => settle(active?.config.kind === 'prompt' ? null : false));
  backdrop.addEventListener('pointerdown', (ev) => {
    if (ev.target === backdrop && active?.config.cancelable !== false) {
      settle(active?.config.kind === 'prompt' ? null : false);
    }
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!active) return;
    const c = active.config;
    if (c.kind === 'prompt') {
      const value = inputEl.value;
      if (c.required && (!value.trim() || value.length < (Number(c.minLength) || 0))) {
        inputEl.setCustomValidity(c.validationMessage || 'Periksa kembali isian ini.');
        inputEl.reportValidity();
        inputEl.setCustomValidity('');
        return;
      }
      settle(value);
    } else {
      settle(true);
    }
  });
}

export function uiConfirm(message, options = {}) {
  return requestDialog({ ...options, kind: 'confirm', message });
}

export function uiPrompt(message, value = '', options = {}) {
  return requestDialog({ ...options, kind: 'prompt', message, value });
}

export function uiAlert(message, options = {}) {
  return requestDialog({
    ...options,
    kind: 'confirm',
    message,
    title: options.title || 'Informasi',
    eyebrow: options.eyebrow || 'PEMBERITAHUAN',
    icon: options.icon || 'i',
    confirmText: options.confirmText || 'Mengerti',
    cancelable: false,
  }).then(() => true);
}
