import { API_PREFIX } from '@allov/shared';
import { escapeHtml } from './spa.js';

export type Schema = {
  type?: string;
  format?: string;
  properties?: Record<string, Schema>;
  enum?: unknown[];
  const?: unknown;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  default?: unknown;
  minimum?: number;
  description?: string;
};
export type Operation = {
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: Array<{ name: string; in: string; required?: boolean; schema?: Schema }>;
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> } | unknown>;
};
export type Doc = { paths?: Record<string, Record<string, Operation>> };

const SAMPLE_ID = '3f8c2d4e-5a61-4b7c-9d10-2e6f8a1b7c34';

/** A believable example value for a schema. It follows the schema, so it cannot drift from the route. */
export function sample(schema: Schema | undefined, depth = 0): unknown {
  if (!schema || depth > 6) return null;
  if (schema.const !== undefined) return schema.const;
  if (schema.enum?.length) return schema.enum[0];
  const choice = schema.anyOf ?? schema.oneOf;
  if (choice?.length) return sample(choice.find((c) => c.type !== 'null') ?? choice[0], depth + 1);
  switch (schema.type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [key, def] of Object.entries(schema.properties ?? {}))
        out[key] = sample(def, depth + 1);
      return out;
    }
    case 'array':
      return schema.items ? [sample(schema.items, depth + 1)] : [];
    case 'integer':
    case 'number':
      return schema.minimum !== undefined && schema.minimum > 0 ? schema.minimum : 1;
    case 'boolean':
      return true;
    case 'string':
      if (schema.format === 'uuid') return SAMPLE_ID;
      if (schema.format === 'date-time') return '2026-01-15T09:30:00.000Z';
      if (schema.format === 'uri') return 'https://example.com';
      return 'string';
    case 'null':
      return null;
    default:
      return schema.properties ? sample({ ...schema, type: 'object' }, depth) : null;
  }
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const pre = (text: string): string => `<pre>${escapeHtml(text)}</pre>`;

function fields(schema: Schema | undefined): string {
  const props = schema?.properties;
  if (!props) return '';
  const required = new Set(schema?.required ?? []);
  const rows = Object.entries(props).map(([name, def]) => {
    const kind = def.enum
      ? def.enum.map(String).join(' | ')
      : (def.type ?? (def.anyOf ? 'one of' : 'any'));
    return `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(kind)}</td><td>${required.has(name) ? 'required' : 'optional'}</td></tr>`;
  });
  return `<table>${rows.join('')}</table>`;
}

function successSchema(op: Operation): { code: string; schema?: Schema } | null {
  for (const [code, value] of Object.entries(op.responses ?? {})) {
    if (!code.startsWith('2')) continue;
    const content = (value as { content?: Record<string, { schema?: Schema }> }).content;
    return { code, schema: content?.['application/json']?.schema };
  }
  return null;
}

function curlFor(
  method: string,
  path: string,
  baseUrl: string,
  body: unknown,
  hasQuery: boolean,
): string {
  const url = `${baseUrl}${API_PREFIX}${path.replace(/\{(\w+)\}/g, '<$1>')}`;
  const lines = [`curl -X ${method.toUpperCase()} "${url}"`, '  -H "Authorization: Bearer <key>"'];
  if (body !== undefined) {
    lines.push('  -H "Content-Type: application/json"', `  -d '${JSON.stringify(body)}'`);
  }
  void hasQuery;
  return lines.join(' \\\n');
}

