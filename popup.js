/**
 * LinkedIn Instant Industry Badge — popup.js
 * Handles settings (industry tag toggles) and data exports (CSV/JSON).
 */

(() => {
  'use strict';

  const STORAGE_KEY_T       = 'targetIndustries';
  const STORAGE_KEY_B       = 'blockedIndustries';
  const STORAGE_KEY_E       = 'extensionEnabled';
  const STORAGE_KEY_INSIGHTS = 'applicantInsights';

  const DEFAULT_INDUSTRIES = [
    'Software Development', 'Information Technology', 'Financial Services',
    'Healthcare', 'Biotechnology', 'Insurance', 'Consulting',
    'Staffing & Recruiting', 'Marketing', 'Retail', 'Oil & Gas',
    'Gambling', 'Tobacco', 'Defense', 'Government', 'Education',
    'Non-profit', 'Real Estate', 'Manufacturing', 'Logistics',
  ];

  /* ── DOM refs ── */
  const tagContainer = document.getElementById('tag-container');
  const customInput  = document.getElementById('custom-input');
  const customAdd    = document.getElementById('custom-add');
  const saveBtn      = document.getElementById('btn-save');
  const statusEl     = document.getElementById('save-status');
  const dotEl        = document.getElementById('status-dot');
  const enableToggle = document.getElementById('toggle-enabled');
  const jobsCount    = document.getElementById('jobs-count');
  const dataEmpty    = document.getElementById('data-empty');
  const dataActions  = document.getElementById('data-actions');

  const tagState = {};
  let saveTimer  = null;

  /* ══════════════════════════════════════════════════════════
     TABS
  ══════════════════════════════════════════════════════════ */
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('panel-' + tab.dataset.tab).classList.add('active');
      if (tab.dataset.tab === 'data') loadDataPanel();
    });
  });

  /* ══════════════════════════════════════════════════════════
     STATUS DOT
  ══════════════════════════════════════════════════════════ */
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !tab.url || !/linkedin\.com/i.test(tab.url)) {
      dotEl.style.background = '#f0a500';
      dotEl.style.boxShadow  = '0 0 6px rgba(240,165,0,0.7)';
      dotEl.title = 'Not a LinkedIn tab';
    }
  });

  /* ══════════════════════════════════════════════════════════
     SETTINGS TAB — load & render tags
  ══════════════════════════════════════════════════════════ */
  chrome.storage.sync.get([STORAGE_KEY_T, STORAGE_KEY_B, STORAGE_KEY_E], (result) => {
    const targets = normaliseList(result[STORAGE_KEY_T]);
    const blocked = normaliseList(result[STORAGE_KEY_B]);
    const enabled = result[STORAGE_KEY_E] !== false;

    enableToggle.checked = enabled;

    const allKeywords = new Set(DEFAULT_INDUSTRIES.map(k => k.toLowerCase()));
    [...targets, ...blocked].forEach(k => allKeywords.add(k));

    allKeywords.forEach(k => {
      if (targets.includes(k))      tagState[k] = 'target';
      else if (blocked.includes(k)) tagState[k] = 'blocked';
      else                          tagState[k] = 'off';
    });

    const defaults = DEFAULT_INDUSTRIES.map(k => k.toLowerCase());
    const orderedKeys = [
      ...defaults,
      ...[...allKeywords].filter(k => !defaults.includes(k)),
    ];
    orderedKeys.forEach(key => renderTag(key, capitalise(key)));
  });

  function renderTag(key, label) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.dataset.key = key;
    tag.dataset.state = tagState[key] || 'off';
    // Hover shows what the tag covers (whole sector + matching job titles)
    if (window.LIIB_SECTORS) tag.title = window.LIIB_SECTORS.describe(key);
    const dot = document.createElement('span');
    dot.className = 'tag-dot';
    tag.appendChild(dot);
    tag.appendChild(document.createTextNode(label || capitalise(key)));
    tag.addEventListener('click', () => {
      const next = tag.dataset.state === 'off' ? 'target'
                 : tag.dataset.state === 'target' ? 'blocked' : 'off';
      tag.dataset.state = next;
      tagState[key] = next;
    });
    tagContainer.appendChild(tag);
  }

  function addCustomTag() {
    const raw = customInput.value.trim();
    if (!raw) return;
    const key = raw.toLowerCase();
    if (tagState[key] !== undefined) {
      const existing = tagContainer.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (existing) {
        existing.style.outline = '2px solid rgba(10,102,194,0.8)';
        setTimeout(() => existing.style.outline = '', 800);
      }
      customInput.value = '';
      return;
    }
    tagState[key] = 'target';
    renderTag(key, raw);
    customInput.value = '';
  }

  customAdd.addEventListener('click', addCustomTag);
  customInput.addEventListener('keydown', e => { if (e.key === 'Enter') addCustomTag(); });

  saveBtn.addEventListener('click', () => {
    const targets = Object.entries(tagState).filter(([,s]) => s === 'target').map(([k]) => k);
    const blocked = Object.entries(tagState).filter(([,s]) => s === 'blocked').map(([k]) => k);
    const enabled = enableToggle.checked;

    chrome.storage.sync.set(
      { [STORAGE_KEY_T]: targets, [STORAGE_KEY_B]: blocked, [STORAGE_KEY_E]: enabled },
      () => {
        statusEl.classList.add('visible');
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => statusEl.classList.remove('visible'), 2000);
        notifyLinkedInTabs();
      }
    );
  });

  function notifyLinkedInTabs() {
    chrome.tabs.query({ url: '*://www.linkedin.com/*' }, (tabs) => {
      for (const tab of tabs) {
        chrome.tabs.sendMessage(tab.id, { type: 'LIIB_PREFS_UPDATED' }, () => {
          void chrome.runtime.lastError;
        });
      }
    });
  }

  /* ══════════════════════════════════════════════════════════
     DATA TAB
  ══════════════════════════════════════════════════════════ */
  function loadDataPanel() {
    chrome.storage.local.get(STORAGE_KEY_INSIGHTS, (result) => {
      const store = result[STORAGE_KEY_INSIGHTS] || {};
      const count = Object.keys(store).length;
      jobsCount.textContent = count;
      if (count === 0) {
        dataEmpty.style.display   = 'block';
        dataActions.style.display = 'none';
      } else {
        dataEmpty.style.display   = 'none';
        dataActions.style.display = 'flex';
      }
    });
  }

  document.getElementById('btn-csv').addEventListener('click', exportCsv);
  document.getElementById('btn-json').addEventListener('click', exportJson);
  document.getElementById('btn-clear').addEventListener('click', clearData);

  /* ── CSV Export ── */
  const CSV_SENIORITY_COLS = ['entry', 'associate', 'mid-senior', 'senior', 'director'];
  const CSV_EDU_COLS       = ["bachelor's degree", 'bachelor of science', "master's degree", 'other degrees'];

  function exportCsv() {
    chrome.storage.local.get(STORAGE_KEY_INSIGHTS, (result) => {
      const store = result[STORAGE_KEY_INSIGHTS] || {};
      const rows  = Object.values(store);
      if (!rows.length) return;

      const headers = [
        'jobId','title','company','industry','size','url','capturedAt',
        'applicantsTotal','applicantsPastDay',
        'entryPct','associatePct','midSeniorPct','seniorPct','directorPct','otherSeniority',
        'bachelorsPct','bachelorOfSciencePct','mastersPct','otherDegreesPct','otherEducation',
        'clickedApplyFree','applicantsPerDay','matchPct','missingSkills',
      ];

      const lines = [headers.join(',')];

      for (const r of rows) {
        // ── Seniority mapping ──
        const senMap = {};
        const otherSen = [];
        for (const s of (r.seniority || [])) {
          const key = s.label.toLowerCase().replace(' level', '').trim();
          if (CSV_SENIORITY_COLS.includes(key)) senMap[key] = s.percent;
          else otherSen.push(`${s.label}:${s.percent}`);
        }

        // ── Education mapping ──
        const eduMap = {};
        const otherEdu = [];
        for (const e of (r.education || [])) {
          const key = e.label.toLowerCase().replace(/\s*\(similar to you\)\s*/i, '').trim();
          if (CSV_EDU_COLS.includes(key)) eduMap[key] = e.percent;
          else otherEdu.push(`${e.label}:${e.percent}`);
        }

        const cells = [
          r.jobId             || '',
          r.title             || '',
          r.company           || '',
          r.industry          || '',
          r.size              || '',
          r.url               || '',
          r.capturedAt        || '',
          r.applicantsTotal   ?? '',
          r.applicantsPastDay ?? '',
          senMap['entry']        ?? '',
          senMap['associate']    ?? '',
          senMap['mid-senior']   ?? '',
          senMap['senior']       ?? '',
          senMap['director']     ?? '',
          otherSen.join('; '),
          eduMap["bachelor's degree"]   ?? '',
          eduMap['bachelor of science'] ?? '',
          eduMap["master's degree"]     ?? '',
          eduMap['other degrees']       ?? '',
          otherEdu.join('; '),
          r.clickedApplyFree  ?? '',
          r.applicantsPerDay  ?? '',
          r.matchPct          ?? '',
          (r.missingSkills || []).join('; '),
        ].map(csvEscape);

        lines.push(cells.join(','));
      }

      downloadText('linkedin-applicant-insights.csv', lines.join('\r\n'), 'text/csv');
    });
  }

  function csvEscape(val) {
    const s = String(val);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  /* ── JSON Export ── */
  function exportJson() {
    chrome.storage.local.get(STORAGE_KEY_INSIGHTS, (result) => {
      const store = result[STORAGE_KEY_INSIGHTS] || {};
      downloadText(
        'linkedin-applicant-insights.json',
        JSON.stringify(store, null, 2),
        'application/json'
      );
    });
  }

  /* ── Clear ── */
  function clearData() {
    if (!confirm('Delete all saved applicant insights? This cannot be undone.')) return;
    chrome.storage.local.remove(STORAGE_KEY_INSIGHTS, () => {
      loadDataPanel();
    });
  }

  /* ── Download helper ── */
  function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ══════════════════════════════════════════════════════════
     HELPERS
  ══════════════════════════════════════════════════════════ */
  function normaliseList(val) {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(s => s.toLowerCase().trim()).filter(Boolean);
    return String(val).split(',').map(s => s.toLowerCase().trim()).filter(Boolean);
  }

  function capitalise(str) {
    return str.replace(/(^|\s|-)\S/g, c => c.toUpperCase());
  }
})();
