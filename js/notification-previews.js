// Anteprime delle notifiche (4.1, come `NotificationViews.swift` dell'app): una notifica finta con
// l'icona di BCW, su uno sfondo sfumato nei colori del tema come una schermata di blocco. Servono in
// Impostazioni › Notifiche › Promemoria e nell'introduzione. Una notifica di un tipo spento resta,
// sbiadita e in grigio: si capisce cosa si perde. Titolo e testo che cambiano (es. con "Nascondi i
// dettagli") hanno una chiave per il testo, così il nuovo compare in dissolvenza.

import { ICON_BAR_PATH, ICON_TEXT_PATH } from './app-icon.js';
import { News } from './news.js';
import { Reminders } from './reminders.js';
import { esc } from './util.js';

/** L'icona di BCW nei colori del tema (come l'icona dell'app: contenitore primario, scritta e barra). */
const APP_ICON = '<svg class="notif-icon" viewBox="-512 -512 1024 1024" aria-hidden="true">'
  + '<rect x="-512" y="-512" width="1024" height="1024" rx="232" style="fill:var(--primary-container)"/>'
  + `<path style="fill:var(--on-surface)" d="${ICON_TEXT_PATH}"/><path style="fill:var(--brand)" d="${ICON_BAR_PATH}"/></svg>`;

/** Chiave breve per un testo: cambia il testo, cambia il nodo (e il nuovo compare in dissolvenza). */
function textKey(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

/** Una notifica finta: titolo su una riga, ora a destra e testo su al più due righe. */
export function notificationMock({ title, message, time = 'ora', on = true }) {
  return `<div class="notif-mock${on ? '' : ' off'}">${APP_ICON}<div class="notif-text">`
    + `<div class="notif-head"><strong data-key="t-${textKey(title)}">${esc(title)}</strong><span class="notif-time" data-key="h-${textKey(time)}">${esc(time)}</span></div>`
    + `<p data-key="m-${textKey(message)}">${esc(message)}</p></div></div>`;
}

/** Lo sfondo delle anteprime, con le notifiche una sotto l'altra. */
export function notificationBackdrop(mocks) {
  return `<div class="notif-backdrop" role="group" aria-label="Anteprima delle notifiche">${mocks.join('')}</div>`;
}

/** Anteprima del promemoria della sera prima, all'orario scelto e con o senza dettagli. */
export function reminderPreview({ hour, enabled, hidingDetails }) {
  const { title, body } = Reminders.sample(hidingDetails);
  return notificationBackdrop([notificationMock({ title, message: body, time: `${hour}:00`, on: enabled })]);
}

/** Anteprima delle novità e del promemoria (introduzione): tre notifiche, spente se il loro tipo è spento. */
export function notificationsOverviewPreview({ news, reminders, hidingDetails, reminderHour = 18 }) {
  const grade = News.sample('grades', hidingDetails);
  const notice = News.sample('notices', hidingDetails);
  const reminder = Reminders.sample(hidingDetails, { short: true });
  return notificationBackdrop([
    notificationMock({ title: grade.title, message: grade.body, on: news }),
    notificationMock({ title: notice.title, message: notice.body, time: '5 min fa', on: news }),
    notificationMock({ title: reminder.title, message: reminder.body, time: `${reminderHour}:00`, on: reminders }),
  ]);
}

/** Anteprima di "Scegli le novità" (introduzione): un voto e una comunicazione, spenti se il loro tipo è spento. */
export function newsPreview({ grades, notices, hidingDetails }) {
  const grade = News.sample('grades', hidingDetails);
  const notice = News.sample('notices', hidingDetails);
  return notificationBackdrop([
    notificationMock({ title: grade.title, message: grade.body, on: grades }),
    notificationMock({ title: notice.title, message: notice.body, time: '5 min fa', on: notices }),
  ]);
}
