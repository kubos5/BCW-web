// Service worker: rende BCW installabile e la apre anche offline.
// I dati del registro sono salvati a parte (IndexedDB) dall'app stessa.

const VERSION = 'bcw-v24';
// La libreria di Gemma (`js/smart/engine/gemma-worker.js`), che arriva da jsDelivr: a versione fissa, quindi basta
// scaricarla una volta e resta anche aggiornando BCW. Così il modello risponde anche offline.
const GEMMA = 'bcw-gemma-0.21.0';
const GEMMA_FROM = 'https://cdn.jsdelivr.net/npm/@litert';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'config.json',
  'css/bcw.css',
  'fonts/GoogleSansFlex-latin-wght-ROND.woff2',
  'logo/bcw-logo.svg',
  'icons/favicon.svg',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'js/app.js',
  'js/api.js',
  'js/app-icon.js',
  'js/calendar-bar.js',
  'js/calendar-export.js',
  'js/class-timetable.js',
  'js/cloud.js',
  'js/charts.js',
  'js/components.js',
  'js/date-picker.js',
  'js/debug.js',
  'js/demo.js',
  'js/dom.js',
  'js/edition.js',
  'js/gradebook.js',
  'js/icons.js',
  'js/keyboard.js',
  'js/lock.js',
  'js/logo.js',
  'js/models.js',
  'js/news.js',
  'js/notification-previews.js',
  'js/office.js',
  'js/office-legacy.js',
  'js/onboarding.js',
  'js/plus.js',
  'js/plus-keys.js',
  'js/plus-state.js',
  'js/updates.js',
  'js/shapes.js',
  'js/sidebar.js',
  'js/theme.js',
  'js/theme-boot.js',
  'js/vendor/material-color-utilities.js',
  'js/timetable.js',
  'js/pdf.js',
  'js/prefs.js',
  'js/reminders.js',
  'js/store.js',
  'js/support.js',
  'js/util.js',
  'js/viewer.js',
  'js/views/index.js',
  'js/views/sections-meta.js',
  'js/views/dashboard.js',
  'js/views/timetable.js',
  'js/views/timetable-sheets.js',
  'js/views/grades.js',
  'js/views/you.js',
  'js/views/plus.js',
  'js/views/noticeboard.js',
  'js/views/sections.js',
  'js/views/search.js',
  'js/views/settings.js',
  'js/views/login.js',
  'js/views/justification.js',
  'js/views/debug-menu.js',
  'js/smart/agenda.js',
  'js/smart/effective.js',
  'js/smart/event-reader.js',
  'js/smart/evidence.js',
  'js/smart/forecast.js',
  'js/smart/inflate.js',
  'js/smart/model.js',
  'js/smart/names.js',
  'js/smart/notice-reader.js',
  'js/smart/notices.js',
  'js/smart/pdf-text.js',
  'js/smart/query.js',
  'js/smart/search.js',
  'js/smart/study.js',
  'js/smart/subjects.js',
  'js/smart/summary.js',
  'js/smart/text.js',
  'js/smart/topic.js',
  'js/smart/engine/assistant.js',
  'js/smart/engine/cloud.js',
  'js/smart/engine/text-hash.js',
  'js/smart/engine/gemma-worker.js',
  'js/smart/engine/gemma.js',
  'js/smart/engine/power.js',
  'js/smart/engine/prompts.js',
  'js/smart/engine/readings.js',
  'js/smart/engine/sha256.js',
  'js/smart/engine/tuning.js',
  'js/views/shortcuts.js',
  'js/views/sidebar-settings.js',
  'js/views/smart.js',
  'js/views/smart-settings.js',
  'js/views/smart-previews.js',
  'js/views/subject-names.js',
  'js/views/debug-model.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== GEMMA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request, name) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    const copy = response.clone();
    caches.open(name).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Le richieste al registro non passano mai dalla cache del service worker.
  if (request.method !== 'GET' || url.pathname.includes('/api/')) return;

  if (url.origin === location.origin) {
    // Prima la rete (così gli aggiornamenti arrivano subito), poi la copia salvata.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }).then((r) => r ?? caches.match('index.html'))),
    );
    return;
  }

  if (url.href.startsWith(GEMMA_FROM)) event.respondWith(cacheFirst(request, GEMMA));
  // Font di Google: dalla cache se presenti.
  else if (url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) event.respondWith(cacheFirst(request, VERSION));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const client = clients.find((c) => 'focus' in c);
      if (client) return client.focus();
      return self.clients.openWindow('./#/dashboard');
    }),
  );
});
