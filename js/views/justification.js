// Giustificazione online di un'assenza, un ritardo o un'uscita, da un account genitore (4.1, come
// `JustificationSheet` dell'app, richiesta dell'utente): motivo tra quelli della scuola, motivazione,
// per le assenze fino a quando, per ritardi e uscite l'orario (e chi accompagna, per le uscite) e le
// altre informazioni che la scuola chiede. Dopo l'invio l'evento resta "in approvazione" finché la
// scuola non lo approva. Configurazione e invio in `models.js` (`parseJustificationConfig`).

import { icon } from '../icons.js';
import { absenceRow, listGroup, segCell, select, spinner, toggle } from '../components.js';
import { justificationType } from '../models.js';
import { loginErrorBox } from '../support.js';
import { TimeOfDay } from '../timetable.js';
import { addDays, dayKey, esc, fmt, startOfDay } from '../util.js';

const field = (label, control) => `<div class="field"><span class="field-label">${esc(label)}</span>${control}</div>`;

/** "08:40" → minuti dalla mezzanotte. */
function minutesOf(time) {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Per le assenze, fino a quando: dal giorno dell'evento, al massimo per i giorni che la scuola
 * consente e non oltre oggi.
 */
function endRange(event, config) {
  const start = startOfDay(event.date);
  const today = startOfDay(new Date());
  const limit = addDays(start, config.maxPeriodDays - 1);
  const last = limit < today ? limit : today;
  return { min: start, max: last > start ? last : start };
}

function sheetState(ctx, id) {
  return ctx.state(`sheet:${id}`, {});
}

export function justificationSheet(ctx, event, config) {
  const id = `justify-${event.id}`;
  return {
    id,
    // La configurazione è della scuola dell'account: cambiando account il foglio si chiude.
    closesOnSessionChange: true,
    event,
    config,
    render: (ctx) => {
      const s = ctx.state(`sheet:${id}`, {
        causal: '', reason: '', end: startOfDay(event.date), pickup: '', otherInfo: [], sending: false, error: null,
        minutes: minutesOf(event.time) ?? (event.kind === 'earlyExit' ? 12 * 60 : 8 * 60 + 30),
      });
      const canSend = s.causal && s.reason.trim() && !s.sending;
      const causals = [['', 'Scegli un motivo'], ...config.causals.map((c) => [c.code, c.title])];
      const fields = [field('Motivo', select(causals, s.causal, 'justify-causal', { label: 'Motivo', params: { sheet: id } }))];
      if (event.kind === 'absence') {
        fields.push(`<div class="field-row">${field('Dal', `<span class="field-value">${esc(fmt.longDay(event.date))}</span>`)}
          ${field('Al', `<button class="date-field" data-action="justify-end" data-sheet="${id}" aria-label="Al: ${esc(fmt.longDay(s.end))}">${icon('calendarMonth', { cls: 'small' })}<span>${esc(fmt.longDay(s.end))}</span></button>`)}</div>`);
      } else {
        const label = event.kind === 'earlyExit' ? 'Orario di uscita' : 'Orario di entrata';
        fields.push(field(label, `<input class="text-input time" type="time" value="${TimeOfDay.string(s.minutes)}" data-change="justify-time" data-sheet="${id}" aria-label="${label}">`));
      }
      if (event.kind === 'earlyExit') {
        fields.push(field('Chi accompagna (facoltativo)', `<input class="text-input" type="text" autocomplete="name" placeholder="Nome e cognome" value="${esc(s.pickup)}" data-input="justify-field" data-sheet="${id}" data-field="pickup">`));
      }
      fields.push(field('Motivazione', `<textarea class="text-input" rows="3" placeholder="Per esempio: visita medica" data-input="justify-field" data-sheet="${id}" data-field="reason">${esc(s.reason)}</textarea>`));
      const other = config.otherInfo.length
        ? listGroup(config.otherInfo.map((info) => `<label class="list-item form-row toggle-row"><span class="li-text"><strong>${esc(info.title)}</strong></span>${toggle(s.otherInfo.includes(info.id), 'justify-info', { label: info.title, params: { sheet: id, info: info.id } })}</label>`), { header: 'Altre informazioni' })
        : '';
      return {
        title: 'Giustifica',
        size: 'medium',
        trailing: `<button class="btn filled xs" data-action="justify-send" data-sheet="${id}"${canSend ? '' : ' disabled'}>${s.sending ? spinner() : 'Invia'}</button>`,
        body: `<div class="stack gap-20 sheet-pad justify-sheet">
          ${listGroup([segCell(absenceRow(event))])}
          <div class="stack gap-14">${fields.join('')}</div>
          ${other}
          ${s.error ? loginErrorBox(s.error) : ''}
          <p class="row-caption justify-note">La giustificazione va alla scuola, anche su Classeviva: finché non la approva l'evento resta «in approvazione».</p>
        </div>`,
      };
    },
    onClose: () => ctx.app.viewState.delete(`sheet:${id}`),
  };
}

/** Il foglio aperto, se è quello di una giustificazione (per le azioni). */
function openSheet(ctx, id) {
  const sheet = ctx.app.sheet;
  return sheet?.id === id ? sheet : null;
}

export const justificationActions = {
  'justify-causal': (ctx, el) => { sheetState(ctx, el.dataset.sheet).causal = el.value; },
  'justify-field': (ctx, el) => { sheetState(ctx, el.dataset.sheet)[el.dataset.field] = el.value; },
  'justify-time': (ctx, el) => {
    const minutes = minutesOf(el.value);
    if (minutes != null) sheetState(ctx, el.dataset.sheet).minutes = minutes;
  },
  'justify-info': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet);
    const info = Number(el.dataset.info);
    s.otherInfo = el.checked ? [...new Set([...s.otherInfo, info])] : s.otherInfo.filter((x) => x !== info);
  },
  'justify-end': (ctx, el) => {
    const sheet = openSheet(ctx, el.dataset.sheet);
    if (!sheet) return;
    const s = sheetState(ctx, sheet.id);
    const { min, max } = endRange(sheet.event, sheet.config);
    ctx.openDatePicker({ selection: s.end, min, max, onPick: (day) => { s.end = startOfDay(day); } });
  },
  'justify-send': async (ctx, el) => {
    const sheet = openSheet(ctx, el.dataset.sheet);
    if (!sheet) return;
    const s = sheetState(ctx, sheet.id);
    const reason = s.reason.trim();
    if (!s.causal || !reason || s.sending) return;
    const event = sheet.event;
    const type = justificationType(event);
    const day = dayKey(event.date);
    // I campi vuoti non si mandano (come l'app).
    const request = {
      evtType: type,
      causalCode: s.causal,
      dateStart: day,
      dateEnd: type === 0 ? dayKey(s.end) : day,
      ...(type === 0 ? {} : { time: TimeOfDay.string(s.minutes) }),
      reason,
      ...(type === 2 && s.pickup.trim() ? { pickup: s.pickup.trim() } : {}),
      ...(event.hour > 0 ? { hPos: event.hour } : {}),
      otherInfo: [...s.otherInfo].sort((a, b) => a - b).map((id) => ({ id })),
    };
    s.sending = true;
    s.error = null;
    ctx.update();
    try {
      await ctx.model.justify(request);
      s.sending = false;
      if (ctx.app.sheet === sheet) ctx.closeSheet();
      ctx.toast('Giustificazione inviata: ora la scuola deve approvarla', 'checkCircle');
    } catch (error) {
      s.sending = false;
      s.error = error.message;
    }
  },
};
