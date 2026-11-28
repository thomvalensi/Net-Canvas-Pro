const API_BASE = 'api.php';
let csrfToken = '';

export function getCsrf() {
  return csrfToken;
}

export function setCsrf(token) {
  csrfToken = String(token || '');
}

export async function api(action, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

  const response = await fetch(`${API_BASE}?action=${encodeURIComponent(action)}${options.query || ''}`, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const err = new Error(data.error || `Permintaan gagal (${response.status})`);
    err.status = response.status;
    if (data.conflict) err.conflict = data;
    throw err;
  }
  return data;
}
