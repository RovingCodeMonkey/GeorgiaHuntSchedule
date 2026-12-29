/**
 * Standalone HTML + inline CSS/JS MCP App plan card (`docs/plans/2026-12-ai-hunt-planning/README.md`).
 *
 * Built apart from the Web app with zero external requests. Hosts read it as an MCP resource, never from an address on
 * this site, frame it in a sandbox of their own and exchange
 * JSON-RPC messages over `window.parent.postMessage` (`ui/initialize`, `ui/notifications/tool-result`,
 * `tools/call`, `ui/open-link`).
 */

export const PLAN_CARD_URI = 'ui://georgiahunts/plan-card';
export const PLAN_CARD_MIME_TYPE = 'text/html;profile=mcp-app';

const PLAN_CARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hunt plan card</title>
<style>
  :root {
    --bg: #f9f7f3;
    --card: #ffffff;
    --border: #ddd8cf;
    --text: #25231f;
    --muted: #65605a;
    --accent: #2b6b3f;
    --accent-text: #ffffff;
    --accent-soft: #e6f2ea;
    --booked-bg: #f2efe9;
    --danger: #b42318;
    --focus: #1f5c35;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #1b1a17;
      --card: #2b2925;
      --border: #433f39;
      --text: #e5e1da;
      --muted: #a49e95;
      --accent: #5cb377;
      --accent-text: #111813;
      --accent-soft: #223828;
      --booked-bg: #22201d;
      --danger: #f97066;
      --focus: #79cc91;
    }
  }
  :root[data-theme="dark"] {
    --bg: #1b1a17;
    --card: #2b2925;
    --border: #433f39;
    --text: #e5e1da;
    --muted: #a49e95;
    --accent: #5cb377;
    --accent-text: #111813;
    --accent-soft: #223828;
    --booked-bg: #22201d;
    --danger: #f97066;
    --focus: #79cc91;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 12px;
    background: var(--bg);
    color: var(--text);
    font: 14px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    max-width: 560px;
  }
  h1 {
    margin: 0 0 4px;
    font-size: 16px;
    font-weight: 600;
  }
  .subtitle {
    margin: 0 0 12px;
    font-size: 13px;
    color: var(--muted);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  legend {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .row {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px;
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .row.booked {
    background: var(--booked-bg);
    color: var(--muted);
  }
  .row input[type="checkbox"] {
    margin-top: 2px;
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
    flex-shrink: 0;
  }
  .row-body {
    min-width: 0;
    flex: 1;
  }
  .row-title {
    font-weight: 600;
    color: var(--text);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .row-meta {
    font-size: 12px;
    color: var(--muted);
    margin-top: 2px;
  }
  .badge {
    display: inline-block;
    font-size: 11px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent);
  }
  .badge.muted {
    background: transparent;
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 14px;
  }
  button, .link-btn {
    font: inherit;
    font-weight: 600;
    padding: 8px 14px;
    border-radius: 8px;
    cursor: pointer;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  button.primary {
    background: var(--accent);
    color: var(--accent-text);
    border: 1px solid transparent;
  }
  button.primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  button.secondary, .link-btn {
    background: transparent;
    color: var(--text);
    border: 1px solid var(--border);
  }
  button:focus-visible, a:focus-visible, input:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .status {
    margin-top: 10px;
    font-size: 13px;
  }
  .status.error { color: var(--danger); }
  .disclaimer {
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--muted);
  }
</style>
</head>
<body>
<main class="card" id="app" aria-label="Hunt plan approval card">
  <h1 id="title">Hunt plan</h1>
  <p class="subtitle" id="subtitle">Waiting for plan details from the assistant…</p>
  <fieldset id="list-wrap" hidden>
    <legend>Select hunts to save</legend>
    <ul id="rows"></ul>
  </fieldset>
  <div class="actions" id="actions" hidden>
    <button type="button" class="primary" id="approve-btn">Approve</button>
    <button type="button" class="secondary" id="undo-btn" hidden>Undo</button>
    <a class="link-btn" id="open-site" target="_blank" rel="noopener noreferrer" hidden>Open on the site instead</a>
  </div>
  <p class="status" id="status" role="status" aria-live="polite"></p>
  <p class="disclaimer" id="disclaimer">Confirm dates in the official regulations before you go.</p>
</main>
<script>
(function () {
  var nextId = 1;
  var pending = new Map();
  var state = { data: null, approval: null, changeIds: [] };

  var titleEl = document.getElementById('title');
  var subtitleEl = document.getElementById('subtitle');
  var listWrap = document.getElementById('list-wrap');
  var rowsEl = document.getElementById('rows');
  var actionsEl = document.getElementById('actions');
  var approveBtn = document.getElementById('approve-btn');
  var undoBtn = document.getElementById('undo-btn');
  var openSiteEl = document.getElementById('open-site');
  var statusEl = document.getElementById('status');
  var disclaimerEl = document.getElementById('disclaimer');

  function sendNotification(method, params) {
    window.parent.postMessage({ jsonrpc: '2.0', method: method, params: params || {} }, '*');
  }

  function sendRequest(method, params) {
    var id = nextId++;
    return new Promise(function (resolve, reject) {
      pending.set(id, { resolve: resolve, reject: reject });
      window.parent.postMessage({ jsonrpc: '2.0', id: id, method: method, params: params || {} }, '*');
    });
  }

  function setStatus(message, isError) {
    statusEl.textContent = message || '';
    statusEl.className = isError ? 'status error' : 'status';
  }

  function fmtDays(days, fallbackStart, fallbackEnd) {
    if (Array.isArray(days) && days.length > 0) {
      return days.map(function (d) { return d.from === d.to ? d.from : d.from + ' to ' + d.to; }).join(', ');
    }
    if (fallbackStart && fallbackEnd) {
      return fallbackStart === fallbackEnd ? fallbackStart : fallbackStart + ' to ' + fallbackEnd;
    }
    return 'Whole hunt';
  }

  // The one link the card opens: a page over HTTPS (or this computer, while testing), never a script.
  function safeLink(value) {
    if (typeof value !== 'string') return null;
    try {
      var url = new URL(value);
      var local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.href : null;
    } catch (err) {
      return null;
    }
  }

  function clearEl(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function render() {
    var data = state.data;
    if (!data) return;
    titleEl.textContent = data.season ? 'Hunt plan (' + data.season + ')' : 'Hunt plan';
    var items = Array.isArray(data.items) ? data.items : [];
    var booked = Array.isArray(data.booked_between) ? data.booked_between : [];
    disclaimerEl.textContent = data.disclaimer || 'Confirm dates in the official regulations before you go.';

    var combined = [];
    items.forEach(function (it, idx) {
      combined.push({ kind: 'item', sortDate: (it.days && it.days[0] && it.days[0].from) || it.start_date || '9999', item: it, idx: idx });
    });
    booked.forEach(function (b) {
      combined.push({ kind: 'booked', sortDate: (b.days && b.days[0] && b.days[0].from) || b.start_date || '9999', item: b });
    });
    combined.sort(function (a, b) { return a.sortDate.localeCompare(b.sortDate); });

    clearEl(rowsEl);
    var actionable = 0;

    combined.forEach(function (entry) {
      var li = document.createElement('li');
      var it = entry.item;
      var isBooked = entry.kind === 'booked' || it.action === 'already_marked';
      li.className = isBooked ? 'row booked' : 'row';

      if (!isBooked) {
        actionable++;
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.id = 'hunt-item-' + entry.idx;
        cb.dataset.index = String(entry.idx);
        li.appendChild(cb);
      }

      var body = document.createElement('div');
      body.className = 'row-body';

      var label = isBooked ? document.createElement('div') : document.createElement('label');
      label.className = 'row-title';
      if (!isBooked) label.setAttribute('for', 'hunt-item-' + entry.idx);
      label.textContent = it.location_name;

      if (entry.kind === 'booked') {
        var bookedBadge = document.createElement('span');
        bookedBadge.className = 'badge muted';
        bookedBadge.textContent = 'Already booked';
        label.appendChild(bookedBadge);
      } else if (it.action === 'already_marked') {
        var markedBadge = document.createElement('span');
        markedBadge.className = 'badge muted';
        markedBadge.textContent = 'Already in My hunts';
        label.appendChild(markedBadge);
      } else if (it.action === 'add_days' && it.extra_days_count > 0) {
        var extraBadge = document.createElement('span');
        extraBadge.className = 'badge';
        extraBadge.textContent = it.extra_days_count + (it.extra_days_count === 1 ? ' more day' : ' more days');
        label.appendChild(extraBadge);
      } else if (it.action === 'change') {
        var chBadge = document.createElement('span');
        chBadge.className = 'badge';
        chBadge.textContent = 'Update mark';
        label.appendChild(chBadge);
      }

      var meta = document.createElement('div');
      meta.className = 'row-meta';
      var parts = [];
      if (it.animal) parts.push(it.animal);
      if (it.weapon_type) parts.push(it.weapon_type);
      parts.push(fmtDays(it.days, it.start_date, it.end_date));
      if (it.mark) parts.push(it.mark === 'going' ? 'Going' : 'Interested');
      if (it.source_page) parts.push('Booklet p. ' + it.source_page);
      meta.textContent = parts.join(' · ');

      body.appendChild(label);
      body.appendChild(meta);
      li.appendChild(body);
      rowsEl.appendChild(li);
    });

    listWrap.hidden = combined.length === 0;
    actionsEl.hidden = false;

    var hasTokens = Boolean(state.approval && (state.approval.add_token || state.approval.change_token));
    approveBtn.hidden = !data.can_approve || !hasTokens || actionable === 0;
    approveBtn.disabled = false;
    undoBtn.hidden = state.changeIds.length === 0;

    var reviewUrl = safeLink(data.review_url);
    if (reviewUrl) {
      openSiteEl.href = reviewUrl;
      openSiteEl.hidden = false;
    } else {
      openSiteEl.removeAttribute('href');
      openSiteEl.hidden = true;
    }

    subtitleEl.textContent = data.can_approve && hasTokens
      ? 'Review and untick any hunts you want to skip before approving.'
      : 'This assistant cannot save directly here. Open the plan on the site to review and save.';
  }

  openSiteEl.addEventListener('click', function (ev) {
    ev.preventDefault();
    var reviewUrl = state.data && safeLink(state.data.review_url);
    if (!reviewUrl) return;
    sendRequest('ui/open-link', { url: reviewUrl }).catch(function () {
      window.open(reviewUrl, '_blank', 'noopener,noreferrer');
    });
  });

  approveBtn.addEventListener('click', function () {
    if (!state.data || !state.approval) return;
    var checked = Array.prototype.slice.call(rowsEl.querySelectorAll('input[type="checkbox"]:checked'));
    if (checked.length === 0) {
      setStatus('Select at least one hunt to save.', true);
      return;
    }
    var toAdd = [];
    var toChange = [];
    checked.forEach(function (cb) {
      var idx = Number(cb.dataset.index);
      var it = state.data.items[idx];
      if (!it) return;
      var payload = {
        hunt_id: it.hunt_id,
        location_name: it.location_name,
        days: it.days,
        mark: it.mark
      };
      if (it.action === 'add') {
        toAdd.push(payload);
      } else if (it.action === 'add_days' || it.action === 'change') {
        payload.mode = it.action === 'add_days' ? 'add_days' : 'replace';
        toChange.push(payload);
      }
    });

    approveBtn.disabled = true;
    setStatus('Saving selected hunts…', false);
    var calls = [];
    if (toAdd.length > 0 && state.approval.add_token) {
      calls.push(sendRequest('tools/call', {
        name: 'add_hunts',
        arguments: {
          season: state.data.season,
          approval_token: state.approval.add_token,
          hunts: toAdd
        }
      }));
    }
    if (toChange.length > 0 && state.approval.change_token) {
      calls.push(sendRequest('tools/call', {
        name: 'change_hunts',
        arguments: {
          season: state.data.season,
          approval_token: state.approval.change_token,
          hunts: toChange
        }
      }));
    }

    Promise.all(calls).then(function (results) {
      var saved = 0;
      var skipped = 0;
      var ids = [];
      results.forEach(function (res) {
        if (res && res.isError) {
          throw new Error((res.content && res.content[0] && res.content[0].text) || 'Could not save hunts.');
        }
        var sc = (res && res.structuredContent) || {};
        if (Array.isArray(sc.added)) saved += sc.added.length;
        if (Array.isArray(sc.updated)) saved += sc.updated.length;
        if (Array.isArray(sc.skipped)) skipped += sc.skipped.length;
        if (typeof sc.change_id === 'number') ids.push(sc.change_id);
      });
      state.changeIds = ids;
      state.approval = null;
      approveBtn.hidden = true;
      undoBtn.hidden = ids.length === 0;
      setStatus(
        'Saved ' + saved + (saved === 1 ? ' hunt' : ' hunts') +
        (skipped > 0 ? ' (' + skipped + ' skipped).' : '.'),
        false
      );
    }).catch(function (err) {
      approveBtn.disabled = false;
      setStatus(err && err.message ? err.message : 'Could not save hunts.', true);
    });
  });

  undoBtn.addEventListener('click', function () {
    if (!state.changeIds.length) return;
    undoBtn.disabled = true;
    setStatus('Undoing change…', false);
    Promise.all(state.changeIds.map(function (id) {
      return sendRequest('tools/call', { name: 'undo_change', arguments: { change_id: id } });
    })).then(function (results) {
      var reverted = 0;
      var skipped = 0;
      results.forEach(function (res) {
        var sc = (res && res.structuredContent) || {};
        if (Array.isArray(sc.reverted)) reverted += sc.reverted.length;
        if (Array.isArray(sc.skipped)) skipped += sc.skipped.length;
      });
      state.changeIds = [];
      undoBtn.hidden = true;
      setStatus(
        'Undid ' + reverted + (reverted === 1 ? ' hunt' : ' hunts') +
        (skipped > 0 ? ' (' + skipped + ' left unchanged because you edited them).' : '.'),
        false
      );
    }).catch(function (err) {
      undoBtn.disabled = false;
      setStatus(err && err.message ? err.message : 'Could not undo.', true);
    });
  });

  window.addEventListener('message', function (ev) {
    // Only the assistant that frames the card may fill it in.
    if (ev.source !== window.parent) return;
    var msg = ev.data;
    if (!msg || msg.jsonrpc !== '2.0') return;
    if (msg.id !== undefined && pending.has(msg.id)) {
      var entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message || 'Request failed'));
      else entry.resolve(msg.result);
      return;
    }
    if (msg.method === 'ui/notifications/host-context-changed' && msg.params && msg.params.theme) {
      document.documentElement.setAttribute('data-theme', msg.params.theme === 'dark' ? 'dark' : 'light');
      return;
    }
    if (msg.method === 'ui/notifications/tool-result' && msg.params) {
      state.data = msg.params.structuredContent || null;
      state.approval = (msg.params._meta && msg.params._meta.cardApproval) || null;
      state.changeIds = [];
      setStatus('', false);
      render();
    }
  });

  sendRequest('ui/initialize', {
    appInfo: { name: 'Georgia Hunts Plan Card', version: '1.0.0' },
    appCapabilities: {}
  }).then(function (result) {
    if (result && result.hostContext && result.hostContext.theme) {
      document.documentElement.setAttribute('data-theme', result.hostContext.theme === 'dark' ? 'dark' : 'light');
    }
    sendNotification('ui/notifications/initialized', {});
  }).catch(function () {
    // Host may deliver tool-result without responding to ui/initialize.
  });
})();
</script>
</body>
</html>`;

export function renderPlanCardHtml(): string {
  return PLAN_CARD_HTML;
}
