/**
 * LinkedIn Instant Industry Badge — background.js (MV3 service worker)
 * Listens for internal messages from content scripts and handles tasks
 * that require extension-level APIs (e.g. opening the options page).
 */

'use strict';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'LIIB_OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
  }
  // return false — no async response needed
  return false;
});
