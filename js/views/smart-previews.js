// Le anteprime delle funzioni intelligenti nell'introduzione e nelle Impostazioni (4.2, come in BCW per Android): avvisi finti di
// domani letti dalle regole vere di BCW, disegnati come nella Dashboard. Mostrano ciò che farebbe davvero.

import { agendaEventRow, statusChip } from '../components.js';
import { icon } from '../icons.js';
import { parseAgendaEvent, parseSubject } from '../models.js';
import { readAgenda, smartContext } from '../smart/agenda.js';
import { daySummary } from '../smart/summary.js';
import { addDays, dayKey, esc, startOfDay } from '../util.js';
import { smartQuestion, summaryCard } from './smart.js';

const subjects = [['Storia', 'Conti Laura'], ['Italiano', 'Verdi Marco']]
  .map(([description, teacherName], order) => parseSubject({ id: order + 1, description, order, teachers: [{ teacherName }] }));

function sample(evtId, notes, authorName) {
  const day = dayKey(addDays(startOfDay(new Date()), 1));
  return { ...parseAgendaEvent({ evtId, evtCode: 'AGNT', evtDatetimeBegin: `${day}T09:00:00`, evtDatetimeEnd: `${day}T10:00:00`, notes, authorName }), kind: 'event' };
}

/** Una prova segnata come evento, senza la materia: la capiscono le regole. */
const hidden = () => sample(-1, 'Interrogo sul Risorgimento', 'Conti Laura');
/** Qui le regole chiedono; un modello risponde da solo. */
const unclear = () => sample(-2, 'Orale sui Promessi sposi, ultimi quattro', 'Verdi Marco');

const read = (event, guess = null) => readAgenda([event], smartContext({ subjects, guesses: guess ? new Map([[event.id, guess]]) : new Map() }))[0];

/** Lo sfondo delle anteprime delle notifiche con dentro pezzi veri di BCW: si guardano e basta. */
const backdrop = (label, parts) => `<div class="notif-backdrop" role="img" aria-label="${esc(label)}"><div class="smart-preview" inert>${parts.join('')}</div></div>`;
const label = (text, iconName = null) => `<span class="smart-preview-label" data-key="l-${iconName}">${iconName ? icon(iconName) : ''}<span>${esc(text)}</span></span>`;
/** Un evento come nella Dashboard; letto in modo diverso compare in dissolvenza. */
const eventCard = (event, key) => `<div class="smart-preview-event" data-key="${key}"><div data-key="${key}-${event.kind}-${!!event.smart?.question}">${agendaEventRow(event, { scope: key, extra: smartQuestion(event) })}</div></div>`;

/** Un avviso com'è sul registro e come diventa in BCW, con il riassunto della giornata: cambia con gli interruttori. */
export function smartReadingPreview({ events, summary }) {
  const raw = hidden();
  const event = read(raw);
  return backdrop(`Anteprima: il docente scrive "${raw.notes}" in un evento e BCW lo mostra come verifica di storia`, [
    label('Sul registro'), eventCard(raw, 'pv-raw'), label('In BCW', 'sparkles'),
    `<div class="smart-preview-summary ${events && summary ? '' : 'off'}">${summaryCard(daySummary({ day: event.day, events: [event] }))}</div>`,
    eventCard(events ? event : raw, 'pv-bcw'),
  ]);
}

/** Lo stesso avviso poco chiaro letto dalle sole regole, che chiedono, e da un modello, che lo capisce. */
export function modelReadingPreview(withModel) {
  return backdrop(`Anteprima di un avviso poco chiaro: ${withModel ? 'il modello capisce che è una verifica' : 'con le sole regole BCW ti chiede se è una verifica'}`, [
    withModel ? label('Con un modello capisce da sola', 'sparkles') : label('Con le sole regole, se ha un dubbio chiede', 'tune'),
    eventCard(read(unclear(), withModel ? 'test' : null), 'pv-model'),
  ]);
}

/** Dove un modello aggiunge qualcosa alle regole. */
const MODEL_EXTRAS = [['Avvisi ambigui', 'test'], ['Ricerca estesa', 'search'], ['Orario preciso', 'timetable'], ['Nomi più corti', 'library']];
export const modelExtras = () => `<div class="model-extras">${MODEL_EXTRAS.map(([text, iconName]) => statusChip(text, iconName)).join('')}</div>`;
