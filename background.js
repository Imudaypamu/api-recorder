/* API Recorder - service worker: the toolbar button opens the standalone HAR viewer. */
'use strict';
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('pages/panel.html?viewer=1') }));