/** Every route with its fields, an example request, an example answer and a try-it panel. */
export function reference(doc: Doc, baseUrl: string): string {
  const parts: string[] = [];
  for (const [path, methods] of Object.entries(doc.paths ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    for (const [method, op] of Object.entries(methods)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      const bodySchema = op.requestBody?.content?.['application/json']?.schema;
      const body = bodySchema ? sample(bodySchema) : undefined;
      const query = (op.parameters ?? []).filter((p) => p.in === 'query');
      const pathParams = (op.parameters ?? []).filter((p) => p.in === 'path');
      const queryRows = query
        .map(
          (p) =>
            `<tr><td><code>${escapeHtml(p.name)}</code></td><td>${escapeHtml(p.schema?.type ?? 'string')}</td><td>${p.required ? 'required' : 'optional'}</td></tr>`,
        )
        .join('');
      const ok = successSchema(op);
      const answer = ok?.schema ? sample(ok.schema) : undefined;
      const inputs = pathParams
        .map(
          (p) =>
            `<label>${escapeHtml(p.name)} <input data-param="${escapeHtml(p.name)}" value="${p.name === 'id' || p.name.endsWith('Id') ? SAMPLE_ID : ''}"></label>`,
        )
        .join(' ');
      parts.push(
        `<details class="op"><summary><span class="m">${method.toUpperCase()}</span> <code>${escapeHtml(path)}</code>${op.summary ? ` <span class="muted">${escapeHtml(op.summary)}</span>` : ''}</summary>` +
          (op.description ? `<p>${escapeHtml(op.description)}</p>` : '') +
          (bodySchema ? `<h3>Body</h3>${fields(bodySchema)}` : '') +
          (queryRows ? `<h3>Query</h3><table>${queryRows}</table>` : '') +
          `<h3>Example request</h3>${pre(curlFor(method, path, baseUrl, body, query.length > 0))}` +
          (ok
            ? `<h3>Example answer (${escapeHtml(ok.code)})</h3>${answer !== undefined ? pre(json(answer)) : '<p class="muted">No body.</p>'}`
            : '') +
          `<p class="muted">Answers: ${Object.keys(op.responses ?? {}).join(', ')}</p>` +
          `<div class="try" hidden data-method="${method.toUpperCase()}" data-path="${escapeHtml(path)}"><h3>Try it</h3><p class="muted">This sends a real request.</p>${inputs}` +
          (body !== undefined
            ? `<label>Body<textarea rows="6" data-body>${escapeHtml(json(body))}</textarea></label>`
            : '') +
          `<button type="button" data-send>Send</button><pre data-out hidden></pre></div></details>`,
      );
    }
  }
  return parts.join('\n');
}

/** The browser script of the try-it panel. It is a separate file because the page allows no inline script. */
export const DOCS_SCRIPT = `
(function () {
  var api = '${API_PREFIX}';
  var key = '';
  var csrf = '';
  var signedIn = false;
  var bar = document.getElementById('try-bar');
  var keyInput = document.getElementById('try-key');
  function refresh() {
    var on = signedIn || key.length > 0;
    document.querySelectorAll('.try').forEach(function (el) { el.hidden = !on; });
    if (bar) bar.textContent = signedIn && !key ? 'You are signed in. Requests use your dashboard session.' : key ? 'Requests use the API key you pasted. It is kept in this tab only.' : '';
  }
  if (keyInput) keyInput.addEventListener('input', function () { key = keyInput.value.trim(); refresh(); });
  fetch(api + '/auth/session', { credentials: 'same-origin' }).then(function (r) {
    if (!r.ok) return null;
    return r.json();
  }).then(function (s) {
    if (s) { signedIn = true; csrf = s.csrfSecret || ''; }
    refresh();
  }).catch(function () { refresh(); });
  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-send]') : null;
    if (!btn) return;
    var box = btn.closest('.try');
    var path = box.dataset.path;
    box.querySelectorAll('[data-param]').forEach(function (i) { path = path.replace('{' + i.dataset.param + '}', encodeURIComponent(i.value)); });
    var method = box.dataset.method;
    var headers = {};
    var init = { method: method, headers: headers };
    if (key) headers['Authorization'] = 'Bearer ' + key;
    else { init.credentials = 'same-origin'; if (csrf && method !== 'GET') headers['X-Allov-CSRF'] = csrf; }
    var body = box.querySelector('[data-body]');
    if (body && method !== 'GET') { headers['Content-Type'] = 'application/json'; init.body = body.value; }
    var out = box.querySelector('[data-out]');
    out.hidden = false;
    out.textContent = 'Sending...';
    fetch(api + path, init).then(function (r) {
      return r.text().then(function (t) {
        var shown = t;
        try { shown = JSON.stringify(JSON.parse(t), null, 2); } catch (err) { /* plain text */ }
        out.textContent = r.status + ' ' + r.statusText + '\\n' + shown;
      });
    }).catch(function () { out.textContent = 'The request could not be sent.'; });
  });
})();
`;
