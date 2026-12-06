(function () {
  'use strict';

  function initialize() {
    const data = window.CURUL_OBLIGACIONES;
    const search = document.getElementById('trace-search');
    const filter = document.getElementById('trace-filter');
    const list = document.getElementById('trace-cases');
    const detail = document.getElementById('trace-detail');
    const count = document.getElementById('trace-count');
    const savedFilter = document.getElementById('trace-saved');
    const clear = document.getElementById('trace-clear');
    if (!search || !filter || !list || !detail || !count || !savedFilter || !clear) return;

    const cases = Array.isArray(data?.cases) ? data.cases : [];
    const storageKey = 'curul-obligaciones-seguidas-v1';
    let followed = new Set();
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(stored)) followed = new Set(stored.filter(item => typeof item === 'string'));
    } catch (_) { /* Browsing remains available if local storage is blocked. */ }
    let onlyFollowed = false;
    const initialId = new URL(location.href).searchParams.get('obligacion');
    let selected = cases.find(item => item.id === initialId) || cases[0] || null;

    function element(tag, className, value) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (value !== undefined && value !== null) node.textContent = String(value);
      return node;
    }

    function append(parent, tag, className, value) {
      const node = element(tag, className, value);
      parent.appendChild(node);
      return node;
    }

    function normalized(value) {
      return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }

    function dateText(value) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return value || 'Fecha sin precisar';
      const date = new Date(`${value}T12:00:00Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return value;
      return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
    }

    function safeUrl(value) {
      try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
      } catch (_) { return null; }
    }

    function link(parent, label, value) {
      const url = safeUrl(value);
      if (!url) return;
      const anchor = append(parent, 'a', 'trace-source', label || 'Ver fuente');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.setAttribute('aria-label', `${label || 'Ver fuente'} (abre una pestaña nueva)`);
    }

    function button(parent, label, callback) {
      const node = append(parent, 'button', 'trace-action', label);
      node.type = 'button';
      node.addEventListener('click', callback);
      return node;
    }

    function saveFollowed() {
      try { localStorage.setItem(storageKey, JSON.stringify([...followed])); } catch (_) { return false; }
      return true;
    }

    function caseUrl(item) {
      const url = new URL(location.href);
      url.searchParams.set('obligacion', item.id);
      url.hash = 'seguimiento';
      return url.href;
    }

    function showCase(item, focus = false) {
      selected = item;
      history.replaceState(null, '', caseUrl(item));
      renderList();
      renderDetail();
      if (focus) detail.focus({ preventScroll: true });
    }

    function download(item) {
      const rows = [
        ['Campo', 'Valor', 'Fuente'],
        ['Caso', item.title, ''], ['Ley', item.law, ''], ['Artículo', item.article, ''],
        ['Tema', item.topic, ''], ['Resumen', item.summary, ''], ['Responsable', item.owner, ''],
        ['Plazo', item.deadline, ''], ['Resultado esperado', item.expected, ''],
        ['Estado de la evidencia', item.status, ''], ['Límites', item.limits, ''],
        ['Fecha de consulta', item.checkedAt || data.checkedAt, ''],
      ];
      for (const metric of item.metrics || []) rows.push([`Indicador · ${metric.label}`, metric.value, metric.note || '']);
      for (const event of item.timeline || []) rows.push([`Hito · ${event.date || ''} · ${event.title || ''}`, event.detail, safeUrl(event.source) || '']);
      for (const evidence of item.evidence || []) rows.push([`Evidencia · ${evidence.kind || ''} · ${evidence.title || ''}`, evidence.detail, safeUrl(evidence.source) || '']);
      for (const ref of item.refs || []) rows.push([`Fuente · ${ref.label || ''}`, '', safeUrl(ref.url) || '']);
      const encode = value => {
        let text = String(value ?? '');
        if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
      };
      const csv = '\ufeff' + rows.map(row => row.map(encode).join(',')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `seguimiento-${String(item.id).replace(/[^a-z0-9-]/gi, '-')}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function copyLink(item, control) {
      try {
        await navigator.clipboard.writeText(caseUrl(item));
        control.textContent = 'Enlace copiado';
      } catch (_) {
        control.textContent = 'No se pudo copiar';
      }
      setTimeout(() => { if (control.isConnected) control.textContent = 'Copiar enlace'; }, 2500);
    }

    async function prepareRequest(item, section) {
      let panel = section.querySelector('.trace-request');
      if (!panel) {
        panel = append(section, 'div', 'trace-request');
        const label = append(panel, 'label', '', 'Solicitud de información');
        const text = append(panel, 'textarea', 'trace-request__text');
        text.id = 'trace-request-text';
        text.readOnly = true;
        text.rows = 9;
        text.style.width = '100%';
        label.htmlFor = text.id;
        append(panel, 'p', 'trace-note', 'Revisa y ajusta el texto antes de utilizarlo.');
        const feedback = append(panel, 'p', 'trace-note trace-request__feedback');
        feedback.setAttribute('role', 'status');
      }
      const text = panel.querySelector('textarea');
      const subject = [item.law, item.article].filter(Boolean).join(', ') || item.topic || item.title;
      text.value = [
        `Señores ${item.owner || 'entidad responsable'},`,
        '',
        `Solicito información pública actualizada sobre ${item.title}, en relación con ${subject}.`,
        item.expected ? `En particular, agradecería información y documentos que permitan verificar lo siguiente: ${item.expected}` : '',
        'Solicito copia o enlaces a los documentos de soporte disponibles, sus fechas de publicación y la información más reciente sobre las actuaciones realizadas.',
        item.limits ? `Para orientar la búsqueda, la revisión disponible señala: ${item.limits}` : '',
        'Si otra entidad tiene competencia sobre alguno de los documentos solicitados, agradezco indicar cuál es.',
        '',
        'Gracias por su atención.',
      ].filter((line, index) => line || index === 1 || index === 6).join('\n');
      const feedback = panel.querySelector('.trace-request__feedback');
      try {
        await navigator.clipboard.writeText(text.value);
        feedback.textContent = 'Solicitud copiada. El texto también está disponible para revisión.';
      } catch (_) {
        feedback.textContent = 'Selecciona y copia el texto de la solicitud.';
        text.focus();
        text.select();
      }
    }

    function renderList() {
      const query = normalized(search.value.trim());
      const matches = cases.filter(item => {
        const haystack = normalized([item.title, item.law, item.article, item.topic, item.summary, item.owner].join(' '));
        return (!query || haystack.includes(query)) && (!filter.value || item.topic === filter.value) && (!onlyFollowed || followed.has(item.id));
      });
      list.replaceChildren();
      count.textContent = `${matches.length} ${matches.length === 1 ? 'caso' : 'casos'}`;
      if (!matches.length) append(list, 'p', 'trace-empty', 'No hay casos para esta búsqueda.');
      for (const item of matches) {
        const node = append(list, 'button', `trace-case${selected?.id === item.id ? ' is-active' : ''}`);
        node.type = 'button';
        node.setAttribute('aria-pressed', String(selected?.id === item.id));
        append(node, 'span', 'trace-case__law', [item.law, item.article].filter(Boolean).join(' · '));
        append(node, 'span', 'trace-case__title', item.title);
        append(node, 'span', 'trace-case__meta', item.topic || 'Seguimiento legislativo');
        append(node, 'span', 'trace-case__status', item.status || 'Evidencia por consultar');
        node.addEventListener('click', () => showCase(item, true));
      }
    }

    function fact(parent, label, value) {
      if (!value) return;
      const node = append(parent, 'div', 'trace-fact');
      append(node, 'dt', '', label);
      append(node, 'dd', '', value);
    }

    function renderDetail() {
      detail.replaceChildren();
      detail.tabIndex = -1;
      const item = selected;
      if (!item) {
        append(detail, 'p', 'trace-empty', 'Todavía no hay casos de seguimiento disponibles.');
        return;
      }
      const header = append(detail, 'div', 'trace-detail__header');
      append(header, 'p', 'trace-detail__eyebrow', [item.law, item.article].filter(Boolean).join(' · '));
      append(header, 'h3', '', item.title);
      append(header, 'p', 'trace-case__status', item.status || 'Evidencia por consultar');
      const actions = append(header, 'div', 'trace-detail__actions');
      const follow = button(actions, followed.has(item.id) ? 'Siguiendo' : 'Seguir', () => {
        if (followed.has(item.id)) followed.delete(item.id); else followed.add(item.id);
        const persisted = saveFollowed();
        follow.textContent = persisted ? (followed.has(item.id) ? 'Siguiendo' : 'Seguir') : 'Guardado no disponible';
        follow.setAttribute('aria-pressed', String(followed.has(item.id)));
        renderList();
      });
      follow.setAttribute('aria-pressed', String(followed.has(item.id)));
      const copy = button(actions, 'Copiar enlace', () => copyLink(item, copy));
      button(actions, 'Descargar CSV', () => download(item));
      button(actions, 'Copiar solicitud', () => prepareRequest(item, detail));
      append(detail, 'p', 'trace-note', 'Los seguimientos se guardan en este navegador.');
      if (item.summary) append(detail, 'p', 'trace-detail__summary', item.summary);
      const facts = append(detail, 'dl', 'trace-facts');
      fact(facts, 'Responsable', item.owner);
      fact(facts, 'Plazo previsto', item.deadline);
      fact(facts, 'Resultado esperado', item.expected);
      fact(facts, 'Fecha de consulta', dateText(item.checkedAt || data.checkedAt));
      if (Array.isArray(item.metrics) && item.metrics.length) {
        append(detail, 'h4', '', 'Indicadores y alcance');
        const metrics = append(detail, 'div', 'trace-metrics');
        for (const metric of item.metrics) {
          const node = append(metrics, 'div', 'trace-metric');
          append(node, 'span', '', metric.label);
          append(node, 'strong', '', metric.value);
          if (metric.note) append(node, 'p', '', metric.note);
        }
      }
      if (Array.isArray(item.timeline) && item.timeline.length) {
        append(detail, 'h4', '', 'Hitos documentados');
        const timeline = append(detail, 'ol', 'trace-timeline');
        for (const event of item.timeline) {
          const node = append(timeline, 'li', 'trace-timeline__item');
          append(node, 'time', '', dateText(event.date)).dateTime = event.date || '';
          append(node, 'strong', '', event.title);
          if (event.detail) append(node, 'p', '', event.detail);
          link(node, event.label || 'Consultar documento', event.source);
        }
      }
      if (Array.isArray(item.evidence) && item.evidence.length) {
        append(detail, 'h4', '', 'Evidencia y verificación');
        const evidence = append(detail, 'div', 'trace-evidence');
        for (const entry of item.evidence) {
          const node = append(evidence, 'div', 'trace-evidence__item');
          if (entry.kind) append(node, 'span', '', entry.kind);
          append(node, 'strong', '', entry.title);
          if (entry.detail) append(node, 'p', '', entry.detail);
          link(node, 'Consultar fuente', entry.source);
        }
      }
      if (item.limits) {
        append(detail, 'h4', '', 'Alcance de la revisión');
        append(detail, 'p', 'trace-note', item.limits);
      }
      if (Array.isArray(item.refs) && item.refs.length) {
        append(detail, 'h4', '', 'Fuentes primarias');
        const refs = append(detail, 'div', 'trace-references');
        for (const ref of item.refs) link(refs, ref.label || 'Consultar fuente', ref.url);
      }
    }

    filter.replaceChildren(new Option('Todos los temas', ''));
    for (const topic of [...new Set(cases.map(item => item.topic).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))) {
      filter.add(new Option(topic, topic));
    }
    search.addEventListener('input', renderList);
    filter.addEventListener('change', renderList);
    savedFilter.addEventListener('click', () => {
      onlyFollowed = !onlyFollowed;
      savedFilter.setAttribute('aria-pressed', String(onlyFollowed));
      renderList();
    });
    savedFilter.setAttribute('aria-pressed', 'false');
    clear.addEventListener('click', () => {
      search.value = '';
      filter.value = '';
      onlyFollowed = false;
      savedFilter.setAttribute('aria-pressed', 'false');
      renderList();
    });
    window.addEventListener('popstate', () => {
      const id = new URL(location.href).searchParams.get('obligacion');
      const item = cases.find(entry => entry.id === id);
      if (item) { selected = item; renderList(); renderDetail(); }
    });
    renderList();
    renderDetail();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
}());
