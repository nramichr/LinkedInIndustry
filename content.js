/**
 * LinkedIn Instant Industry Badge — content.js
 * Manifest V3 content script.
 *
 * Strategy:
 *  1. One MutationObserver on <html>. Its callback only queues a THROTTLED
 *     tick (max one per 200 ms), so it never starves while LinkedIn loads.
 *  2. tick() is idempotent: it advances a small per-job state machine
 *     (pending → done | unknown) and re-renders the badge only when what's
 *     on screen differs from the state — so a badge wiped by a LinkedIn
 *     re-render (e.g. after a hard refresh) is put straight back.
 *  3. Extraction walks text nodes instead of reading textContent of every
 *     element; never depends on a single class name.
 *  4. Prefs, resume text and the industry cache live in memory; storage is
 *     only read at start-up and written in the background.
 *  5. chrome.storage.onChanged listener so popup/options saves apply live.
 *
 * DEBUG: set LIIB_DEBUG = true to see console trace of every step.
 */

(() => {
  'use strict';

  /* ── Constants ─────────────────────────────────────────── */
  const BADGE_ROW_ID         = 'liib-badge-row';
  const STATS_PANEL_ID       = 'liib-stats-panel';
  const STORAGE_KEY_T        = 'targetIndustries';
  const STORAGE_KEY_B        = 'blockedIndustries';
  const STORAGE_KEY_E        = 'extensionEnabled';
  const STORAGE_KEY_INSIGHTS = 'applicantInsights';
  const STORAGE_KEY_ICACHE   = 'industryCache';   // { [jobId]: industry } for card dots
  const STORAGE_KEY_RESUME   = 'resumeText';
  const TICK_MS              = 200;    // at most one DOM check per 200 ms, however busy the page is
  const EXTRACT_TIMEOUT_MS   = 10000;  // no "About the company" after 10 s → "Industry unknown"
  const INSIGHTS_TIMEOUT_MS  = 8000;   // stop looking for the Premium section 8 s after the job resolves
  const STALE_GRACE_MS       = 1200;   // see isStaleCompany()
  const MATCH_MAX_TRIES      = 6;      // resume-match attempts while the description renders
  const MAX_RENDERS_PER_JOB  = 40;     // safety valve if LinkedIn keeps wiping the badge
  const ICACHE_MAX           = 3000;   // cap on remembered job → industry entries
  const HISTORY_MAX          = 30;     // cap on stored history snapshots per job
  const LIIB_DEBUG           = false;  // set true to trace every step in the console

  /* ── Module state ───────────────────────────────────────── */
  let observer         = null;
  let tickTimer        = null;
  let tickQueued       = false;
  let lastTickAt       = 0;
  let restampTimer     = null;
  let restampQueued    = false;
  let icacheWriteTimer = null;
  let isShutDown       = false;   // set once the extension context is gone
  let prefs            = { targetIndustries: [], blockedIndustries: [], enabled: true };
  let industryCache    = {};      // in-memory mirror of chrome.storage.local industryCache
  let resumeText       = '';      // in-memory mirror of chrome.storage.local resumeText
  let job              = null;    // state for the job currently open — see startJob()
  let prevCompanyKey   = '';      // "industry|size" of the previous job
  let insightsQueue    = Promise.resolve();        // serialises read-modify-write of applicantInsights

  const log = (...a) => LIIB_DEBUG && console.log('[LIIB]', ...a);

  /**
   * Returns true when the extension context is still valid.
   * After the extension is reloaded/updated, chrome.runtime.id becomes undefined
   * in content scripts that were injected by the old version.  Any chrome.*
   * API call in that state throws "Extension context invalidated".
   */
  function isExtensionAlive() {
    try {
      return !!(chrome && chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  /**
   * Stop observing and clear all timers.
   * Called when we detect the extension context has been invalidated.
   */
  function shutdown() {
    if (isShutDown) return;
    isShutDown = true;
    try { if (observer) { observer.disconnect(); observer = null; } } catch (_) {}
    clearTimeout(tickTimer);
    clearTimeout(restampTimer);
    clearTimeout(icacheWriteTimer);
    if (job) clearTimeout(job.timer);
    console.log('[IndustryBadge] extension context gone — script shut down');
  }

  /**
   * Safe accessor for chrome.storage.local.
   * Returns null (and shuts the script down) when the extension was reloaded
   * while this tab was open and chrome.storage is no longer available.
   */
  function localStore() {
    try {
      if (!isShutDown && isExtensionAlive() && chrome.storage && chrome.storage.local) {
        return chrome.storage.local;
      }
    } catch (_) { /* fall through */ }
    shutdown();
    return null;
  }

  /* ══════════════════════════════════════════════════════════
     INITIALISATION
  ══════════════════════════════════════════════════════════ */
  function init() {
    const ls = localStore();
    if (!ls) return;
    // Load sync prefs and the local caches in parallel, then start.
    let waiting = 2;
    const ready = () => { if (--waiting === 0) start(); };
    chrome.storage.sync.get([STORAGE_KEY_T, STORAGE_KEY_B, STORAGE_KEY_E], (r) => {
      r = r || {};
      prefs.targetIndustries  = normaliseList(r[STORAGE_KEY_T]);
      prefs.blockedIndustries = normaliseList(r[STORAGE_KEY_B]);
      prefs.enabled           = r[STORAGE_KEY_E] !== false; // default true
      ready();
    });
    ls.get([STORAGE_KEY_ICACHE, STORAGE_KEY_RESUME], (r) => {
      r = r || {};
      industryCache = r[STORAGE_KEY_ICACHE] || {};
      resumeText    = r[STORAGE_KEY_RESUME] || '';
      ready();
    });
  }

  function start() {
    if (isShutDown) return;
    log('start — url:', location.href, prefs);
    // One observer on the whole document. Its callback only queues a throttled
    // tick, so it costs almost nothing while LinkedIn is busy rendering.
    // Observing <html> rather than the job pane means it can't be left watching
    // a detached element when LinkedIn swaps the pane out (e.g. after a hard refresh).
    observer = new MutationObserver(scheduleTick);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('popstate', scheduleTick);
    listenForStorageChanges();
    tick();
  }

  /** Convert stored value (string or array) to a lowercase trimmed array. */
  function normaliseList(val) {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(s => s.toLowerCase().trim()).filter(Boolean);
    return String(val).split(',').map(s => s.toLowerCase().trim()).filter(Boolean);
  }

  /* ── Live updates from the popup / options page ── */
  function listenForStorageChanges() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (isShutDown) return;

      if (area === 'local') {
        // Another tab saved industries → merge them so our next write keeps them.
        if (changes[STORAGE_KEY_ICACHE] && changes[STORAGE_KEY_ICACHE].newValue) {
          industryCache = Object.assign({}, changes[STORAGE_KEY_ICACHE].newValue, industryCache);
        }
        if (changes[STORAGE_KEY_RESUME]) {
          resumeText = changes[STORAGE_KEY_RESUME].newValue || '';
          if (job) {               // re-score the open job with the new resume
            job.match = undefined;
            job.matchTries = 0;
            job.matchBusy = false;
            job.matchToken++;
          }
          scheduleTick();
        }
        return;
      }

      if (area !== 'sync') return;
      if (changes[STORAGE_KEY_T]) prefs.targetIndustries  = normaliseList(changes[STORAGE_KEY_T].newValue);
      if (changes[STORAGE_KEY_B]) prefs.blockedIndustries = normaliseList(changes[STORAGE_KEY_B].newValue);
      if (changes[STORAGE_KEY_E]) prefs.enabled = changes[STORAGE_KEY_E].newValue !== false;
      if (changes[STORAGE_KEY_T] || changes[STORAGE_KEY_B]) {
        // Re-classify the open job from data we already have — no re-extraction.
        if (job && job.status !== 'pending') applyClassification(job);
        scheduleRestamp();
      }
      scheduleTick();
    });
  }

  /* ══════════════════════════════════════════════════════════
     SCHEDULING
     Throttle, not debounce: the first DOM change runs a tick right
     away and later ones are merged into at most one tick per TICK_MS.
     A debounce kept getting pushed back while LinkedIn was loading,
     which delayed the badge by seconds.
  ══════════════════════════════════════════════════════════ */
  function scheduleTick() {
    if (tickQueued || isShutDown) return;
    tickQueued = true;
    const wait = Math.max(0, TICK_MS - (performance.now() - lastTickAt));
    tickTimer = setTimeout(runTick, wait);
  }

  function runTick() {
    tickQueued = false;
    lastTickAt = performance.now();
    try {
      tick();
    } catch (e) {
      if (/context invalidated/i.test(String(e && e.message))) { shutdown(); return; }
      console.warn('[IndustryBadge] tick error:', e);
    }
  }

  function scheduleRestamp() {
    if (restampQueued || isShutDown) return;
    restampQueued = true;
    restampTimer = setTimeout(() => {
      const run = () => { restampQueued = false; restampAllDots(); };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 });
      else run();
    }, 400);
  }

  /* ══════════════════════════════════════════════════════════
     MAIN LOOP — runs on DOM changes (throttled) and on timers.
     Every step is idempotent, so running it often is cheap and
     safe: work already done for the current job is skipped.
  ══════════════════════════════════════════════════════════ */
  function tick() {
    if (isShutDown) return;
    if (!isExtensionAlive()) { shutdown(); return; }

    if (!prefs.enabled || !isJobPage()) {
      if (job) {
        clearTimeout(job.timer);
        job = null;
        removeInjected();
        dimApplyButton(false);
      }
      return;
    }

    const id  = getJobId();
    const key = id || location.pathname;
    if (!job || job.key !== key) startJob(key, id);

    advanceJob(job);
    renderBadge(job);
    scheduleRestamp();
  }

  function startJob(key, id) {
    if (job) {
      clearTimeout(job.timer);
      if (job.companyKey) prevCompanyKey = job.companyKey;
    }
    removeInjected();   // any badge on screen belongs to the previous job
    job = {
      key, id,
      startedAt:   performance.now(),
      status:      'pending',     // pending → done | unknown
      cls:         'loading',
      why:         null,          // { via: 'industry'|'title', label } from classifyJob
      title:       '',
      data:        null,
      signals:     null,
      companyKey:  '',
      staleCheck:  false,
      anchor:      null,
      renders:     0,
      match:       undefined,     // undefined = not scored yet
      matchBusy:   false,
      matchTries:  0,
      matchToken:  0,
      speedStat:   null,
      insights:    'waiting',     // waiting → saved | gave-up
      resolvedAt:  0,
      timer:       null,
    };
    // If the page goes quiet nothing triggers a tick, so make sure the
    // "Industry unknown" fallback still happens on time.
    job.timer = setTimeout(scheduleTick, EXTRACT_TIMEOUT_MS + 50);
    log('new job', key);
  }

  /** Move the current job forward as far as the DOM currently allows. */
  function advanceJob(j) {
    const now = performance.now();

    if (j.status === 'pending') {
      const found = extractCompanyData();
      if (found && found.industry) {
        if (isStaleCompany(j, found)) {
          if (!j.staleCheck) { j.staleCheck = true; setTimeout(scheduleTick, STALE_GRACE_MS + 20); }
        } else {
          resolveJob(j, found);
        }
      } else if (now - j.startedAt >= EXTRACT_TIMEOUT_MS) {
        j.status     = 'unknown';
        j.title      = getJobTitle();
        applyClassification(j);    // stays 'unknown' unless the title fits a target
        j.resolvedAt = now;
        j.signals    = extractFreeSignals();
        saveFreeVisit({}, j.signals);
        log('processed job (unknown industry) in', Math.round(now - j.startedAt), 'ms');
      }
      if (j.status === 'pending') return;
    }

    // Resume match — retried on later ticks if the description isn't rendered yet.
    if (j.match === undefined && !j.matchBusy && j.matchTries < MATCH_MAX_TRIES) runMatch(j);

    // Premium insights — checked on each tick for up to 8 s after the job resolves.
    if (j.insights === 'waiting') {
      const record = extractApplicantInsights(j.data || {});
      if (record) {
        j.insights = 'saved';
        log('insights captured:', record);
        saveInsights(record);
        buildSpeedStat(record.jobId).then(s => {
          if (job === j && s) { j.speedStat = s; renderBadge(j); }
        });
      } else if (now - j.resolvedAt >= INSIGHTS_TIMEOUT_MS) {
        j.insights = 'gave-up';
        log('insights not found after 8s (no Premium or section not loaded)');
      }
    }
  }

  /**
   * LinkedIn changes the URL a moment before it swaps the job pane, so right
   * after a click the pane can still show the previous company. If what we
   * find is exactly the previous job's industry + size, wait briefly before
   * trusting it — it may be stale, or genuinely the same company again.
   * (Element identity can't be used: LinkedIn re-creates the nodes freely.)
   */
  function isStaleCompany(j, found) {
    return !!prevCompanyKey &&
           `${found.industry}|${found.size}` === prevCompanyKey &&
           performance.now() - j.startedAt < STALE_GRACE_MS;
  }

  function resolveJob(j, found) {
    const data = found;
    j.status      = 'done';
    j.data        = data;
    j.companyKey  = `${data.industry}|${data.size}`;
    j.title       = getJobTitle();
    j.resolvedAt  = performance.now();
    clearTimeout(j.timer);
    if (j.id) cacheIndustry(j.id, data.industry);
    applyClassification(j);
    log('classify', JSON.stringify(data.industry), JSON.stringify(j.title), '->', j.cls, j.why,
      'targets:', prefs.targetIndustries, 'blocked:', prefs.blockedIndustries);
    j.signals = extractFreeSignals();
    saveFreeVisit(data, j.signals);
    log('processed job in', Math.round(j.resolvedAt - j.startedAt), 'ms');
  }

  /** Classify the job from its industry + title and update its list-card dot. */
  function applyClassification(j) {
    const r = classifyJob(j.data && j.data.industry, j.title, prefs);
    j.cls = r.cls;
    j.why = r.via ? { via: r.via, label: r.label } : null;
    if (j.id) stampCardDot(j.id, j.cls, null, r.via);
  }

  function runMatch(j) {
    j.matchBusy = true;
    j.matchTries++;
    const token = ++j.matchToken;
    getResumeMatch(j.id).then(m => {
      if (job !== j || token !== j.matchToken) return;   // job changed or resume changed
      j.matchBusy = false;
      if (m == null) {
        // Description not rendered yet → try again shortly.
        if (j.matchTries < MATCH_MAX_TRIES) setTimeout(scheduleTick, 600);
        return;
      }
      j.match = m;
      renderBadge(j);
    });
  }

  /**
   * Make sure the badge on screen matches the job state. Does nothing when it
   * already does, and puts it back if LinkedIn re-rendered the pane and wiped it.
   */
  function renderBadge(j) {
    if (!j || job !== j) return;
    const m   = j.match;
    const sig = [
      j.cls,
      j.why ? `${j.why.via}:${j.why.label}` : '',
      j.data ? j.data.industry : '',
      j.data ? j.data.size : '',
      j.speedStat || '',
      m ? `${m.tier}:${m.pct}:${m.have ? m.have.length : ''}` : '',
    ].join('|');

    const existing = document.getElementById(BADGE_ROW_ID);   // only finds attached nodes
    if (existing && existing.dataset.sig === sig) return;
    if (j.renders >= MAX_RENDERS_PER_JOB) return;

    const anchor = (j.anchor && j.anchor.isConnected) ? j.anchor : findBadgeAnchor();
    if (!anchor) return;   // pane not rendered yet — the next DOM change retries
    j.anchor = anchor;
    j.renders++;

    injectBadgeRow(anchor, {
      ...(j.data || { industry: null, size: null }),
      freeSignals: j.signals,
      speedStat:   j.speedStat,
      match:       m || null,
      why:         j.why,
    }, j.cls);
    const row = document.getElementById(BADGE_ROW_ID);
    if (row) row.dataset.sig = sig;
    dimApplyButton(j.cls === 'blocked');
  }

  /** Remember a job's industry for the card dots; written to storage at most once a second. */
  function cacheIndustry(jobId, industry) {
    if (industryCache[jobId] === industry) return;
    industryCache[jobId] = industry;
    const keys = Object.keys(industryCache);
    if (keys.length > ICACHE_MAX) {
      // Integer-like keys iterate in ascending order and job IDs grow over
      // time, so the first keys are the oldest jobs.
      for (const k of keys.slice(0, keys.length - ICACHE_MAX)) delete industryCache[k];
    }
    clearTimeout(icacheWriteTimer);
    icacheWriteTimer = setTimeout(() => {
      const ls = localStore();
      if (ls) ls.set({ [STORAGE_KEY_ICACHE]: industryCache });
    }, 1000);
  }

  /** Extract the currentJobId from the URL. */
  function getJobId() {
    const m = location.href.match(/currentJobId=(\d+)/i) ||
              location.href.match(/\/jobs\/view\/(\d+)/i);
    return m ? m[1] : null;
  }

  /* ── Is the current URL a job DETAIL page? ── */
  function isJobPage() {
    const url = location.href;

    // /jobs/view/XXXXXXX — dedicated job page
    if (/linkedin\.com\/jobs\/view\//i.test(url)) return true;

    // Any /jobs/* page (search, search-results, collections, recommendations…)
    // where a job is open in the right pane, identified by currentJobId= param
    if (/linkedin\.com\/jobs\//i.test(url) && /currentJobId=/i.test(url)) return true;

    // DOM fallback: if none of the URL patterns matched but the right-pane
    // job detail container is present, we're on a job detail view
    if (/linkedin\.com\/jobs\//i.test(url)) {
      if (document.querySelector(
        '[class*="jobs-unified-top-card"], ' +
        '[class*="job-details-jobs-unified-top-card"], ' +
        '[class*="job-details-top-card"]'
      )) return true;
    }

    return false;
  }

  /* ══════════════════════════════════════════════════════════
     DOM EXTRACTION — RESILIENT, MULTI-STRATEGY
  ══════════════════════════════════════════════════════════ */

  /**
   * Find the element to anchor the badge to.
   *
   * PRIMARY: find the Apply/Save button row and return its parent container
   *          so the badge sits inline to the right of Save.
   * FALLBACK: original logic — first /jobs/view/ link (the job title <p>).
   */
  function findBadgeAnchor() {
    const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document;

    // ── Primary: Apply/Save button row ──
    // Find any button/link whose trimmed text is exactly one of these labels.
    const ACTION_TEXTS = ['apply', 'easy apply', 'save', 'saved'];
    const allBtns = [...pane.querySelectorAll('button, a[role="button"], a')];
    const actionBtn = allBtns.find(el => {
      const t = el.textContent.trim().toLowerCase();
      return ACTION_TEXTS.includes(t);
    });
    if (actionBtn) {
      // Walk up to find the flex row that contains all action buttons
      let row = actionBtn.parentElement;
      for (let i = 0; i < 5 && row && row !== pane; i++) {
        // The row contains at least 2 buttons (Apply + Save)
        const btns = [...row.querySelectorAll('button, a[role="button"], a')].filter(el =>
          ACTION_TEXTS.includes(el.textContent.trim().toLowerCase())
        );
        if (btns.length >= 2) {
          log('findBadgeAnchor: found Apply/Save row');
          return row;
        }
        row = row.parentElement;
      }
      // Fallback: use the single button's parent
      log('findBadgeAnchor: found single action button, using its parent');
      return actionBtn.parentElement;
    }

    // ── Fallback: job title link ──
    const titleLink = pane.querySelector('a[href*="/jobs/view/"]');
    if (titleLink) {
      const anchor = titleLink.closest('p') || titleLink;
      log('findBadgeAnchor: job title link →', titleLink.textContent.trim().slice(0, 50));
      return anchor;
    }

    // ── Last resort ──
    const fallback = pane.querySelector('h1, [class*="job-details-jobs-unified-top-card__job-title"]');
    if (fallback) {
      log('findBadgeAnchor: fallback heading →', fallback.textContent.trim().slice(0, 50));
      return fallback;
    }

    log('findBadgeAnchor: nothing found yet');
    return null;
  }

  /**
   * Find the job detail right-pane container using stable data-* attributes.
   * LinkedIn's CSS class names are hashed and change with every deploy.
   */
  function findJobDetailPane() {
    return (
      document.querySelector('[data-sdui-screen*="SemanticJobDetails"]') ||
      document.querySelector('[data-sdui-screen*="JobDetails"]') ||
      document.querySelector('[data-sdui-screen]') ||
      null
    );
  }

  /**
   * Locate company data: industry + size.
   * Returns { industry: string|null, size: string|null } or null if not ready yet.
   *
   * On /jobs/search-results/ there is NO JSON-LD. Industry lives in the
   * "About the company" card in a bullet-row like:
   *   <div>Government Administration</div><div>•</div><div>501-1000 employees</div>
   *
   * Strategy: find the "N employees" element, walk up to the bullet row,
   * take the first non-bullet, non-size, non-"on LinkedIn" item as industry.
   */
  function extractCompanyData() {
    const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document.body;
    const sizeRe = /^\s*([\d,]+(?:\s*[-–]\s*[\d,]+)?\+?)\s+employees\s*$/i;

    // Find the element whose sole text content is "NNN employees" or "NNN-NNN employees".
    // Walk text nodes and only inspect the few containing "employees" — far cheaper
    // than reading textContent of every element in the pane on each check.
    let sizeEl = null;
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && !sizeEl; n = walker.nextNode()) {
      if (!/employees/i.test(n.data)) continue;
      // Climb a little in case the text is split across nodes ("501-1,000 " + "employees")
      let el = n.parentElement;
      for (let i = 0; el && el !== pane && i < 3; i++, el = el.parentElement) {
        if (el.children.length <= 1 && sizeRe.test(el.textContent)) { sizeEl = el; break; }
      }
    }

    if (!sizeEl) {
      log('extractCompanyData: no size element found yet');
      return null;
    }

    const size = sizeEl.textContent.match(sizeRe)[1].replace(/\s+/g, '');

    // Walk up from the size element to find the row containing bullet separators
    let row = sizeEl;
    while (row && row !== pane && !/•/.test(row.textContent)) {
      row = row.parentElement;
    }

    let industry = null;
    if (row && row !== pane) {
      // Children: [industry, •, size, •, "N on LinkedIn", …]
      const parts = [...row.children]
        .map(k => k.textContent.trim())
        .filter(t => t && t !== '•');
      const first = parts[0];
      if (first && !sizeRe.test(first) && !/on linkedin/i.test(first)) {
        industry = first;
      }
    }

    log('extractCompanyData:', { industry, size });
    return { industry, size };
  }

  /**
   * Extract industry (and optionally size) from LinkedIn's embedded JSON-LD.
   * LinkedIn injects <script type="application/ld+json"> with JobPosting schema.
   * The hiringOrganization object contains "industry" directly.
   */
  function extractFromJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        // Handle both single object and array
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          // JobPosting schema
          if (item['@type'] === 'JobPosting') {
            const industry = item.industry ||
                             item.hiringOrganization?.industry ||
                             item.occupationalCategory ||
                             null;
            const size = item.hiringOrganization?.numberOfEmployees?.value ||
                         item.hiringOrganization?.numberOfEmployees ||
                         null;
            if (industry) {
              log('extractFromJsonLd found industry:', industry, 'size:', size);
              return {
                industry: String(industry).trim(),
                size: size ? String(size).trim() : null,
              };
            }
          }
        }
      } catch (e) {
        // Malformed JSON — skip
      }
    }
    return null;
  }

  /**
   * Given a container element, extract the metadata line like
   * "Software Development · 501-1,000 employees" from text nodes / spans.
   */
  function parseContainerMetadata(container) {
    // Collect all text-bearing leaf elements
    const candidates = container.querySelectorAll('span, li, dd, p, div');
    for (const el of candidates) {
      // Skip elements that contain nested significant children (too broad)
      if (el.children.length > 3) continue;
      const text = el.textContent.trim();
      if (text.length < 3) continue;
      const parsed = parseMetaLine(text);
      if (parsed) return parsed;
    }
    // Also try the raw text content of the container itself
    return parseMetaLine(container.textContent);
  }

  /**
   * Fallback: scan all list-item / span elements on the page for
   * the characteristic "X employees" pattern.
   * Only used as last resort — requires explicit "employees" keyword
   * to avoid matching job titles or other page text.
   */
  function parseFromListItems() {
    const els = document.querySelectorAll('li, span, dd');
    for (const el of els) {
      if (el.children.length > 2) continue;
      const text = el.textContent.trim();
      // List-item scan: require "employees" to be strict — the hasDot
      // path is too broad and can match job titles or location text.
      if (!/employees/i.test(text)) continue;
      const parsed = parseMetaLine(text);
      if (parsed) return parsed;
    }
    return null;
  }

  /**
   * Parse a metadata string such as:
   *   "Software Development · 501-1,000 employees"
   *   "Financial Services · 10,001+ employees"
   *
   * Returns { industry: string, size: string|null } or null if not a match.
   * Requires "employees" keyword and rejects known false-positive patterns
   * (benefits text, job titles, location strings, etc.)
   */
  function parseMetaLine(text) {
    if (!text || text.length > 200) return null;

    // Must contain the word "employees" with a number before it
    // e.g. "501-1,000 employees" or "10,001+ employees"
    if (!/\d[\d,\+\-]*\s*employees/i.test(text)) return null;

    // Reject lines that are clearly NOT company metadata:
    // benefits, job descriptions, location strings, etc.
    if (/paid time off|pto|dental|vision|401|vacation|sick leave|health insurance|bonus|parental|remote|hybrid|on.site|full.time|part.time|internship|per hour|salary|per year|\$\d/i.test(text)) return null;

    // Split on middle-dot or em-dash delimiters
    const parts = text.split(/\s*[·•–—]\s*/);

    let industry = null;
    let size     = null;

    for (const part of parts) {
      const p = part.trim();
      if (!p) continue;
      if (/\d[\d,\+\-]*\s*employees/i.test(p)) {
        // Extract just the number range, strip "employees"
        size = p.replace(/\s*employees\s*/i, '').trim();
      } else if (!industry && p.length > 1 && p.length < 80) {
        industry = p;
      }
    }

    // If we got at least an industry, it's a valid parse
    if (industry) return { industry, size };

    // Edge case: entire text is just "X–Y employees" with no industry
    if (size) return { industry: null, size };

    return null;
  }

  /* ══════════════════════════════════════════════════════════
     CLASSIFICATION
  ══════════════════════════════════════════════════════════ */

  /**
   * Stamp a small dot on the job card in the left-side list pane.
   * - target  → green dot  (●  "Target industry")
   * - blocked → red dot    (●  "Blocked industry")
   * - anything else        → remove any existing dot
   *
   * Nov 2026 layout: cards have no data-job-id and no a[href*="/jobs/view/"].
   * Cards are found via componentkey="job-card-component-ref-<jobId>".
   */
  /** CSS modifier for a card dot: confirmed target, title-only target, blocked, or none. */
  function dotModifier(cls, via) {
    if (cls === 'blocked') return 'blocked';
    if (cls === 'target')  return via === 'title' ? 'role' : 'target';
    return null;
  }

  const DOT_TIPS = {
    target:  'Target industry',
    role:    'Job title fits a target sector (industry not confirmed yet)',
    blocked: 'Blocked industry',
  };

  function stampCardDot(jobId, cls, card, via) {
    log('dot', jobId, cls, via);
    try {
      // Remove any stale dot for this job first
      document.querySelectorAll(`[data-liib-dot="${jobId}"]`).forEach(el => el.remove());

      const mod = dotModifier(cls, via);
      if (!mod) return;

      // Nov 2026: find card via componentkey. Two nested elements share it;
      // take the outermost (the one whose parent does NOT also carry the key).
      if (!card) {
        const matches = [...document.querySelectorAll(
          `[componentkey="job-card-component-ref-${jobId}"]`
        )];
        card = matches.find(
          c => !c.parentElement.closest('[componentkey^="job-card-component-ref-"]')
        );
      }
      if (!card) return;

      const titleEl = findCardTitleSpan(card);
      log('dot card:', !!card, 'titleEl:', !!titleEl);
      if (!titleEl) return;

      const dot = document.createElement('span');
      dot.dataset.liibDot = jobId;
      dot.className = `liib-card-dot liib-card-dot--${mod}`;
      dot.setAttribute('title', DOT_TIPS[mod]);

      titleEl.insertBefore(dot, titleEl.firstChild);
    } catch (e) {
      console.warn('[IndustryBadge] stampCardDot error:', e);
    }
  }

  /**
   * The visible title <span> in a job card, found without any layout reads.
   * Each title has a hidden screen-reader copy first (prefixed "Selected, " on
   * the active card), so take the first title text that isn't "Selected, …"
   * and return the LAST <p> span carrying exactly that text.
   */
  function findCardTitleSpan(card) {
    const spans = [...card.querySelectorAll('p span')].filter(s => !s.dataset.liibDot);
    let title = null;
    for (const s of spans) {
      const t = s.textContent.trim();
      if (t.length > 3 && !/^selected,/i.test(t)) { title = t; break; }
    }
    if (!title) return null;
    let pick = null;
    for (const s of spans) if (s.textContent.trim() === title) pick = s;
    return pick;
  }

  /**
   * Re-stamp dots on every visible job card using the industryCache.
   *
   * Runs in idle time, synchronously, from the in-memory cache (no storage read).
   * Every card is checked each run — it's one querySelector per card — so dots
   * that LinkedIn wipes when it re-renders the list come straight back.
   * Cards that already carry the right dot are skipped without any DOM writes.
   */
  function restampAllDots() {
    if (isShutDown) return;
    if (!isExtensionAlive()) { shutdown(); return; }
    const t0 = performance.now();
    try {
      // Outermost job-card-component-ref-* elements
      const allCards = [...document.querySelectorAll('[componentkey^="job-card-component-ref-"]')]
        .filter(c => !c.parentElement.closest('[componentkey^="job-card-component-ref-"]'));
      if (!allCards.length) return;

      let stamped = 0;
      for (const card of allCards) {
        const m = /job-card-component-ref-(\d+)/.exec(card.getAttribute('componentkey') || '');
        if (!m) continue;
        const jobId    = m[1];
        const industry = industryCache[jobId];
        // The card's title lets target-sector roles get a dot before the job is
        // ever opened (only looked up when there are target tags).
        let title = '';
        if (prefs.targetIndustries.length) {
          const span = findCardTitleSpan(card);
          title = span ? span.textContent.trim() : '';
        }
        const r   = classifyJob(industry, title, prefs);
        const mod = dotModifier(r.cls, r.via);

        const existingDot = card.querySelector('[data-liib-dot]');
        const wantedClass = mod ? 'liib-card-dot--' + mod : null;
        if (!wantedClass) {
          if (existingDot) existingDot.remove();   // stale dot after a pref change
          continue;
        }
        if (existingDot && existingDot.classList.contains(wantedClass)) continue; // already right

        stampCardDot(jobId, r.cls, card, r.via);
        stamped++;
      }
      if (stamped) log('restampAllDots:', stamped, 'dots in', Math.round(performance.now() - t0), 'ms');
    } catch (e) {
      console.warn('[IndustryBadge] restampAllDots error:', e);
    }
  }

  /**
   * Classify a job against the popup tags (see sectors.js for what each tag covers).
   *   1. industry in a BLOCKED tag's sector  → blocked
   *   2. industry in a TARGET tag's sector   → target  (via 'industry')
   *   3. title clearly in a TARGET sector    → target  (via 'title')
   *      e.g. "Clinical Data Analyst Intern" at a consulting firm.
   *      Titles never block a job.
   * Returns { cls: 'blocked'|'target'|'neutral'|'unknown', via, label }.
   */
  function classifyJob(industry, title, p) {
    const S = window.LIIB_SECTORS || FALLBACK_SECTORS;
    if (industry) {
      const b = p.blockedIndustries.find(tag => S.industryMatches(tag, industry));
      if (b) return { cls: 'blocked', via: 'industry', label: S.label(b) };
      const t = p.targetIndustries.find(tag => S.industryMatches(tag, industry));
      if (t) return { cls: 'target', via: 'industry', label: S.label(t) };
    }
    if (title) {
      const t = p.targetIndustries.find(tag => S.titleMatches(tag, title));
      if (t) return { cls: 'target', via: 'title', label: S.label(t) };
    }
    return { cls: industry ? 'neutral' : 'unknown', via: null, label: null };
  }

  /** Used only if sectors.js failed to load: the original literal matching. */
  const FALLBACK_SECTORS = {
    industryMatches(tag, industry) {
      const n = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
      const f = s => n(s).replace(/\s/g, '');
      return n(industry).includes(n(tag)) || n(tag).includes(n(industry)) ||
             f(industry).includes(f(tag)) || f(tag).includes(f(industry));
    },
    titleMatches: () => false,
    label: tag => tag,
  };

  /** Job title of the open job: pane title link, then heading, then the tab title. */
  function getJobTitle() {
    const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document;
    const el = pane.querySelector('a[href*="/jobs/view/"]') || pane.querySelector('h1');
    const t = el ? el.textContent.trim() : '';
    return t || document.title.split('|')[0].trim();
  }

  /* ══════════════════════════════════════════════════════════
     BADGE ROW INJECTION
     Injects a compact pill directly below the job title,
     anchored to the title element (not the whole pane).
     Shows only industry — keeping it minimal as requested.
  ══════════════════════════════════════════════════════════ */
  function injectBadgeRow(anchorEl, data, classification) {
    const old = document.getElementById(BADGE_ROW_ID);
    if (old) old.remove();

    const row = document.createElement('div');
    row.id = BADGE_ROW_ID;
    row.className = 'liib-badge-row';

    // ── Industry pill ──
    const badge = document.createElement('span');
    badge.className = `liib-badge liib-badge--${classification}`;
    let primaryText = '';
    if (classification === 'loading') {
      primaryText = '⏳ Loading…';
    } else if (classification === 'unknown' || !data.industry) {
      primaryText = '🏢 Industry unknown';
    } else {
      primaryText = data.industry || '—';
    }
    badge.textContent = primaryText;
    if (data.industry) {
      let tip = data.industry + (data.size ? ` · ${data.size} employees` : '');
      if (data.why && data.why.label) {
        tip += data.why.via === 'title'
          ? `\nTarget: the job title fits ${data.why.label}`
          : `\n${classification === 'blocked' ? 'Blocked' : 'Target'}: ${data.why.label} sector`;
      }
      badge.setAttribute('title', tip);
    }
    row.appendChild(badge);

    // ── Secondary: role note + size + speed stat (no clicked/posted — LinkedIn shows those) ──
    const secParts = [];
    if (data.why && data.why.via === 'title') secParts.push(`${data.why.label} role`);
    if (data.size && classification !== 'loading' && classification !== 'unknown') {
      secParts.push(data.size + ' employees');
    }
    if (data.speedStat) secParts.push(data.speedStat);
    if (secParts.length > 0) {
      const secondary = document.createElement('span');
      secondary.className = 'liib-badge-secondary';
      secondary.textContent = secParts.join(' · ');
      row.appendChild(secondary);
    }

    // ── Resume match pill ──
    if (data.match) {
      const m = data.match;
      const matchPill = document.createElement('span');
      matchPill.className = `liib-match-pill liib-match-pill--${m.tier}`;
      matchPill.textContent = m.pct !== null ? `Match ${m.pct}%` : (m.tier === 'na' ? 'Match n/a' : 'Add resume');

      // Build tooltip via data-tip (avoids browser native title + CSS ::after double render)
      let tipText = '';
      if (m.noResume) {
        tipText = 'Click to add your resume';
      } else if (m.tier === 'na') {
        tipText = 'Not enough skills found in this posting';
      } else if (m.have !== undefined) {
        const haveStr    = m.have.length    ? m.have.join(', ')    : 'none';
        const missingStr = m.missing.length ? m.missing.join(', ') : 'none';
        tipText = `Have: ${haveStr}\nMissing: ${missingStr}`;
        if (m.note) tipText += `\n${m.note}`;
      }
      if (tipText) matchPill.dataset.tip = tipText;

      // Clicking "Add resume" opens options page
      if (m.noResume) {
        matchPill.style.cursor = 'pointer';
        matchPill.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'LIIB_OPEN_OPTIONS' });
        });
      }
      row.appendChild(matchPill);
    }

    // ── Insertion: on its own line directly BELOW the Apply/Save row (or title) ──
    // Never inside the button row — that squeezed LinkedIn's buttons ("Appl y").
    blockLevelSpot(anchorEl).insertAdjacentElement('afterend', row);
  }

  /**
   * Starting from el, step outward while el's parent is a row flexbox or ANY
   * grid, so that inserting "afterend" lands on a new line instead of next to
   * (or on top of) LinkedIn's elements.
   * Grids are always skipped: LinkedIn wraps the Apply/Save row in a one-cell
   * grid whose CSS gives every child `grid-area: 1 / -1`, stacking them in the
   * same cell — a badge placed there is drawn underneath the buttons.
   * Only runs when the badge is (re)inserted, a few times per job.
   */
  function blockLevelSpot(el) {
    let cur = el;
    for (let i = 0; i < 6 && cur.parentElement && cur.parentElement !== document.body; i++) {
      const cs = getComputedStyle(cur.parentElement);
      const rowFlex = cs.display.includes('flex') && !cs.flexDirection.startsWith('column');
      const grid    = cs.display.includes('grid');
      if (!rowFlex && !grid) break;
      cur = cur.parentElement;
    }
    return cur;
  }

  /* ══════════════════════════════════════════════════════════
     APPLICANT STATS EXTRACTION
     Reads LinkedIn's "See how you compare" Premium section
     from the DOM — no API calls, pure text parsing.
  ══════════════════════════════════════════════════════════ */

  /**
   * Returns { total, pastDay, seniority: [{label,pct}], education: [{label,pct}] }
   * or null if the section hasn't rendered yet.
   */
  function extractApplicantStats() {
    // Find the stats container by heading text
    const headings = document.querySelectorAll('h2, h3, h4, h5, [role="heading"], strong, b');
    let statsContainer = null;

    for (const hd of headings) {
      if (/see how you compare|candidates who clicked/i.test(hd.textContent)) {
        statsContainer = hd.closest('section') ||
                         hd.closest('[class*="premium"]') ||
                         hd.closest('[class*="insight"]') ||
                         hd.parentElement;
        if (statsContainer) break;
      }
    }

    // Also try class-based selectors
    if (!statsContainer) {
      statsContainer = document.querySelector(
        '[class*="jobs-premium-applicant-insights"],' +
        '[class*="jobs-applicant-insights"],' +
        '[class*="premium-insights"],' +
        '[class*="applicant-insights"]'
      );
    }

    if (!statsContainer) return null;

    const text = statsContainer.textContent || '';

    // ── Total applicants ──
    // Matches: "40 total" or "40\ntotal"
    const totalMatch   = text.match(/(\d[\d,]*)\s+total/i);
    const pastDayMatch = text.match(/(\d[\d,]*)\s+in the past day/i);

    const total   = totalMatch   ? totalMatch[1]   : null;
    const pastDay = pastDayMatch ? pastDayMatch[1] : null;

    if (!total) return null;   // section present but numbers not yet rendered

    // ── Seniority levels ──
    // Matches lines like "45% Entry level candidates"
    const seniorityMatches = [...text.matchAll(/(\d+)%\s+([A-Za-z\s\-]+?)\s+(?:level\s+)?candidates?/gi)];
    const seniority = seniorityMatches.map(m => ({
      pct:   parseInt(m[1], 10),
      label: capitalise(m[2].trim()) + ' level',
    }));

    // ── Education levels ──
    // Matches lines like "57% have a Bachelor's Degree"
    const eduMatches = [...text.matchAll(/(\d+)%\s+have\s+(?:a\s+)?([^\n\r,\.]{5,60})/gi)];
    const education = eduMatches.map(m => ({
      pct:   parseInt(m[1], 10),
      label: capitalise(m[2].trim()),
    }));

    return { total, pastDay, seniority, education };
  }

  function capitalise(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  /* ══════════════════════════════════════════════════════════
     STATS PANEL INJECTION
     Injects a glass card directly below the badge row,
     inside the right-side detail pane.
  ══════════════════════════════════════════════════════════ */
  function injectStatsPanel(titleEl, stats) {
    // Remove old panel if present
    const old = document.getElementById(STATS_PANEL_ID);
    if (old) old.remove();

    const totalNum  = parseInt(stats.total.replace(/,/g, ''), 10);
    const compLevel = totalNum >= 100 ? 'high' : totalNum >= 25 ? 'medium' : 'low';
    const compLabel = compLevel === 'high' ? '🔥 High competition'
                    : compLevel === 'medium' ? '⚡ Medium competition'
                    : '✅ Low competition';

    const panel = document.createElement('div');
    panel.id = STATS_PANEL_ID;
    panel.className = 'liib-stats-panel';

    // ── Header ──
    const header = document.createElement('div');
    header.className = 'liib-sp-header';

    const headerLeft = document.createElement('div');
    const headerTitle = document.createElement('span');
    headerTitle.className = 'liib-sp-title';
    headerTitle.textContent = '👥 Applicant Insights';
    const headerSub = document.createElement('span');
    headerSub.className = 'liib-sp-sub';
    headerSub.textContent = 'LinkedIn data · excludes subsidiaries';
    headerLeft.appendChild(headerTitle);
    headerLeft.appendChild(headerSub);

    const collapseBtn = document.createElement('button');
    collapseBtn.className = 'liib-sp-collapse';
    collapseBtn.textContent = '−';
    collapseBtn.setAttribute('aria-label', 'Collapse applicant insights');
    collapseBtn.addEventListener('click', () => toggleStatsPanel(panel, collapseBtn));

    header.appendChild(headerLeft);
    header.appendChild(collapseBtn);
    panel.appendChild(header);

    // ── Body ──
    const body = document.createElement('div');
    body.className = 'liib-sp-body';

    // Applicant count section
    body.appendChild(makeSectionTitle('Who clicked Apply'));

    const countGrid = document.createElement('div');
    countGrid.className = 'liib-sp-count-grid';

    const totalBlock = document.createElement('div');
    totalBlock.className = 'liib-sp-count-block';
    totalBlock.innerHTML =
      `<span class="liib-sp-count liib-sp-count--${compLevel}">${stats.total}</span>` +
      `<span class="liib-sp-count-lbl">total</span>`;
    countGrid.appendChild(totalBlock);

    if (stats.pastDay) {
      const dayBlock = document.createElement('div');
      dayBlock.className = 'liib-sp-count-block';
      dayBlock.innerHTML =
        `<span class="liib-sp-count liib-sp-count--day">${stats.pastDay}</span>` +
        `<span class="liib-sp-count-lbl">past day</span>`;
      countGrid.appendChild(dayBlock);
    }

    body.appendChild(countGrid);

    const pill = document.createElement('span');
    pill.className = `liib-sp-pill liib-sp-pill--${compLevel}`;
    pill.textContent = compLabel;
    body.appendChild(pill);

    // Seniority bars
    if (stats.seniority && stats.seniority.length > 0) {
      body.appendChild(makeDivider());
      body.appendChild(makeSectionTitle('Candidate Seniority'));
      for (const s of stats.seniority) {
        body.appendChild(makeBarRow(s.label, s.pct, 'seniority'));
      }
    }

    // Education list
    if (stats.education && stats.education.length > 0) {
      body.appendChild(makeDivider());
      body.appendChild(makeSectionTitle('Education Level'));
      for (const e of stats.education) {
        body.appendChild(makeEduRow(e.label, e.pct));
      }
    }

    panel.appendChild(body);

    // Insert panel after the badge row (or after h1 if badge row not found)
    const badgeRow = document.getElementById(BADGE_ROW_ID);
    const anchor   = badgeRow || titleEl;
    anchor.insertAdjacentElement('afterend', panel);
  }

  /* ── Stats panel helpers ── */

  function makeSectionTitle(text) {
    const el = document.createElement('div');
    el.className = 'liib-sp-section-title';
    el.textContent = text;
    return el;
  }

  function makeDivider() {
    const el = document.createElement('div');
    el.className = 'liib-sp-divider';
    return el;
  }

  function makeBarRow(label, pct, type) {
    const row = document.createElement('div');
    row.className = 'liib-sp-bar-row';
    row.innerHTML =
      `<div class="liib-sp-bar-label">` +
        `<span class="liib-sp-bar-pct">${pct}%</span>` +
        `<span class="liib-sp-bar-desc">${label}</span>` +
      `</div>` +
      `<div class="liib-sp-bar-track">` +
        `<div class="liib-sp-bar-fill liib-sp-bar-fill--${type}" style="width:${pct}%"></div>` +
      `</div>`;
    return row;
  }

  function makeEduRow(label, pct) {
    const row = document.createElement('div');
    row.className = 'liib-sp-edu-row';
    row.innerHTML =
      `<span class="liib-sp-edu-pct">${pct}%</span>` +
      `<span class="liib-sp-edu-label">${label}</span>`;
    return row;
  }

  /* ── Collapse / expand toggle ── */
  function toggleStatsPanel(panel, btn) {
    const body = panel.querySelector('.liib-sp-body');
    if (!body) return;
    const isCollapsed = panel.classList.toggle('liib-sp--collapsed');
    body.style.display = isCollapsed ? 'none' : '';
    btn.textContent    = isCollapsed ? '+' : '−';
    btn.setAttribute('aria-label', isCollapsed ? 'Expand applicant insights' : 'Collapse applicant insights');
  }

  function removeInjected() {
    document.getElementById(BADGE_ROW_ID)   && document.getElementById(BADGE_ROW_ID).remove();
    document.getElementById(STATS_PANEL_ID) && document.getElementById(STATS_PANEL_ID).remove();
  }

  /* ══════════════════════════════════════════════════════════
     APPLY BUTTON DIMMER
  ══════════════════════════════════════════════════════════ */
  function dimApplyButton(shouldDim) {
    const applyButtons = findApplyButtons();
    for (const btn of applyButtons) {
      if (shouldDim) {
        btn.setAttribute('data-liib-blocked', 'true');
      } else {
        btn.removeAttribute('data-liib-blocked');
      }
    }
  }

  function findApplyButtons() {
    const results = [];
    // Query all buttons and links, filter by text content
    const candidates = document.querySelectorAll('button, a[role="button"]');
    for (const el of candidates) {
      const txt = el.textContent.trim().toLowerCase();
      if (
        txt === 'apply' ||
        txt === 'easy apply' ||
        /^easy apply/.test(txt) ||
        /^apply$/.test(txt) ||
        /apply now/.test(txt)
      ) {
        results.push(el);
      }
    }
    return results;
  }

  /* ══════════════════════════════════════════════════════════
     FREE SIGNALS (visible without Premium)
  ══════════════════════════════════════════════════════════ */

  /**
   * Search the top of the pane (before "About the job" H2) for
   * free competition signals: applicant count and posting age.
   * Matches by text content only — no class names.
   */
  function extractFreeSignals() {
    try {
      const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document.body;

      // Walk text nodes in the top of the pane, stopping at the "About the job" H2.
      // Only elements whose text mentions applicants / "ago" are inspected.
      const KEY = /applicant|clicked apply|ago\b/i;
      const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
      let applicantsText = null;
      let postedText     = null;
      let lastEl         = null;

      for (let n = walker.nextNode(), seen = 0; n && seen < 1500; n = walker.nextNode(), seen++) {
        if (/about the job/i.test(n.data) && n.parentElement && n.parentElement.closest('h2')) break;
        if (!KEY.test(n.data)) continue;
        const el = n.parentElement;
        if (!el || el === lastEl) continue;
        lastEl = el;
        if (el.children.length > 2) continue;
        const t = el.textContent.trim();
        if (!applicantsText) {
          if (/over\s+\d+\s+applicants/i.test(t))         applicantsText = t.match(/over\s+\d+\s+applicants/i)[0];
          else if (/\d+\s+applicants/i.test(t))            applicantsText = t.match(/\d+\s+applicants/i)[0];
          else if (/be an early applicant/i.test(t))       applicantsText = 'Early applicant';
          else if (/\d+\s+people clicked apply/i.test(t)) applicantsText = t.match(/\d+\s+people clicked apply/i)[0];
        }
        if (!postedText) {
          if (/reposted\s+.+\s+ago/i.test(t))  postedText = t.match(/reposted\s+[\w\s]+ago/i)[0];
          else if (/\d+\s+(day|week|month|hour)s?\s+ago/i.test(t))
            postedText = t.match(/\d+\s+(?:day|week|month|hour)s?\s+ago/i)[0];
        }
        if (applicantsText && postedText) break;
      }

      const result = { applicantsText, postedText };
      log('free signals:', result);
      return (applicantsText || postedText) ? result : null;
    } catch (e) {
      console.warn('[IndustryBadge] extractFreeSignals error:', e);
      return null;
    }
  }

  /* ══════════════════════════════════════════════════════════
     PREMIUM APPLICANT INSIGHTS EXTRACTOR
  ══════════════════════════════════════════════════════════ */

  /**
   * Reads the Premium "See how you compare" section from the DOM.
   * Returns a full record or null if the section hasn't rendered.
   * Never makes any network requests.
   */
  function extractApplicantInsights(companyData) {
    try {
      const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document;

      // Find the "Candidates who clicked apply" H3
      const allH3 = [...pane.querySelectorAll('h3')];
      const clickedH3 = allH3.find(h => /candidates who clicked apply/i.test(h.textContent));
      if (!clickedH3) return null;   // section not rendered yet

      // ── Collect all elements after clickedH3, grouped by next headings ──
      // Build a flat list of siblings/descendants after each H3
      function getTextBlockAfterHeading(h3El) {
        const results = [];
        let el = h3El.nextElementSibling;
        while (el && !el.matches('h2, h3')) {
          results.push(el);
          el = el.nextElementSibling;
        }
        // If nothing found as siblings, walk up and try parent's next siblings
        if (results.length === 0) {
          let parent = h3El.parentElement;
          while (parent && parent !== pane) {
            let sib = parent.nextElementSibling;
            if (sib) {
              if (sib.matches('h2, h3')) break;
              // Collect all leaf text nodes under sib
              results.push(...sib.querySelectorAll('span, p, div'));
              results.push(sib);
              break;
            }
            parent = parent.parentElement;
          }
        }
        return results;
      }

      // ── Total + past day ──
      const countEls = getTextBlockAfterHeading(clickedH3);
      const countText = countEls.map(e => e.textContent).join('\n');
      const totalMatch   = countText.match(/(\d[\d,]*)\s+total/i);
      const pastDayMatch = countText.match(/(\d[\d,]*)\s+in the past day/i);
      if (!totalMatch) return null;  // numbers not rendered yet
      const applicantsTotal   = parseInt(totalMatch[1].replace(/,/g, ''), 10);
      const applicantsPastDay = pastDayMatch ? parseInt(pastDayMatch[1].replace(/,/g, ''), 10) : null;

      // ── Seniority ──
      const seniorityH3 = allH3.find(h => /candidate seniority level/i.test(h.textContent));
      const seniority = [];
      if (seniorityH3) {
        const els = getTextBlockAfterHeading(seniorityH3);
        const text = els.map(e => e.textContent).join('\n');
        for (const m of text.matchAll(/(\d+)%\s+([A-Za-z][A-Za-z\s\-]+?)\s+(?:level\s+)?candidates?/gi)) {
          seniority.push({ label: capitalise(m[2].trim()), percent: parseInt(m[1], 10) });
        }
      }

      // ── Education ──
      const educationH3 = allH3.find(h => /candidate education level/i.test(h.textContent));
      const education = [];
      if (educationH3) {
        const els = getTextBlockAfterHeading(educationH3);
        const text = els.map(e => e.textContent).join('\n');
        for (const m of text.matchAll(/(\d+)%\s+have\s+(?:an?\s+)?(.+)/gi)) {
          let label = m[2].trim();
          const similarToMe = /\(similar to you\)/i.test(label);
          label = label.replace(/\s*\(similar to you\)\s*/i, '').trim();
          education.push({ label: capitalise(label), percent: parseInt(m[1], 10), similarToMe });
        }
      }

      // ── Job metadata ──
      const jobId   = getJobId();
      const titleEl = pane.querySelector('a[href*="/jobs/view/"]');
      const title   = titleEl ? titleEl.textContent.trim() : document.title.split('|')[0].trim();
      const companyLink = pane.querySelector('a[href*="/company/"]');
      const company = companyLink ? companyLink.textContent.trim() : '';
      const cleanUrl = jobId ? `https://www.linkedin.com/jobs/view/${jobId}/` : location.href.split('?')[0];

      return {
        jobId,
        title,
        company,
        industry:         companyData.industry || null,
        size:             companyData.size     || null,
        url:              cleanUrl,
        capturedAt:       new Date().toISOString(),
        applicantsTotal,
        applicantsPastDay,
        seniority,
        education,
      };
    } catch (e) {
      console.warn('[IndustryBadge] extractApplicantInsights error:', e);
      return null;
    }
  }

  /* ══════════════════════════════════════════════════════════
     SAVE INSIGHTS TO chrome.storage.local
  ══════════════════════════════════════════════════════════ */

  /**
   * Save a Premium insights record. Always pushes the current snapshot
   * into history so we can track applicant count growth over time.
   */
  /**
   * Run fn(store) against the applicantInsights object, one call at a time.
   * fn returns { write: bool, value } — the store is written back only when
   * write is true. Queuing stops two read-modify-write cycles (free visit +
   * Premium insights for the same job) from overwriting each other.
   */
  function withInsightsStore(fn) {
    insightsQueue = insightsQueue.then(() => new Promise(resolve => {
      const ls = localStore();
      if (!ls) return resolve(null);
      try {
        ls.get(STORAGE_KEY_INSIGHTS, (r) => {
          let out = null;
          try {
            const store = (r && r[STORAGE_KEY_INSIGHTS]) || {};
            out = fn(store) || null;
            if (out && out.write) {
              ls.set({ [STORAGE_KEY_INSIGHTS]: store }, () => resolve(out.value));
              return;
            }
          } catch (e) {
            console.warn('[IndustryBadge] insights store error:', e);
          }
          resolve(out ? out.value : null);
        });
      } catch (e) {
        resolve(null);
      }
    }));
    return insightsQueue;
  }

  function saveInsights(record) {
    if (!record || !record.jobId) return Promise.resolve(null);
    return withInsightsStore(store => {
      const existing = store[record.jobId];

      if (existing) {
        const changed =
          existing.applicantsTotal   !== record.applicantsTotal   ||
          existing.applicantsPastDay !== record.applicantsPastDay ||
          existing.seniority?.length !== record.seniority?.length ||
          existing.education?.length !== record.education?.length;

        if (!changed) {
          log('saveInsights: no change, skipping', record.jobId);
          return { write: false };
        }

        const history = existing.history || [];
        const { history: _h, ...snapshot } = existing;
        history.push({ ...snapshot, savedAt: existing.capturedAt || existing.visitedAt });
        // Keep the free-visit fields (applicantsPerDay etc.) alongside the Premium data.
        store[record.jobId] = { ...snapshot, ...record, history: history.slice(-HISTORY_MAX) };
      } else {
        store[record.jobId] = { ...record, history: [] };
      }
      log('saveInsights: saved', record.jobId, '— total jobs:', Object.keys(store).length);
      return { write: true };
    });
  }

  /**
   * Save a lightweight free-tier visit record on every job open.
   * Captures clicked-apply count + posted text even without Premium.
   * Always pushes into history so trends are visible.
   */
  function saveFreeVisit(companyData, freeSignals) {
    try {
      const jobId = getJobId();
      if (!jobId) return;
      const pane = document.querySelector('[data-sdui-screen*="JobDetails"]') || document;
      const titleEl    = pane.querySelector('a[href*="/jobs/view/"]');
      const companyLink = pane.querySelector('a[href*="/company/"]');

      const visit = {
        jobId,
        title:            titleEl    ? titleEl.textContent.trim()    : document.title.split('|')[0].trim(),
        company:          companyLink ? companyLink.textContent.trim() : '',
        industry:         companyData.industry || null,
        size:             companyData.size     || null,
        url:              `https://www.linkedin.com/jobs/view/${jobId}/`,
        visitedAt:        new Date().toISOString(),
        clickedApplyFree: freeSignals?.applicantsText || null,
        postedText:       freeSignals?.postedText     || null,
        applicantsPerDay: freeSignals ? estimateDailyRate(freeSignals) : null,
      };

      withInsightsStore(store => {
        const existing = store[jobId] || { history: [] };
        const history  = existing.history || [];
        // Push previous visit into history (preserve Premium data if present)
        const { history: _h, ...snap } = existing;
        if (snap.visitedAt || snap.capturedAt) {
          history.push({ ...snap, savedAt: snap.visitedAt || snap.capturedAt });
        }
        store[jobId] = { ...existing, ...visit, history: history.slice(-HISTORY_MAX) };
        return { write: true };
      });
    } catch (e) {
      console.warn('[IndustryBadge] saveFreeVisit error:', e);
    }
  }

  /** Convert "X days/weeks/hours ago" to approximate number of days. */
  function estimateDailyRate(signals) {
    try {
      if (!signals?.applicantsText || !signals?.postedText) return null;

      // Extract applicant number
      const countMatch = signals.applicantsText.match(/(\d+)/);
      if (!countMatch) return null;
      const count = parseInt(countMatch[1], 10);

      // Parse posted age in days
      const posted = signals.postedText;
      let days = null;
      const m = posted.match(/(\d+)\s+(hour|day|week|month)/i);
      if (m) {
        const n = parseInt(m[1], 10);
        const unit = m[2].toLowerCase();
        if (unit.startsWith('hour'))  days = Math.max(1, Math.round(n / 24));
        else if (unit.startsWith('day'))   days = n;
        else if (unit.startsWith('week'))  days = n * 7;
        else if (unit.startsWith('month')) days = n * 30;
      }
      if (!days || days < 1) return null;
      return Math.round(count / days);
    } catch (e) { return null; }
  }

  /**
   * Build a speed stat string for the badge.
   * If we have prior history: "+N since MMM DD"
   * Else: estimate from free signals and stored data.
   */
  function buildSpeedStat(jobId) {
    if (!jobId) return Promise.resolve(null);
    // Goes through the same queue, so it reads the store after pending saves land.
    return withInsightsStore(store => {
      const rec = store[jobId];
      if (!rec) return { write: false, value: null };

      const history = rec.history || [];
      // Find oldest entry with a Premium applicantsTotal
      const oldest = [...history].reverse().find(h => h.applicantsTotal != null);
      if (oldest && rec.applicantsTotal != null) {
        const diff = rec.applicantsTotal - oldest.applicantsTotal;
        if (diff >= 0) {
          const dateStr = new Date(oldest.savedAt || oldest.capturedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          return { write: false, value: `+${diff} since ${dateStr}` };
        }
      }

      // Fall back to daily rate from stored free signals
      if (rec.applicantsPerDay != null) {
        return { write: false, value: `~${rec.applicantsPerDay}/day` };
      }
      return { write: false, value: null };
    });
  }

  /* ══════════════════════════════════════════════════════════
     RESUME MATCH
  ══════════════════════════════════════════════════════════ */

  /**
   * Returns a match object { pct, tier, have, missing, note, noResume }
   * or resolves with null if matching can't run yet.
   * Reads the job description from the DOM (expanding "… more" if present).
   * Never makes network calls.
   */
  function getResumeMatch(jobId) {
    return new Promise(resolve => {
      try {
        // resumeText is kept in memory (loaded at start, updated via storage.onChanged)
        (() => {
          try {
            if (!resumeText.trim()) {
              // No resume saved — show prompt pill
              return resolve({ pct: null, tier: 'none', have: [], missing: [], note: null, noResume: true });
            }

            const pane = document.querySelector('[data-sdui-screen*="JobDetails"]');
            if (!pane) return resolve(null);

            // Find all H2s in the pane and locate "About the job"
            const h2s = [...pane.querySelectorAll('h2')];
            const about = h2s.find(h => /about the job/i.test(h.textContent));
            if (!about) return resolve(null);

            // Optional: try to expand a "see more" button, but don't depend on it —
            // the full description is already in the DOM as confirmed live.
            expandJobDescription(about).then(() => {
              try {
                // Use a DOM Range to grab exactly the text between the About H2
                // and the next H2 in the pane. This works regardless of wrapper depth.
                const next = h2s[h2s.indexOf(about) + 1];
                const range = document.createRange();
                range.setStartAfter(about);
                if (next) {
                  range.setEndBefore(next);
                } else {
                  range.setEndAfter(pane.lastChild);
                }
                const jobText = range.toString()
                  .replace(/\s+/g, ' ')
                  .replace(/…\s*more$/i, '')
                  .trim();

                if (jobText.length < 200) {
                  log('job text short:', jobText.length);
                  return resolve({ pct: null, tier: 'na', have: [], missing: [], note: null, noResume: false });
                }

                const scored = scoreResume(jobText, resumeText, jobId);
                log('job text length:', jobText.length, 'skills:', scored ? scored.have.concat(scored.missing) : []);
                resolve(scored);
              } catch (e) {
                console.warn('[IndustryBadge] getResumeMatch scoring error:', e);
                resolve(null);
              }
            });
          } catch (e) {
            console.warn('[IndustryBadge] getResumeMatch inner error:', e);
            resolve(null);
          }
        })();
      } catch (e) {
        console.warn('[IndustryBadge] getResumeMatch outer error:', e);
        resolve(null);
      }
    });
  }

  /** Click "… more" inside the About the job section and wait for expansion. */
  function expandJobDescription(aboutH2) {
    return new Promise(resolve => {
      try {
        // Look for a "see more", "show more", "…more" link/button in the section
        const section = aboutH2.closest('section') || aboutH2.parentElement;
        const moreBtn = section
          ? [...section.querySelectorAll('button, a, span')]
              .find(el => /^\s*(see more|show more|\.\.\.more|…more|more)\s*$/i.test(el.textContent))
          : null;
        if (moreBtn) {
          moreBtn.click();
          // Wait a tick for the DOM to expand
          setTimeout(resolve, 300);
        } else {
          resolve();
        }
      } catch (e) { resolve(); }
    });
  }

  /** Score resume against job description using the SKILLS dictionary. */
  function scoreResume(jobText, resumeText, jobId) {
    try {
      if (typeof window.LIIB_SKILLS === 'undefined') return null;

      const jobLower    = jobText.toLowerCase();
      const resumeLower = resumeText.toLowerCase();

      const jobSkills    = [];
      const haveSkills   = [];
      const missingSkills = [];

      for (const [canonical, patterns] of Object.entries(window.LIIB_SKILLS)) {
        const inJob    = patterns.some(p => matchSkill(jobLower,    p));
        const inResume = patterns.some(p => matchSkill(resumeLower, p));
        if (inJob) {
          jobSkills.push(canonical);
          if (inResume) haveSkills.push(canonical);
          else missingSkills.push(canonical);
        }
      }

      if (jobSkills.length < 3) {
        return { pct: null, tier: 'na', have: haveSkills, missing: missingSkills, note: null, noResume: false };
      }

      const pct  = Math.round((haveSkills.length / jobSkills.length) * 100);
      const tier = pct >= 70 ? 'high' : pct >= 40 ? 'mid' : 'low';

      // Years / degree note
      const noteLines = [];
      const yearsMatch = jobText.match(/(\d+)\+?\s+years?\s+(?:of\s+)?(?:experience|exp)/i);
      if (yearsMatch) noteLines.push(`Requires ${yearsMatch[0]}`);
      const degreeMatch = jobText.match(/(?:bachelor|master|phd|doctorate|associate)\s*(?:'s|s)?\s*(?:degree|of|in)?/i);
      if (degreeMatch) noteLines.push(`Degree: ${capitalise(degreeMatch[0].trim())}`);

      // Save match data back to storage
      if (jobId) {
        withInsightsStore(store => {
          if (!store[jobId]) return { write: false };
          const missingStr = missingSkills.join(', ');
          if (store[jobId].matchPct === pct && store[jobId].missingSkills === missingStr) {
            return { write: false };   // unchanged — skip the write
          }
          store[jobId].matchPct      = pct;
          store[jobId].missingSkills = missingStr;
          return { write: true };
        });
      }

      return {
        pct,
        tier,
        have:    haveSkills,
        missing: missingSkills,
        note:    noteLines.join(' | ') || null,
        noResume: false,
      };
    } catch (e) {
      console.warn('[IndustryBadge] scoreResume error:', e);
      return null;
    }
  }

  /**
   * Match a skill pattern against text.
   * Short patterns (≤2 chars like "R") require word-boundary context.
   */
  function matchSkill(text, pattern) {
    const p = pattern.toLowerCase();
    if (p.length <= 2) {
      // Short skill: only match near programming context or as standalone word
      const re = new RegExp(
        `(?:^|[,;/(\\s])${escapeRe(p)}(?=[,;/)\\s]|$)`, 'i'
      );
      return re.test(text);
    }
    const re = new RegExp(`\\b${escapeRe(p)}\\b`, 'i');
    return re.test(text);
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* ══════════════════════════════════════════════════════════
     BOOT
  ══════════════════════════════════════════════════════════ */
  // Guard against double-injection if the script somehow runs twice
  if (!window.__liibInitialised) {
    window.__liibInitialised = true;
    init();
  }

  /**
   * Debug helper — call window.liibDiag() from DevTools console to dump
   * exactly what the script sees on the current page.
   */
  window.liibDiag = function() {
    console.group('[LIIB] Diagnostic report');
    console.log('URL:', location.href);
    console.log('isJobPage:', /linkedin\.com\/jobs\//i.test(location.href) && /currentJobId=/i.test(location.href));

    // Report data-sdui-screen elements (key stable hook)
    const sduiEls = [...document.querySelectorAll('[data-sdui-screen]')].map(el => ({
      screen: el.getAttribute('data-sdui-screen'),
      tag: el.tagName,
      firstHeading: el.querySelector('h1,h2,h3') ? el.querySelector('h1,h2,h3').textContent.trim().slice(0, 60) : 'none',
    }));
    console.log('data-sdui-screen elements:', sduiEls);

    // Report all headings
    const headingEls = [...document.querySelectorAll('h1, h2')].map(h => ({
      tag: h.tagName,
      text: h.textContent.trim().slice(0, 60),
      dataTestid: h.getAttribute('data-testid') || h.closest('[data-testid]')?.getAttribute('data-testid') || '',
      parentTag: h.parentElement ? h.parentElement.tagName : '',
    }));
    console.log('All h1/h2 elements:', headingEls);

    const companySelectors = [
      '[class*="jobs-unified-top-card"]',
      '[class*="job-details-jobs-unified-top-card"]',
      '[class*="job-details-top-card"]',
      '[class*="job-details"]',
      '[class*="jobs-details"]',
      '[class*="top-card-layout"]',
      '[class*="jobs-search__job-details"]',
      '[class*="jobs-company"]',
      '[class*="company-details"]',
      '[class*="job-details-about-company"]',
      '[class*="about-the-company"]',
      '[class*="jobs-about-company"]',
      '[class*="topcard__flavor"]',
      '[class*="job-details-module"]',
    ];
    const hits = companySelectors
      .map(sel => ({ sel, el: document.querySelector(sel) }))
      .filter(x => x.el)
      .map(x => ({ sel: x.sel, text: x.el.textContent.trim().slice(0, 120) }));
    console.log('Company section selector hits:', hits);

    // Log all "about the company" headings
    const hdgs = [...document.querySelectorAll('h2,h3,h4,h5,[role="heading"]')]
      .filter(h => /about the company/i.test(h.textContent))
      .map(h => ({ text: h.textContent.trim(), parentClass: h.parentElement ? h.parentElement.className.slice(0, 80) : '' }));
    console.log('"About the company" headings found:', hdgs);

    console.groupEnd();
  };
})();
