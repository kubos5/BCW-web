// Fogli dell'Orario: dettaglio di un evento (note, file e verifiche per un giorno o per ogni
// settimana), editor, colori e palette, "Colora una giornata", generatore della bozza dalle
// lezioni registrate e verifiche nascoste con le regole per nasconderle in automatico.

import {
  emptyState, select, segmented, smartMark, stepper, toggle, pill, listGroup, listItem, button, filterChip, iconButton, loadingIndicator, collapsible, chevron,
} from '../components.js';
import { icon } from '../icons.js';
import { shape } from '../shapes.js';
import { data } from '../dom.js';
import { effectiveSubjects } from '../smart/effective.js';
import { capFirst, esc, fmt, isToday, isTomorrow, startOfDay, addDays, plural } from '../util.js';
import {
  PASTEL_ID, TimeOfDay, Weekday, builtInPalettes, cloneEntry, colorDescription, defaultColor,
  displayTitle, duration, dynamicHex, entryColor, generateEntries, generationRange, hexString, isAutoAligned, isBreak,
  isBuiltInPalette, makeEntry, matchKey, newID, normalized, order, paletteColor, paletteSamples, parseHex, rulesCount,
  noRules, seriesPositions, subjectTint, timeRange, matchTests, fileExtension, LiveActivityChoice, shiftedEntry,
  timetableBreaks, timetableLayout,
} from '../timetable.js';
import { classTimetableEntries } from '../class-timetable.js';
import { smartQuestion } from './smart.js';
import { pauseReason } from './smart-settings.js';
import { registerTestRow } from './timetable.js';

let sheetCounter = 0;
const nextID = (name) => `${name}-${++sheetCounter}`;

/** Stato di un foglio, cancellato alla chiusura. */
function sheetState(ctx, id, init) {
  return ctx.state(`sheet:${id}`, init);
}

function forget(ctx, id) { ctx.app.viewState.delete(`sheet:${id}`); }

const section = (rows, options) => listGroup(rows, options);
const field = (label, control) => `<label class="field"><span class="field-label">${esc(label)}</span>${control}</label>`;
const formRow = (label, control, { iconName } = {}) => `<div class="list-item form-row">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}</strong></span>${control}</div>`;
const toggleRow = (label, checked, action, { iconName, params = {}, subtitle = '' } = {}) =>
  `<label class="list-item form-row toggle-row${subtitle ? ' multiline' : ''}">${iconName ? `<span class="form-icon">${icon(iconName)}</span>` : ''}<span class="li-text"><strong>${esc(label)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</span>${toggle(checked, action, { label }).replace(`data-change="${action}"`, `data-change="${action}"${data(params)}`)}</label>`;
const timeInput = (value, action, params = {}) => `<input class="text-input time" type="time" step="300" value="${TimeOfDay.string(Math.min(value, 1439))}" data-change="${action}"${data(params)}>`;

function swatch(color, { selected = false, action, params = {}, label = '', context = '', size = 36 } = {}) {
  return `<button class="swatch ${selected ? 'selected' : ''}" style="--swatch:${color};--size:${size}px" data-action="${action}"${data(params)}${context}
    aria-label="${esc(label)}" title="${esc(label)}">${selected ? icon('check') : ''}</button>`;
}

function paletteStrip(palette, count = 12) {
  if (palette.id === PASTEL_ID) return `<span class="palette-strip gapped">${palette.colors.map((_, i) => `<i style="background:${subjectTint(i)}"></i>`).join('')}</span>`;
  if (palette.isGradient && palette.colors.length > 1) {
    return `<span class="palette-strip">${paletteSamples(palette, count).map((c) => `<i style="background:${dynamicHex(c)}"></i>`).join('')}</span>`;
  }
  return `<span class="palette-strip gapped">${palette.colors.map((c) => `<i style="background:${dynamicHex(c)}"></i>`).join('')}</span>`;
}

function formatBytes(n) {
  if (n < 1000) return `${n} byte`;
  if (n < 1_000_000) return `${Math.round(n / 1000)} KB`;
  return `${(n / 1_000_000).toFixed(1).replace('.', ',')} MB`;
}

function attachmentIcon(name) {
  const ext = fileExtension(name).toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'heic', 'webp'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'fileText';
  if (['mp3', 'm4a', 'wav', 'mp4', 'mov'].includes(ext)) return 'film';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext)) return 'presentation';
  if (['xls', 'xlsx', 'numbers', 'csv', 'ods'].includes(ext)) return 'table';
  if (['txt', 'rtf', 'doc', 'docx', 'pages', 'md'].includes(ext)) return 'fileText';
  return 'file';
}

// MARK: - Eliminazione

export function deleteEntryDialog(ctx, entry, after) {
  const store = ctx.model.timetable;
  const others = store.sameNameEntries(entry);
  const title = displayTitle(entry);
  const actions = [{ label: 'Elimina solo questo', destructive: true, run: () => { store.delete([entry.id]); after?.(); } }];
  if (others.length) {
    actions.push({ label: `Elimina tutti gli eventi «${title}» (${others.length + 1})`, destructive: true, run: () => { store.delete([entry.id, ...others.map((e) => e.id)]); after?.(); } });
  }
  actions.push({ label: 'Annulla', cancel: true });
  ctx.confirm({ title: `Eliminare «${title}»?`, actions });
}

// MARK: - Dettaglio dell'evento

export function detailSheet(ctx, entryID, day) {
  const id = nextID('tt-detail');
  const store = ctx.model.timetable;
  const entry = store.entry(entryID);
  sheetState(ctx, id, () => ({ entryID, day: startOfDay(day), original: entry ? cloneEntry(entry) : null }));
  return {
    id,
    onClose: () => forget(ctx, id),
    render: (c) => renderDetail(c, id),
  };
}

function renderDetail(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const entry = store.entry(s.entryID);
  if (!entry) return { title: 'Evento', size: 'large', body: emptyState('Evento eliminato', 'calendarMinus') };
  const day = s.day;
  const isDraft = store.isDraftEntry(entry.id);
  const others = isDraft ? [] : store.sameNameEntries(entry);
  const title = displayTitle(entry);
  const tint = entryColor(entry, store);
  const weekdayLower = Weekday.lower(entry.weekday);
  const people = [entry.teacher, entry.room ? `Aula ${entry.room}` : ''].filter(Boolean);
  const header = `<div class="tt-detail-head" style="--tint:${tint}"><span class="tt-bar"></span><div class="grow">
    <h2>${esc(title)}</h2>
    <p>${esc(fmt.longDay(day))} · ${timeRange(entry)}</p>
    <p class="secondary">Ogni ${esc(weekdayLower)} · ${esc(TimeOfDay.duration(duration(entry)))}${isBreak(entry) ? ' · Intervallo' : ''}</p>
    ${people.length ? `<p class="secondary">${esc(people.join(' · '))}</p>` : ''}
    ${others.length ? `<p class="row-caption">${others.length === 1 ? `C'è un altro evento «${esc(title)}» nell'orario.` : `Ci sono altri ${others.length} eventi «${esc(title)}» nell'orario.`}</p>` : ''}</div></div>`;

  const trailing = `${isDraft ? '' : `<button class="icon-btn" data-action="tt-detail-edit" data-sheet="${id}" aria-label="Modifica" title="Modifica">${icon('edit')}</button>`}
    <button class="btn filled xs" data-action="tt-detail-finish" data-sheet="${id}">${icon('check')}<span>Fine</span></button>`;
  const leading = `<button class="icon-btn" data-action="tt-detail-finish" data-sheet="${id}" aria-label="Chiudi" title="Chiudi">${icon('x')}</button>`;

  if (isDraft) {
    return {
      title, size: 'large', leading, trailing,
      body: `<div class="sheet-pad stack gap-16">${header}<div class="tt-draft-note">${icon('wand')}<p>Questo evento fa parte della bozza generata dalle lezioni registrate. Applica la bozza per modificarlo o aggiungere note e file.</p></div></div>`,
    };
  }

  const occurrence = store.occurrence(entry.id, day);
  let tests = '';
  if (!isBreak(entry)) {
    const all = ctx.model.events(day).filter((e) => e.kind === 'test');
    const { matched } = matchTests(all, store.entriesOn(day));
    const mine = matched.get(entry.id) ?? [];
    const visible = mine.filter((t) => !store.hiddenReason(t, false));
    const hidden = mine.filter((t) => store.hiddenReason(t, false));
    const dayLabel = isToday(day) ? 'Verifica oggi' : isTomorrow(day) ? 'Verifica domani' : `Verifica il ${fmt.dayMonth(day)}`;
    const footer = [];
    if (visible.length) footer.push("Le verifiche segnate dai docenti su Classeviva compaiono da sole. Se sono sbagliate puoi nasconderle dall'orario.");
    else if (hidden.length) footer.push("Le verifiche di Classeviva di questo giorno sono nascoste (le trovi anche in Verifiche nascoste, nel menu dell'orario).");
    else footer.push('Le verifiche segnate dai docenti su Classeviva compaiono da sole; qui puoi segnarne altre a mano.');
    if (entry.isWeeklyTest && occurrence.isTest === false) footer.push('Solo per questo giorno hai tolto la verifica settimanale.');
    tests = section([
      ...visible.map((t) => `<div class="list-item">${registerTestRow(store, t)}</div>`),
      ...hidden.map((t) => `<div class="list-item">${registerTestRow(store, t, { hidden: true })}</div>`),
      toggleRow(dayLabel, store.isManualTest(entry, day), 'tt-detail-test', { iconName: 'test', params: { sheet: id, scope: 'day' } }),
      toggleRow(`Verifica ogni ${weekdayLower}`, entry.isWeeklyTest, 'tt-detail-test', { iconName: 'repeat', params: { sheet: id, scope: 'week' } }),
    ], { header: 'Verifiche', footer: footer.join(' ') });
  }

  const attachments = (list, scope) => list.map((a) => `<div class="list-item tt-attachment" data-context="tt-attachment"${data({ sheet: id, att: a.id, scope })}>
    <button class="tt-attachment-open" data-action="tt-att-open"${data({ sheet: id, att: a.id, scope })}><span class="form-icon">${icon(attachmentIcon(a.name))}</span>
    <span class="li-text"><strong>${esc(a.name)}</strong><small>${esc(formatBytes(a.size))}</small></span></button>
    ${iconButton('download', { action: 'tt-att-open', params: { sheet: id, att: a.id, scope }, label: 'Apri' })}
    ${iconButton('trash', { action: 'tt-att-remove', params: { sheet: id, att: a.id, scope }, label: 'Rimuovi', cls: 'danger' })}</div>`).join('');
  const attachButton = (scope) => `<button class="list-item form-button" data-action="tt-att-menu"${data({ sheet: id, scope })}><span class="form-icon">${icon('paperclip')}</span><span class="li-text"><strong>Allega un file</strong></span></button>`;
  const fileInputs = (scope) => `<input type="file" multiple hidden id="${id}-${scope}-file" data-change="tt-att-files"${data({ sheet: id, scope })}>
    <input type="file" multiple accept="image/*" hidden id="${id}-${scope}-photo" data-change="tt-att-files"${data({ sheet: id, scope, photo: 1 })}>`;

  const daySection = section([
    `<div class="list-item note-item"><textarea class="text-input" rows="2" placeholder="Nota solo per questo giorno" data-input="tt-detail-note"${data({ sheet: id, scope: 'day' })}>${esc(occurrence.note)}</textarea></div>`,
    attachments(occurrence.attachments, 'day'),
    attachButton('day'),
  ], { header: fmt.longDay(day) }) + fileInputs('day');
  const weekSection = section([
    `<div class="list-item note-item"><textarea class="text-input" rows="2" placeholder="Nota per ogni settimana" data-input="tt-detail-note"${data({ sheet: id, scope: 'week' })}>${esc(entry.note)}</textarea></div>`,
    attachments(entry.attachments, 'week'),
    attachButton('week'),
  ], {
    header: `Ogni ${weekdayLower}`,
    footer: others.length ? `Premendo Fine potrai applicare nota, file e verifica di ogni settimana anche agli altri eventi «${title}».` : null,
  }) + fileInputs('week');

  return { title, size: 'large', leading, trailing, locked: true, body: `<div class="sheet-pad stack gap-16">${header}${tests}${daySection}${weekSection}</div>` };
}

function detailContext(ctx, el) {
  const s = sheetState(ctx, el.dataset.sheet, {});
  const store = ctx.model.timetable;
  const entry = store.entry(s.entryID);
  return { s, store, entry, scope: el.dataset.scope === 'day' ? { day: s.day } : 'everyWeek' };
}

function finishDetail(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const entry = store.entry(s.entryID);
  const close = () => ctx.closeSheet();
  if (!entry || !s.original || store.isDraftEntry(entry.id)) {
    close();
    return;
  }
  const original = s.original;
  const ids = (list) => list.map((a) => a.id).join('|');
  const changed = original.note !== entry.note || original.isWeeklyTest !== entry.isWeeklyTest || ids(original.attachments) !== ids(entry.attachments);
  const others = store.sameNameEntries(entry);
  if (!changed || !others.length) {
    close();
    return;
  }
  const title = displayTitle(entry);
  ctx.confirm({
    title: `Applicare le modifiche anche agli altri eventi «${title}»?`,
    message: 'Nota, file e verifica di ogni settimana verranno aggiornati in tutti gli eventi con lo stesso nome. Le modifiche dei singoli giorni restano solo a questo evento.',
    actions: [
      { label: `Applica a tutti (${others.length + 1})`, run: () => {
        if (original.note !== entry.note) store.setNote(entry.note, entry, 'allSameName');
        if (original.isWeeklyTest !== entry.isWeeklyTest) store.setTest(entry.isWeeklyTest, entry, 'allSameName');
        const before = new Set(original.attachments.map((a) => a.id));
        const now = new Set(entry.attachments.map((a) => a.id));
        const added = entry.attachments.filter((a) => !before.has(a.id));
        const removed = new Set(original.attachments.filter((a) => !now.has(a.id)).map((a) => a.id));
        for (const other of store.sameNameEntries(entry)) {
          const updated = cloneEntry(other);
          updated.attachments = updated.attachments.filter((a) => !removed.has(a.id));
          for (const a of added) if (!updated.attachments.some((x) => x.id === a.id)) updated.attachments.push(a);
          if (ids(updated.attachments) !== ids(other.attachments)) store.saveEntry(updated);
        }
        close();
      } },
      { label: 'Solo a questo evento', run: close },
      { label: 'Annulla', cancel: true },
    ],
  });
}

function photoName(file) {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')}.${String(now.getSeconds()).padStart(2, '0')}`;
  const ext = fileExtension(file.name) || (file.type.split('/')[1] ?? 'jpg').replace('jpeg', 'jpg');
  return `Foto ${fmt.shortDayWithYear(now)} ${time}.${ext}`;
}

// MARK: - Editor

/** `request`: `{ entry }` per modificare, altrimenti `{ weekday, start, kind }` per un evento nuovo. */
export function editorSheet(ctx, request) {
  const id = nextID('tt-editor');
  const store = ctx.model.timetable;
  sheetState(ctx, id, () => {
    let draft;
    let isNew = true;
    if (request.entry) {
      draft = cloneEntry(request.entry);
      isNew = false;
    } else {
      const kind = request.kind ?? 'lesson';
      const start = request.start ?? 480;
      draft = makeEntry({ weekday: request.weekday ?? 1, start, end: Math.min(1440, start + (kind === 'breakTime' ? 10 : 60)), kind, title: kind === 'breakTime' ? 'Intervallo' : '' });
    }
    const state = { draft, isNew, original: request.entry ? cloneEntry(request.entry) : null, weekdays: new Set([draft.weekday]) };
    if (usesAutomatic(store, draft) && !isAutoAligned(draft)) align(draft);
    return state;
  });
  return { id, onClose: () => forget(ctx, id), render: (c) => renderEditor(c, id) };
}

const usesAutomatic = (store, draft) => store.alignment === 'automatic' && !isBreak(draft);

function align(draft) {
  const length = duration(draft) < 45 ? 30 : 60;
  let start = TimeOfDay.snapped(draft.start, 30);
  start = Math.min(Math.max(0, start), 1440 - length);
  draft.start = start;
  draft.end = start + length;
}

/** Materie di Classeviva e nomi già usati nell'orario, da proporre come titolo. */
function suggestions(ctx) {
  const store = ctx.model.timetable;
  const seen = new Set();
  const list = [];
  for (const subject of [...ctx.model.subjects].sort((a, b) => a.order - b.order)) {
    const name = subject.name?.trim();
    if (!name || seen.has(normalized(name))) continue;
    seen.add(normalized(name));
    list.push({ name, subjectId: subject.id, teacher: subject.teachers?.[0] ?? null });
  }
  for (const title of store.knownTitles) {
    if (seen.has(normalized(title))) continue;
    seen.add(normalized(title));
    list.push({ name: title, subjectId: null, teacher: null });
  }
  return list;
}

function isValid(s) {
  const d = s.draft;
  return d.end > d.start && s.weekdays.size > 0 && (isBreak(d) || d.title.trim() !== '');
}

function renderEditor(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const d = s.draft;
  const automatic = usesAutomatic(store, d);
  const title = s.isNew ? (isBreak(d) ? 'Nuovo intervallo' : 'Nuovo evento') : 'Modifica evento';
  const trailing = `<button class="btn filled xs" data-action="tt-ed-save" data-sheet="${id}"${isValid(s) ? '' : ' disabled'}>${icon('check')}<span>Salva</span></button>`;

  const hasSuggestions = !isBreak(d) && suggestions(ctx).length;
  const kind = segmented([['lesson', 'Lezione'], ['breakTime', 'Intervallo']], d.kind, 'tt-ed-kind').replaceAll('data-action="tt-ed-kind"', `data-action="tt-ed-kind" data-sheet="${id}"`);
  const titleField = `<div class="row gap-8"><input class="text-input grow" type="text" value="${esc(d.title)}" placeholder="${isBreak(d) ? 'Nome (es. Intervallo)' : 'Materia o evento'}" data-input="tt-ed-field" data-sheet="${id}" data-field="title" autocomplete="off">
    ${hasSuggestions ? `<button class="icon-btn tonal" data-action="tt-ed-suggest" data-sheet="${id}" aria-label="Scegli una materia" title="Scegli una materia">${icon('list')}</button>` : ''}</div>`;

  const when = [];
  if (s.isNew) {
    when.push(`<div class="field"><span class="field-label">Giorni</span><div class="weekday-chips">${Weekday.short.map((name, i) => {
      const w = i + 1;
      const on = s.weekdays.has(w);
      return `<button class="weekday-chip ${on ? 'selected' : ''}" data-action="tt-ed-weekday" data-sheet="${id}" data-weekday="${w}" aria-pressed="${on}">${name}</button>`;
    }).join('')}</div></div>`);
  } else {
    when.push(field('Giorno', select(Weekday.names.map((n, i) => [i + 1, n]), d.weekday, 'tt-ed-day', { label: 'Giorno', params: { sheet: id } })));
  }
  if (automatic) {
    const options = [];
    for (let m = 0; m < 1440; m += 30) options.push([m, TimeOfDay.string(m)]);
    when.push(`<div class="field-row">${field('Inizio', select(options, d.start, 'tt-ed-start-auto', { label: 'Inizio', params: { sheet: id } }))}
      ${field('Fine', `<span class="field-value numeral-mono">${TimeOfDay.string(d.end)}</span>`)}</div>`);
    when.push(field('Durata', segmented([[30, '30 minuti'], [60, '1 ora']], duration(d), 'tt-ed-duration').replaceAll('data-action="tt-ed-duration"', `data-action="tt-ed-duration" data-sheet="${id}"`)));
  } else {
    when.push(`<div class="field-row">${field('Inizio', timeInput(d.start, 'tt-ed-start', { sheet: id }))}${field('Fine', timeInput(d.end, 'tt-ed-end', { sheet: id }))}
      ${field('Durata', `<span class="field-value numeral-mono">${d.end > d.start ? esc(TimeOfDay.duration(duration(d))) : '—'}</span>`)}</div>`);
  }
  let whenFooter;
  if (d.end <= d.start) whenFooter = "L'evento deve finire dopo l'inizio.";
  else if (isBreak(d)) whenFooter = 'Gli intervalli si posizionano sempre liberamente e compaiono sopra le lezioni, senza cambiarne la durata.';
  else if (automatic) whenFooter = "Allineamento automatico: gli eventi iniziano all'ora o alla mezz'ora e durano 30 minuti o un'ora. Per orari liberi passa all'allineamento libero in Modifica orario.";
  else whenFooter = 'Allineamento libero: inizio e fine possono essere qualsiasi orario.';

  const details = [];
  if (!isBreak(d)) {
    details.push(`<div class="field-row">${field('Docente', `<input class="text-input" type="text" value="${esc(d.teacher)}" data-input="tt-ed-field" data-sheet="${id}" data-field="teacher" autocomplete="off">`)}
      ${field('Aula', `<input class="text-input" type="text" value="${esc(d.room)}" data-input="tt-ed-field" data-sheet="${id}" data-field="room" autocomplete="off">`)}</div>`);
  }
  // In una lista (da sola), per gli angoli: prima la riga era un rettangolo tra campi arrotondati.
  details.push(listGroup([`<button class="list-item color-row" data-action="tt-ed-color" data-sheet="${id}"><span class="form-icon">${icon('palette')}</span><span class="li-text"><strong>Colore</strong></span>
    <span class="trailing">${esc(colorDescription(d.color, store))}</span><span class="swatch-dot" style="background:${entryColor(d, store)}"></span>${icon('chevronRight', { cls: 'trailing-icon' })}</button>`]));
  details.push(field('Nota per ogni settimana', `<textarea class="text-input" rows="2" data-input="tt-ed-field" data-sheet="${id}" data-field="note">${esc(d.note)}</textarea>`));
  // Attività in diretta dell'app per iPhone (3.3): segue l'impostazione del telefono, sempre o mai.
  // Una voce con il menu, come nell'app ("Segui default" in un gruppo a tre veniva troncato).
  details.push(listGroup([formRow('Attività in diretta', select([['default', 'Segui default'], ...Object.values(LiveActivityChoice).map((c) => [c.id, c.title])],
    d.liveActivity ?? 'default', 'tt-ed-live', { label: 'Attività in diretta', params: { sheet: id } }), { iconName: 'lockClock' })], { footer: liveActivityFooter(d) }));

  const body = `<div class="sheet-pad stack gap-20 editor">
    <div class="stack gap-12">${kind}${titleField}</div>
    <div class="stack gap-12"><h3 class="list-header">Quando</h3>${when.join('')}<p class="list-footer">${esc(whenFooter)}</p></div>
    <div class="stack gap-12"><h3 class="list-header">Dettagli</h3>${details.join('')}</div>
    ${s.isNew ? '' : `<button class="btn tonal danger-text wide" data-action="tt-ed-delete" data-sheet="${id}">${icon('trash')}<span>Elimina evento</span></button>`}
  </div>`;
  return { title, size: 'large', trailing, body };
}

/** Cosa fa la scelta dell'attività in diretta, nell'app per iPhone (il web non ce l'ha). */
function liveActivityFooter(d) {
  const what = isBreak(d) ? "l'intervallo" : "l'evento";
  switch (d.liveActivity) {
    case 'show':
      return isBreak(d)
        ? "Nell'app per iPhone l'intervallo compare nell'attività in diretta anche con l'avvio automatico spento."
        : "Nell'app per iPhone l'attività in diretta segue questo evento anche con l'avvio automatico spento: parte mezz'ora prima.";
    case 'hide':
      return isBreak(d)
        ? "Nell'app per iPhone l'attività in diretta salta l'intervallo: al suo posto resta la lezione o il tempo che manca alla successiva."
        : "Nell'app per iPhone l'attività in diretta salta questo evento: se è tra altri eventi, al suo posto mostra il tempo che manca al successivo.";
    default:
      return `Come in Impostazioni › Orario › Attività in diretta dell'app per iPhone: con l'avvio automatico ${what} compare nella schermata di blocco e nella Dynamic Island.`;
  }
}

function saveEditor(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const d = s.draft;
  d.title = d.title.trim();
  const commit = (propagate) => {
    if (s.isNew) {
      const weekdays = [...s.weekdays].sort((a, b) => a - b);
      store.add(weekdays.map((w, i) => ({ ...cloneEntry(d), id: i === 0 ? d.id : newID(), weekday: w })));
    } else {
      store.saveEntry(cloneEntry(d), propagate ? s.original : null);
    }
    ctx.closeSheet();
  };
  if (!s.isNew && s.original) {
    const others = store.sameNameEntries(s.original);
    const o = s.original;
    const differs = o.title !== d.title || o.subjectId !== d.subjectId || o.teacher !== d.teacher || o.room !== d.room || o.note !== d.note ||
      (o.liveActivity ?? null) !== (d.liveActivity ?? null) ||
      (JSON.stringify(o.color) !== JSON.stringify(d.color) && d.color?.type !== 'series');
    if (others.length && differs) {
      ctx.confirm({
        title: `Applicare le modifiche anche agli altri eventi «${displayTitle(o)}»?`,
        message: 'Nome, materia, docente, aula, colore, nota e attività in diretta verranno aggiornati in tutti gli eventi con lo stesso nome. Orari, giorni e colori delle palette applicate a una giornata restano invariati.',
        actions: [
          { label: `Applica a tutti (${others.length + 1})`, run: () => commit(true) },
          { label: 'Solo a questo evento', run: () => commit(false) },
          { label: 'Annulla', cancel: true },
        ],
      });
      return;
    }
  }
  commit(false);
}

// MARK: - Colore di un evento

function colorPickerSheet(ctx, editorID) {
  const id = nextID('tt-color');
  return { id, render: (c) => renderColorPicker(c, id, editorID), onClose: () => forget(ctx, id) };
}

function renderColorPicker(ctx, id, editorID) {
  const s = sheetState(ctx, id, () => ({ custom: '#4F7FA6' }));
  const editor = sheetState(ctx, editorID, {});
  const store = ctx.model.timetable;
  const d = editor.draft;
  const c = d.color;
  const params = { sheet: editorID };
  const automatic = `<button class="list-item ${c ? '' : 'selected'}" data-action="tt-color-pick"${data({ ...params, type: 'auto' })}>
    <span class="swatch-dot big" style="background:${defaultColor(d)}"></span><span class="li-text"><strong>Automatico</strong><small>${isBreak(d) ? 'Il colore degli intervalli' : 'Il colore della materia nella sezione Lezioni'}</small></span>${c ? '' : icon('check')}</button>`;
  const seriesNote = c?.type === 'series'
    ? `<p class="list-footer">${icon('palette', { cls: 'small' })} Colorato con la palette «${esc(store.palette(c.paletteID)?.name ?? '')}» insieme alla sua giornata. Scegliendo un altro colore l'evento esce dalla serie.</p>` : '';
  const suggested = Array.from({ length: 12 }, (_, i) => swatch(subjectTint(i), {
    selected: c?.type === 'pastel' && c.index === i, action: 'tt-color-pick', params: { ...params, type: 'pastel', index: i }, label: `Colore suggerito ${i + 1}`,
  })).join('');
  const saved = store.timetable.customColors.map((hex) => swatch(dynamicHex(hex), {
    selected: c?.type === 'custom' && c.hex === hex, action: 'tt-color-pick', params: { ...params, type: 'custom', hex },
    label: `Colore personalizzato ${hexString(hex).slice(1)}`, context: ` data-context="tt-color"${data({ hex })}`,
  })).join('');
  const palettes = store.allPalettes.map((p) => {
    const samples = p.id === PASTEL_ID ? p.colors.map((_, i) => ({ color: subjectTint(i), value: { type: 'pastel', index: i } }))
      : paletteSamples(p, 6).map((hex) => ({ color: dynamicHex(hex), value: { type: 'custom', hex } }));
    return `<div class="palette-block"><div class="row-between"><strong>${esc(p.name)}</strong>${isBuiltInPalette(p) ? '' : `<button class="btn text xs" data-action="tt-palette-edit" data-palette="${esc(p.id)}">Modifica</button>`}</div>
      <div class="swatches small">${samples.map((x) => swatch(x.color, { size: 30, selected: JSON.stringify(c) === JSON.stringify(x.value), action: 'tt-color-pick',
    params: { ...params, type: x.value.type, index: x.value.index, hex: x.value.hex }, label: p.name })).join('')}</div></div>`;
  }).join('');
  const hint = ctx.wide ? 'Fai clic con il tasto destro' : 'Tieni premuto';
  const body = `<div class="sheet-pad stack gap-20">
    <div class="stack gap-8">${listGroup([automatic])}${seriesNote}</div>
    <div class="stack gap-8"><h3 class="list-header">Suggeriti</h3><div class="swatches">${suggested}</div></div>
    <div class="stack gap-8"><h3 class="list-header">Personalizzati</h3>${saved ? `<div class="swatches">${saved}</div>` : ''}
      <div class="row gap-12 wrap"><input type="color" class="color-input" value="${esc(s.custom)}" data-input="tt-color-custom" data-sheet="${id}" aria-label="Scegli un colore">
        ${button('Usa questo colore', { action: 'tt-color-use', params: { sheet: id, editor: editorID }, style: 'tonal', cls: 'xs' })}
        ${button('Salva colore', { action: 'tt-color-save', params: { sheet: id, editor: editorID }, iconName: 'add', style: 'text', cls: 'xs' })}</div>
      <p class="list-footer">I colori salvati restano disponibili per tutti gli eventi. ${hint} su un colore per eliminarlo.</p></div>
    <div class="stack gap-12"><h3 class="list-header">Dalle palette</h3>${palettes}
      ${button('Nuova palette', { action: 'tt-palette-new', iconName: 'plus', style: 'tonal', cls: 'xs' })}
      <p class="list-footer">Tocca un colore per usarlo. Per colorare un'intera giornata con una sfumatura usa "Colora una giornata" nel menu dell'orario.</p></div></div>`;
  return { title: 'Colore', size: 'large', body };
}

// MARK: - Palette

function paletteEditorSheet(ctx, palette) {
  const id = nextID('tt-palette');
  const store = ctx.model.timetable;
  sheetState(ctx, id, () => ({
    palette: palette ? { ...palette, colors: [...palette.colors] } : { id: newID(), name: '', colors: [0xA6D8F2, 0x2F6FB5], isGradient: true },
    isNew: !palette || !store.timetable.customPalettes.some((p) => p.id === palette.id),
  }));
  return { id, render: (c) => renderPaletteEditor(c, id), onClose: () => forget(ctx, id) };
}

function renderPaletteEditor(ctx, id) {
  const s = sheetState(ctx, id, {});
  const p = s.palette;
  const rows = p.colors.map((hex, i) => `<div class="list-item form-row"><input type="color" class="color-input" value="${hexString(hex)}" data-input="tt-pal-color"${data({ sheet: id, index: i })} aria-label="Colore ${i + 1}">
    <span class="li-text"><strong>Colore ${i + 1}</strong><small class="numeral-mono">${hexString(hex)}</small></span>
    ${i > 0 ? iconButton('chevronUp', { action: 'tt-pal-up', params: { sheet: id, index: i }, label: 'Sposta su', cls: 'small' }) : ''}
    ${p.colors.length > 2 ? iconButton('minusCircle', { action: 'tt-pal-remove', params: { sheet: id, index: i }, label: `Rimuovi colore ${i + 1}`, cls: 'small danger' }) : ''}</div>`);
  if (p.colors.length < 12) rows.push(`<button class="list-item form-button" data-action="tt-pal-add" data-sheet="${id}"><span class="form-icon">${icon('plus')}</span><span class="li-text"><strong>Aggiungi colore</strong></span></button>`);
  const body = `<div class="sheet-pad stack gap-20">
    ${listGroup([
    `<div class="list-item"><input class="text-input" type="text" value="${esc(p.name)}" placeholder="Nome della palette" data-input="tt-pal-name" data-sheet="${id}"></div>`,
    toggleRow('Sfumatura', p.isGradient, 'tt-pal-gradient', { params: { sheet: id } }),
    `<div class="list-item">${paletteStrip(p)}</div>`,
  ], { footer: p.isGradient ? 'Con la sfumatura, applicando la palette a una serie di eventi i colori intermedi vengono calcolati in base al numero di eventi.' : 'Senza sfumatura gli eventi di una serie prendono i colori uno dopo l\'altro.' })}
    ${listGroup(rows, { header: 'Colori' })}
    ${s.isNew ? '' : `<button class="btn tonal danger-text wide" data-action="tt-pal-delete" data-sheet="${id}">${icon('trash')}<span>Elimina palette</span></button>`}</div>`;
  const trailing = `<button class="btn filled xs" data-action="tt-pal-save" data-sheet="${id}"${p.colors.length < 2 ? ' disabled' : ''}>${icon('check')}<span>Salva</span></button>`;
  return { title: s.isNew ? 'Nuova palette' : 'Modifica palette', size: 'large', trailing, body };
}

// MARK: - Colora una giornata

export function seriesSheet(ctx, weekday) {
  const id = nextID('tt-series');
  const store = ctx.model.timetable;
  sheetState(ctx, id, () => {
    const lessons = store.entries(weekday, false).filter((e) => !isBreak(e));
    const existing = lessons.find((e) => e.color?.type === 'series')?.color.paletteID;
    return { weekday, paletteID: existing && store.palette(existing) ? existing : 'builtin.lagoon', chosen: new Set(lessons.map((e) => e.id)), anchor: null };
  });
  return { id, render: (c) => renderSeries(c, id), onClose: () => forget(ctx, id) };
}

function renderSeries(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const lessons = store.entries(s.weekday, false).filter((e) => !isBreak(e)).sort(order);
  const palette = store.palette(s.paletteID) ?? builtInPalettes[1];
  const chosen = lessons.filter((e) => s.chosen.has(e.id));
  const positions = seriesPositions(chosen);
  const preview = new Map(chosen.map((e, i) => [e.id, palette.id === PASTEL_ID ? subjectTint(positions.index[i]) : dynamicHex(paletteColor(palette, positions.index[i], positions.count))]));
  const cards = store.allPalettes.map((p) => `<button class="palette-card ${p.id === s.paletteID ? 'selected' : ''}" data-action="tt-series-palette"${data({ sheet: id, palette: p.id })}${isBuiltInPalette(p) ? '' : ` data-context="tt-palette"${data({ palette: p.id })}`}>
    ${paletteStrip(p)}<span>${esc(p.name)}</span></button>`).join('');
  const rows = lessons.map((e) => {
    const on = s.chosen.has(e.id);
    return `<button class="list-item series-row ${on ? 'selected' : ''}" data-action="tt-series-toggle"${data({ sheet: id, entry: e.id })}>
      <span class="series-check">${icon(on ? 'checkCircleFill' : 'circle')}</span><span class="series-bar" style="background:${on ? preview.get(e.id) : entryColor(e, store)}"></span>
      <span class="li-text"><strong>${esc(displayTitle(e))}</strong><small class="numeral-mono">${timeRange(e)}</small></span></button>`;
  });
  // La palette scelta resta in vista (all'apertura e quando cambia), come nell'app: sui telefoni
  // quella proposta all'inizio (Laguna) stava fuori dallo schermo.
  if (s.shownPalette !== s.paletteID) {
    const smooth = s.shownPalette != null;
    s.shownPalette = s.paletteID;
    ctx.afterRender((root) => {
      const card = root.querySelector('.palette-cards .palette-card.selected');
      const row = card?.parentElement;
      if (!row) return;
      const left = card.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
      row.scrollTo({ left: Math.max(0, left - (row.clientWidth - card.offsetWidth) / 2), behavior: smooth ? 'smooth' : 'auto' });
    });
  }
  const hint = ctx.wide ? 'Fai clic sugli eventi per sceglierli (con ⇧ prendi tutti quelli di seguito).' : 'Tocca gli eventi per sceglierli: una serie di seguito o tutta la giornata.';
  const body = `<div class="sheet-pad stack gap-20">
    ${listGroup([formRow('Giorno', select(Weekday.names.map((n, i) => [i + 1, n]), s.weekday, 'tt-series-day', { label: 'Giorno', params: { sheet: id } }))])}
    <div class="stack gap-8"><h3 class="list-header">Palette</h3><div class="palette-cards">${cards}
      <button class="palette-card new" data-action="tt-palette-new" data-colors="8BCF7E,2B5C9E">${icon('plus')}<span>Nuova</span></button></div></div>
    <div class="stack gap-8"><div class="row-between series-events-head"><h3 class="list-header">Eventi</h3><div class="row gap-4">
      ${button('Tutti', { action: 'tt-series-all', params: { sheet: id }, style: 'text', cls: 'xs' })}${button('Nessuno', { action: 'tt-series-none', params: { sheet: id }, style: 'text', cls: 'xs' })}</div></div>
      ${lessons.length ? listGroup(rows) : `<p class="secondary">Nessuna lezione ${esc(Weekday.withArticle(s.weekday))}.</p>`}
      <p class="list-footer">${esc(`${hint} Gli eventi uguali accostati prendono lo stesso colore. La palette vale solo per ${Weekday.withArticle(s.weekday)}: gli eventi con lo stesso nome negli altri giorni restano come sono.`)}</p></div></div>`;
  const trailing = `<button class="btn filled xs" data-action="tt-series-apply" data-sheet="${id}"${chosen.length ? '' : ' disabled'}>${icon('check')}<span>Applica</span></button>`;
  const footer = `<button class="btn text danger-text" data-action="tt-series-clear" data-sheet="${id}"${chosen.length ? '' : ' disabled'} title="Riporta gli eventi scelti al colore automatico">Togli i colori</button>`;
  return { title: 'Colora una giornata', size: 'large', trailing, body, footer };
}

// MARK: - Sposta gli orari

/**
 * Sposta più eventi insieme di un numero di minuti (Modifica orario › Sposta gli orari, 3.3, come
 * `TimetableShiftSheet` nell'app): un valore per tutti i giorni e uno per ogni giorno; aprendo un
 * giorno si scelgono gli eventi da spostare, con l'orario nuovo accanto. Gli intervalli si possono
 * lasciare dove sono. La durata non cambia e gli eventi restano nella giornata. Con l'allineamento
 * automatico, se una lezione non cadrebbe più su un'ora o una mezz'ora, un avviso dice che
 * l'orario passa all'allineamento libero.
 */
export function shiftSheet(ctx, startWeekday) {
  const id = nextID('tt-shift');
  const store = ctx.model.timetable;
  sheetState(ctx, id, () => ({
    // Il valore in cima vale per tutti i giorni; `minutes` ha solo i giorni cambiati a mano.
    common: 5, minutes: {}, excluded: new Set(), includesBreaks: true,
    // Il giorno che si stava modificando è aperto: si vedono subito i nuovi orari.
    expanded: new Set(shiftWeekdays(store).includes(startWeekday) ? [startWeekday] : []),
  }));
  return { id, onClose: () => forget(ctx, id), render: (c) => renderShift(c, id) };
}

const SHIFT_LIMIT = 720;
const shiftWeekdays = (store) => [1, 2, 3, 4, 5, 6, 7].filter((w) => store.entries(w, false).length);
const shiftSelectable = (s, e) => s.includesBreaks || !isBreak(e);
const signedMinutes = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');

/** Gli eventi che si spostano, con i loro minuti. */
function shiftMoves(store, s) {
  const moves = new Map();
  for (const weekday of shiftWeekdays(store)) {
    const delta = s.minutes[weekday] ?? s.common;
    if (!delta) continue;
    for (const e of store.entries(weekday, false)) if (shiftSelectable(s, e) && !s.excluded.has(e.id)) moves.set(e.id, delta);
  }
  return moves;
}

/** Con l'allineamento automatico una lezione può stare solo alle ore e alle mezz'ore. */
function shiftLeavesAutomatic(store, moves) {
  if (store.alignment !== 'automatic') return false;
  return store.timetable.entries.some((e) => !isBreak(e) && moves.get(e.id) && shiftedEntry(e, moves.get(e.id)).start % 30 !== 0);
}

/**
 * Minuti con il segno, tra i pulsanti − e +: si possono anche scrivere (il segno si cambia
 * toccandolo, come nell'app). `weekday` assente = il valore per tutti i giorni.
 */
function minutesField(value, { sheet, weekday = null, large = false }) {
  const params = { sheet, weekday };
  return `<span class="minutes-field ${large ? 'large' : ''}">
    <button class="icon-btn tonal ${large ? '' : 'small'}" data-action="tt-shift-step"${data({ ...params, delta: -5 })}${value <= -SHIFT_LIMIT ? ' disabled' : ''} aria-label="Prima" title="5 minuti prima">${icon('minus')}</button>
    <span class="mf-value numeral"><button class="mf-sign ${value ? '' : 'zero'}" data-action="tt-shift-sign"${data(params)} aria-label="${value < 0 ? 'Prima' : 'Dopo'}" title="Cambia il verso">${value < 0 ? '−' : '+'}</button><input class="mf-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${value ? Math.abs(value) : ''}" placeholder="0" maxlength="3" data-input="tt-shift-type" data-focus="tt-shift-focus"${data(params)} aria-label="Minuti">${large ? '<span class="mf-unit">min</span>' : ''}</span>
    <button class="icon-btn tonal ${large ? '' : 'small'}" data-action="tt-shift-step"${data({ ...params, delta: 5 })}${value >= SHIFT_LIMIT ? ' disabled' : ''} aria-label="Dopo" title="5 minuti dopo">${icon('plus')}</button></span>`;
}

function renderShift(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const moves = shiftMoves(store, s);
  const leaves = shiftLeavesAutomatic(store, moves);
  const days = new Set(store.timetable.entries.filter((e) => moves.has(e.id)).map((e) => e.weekday)).size;
  const summary = moves.size
    ? `${moves.size === 1 ? '1 evento' : `${moves.size} eventi`} in ${days === 1 ? '1 giorno' : `${days} giorni`}`
    : 'Nessun evento da spostare';
  const shortcuts = [-15, -10, -5, 5, 10, 15].map((v) => `<button class="shift-shortcut ${s.common === v ? 'selected' : ''}" data-action="tt-shift-shortcut"${data({ sheet: id, value: v })} aria-pressed="${s.common === v}" aria-label="${signedMinutes(v)} minuti">${signedMinutes(v)}</button>`).join('');
  const hero = `<div class="shift-hero"><small>TUTTI I GIORNI</small>${minutesField(s.common, { sheet: id, large: true })}
    <div class="shift-shortcuts">${shortcuts}</div><p>${esc(summary)}</p></div>`;
  const notice = leaves
    ? `<div class="shift-notice">${icon('alignFree')}<p>L'orario usa l'allineamento automatico, con gli eventi alle ore e alle mezz'ore. Con questi minuti passerà all'allineamento libero.</p></div>` : '';
  const rows = shiftWeekdays(store).map((weekday) => {
    const entries = store.entries(weekday, false).filter((e) => shiftSelectable(s, e));
    const chosen = entries.filter((e) => !s.excluded.has(e.id)).length;
    const open = s.expanded.has(weekday);
    const delta = s.minutes[weekday] ?? s.common;
    const count = chosen === entries.length ? (entries.length === 1 ? '1 evento' : `${entries.length} eventi`) : `${chosen} di ${entries.length}`;
    const items = entries.map((e) => {
      const on = !s.excluded.has(e.id);
      const moved = shiftedEntry(e, delta);
      const moving = on && moved.start !== e.start;
      return `<button class="shift-entry ${on ? 'on' : ''}" data-action="tt-shift-entry"${data({ sheet: id, entry: e.id })} aria-pressed="${on}" aria-label="${esc(`${displayTitle(e)}, ${timeRange(e)}`)}">
        <span class="shift-check">${icon(on ? 'checkCircleFill' : 'circle')}</span><span class="series-bar" style="background:${entryColor(e, store)}"></span>
        <span class="li-text"><strong>${esc(displayTitle(e))}</strong><small class="numeral-mono"><span class="${moving ? 'old' : ''}">${timeRange(e)}</span>${moving ? `${icon('chevronRight', { cls: 'small' })}<span class="new">${timeRange(moved)}</span>` : ''}</small></span></button>`;
    }).join('');
    return `<div class="shift-day" data-key="shift-day-${weekday}"><div class="shift-day-head">
      <button class="shift-day-toggle" data-action="tt-shift-day"${data({ sheet: id, weekday })} aria-expanded="${open}" title="${open ? 'Nasconde gli eventi' : 'Mostra gli eventi'}">${chevron(!open, { rotateUp: true })}
        <span class="li-text"><strong>${esc(Weekday.names[weekday - 1])}</strong><small>${esc(count)}</small></span></button>
      ${minutesField(delta, { sheet: id, weekday })}</div>
      ${collapsible(open, `<div class="shift-entries">${items}</div>`)}</div>`;
  });
  const body = `<div class="sheet-pad stack gap-20">${hero}
    ${listGroup([toggleRow('Sposta anche gli intervalli', s.includesBreaks, 'tt-shift-breaks', { iconName: 'coffee', params: { sheet: id } })])}
    ${notice}
    ${listGroup(rows, { header: 'Giorno per giorno', footer: 'Ogni giorno ha i suoi minuti. Tocca un giorno per vedere i nuovi orari e scegliere quali eventi spostare. La durata degli eventi non cambia.' })}</div>`;
  const trailing = `<button class="btn filled xs" data-action="tt-shift-apply" data-sheet="${id}"${moves.size ? '' : ' disabled'}>${icon('check')}<span>Sposta</span></button>`;
  return { title: 'Sposta gli orari', size: 'large', trailing, body };
}

/** Un campo dei minuti con il fuoco non si ridisegna: lo si lascia prima di cambiare il valore. */
function leaveMinutesField() {
  if (document.activeElement?.classList?.contains('mf-input')) document.activeElement.blur();
}

/** Cambia i minuti di un giorno o, senza giorno, quelli di tutti (che tornano a valere ovunque). */
function setShiftMinutes(s, weekday, value) {
  const v = Math.min(SHIFT_LIMIT, Math.max(-SHIFT_LIMIT, value));
  if (weekday) {
    s.minutes[weekday] = v;
  } else {
    s.common = v;
    s.minutes = {};
  }
}

const shiftValue = (s, weekday) => (weekday ? (s.minutes[weekday] ?? s.common) : s.common);

// MARK: - Generatore

export function generatorSheet(ctx) {
  const id = nextID('tt-generator');
  const store = ctx.model.timetable;
  sheetState(ctx, id, () => {
    const base = store.draft?.settings ?? store.timetable.generation;
    return { settings: { ...base, breaks: base.breaks.map((b) => ({ ...b })) }, generating: false };
  });
  return { id, render: (c) => renderGenerator(c, id), onClose: () => forget(ctx, id) };
}

/** Con ore fuori dalle mezz'ore BCW tiene gli orari esatti: applicando la bozza l'orario passa all'allineamento libero. */
const leavesAlignment = (store, g) => store.alignment === 'automatic'
  && !(g.firstHourStart % 30 === 0 && (g.hourLength === 30 || g.hourLength === 60));

/**
 * Le impostazioni della generazione, nel foglio e nell'introduzione (disposizione della 4.2, come in BCW per
 * Android). In grande le due cose che servono sempre: quando comincia la prima ora e quanto dura. Attaccata
 * sotto c'è la giornata che ne esce, dove si toccano i passaggi tra le ore per mettere gli intervalli. Il
 * resto, che va quasi sempre bene com'è, sta in una frase con le scelte da toccare. `id` è la chiave dello
 * stato (`sheet:<id>`, con `settings`) che le azioni `tt-gen-…` cambiano.
 */
export function generationFields(ctx, id, g) {
  const s = sheetState(ctx, id, {});
  const step = (delta, name, label, disabled) => `<button class="gen-step" data-action="tt-gen-length"${data({ sheet: id, delta })}${disabled ? ' disabled' : ''} aria-label="${label}" title="${label}">${icon(name)}</button>`;
  return `<div class="gen-fields">
    <div class="gen-tiles">
      <label class="gen-tile first"><span>Prima ora</span>
        <input class="gen-time numeral" type="time" step="300" value="${TimeOfDay.string(Math.min(g.firstHourStart, 1439))}" data-change="tt-gen-first"${data({ sheet: id })} aria-label="Inizio della prima ora">
        <button class="gen-change" type="button" data-action="tt-gen-first-pick">${icon('schedule')}<span>Cambia</span></button></label>
      <div class="gen-tile length"><span>Durata di un'ora</span>
        <span class="gen-minutes numeral">${g.hourLength}<small>min</small></span>
        <span class="gen-steps">${step(-5, 'minus', '5 minuti in meno', g.hourLength <= 30)}${step(5, 'plus', '5 minuti in più', g.hourLength >= 120)}</span></div>
    </div>
    ${schoolDay(ctx, id, s, g)}
    ${collapsible(leavesAlignment(ctx.model.timetable, g), `<p class="gen-free">${icon('alignFree')}<span>BCW tiene questi orari esatti: applicando la bozza l'orario passerà all'allineamento libero.</span></p>`)}
    ${generationSentence(ctx, id, g)}</div>`;
}

/** Quante ore si disegnano: quelle che la scuola ha davvero, se si sa. */
function schoolHours(model) {
  let last = 0;
  for (const lessons of model.lessonsByDay.values()) for (const l of lessons) last = Math.max(last, l.hour);
  return Math.min(8, Math.max(5, last || 6));
}

/**
 * La giornata di scuola com'è con quelle ore: un blocco per ora con gli orari sotto. Un tocco sul passaggio
 * tra due ore ci mette un intervallo; toccandone uno, sulla giornata o nella sua etichetta, si cambia o si toglie.
 */
function schoolDay(ctx, id, s, g) {
  const hours = schoolHours(ctx.model);
  const length = g.hourLength * hours;
  const percent = (minutes) => Math.min(1, Math.max(0, minutes / length)) * 100;
  const breaks = [...g.breaks].sort((a, b) => a.start - b.start);
  const blocks = Array.from({ length: hours }, (_, i) => `<span class="numeral">${i + 1}ª</span>`).join('');
  const between = Array.from({ length: hours - 1 }, (_, i) => `<button class="gen-between" style="left:${((i + 1) / hours) * 100}%" data-action="tt-gen-break-between"${data({ sheet: id, hour: i + 1 })} aria-label="Intervallo alla fine della ${i + 1}ª ora" title="Aggiungi un intervallo"></button>`).join('');
  const pauses = breaks.filter((b) => b.start + b.duration > g.firstHourStart && b.start < g.firstHourStart + length).map((b) => {
    const from = percent(b.start - g.firstHourStart);
    const to = percent(b.start + b.duration - g.firstHourStart);
    return `<button class="gen-pause ${b.id === s.selectedBreak ? 'selected' : ''}" style="--from:${from}%;--size:${to - from}%" data-action="tt-gen-break-select"${data({ sheet: id, id: b.id })} data-key="pause-${esc(b.id)}" aria-label="Intervallo delle ${TimeOfDay.string(b.start)}, ${b.duration} minuti">${icon('coffee')}</button>`;
  }).join('');
  const times = Array.from({ length: hours + 1 }, (_, i) => `<small class="numeral" style="left:${(i / hours) * 100}%">${TimeOfDay.string((g.firstHourStart + g.hourLength * i) % 1440)}</small>`).join('');

  const chips = breaks.map((b) => filterChip(`${TimeOfDay.string(b.start)} · ${b.duration} min`, {
    iconName: 'coffee', selected: b.id === s.selectedBreak, action: 'tt-gen-break-select', params: { sheet: id, id: b.id },
  })).join('') + filterChip('Aggiungi intervallo', { iconName: 'plus', action: 'tt-gen-break-add', params: { sheet: id, select: 1 } })
    + (breaks.length ? '' : '<span class="gen-hint">o tocca tra due ore</span>');
  const editing = breaks.find((b) => b.id === s.selectedBreak);
  // Mentre si chiude mostra ancora l'ultimo intervallo.
  if (editing) s.shownBreak = { ...editing };
  const shown = s.shownBreak;
  const index = shown ? g.breaks.findIndex((b) => b.id === shown.id) : -1;
  const editor = shown ? `<div class="gen-break-edit">${timeInput(shown.start, 'tt-gen-break-start', { sheet: id, index })}<span class="flex"></span>
    ${stepper(shown.duration, { action: `tt-gen-break-dur" data-sheet="${id}" data-index="${index}`, min: 5, max: 60, step: 5, format: (v) => `${v} min` })}
    ${iconButton('trash', { action: 'tt-gen-break-remove', params: { sheet: id, index }, label: "Rimuovi l'intervallo", cls: 'danger' })}</div>` : '';
  return `<div class="gen-day">
    <div class="gen-strip" role="group" aria-label="${hours} ore da ${g.hourLength} minuti, dalle ${TimeOfDay.string(g.firstHourStart)} alle ${TimeOfDay.string((g.firstHourStart + length) % 1440)}">
      <div class="gen-hours">${blocks}${between}${pauses}</div><div class="gen-times" aria-hidden="true">${times}</div></div>
    <div class="flow-chips gen-breaks">${chips}</div>
    ${collapsible(!!editing, editor)}</div>`;
}

/** Le scelte della frase: valore, come si legge nella frase e, nel menu, con la spiegazione. */
const generationChoices = {
  model: {
    label: "Chi ricava l'orario", value: (p) => p.timetableUsesModel, set: (p, g, v) => p.set('timetableUsesModel', v),
    options: [[true, 'Il modello', 'Riconosce supplenze, scambi e orari cambiati da poco'], [false, 'BCW', 'Tiene le materie che si ripetono alla stessa ora']],
  },
  weeks: {
    label: 'Lezioni da esaminare', value: (p, g) => g.weeks, set: (p, g, v) => { g.weeks = v; },
    options: [[2, 'le ultime 2 settimane'], [4, 'le ultime 4 settimane'], [6, 'le ultime 6 settimane'], [10, 'le ultime 10 settimane'], [0, "tutto l'anno"]],
  },
  names: {
    label: 'Nomi delle materie', value: (p) => p.timetableShortNames, set: (p, g, v) => p.set('timetableShortNames', v),
    options: [[true, 'i nomi corti', "Per esempio Italiano o Arte, solo nell'orario"], [false, 'i nomi del registro', 'Per esempio Lingua e letteratura italiana']],
  },
};

/**
 * "Il modello guarda / le ultime 6 settimane e usa / i nomi corti per le materie": le parole colorate sono le
 * scelte. Una scelta per riga, sempre, e in testa alla riga: con un'opzione più corta o più lunga si sposta
 * solo il seguito della sua riga e l'altezza non cambia.
 */
function generationSentence(ctx, id, g) {
  const line = (key, words) => {
    const { label, value, options } = generationChoices[key];
    const current = value(ctx.prefs, g);
    const text = options.find(([v]) => v === current)?.[1] ?? `le ultime ${current} settimane`;
    return `<p><button class="gen-choice" data-action="tt-gen-choice"${data({ sheet: id, choice: key })} aria-label="${esc(`${label}: ${text}`)}">${key === 'model' && current ? icon('sparkles') : ''}<span>${esc(text)}</span>${icon('chevronDown')}</button><span>${words}</span></p>`;
  };
  return `<div class="gen-sentence">${ctx.model.smart.canWrite ? line('model', 'guarda') : '<p><span>BCW guarda</span></p>'}${line('weeks', 'e usa')}${line('names', 'per le materie')}</div>${ctx.model.smart.isPaused ? `<p class="gen-paused">${icon('leaf')}<span>Con ${pauseReason(ctx.model.smart)} il modello è in pausa: l'orario lo ricavano le regole.</span></p>` : ''}`;
}

/**
 * Gli intervalli fissi da aggiungere ogni giorno di scuola: nella generazione dalle lezioni e
 * nell'importazione da Class Timetable (4.1, `TimetableBreaksGroup` nell'app). `id` è la chiave
 * dello stato (`sheet:<id>`, con `settings.breaks`); il primo intervallo proposto è
 * `suggestedBreakStart()` dello stato, se c'è, altrimenti dieci minuti prima della fine della terza
 * ora, i successivi due ore dopo il precedente.
 */
export function breaksGroup(id, breaks) {
  // Come nell'app: in alto il nome con il pulsante per toglierlo, sotto inizio e durata.
  const rows = breaks.map((b, i) => `<div class="list-item gen-break" data-key="break-${esc(b.id)}">
    <div class="gen-break-head"><span class="form-icon">${icon('coffee')}</span><span class="li-text"><strong>Intervallo ${i + 1}</strong></span>
      ${iconButton('minusCircle', { action: 'tt-gen-break-remove', params: { sheet: id, index: i }, label: "Rimuovi l'intervallo", cls: 'small danger' })}</div>
    <div class="gen-break-controls">${timeInput(b.start, 'tt-gen-break-start', { sheet: id, index: i })}<span class="flex"></span>
      ${stepper(b.duration, { action: `tt-gen-break-dur" data-sheet="${id}" data-index="${i}`, min: 5, max: 60, step: 5, format: (v) => `${v} min` })}</div></div>`);
  rows.push(`<button class="list-item form-button" data-action="tt-gen-break-add" data-sheet="${id}"><span class="form-icon">${icon('coffee')}</span><span class="li-text"><strong>Aggiungi intervallo</strong></span></button>`);
  if (breaks.length) rows.push(`<button class="list-item form-button danger" data-action="tt-gen-break-clear" data-sheet="${id}"><span class="form-icon">${icon('trash')}</span><span class="li-text"><strong>Rimuovi gli intervalli</strong></span></button>`);
  return listGroup(rows, { header: 'Intervalli', footer: 'Facoltativi: compaiono sopra le lezioni nei giorni in cui c\'è scuola a quell\'ora, senza cambiarne la durata. Per toglierne uno usa il pulsante rosso accanto.' });
}

function renderGenerator(ctx, id) {
  const s = sheetState(ctx, id, {});
  const body = `<div class="sheet-pad stack gap-16">
    <p class="secondary small gen-intro">Classeviva dice solo in quale ora della giornata è una lezione: com'è fatta la tua giornata lo decidi qui.</p>
    ${generationFields(ctx, id, s.settings)}</div>`;
  const footer = `<button class="btn filled m wide" data-action="tt-gen-run" data-sheet="${id}"${s.generating ? ' disabled' : ''}>${s.generating ? loadingIndicator({ size: 'small' }) : icon('wand')}<span>Crea l'anteprima</span></button>`;
  return { title: "Genera l'orario", size: 'large', body, footer };
}

/**
 * Scarica le lezioni registrate e ne ricava una bozza dell'orario (`makeTimetableDraft`
 * nell'app), sempre con gli orari esatti delle ore indicate: se non stanno nell'allineamento
 * automatico, applicandola l'orario passa a quello libero (`applyDraft`). Prima le lezioni
 * venivano spostate all'ora o alla mezz'ora più vicina. Dalla 4.2 supplenze e attività di tutti diventano la
 * materia del docente di quell'ora (`effectiveSubjects`), i nomi lunghi si accorciano (`shortSubjectNames`) e,
 * con un modello che scrive, le ore può deciderle lui. Usata dal foglio e dall'introduzione.
 */
export async function makeTimetableDraft(model, settings) {
  const { from, to } = generationRange(settings);
  let registered;
  try {
    registered = await model.fetchLessons(from, to);
  } catch (error) {
    throw new Error(`Non riesco a scaricare le lezioni: ${error.message}`);
  }
  const { preferences, smart } = model;
  const names = preferences.timetableShortNames ? await model.shortSubjectNames(registered) : new Map();
  const lessons = effectiveSubjects(registered, model.subjects).map((l) => (names.has(l.subjectId) ? { ...l, subjectName: names.get(l.subjectId) } : l));
  await smart.checkPower();
  const usesModel = preferences.timetableUsesModel && smart.canWrite && lessons.length > 0;
  const choices = usesModel ? await smart.timetable(lessons) : new Map();
  const result = generateEntries(lessons, settings, new Date(), choices);
  if (!result.entries.length) {
    throw new Error(lessons.length
      ? 'Le lezioni registrate sono troppo poche o troppo irregolari per ricavare un orario. Prova a esaminare un periodo più lungo.'
      : 'Non ci sono lezioni registrate nel periodo scelto. Riprova più avanti o esamina un periodo più lungo.');
  }
  return { entries: result.entries, settings: { ...settings, breaks: settings.breaks.map((b) => ({ ...b })) }, analyzedDays: result.analyzedDays, from, to, byModel: usesModel ? choices.size > 0 : null };
}

async function runGenerator(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  s.generating = true;
  ctx.update();
  let draft;
  try {
    draft = await makeTimetableDraft(ctx.model, s.settings);
  } catch (error) {
    s.generating = false;
    ctx.confirm({ title: "Impossibile creare l'orario", message: error.message, confirmLabel: 'OK', cancelLabel: null });
    return;
  }
  s.generating = false;
  store.setDraft(draft);
  ctx.closeSheet();
}

// MARK: - Anteprima della settimana

/**
 * La settimana di una bozza o di un orario da importare: una colonna per giorno, con le lezioni come
 * pillole nella loro tinta e l'onda di luce dell'anteprima dell'orario (introduzione e Class
 * Timetable). Come nella vista Lista, un intervallo sul passaggio tra due ore uguali le divide, e gli
 * intervalli stanno sopra le lezioni, come nella vista Giorno: una pillola nel loro colore, staccata
 * dalle lezioni da un filo dello sfondo (4.1). `key` rifà la comparsa a scaglioni quando cambia.
 */
export function weekGlance(ctx, entries, { key = '' } = {}) {
  const store = ctx.model.timetable;
  // Sugli schermi larghi c'è posto per ore più alte.
  const hourHeight = ctx.wide ? 54 : 40;
  const days = [1, 2, 3, 4, 5, 6, 7].map((w) => ({ w, entries: entries.filter((e) => e.weekday === w) })).filter((d) => d.entries.length);
  const starts = entries.map((e) => e.start);
  const ends = entries.map((e) => e.end);
  const first = Math.floor((starts.length ? Math.min(...starts) : 480) / 60) * 60;
  const last = Math.max(first + 60, Math.ceil((ends.length ? Math.max(...ends) : 840) / 60) * 60);
  const height = ((last - first) / 60) * hourHeight;
  let order = 0;
  const columns = days.map(({ w, entries: dayEntries }, column) => {
    const layout = timetableLayout(dayEntries, { splitAtBreaks: true });
    const blocks = layout.clusters.flatMap((cluster) => cluster.blocks.map((p) => ({ ...p, lanes: cluster.columns })));
    const items = blocks.map(({ block, column: lane, lanes }) => {
      const entry = block.entries[0];
      const top = ((block.start - first) / 60) * hourHeight;
      const h = Math.max(14, ((block.end - block.start) / 60) * hourHeight - 3);
      order += 1;
      const delay = (block.start / 420) % 3.4 - 3.4;
      return `<span class="week-glance-block" style="--tint:${entryColor(entry, store)};top:${top}px;height:${h}px;left:calc(${(lane / lanes) * 100}%);width:calc(${100 / lanes}% - 2px);--i:${column + order % 6}">
        <span class="draft-sheen" style="animation-delay:${delay.toFixed(3)}s"></span><span class="week-glance-name">${esc(entry.title || 'Senza titolo')}</span></span>`;
    }).join('');
    const pauses = layout.breaks.map((entry) => {
      const top = ((entry.start - first) / 60) * hourHeight;
      const h = Math.max(5, (duration(entry) / 60) * hourHeight - 1);
      return `<span class="week-glance-break" style="background:${entryColor(entry, store)};top:${top}px;height:${h}px;--i:${column + Math.min(blocks.length, 6)}"></span>`;
    }).join('');
    return `<div class="week-glance-day"><small>${esc(Weekday.shortName(w))}</small><div class="week-glance-col" style="height:${height}px">${items}${pauses}</div></div>`;
  }).join('');
  return `<div class="week-glance" role="img" aria-label="Anteprima della settimana" data-key="glance-${esc(key)}">${columns}</div>`;
}

// MARK: - Class Timetable

/**
 * Importazione di un orario di Class Timetable (4.1, richiesta dell'utente all'app): l'anteprima
 * della settimana, la settimana della rotazione (se ce n'è più di una), i colori e gli intervalli da
 * aggiungere (Class Timetable non li ha), poi l'orario si sostituisce o si aggiunge dove è libero.
 * `file` viene da `readClassTimetable`.
 */
export function classTimetableSheet(ctx, file, fileName) {
  const id = nextID('ct-import');
  const s = sheetState(ctx, id, () => ({ file, fileName, week: file.currentWeek, includesColors: file.colors.size > 0, settings: { breaks: [] } }));
  // Il primo intervallo proposto: dieci minuti prima della fine della terza ora, come nella
  // generazione (con la durata più comune delle lezioni della settimana scelta).
  s.suggestedBreakStart = () => {
    const lessons = classTimetableEntries(s.file, s.week, false);
    const firstStart = lessons.length ? Math.min(...lessons.map((e) => e.start)) : 480;
    const lengths = new Map();
    for (const e of lessons) lengths.set(duration(e), (lengths.get(duration(e)) ?? 0) + 1);
    let length = 60;
    let best = -1;
    for (const [value, count] of lengths) {
      if (count > best || (count === best && value < length)) {
        length = value;
        best = count;
      }
    }
    return firstStart + length * 3 - 10;
  };
  return { id, render: (c) => renderClassTimetable(c, id), onClose: () => forget(ctx, id), closesOnSessionChange: true };
}

/** Le lezioni della settimana scelta con gli intervalli, in ordine. */
function classTimetableImportEntries(s) {
  const lessons = classTimetableEntries(s.file, s.week, s.includesColors);
  return { lessons, entries: [...lessons, ...timetableBreaks(s.settings.breaks, lessons)].sort((a, b) => (a.weekday - b.weekday) || (a.start - b.start)) };
}

function classTimetableSummary(lessons) {
  const count = plural(lessons.length, '1 lezione', '# lezioni');
  const weekdays = [...new Set(lessons.map((e) => e.weekday))].sort((a, b) => a - b);
  if (!weekdays.length) return count;
  if (weekdays.length === 1) return `${count}, ${Weekday.withArticle(weekdays[0])}`;
  return `${count}, da ${Weekday.lower(weekdays[0])} a ${Weekday.lower(weekdays.at(-1))}`;
}

function renderClassTimetable(ctx, id) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  const { file } = s;
  const { lessons, entries } = classTimetableImportEntries(s);
  const hasColors = file.colors.size > 0;
  const header = `<div class="ct-header"><span class="ct-header-art shaped">${shape('cookie9Sided')}${icon('download')}</span>
    <span class="ct-header-text"><strong>${esc(s.fileName)}</strong><small>${esc(classTimetableSummary(lessons))}</small></span></div>`;
  const preview = lessons.length
    ? weekGlance(ctx, entries, { key: `${s.week}-${s.includesColors}` })
    : emptyState('Settimana vuota', 'calendar', 'In questa settimana della rotazione non ci sono lezioni.');
  const options = [];
  if (file.weeks > 1) {
    const weeks = Array.from({ length: file.weeks }, (_, i) => [i, i === file.currentWeek ? `Settimana ${i + 1} (in corso)` : `Settimana ${i + 1}`]);
    options.push(listItem({
      title: 'Settimana', subtitle: `Class Timetable ha una rotazione di ${file.weeks} settimane`, cls: 'form-row multiline',
      leading: `<span class="form-icon">${icon('repeat')}</span>`,
      trailing: select(weeks, s.week, 'ct-week', { label: 'Settimana', params: { sheet: id } }),
    }));
  }
  if (hasColors) {
    options.push(toggleRow('Usa i colori di Class Timetable', s.includesColors, 'ct-colors', { iconName: 'palette', params: { sheet: id }, subtitle: 'Spento, ogni materia prende il colore di BCW' }));
  }
  const footer = file.weeks > 1
    ? 'BCW ha un orario solo, uguale ogni settimana: scegli quale settimana importare.'
    : 'Le informazioni aggiunte in Class Timetable diventano le note degli eventi.';
  const freeNote = store.alignment === 'automatic' && entries.some((e) => !isAutoAligned(e))
    ? `<p class="list-footer">Alcune lezioni non cominciano all'ora o alla mezz'ora: per tenere gli orari esatti l'orario passerà all'allineamento libero, che si cambia in Modifica orario.</p>`
    : '';
  const body = `<div class="sheet-pad stack gap-20 ct-import">
    ${header}
    ${preview}
    ${options.length ? listGroup(options, { footer }) : ''}
    ${lessons.length ? breaksGroup(id, s.settings.breaks) : ''}
    ${freeNote}
  </div>`;
  const trailing = `<button class="btn filled xs" data-action="ct-import" data-sheet="${id}"${lessons.length ? '' : ' disabled'}>${icon('download')}<span>Importa</span></button>`;
  return { title: 'Class Timetable', size: 'large', trailing, body };
}

function applyClassTimetable(ctx, id, replacing) {
  const s = sheetState(ctx, id, {});
  const store = ctx.model.timetable;
  // Gli eventi si calcolano qui, dallo stato del momento (con gli intervalli appena aggiunti).
  store.importEntries(classTimetableImportEntries(s).entries, replacing);
  const count = store.timetable.entries.length;
  ctx.closeSheet();
  ctx.toast(plural(count, 'Orario importato: 1 evento', 'Orario importato: # eventi'), 'checkCircle');
}

// MARK: - Verifiche nascoste

function hiddenItems(ctx) {
  const store = ctx.model.timetable;
  return ctx.model.agenda.filter((e) => e.kind === 'test').sort((a, b) => a.begin - b.begin).map((test) => {
    const { unmatched } = matchTests([test], store.entriesOn(test.begin));
    const isUnmatched = unmatched.length > 0;
    return { test, unmatched: isUnmatched, reason: store.hiddenReason(test, isUnmatched) };
  });
}

export function hiddenTestsSheet(ctx) {
  const id = nextID('tt-hidden');
  return { id, render: (c) => renderHidden(c, id), onClose: () => forget(ctx, id) };
}

function hiddenRow(store, item, overridden = false) {
  const { test, reason } = item;
  let line;
  if (overridden) line = `${icon('eye', { cls: 'small' })}Mostrata a mano · regola «${esc(store.ruleReason(test, item.unmatched))}»`;
  else if (reason?.manual) line = `${icon('hand', { cls: 'small' })}Nascosta a mano`;
  else line = `${icon('filter', { cls: 'small' })}Nascosta dalla regola «${esc(reason?.rule ?? '')}»`;
  const action = overridden
    ? `<button class="btn text xs" data-action="tt-hidden-reset" data-id="${test.id}" title="Torna a nascondere la verifica come dice la regola">Nascondi</button>`
    : `<button class="btn text xs" data-action="tt-test-hide" data-id="${test.id}" data-hide="0" data-unmatched="${item.unmatched ? '1' : '0'}" title="Mostra di nuovo la verifica nell'orario">Mostra</button>`;
  return `<div class="list-item tt-hidden-row"><span class="tt-test-icon">${icon('test')}</span><div class="grow">
    <span class="caption em" style="color:var(--primary)">${esc(fmt.longDay(test.begin))}</span>
    <span class="title-line"><strong>${esc(test.title)}</strong>${smartMark(test)}</span>${test.notes ? `<p class="tt-test-notes clamp-3">${esc(test.notes)}</p>` : ''}
    ${test.authorName ? `<p class="row-caption">${esc(test.authorName)}</p>` : ''}<p class="row-caption reason">${line}</p>${smartQuestion(test)}</div>${action}</div>`;
}

function renderHidden(ctx, id) {
  const s = sheetState(ctx, id, () => ({ showsPast: false }));
  const store = ctx.model.timetable;
  const items = hiddenItems(ctx);
  const today = startOfDay(new Date());
  const hidden = items.filter((i) => i.reason);
  const upcoming = hidden.filter((i) => i.test.begin >= today);
  const past = hidden.filter((i) => i.test.begin < today).reverse();
  const overridden = items.filter((i) => !i.reason && store.timetable.shownTests.includes(i.test.id) && store.ruleReason(i.test, i.unmatched));
  const count = rulesCount(store.timetable.testRules);
  const rulesRow = listItem({ title: 'Nascondi in automatico', action: 'tt-rules-open', leading: `<span class="form-icon">${icon('filter')}</span>`,
    trailing: `<span class="trailing">${count === 0 ? 'Nessuna' : count === 1 ? '1 regola' : `${count} regole`}</span>${icon('chevronRight', { cls: 'trailing-icon' })}` });
  let body = listGroup([rulesRow], { footer: 'Le regole nascondono da sole le verifiche segnate dai docenti su Classeviva, ad esempio quelle di un docente, di un giorno della settimana o di un periodo. Puoi sempre mostrarne una a mano.' });
  // Come nell'app, anche senza verifiche la sezione è una lista (con una riga che lo dice).
  body += listGroup(upcoming.length ? upcoming.map((i) => hiddenRow(store, i))
    : ['<div class="list-item"><span class="li-text"><strong class="secondary">Nessuna verifica nascosta nei prossimi giorni.</strong></span></div>'], { header: 'Prossime' });
  if (past.length) {
    body += `<div class="stack gap-8"><h3 class="list-header">Passate</h3>${s.showsPast ? listGroup(past.map((i) => hiddenRow(store, i))) : ''}
      ${button(s.showsPast ? 'Nascondi le verifiche passate' : `Mostra le verifiche passate (${past.length})`, { action: 'tt-hidden-past', params: { sheet: id }, style: 'text', cls: 'xs' })}</div>`;
  }
  if (overridden.length) {
    body += listGroup(overridden.map((i) => hiddenRow(store, i, true)), { header: 'Mostrate nonostante le regole', footer: 'Le hai mostrate a mano. "Nascondi" le restituisce alle regole.' });
  }
  return { title: 'Verifiche nascoste', size: 'large', body: `<div class="sheet-pad stack gap-20">${body}</div>` };
}

function rulesSheet(ctx) {
  const id = nextID('tt-rules');
  return { id, render: (c) => renderRules(c, id), onClose: () => forget(ctx, id) };
}

function renderRules(ctx, id) {
  const s = sheetState(ctx, id, () => {
    const today = startOfDay(new Date());
    return { from: today, to: addDays(today, 6), word: '' };
  });
  const store = ctx.model.timetable;
  const rules = store.timetable.testRules;
  const items = hiddenItems(ctx);
  const byRule = items.filter((i) => i.reason?.rule).length;
  const status = byRule === 0 ? 'Le regole non nascondono nessuna verifica.' : byRule === 1 ? 'Le regole nascondono 1 verifica.' : `Le regole nascondono ${byRule} verifiche.`;
  const tests = ctx.model.agenda.filter((e) => e.kind === 'test');
  const teachers = [...new Set([...tests.map((t) => t.authorName).filter(Boolean), ...rules.teachers])].sort((a, b) => a.localeCompare(b, 'it'));
  const subjects = new Map();
  for (const t of tests) if (t.subjectName) subjects.set(normalized(t.registerSubject ?? t.subjectName), t.subjectName);
  for (const key of rules.subjects) if (!subjects.has(key)) subjects.set(key, key.charAt(0).toLocaleUpperCase('it-IT') + key.slice(1));
  const subjectList = [...subjects.entries()].sort((a, b) => a[1].localeCompare(b[1], 'it'));
  // Come nell'app: la data in una pillola che apre il selettore di Material 3.
  const dateRow = (label, which, date) => `<div class="list-item"><span class="form-icon">${icon('calendarDay')}</span><span class="li-text"><strong>${label}</strong></span>
    <button class="date-field period-date" data-action="tt-rule-pick" data-sheet="${id}" data-which="${which}" aria-label="${label}: ${esc(fmt.longDay(date))}">${icon('calendarMonth', { cls: 'small' })}<span>${esc(fmt.longDay(date))}</span></button></div>`;

  let body = listGroup([`<div class="list-item"><span class="form-icon">${icon('eyeOff')}</span><span class="li-text"><strong>${esc(status)}</strong></span></div>`],
    { footer: 'Una verifica è nascosta se soddisfa almeno una regola. Le trovi tutte in Verifiche nascoste, da dove puoi mostrarle di nuovo.' });
  body += listGroup(Weekday.names.map((name, i) => toggleRow(name, rules.weekdays.includes(i + 1), 'tt-rule-weekday', { params: { weekday: i + 1 } })), { header: 'Giorni della settimana' });
  body += listGroup(teachers.length
    ? teachers.map((t) => toggleRow(t, rules.teachers.includes(t), 'tt-rule-teacher', { params: { value: t } }))
    : ['<div class="list-item"><span class="li-text"><strong class="secondary">Nessun docente ha ancora segnato verifiche.</strong></span></div>'],
  { header: 'Docenti', footer: 'Nasconde le verifiche segnate da questi docenti.' });
  if (subjectList.length) body += listGroup(subjectList.map(([key, name]) => toggleRow(name, rules.subjects.includes(key), 'tt-rule-subject', { params: { value: key } })), { header: 'Materie' });
  body += listGroup([
    ...rules.periods.map((p) => `<div class="list-item"><span class="form-icon">${icon('calendar')}</span><span class="li-text"><strong>${esc(fmt.shortDayWithYear(p.start))} – ${esc(fmt.shortDayWithYear(p.end))}</strong></span>
      ${iconButton('minusCircle', { action: 'tt-rule-period-remove', params: { id: p.id }, label: 'Rimuovi il periodo', cls: 'small danger' })}</div>`),
    dateRow('Dal', 'from', s.from),
    dateRow('Al', 'to', s.to),
    `<button class="list-item form-button" data-action="tt-rule-period-add" data-sheet="${id}"><span class="form-icon">${icon('plus')}</span><span class="li-text"><strong>Aggiungi il periodo</strong></span></button>`,
  ], { header: 'Periodi', footer: 'Nasconde le verifiche di questi periodi (estremi compresi), ad esempio durante una gita o uno scambio.' });
  body += listGroup([
    ...rules.keywords.map((w, i) => `<div class="list-item"><span class="form-icon">${icon('textSearch')}</span><span class="li-text"><strong>${esc(w)}</strong></span>
      ${iconButton('minusCircle', { action: 'tt-rule-word-remove', params: { index: i }, label: 'Rimuovi la parola', cls: 'small danger' })}</div>`),
    `<form class="list-item word-add" data-submit="tt-rule-word-add" data-sheet="${id}"><input class="text-input grow" type="text" placeholder="Parola o frase" value="${esc(s.word)}" data-input="tt-rule-word" data-sheet="${id}">
      <button class="btn tonal xs" type="submit"${s.word.trim() ? '' : ' disabled'}>Aggiungi</button></form>`,
  ], { header: 'Parole', footer: 'Nasconde le verifiche il cui testo contiene una di queste parole (ad esempio "recupero").' });
  body += listGroup([toggleRow('Verifiche senza lezione in orario', rules.unmatched, 'tt-rule-unmatched')], { footer: 'Nasconde le verifiche di materie che quel giorno non sono nel tuo orario.' });
  if (rulesCount(rules)) body += `<button class="btn tonal danger-text wide" data-action="tt-rules-clear">${icon('trash')}<span>Elimina tutte le regole</span></button>`;
  return { title: 'Nascondi in automatico', size: 'large', body: `<div class="sheet-pad stack gap-20">${body}</div>` };
}

function updateRules(ctx, change) {
  const store = ctx.model.timetable;
  const rules = structuredClone(store.timetable.testRules);
  change(rules);
  store.setTestRules(rules);
}

// MARK: - Azioni

/** Un intervallo di dieci minuti da `start`; `selects`: si apre subito per cambiarlo. */
function addBreak(s, start, selects) {
  const rule = { id: newID(), start: Math.min(Math.max(0, start), 23 * 60), duration: 10 };
  s.settings.breaks.push(rule);
  if (selects) s.selectedBreak = rule.id;
}

export const timetableSheetActions = {
  // Dettaglio
  'tt-detail-finish': (ctx, el) => finishDetail(ctx, el.dataset.sheet),
  'tt-detail-edit': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const entry = ctx.model.timetable.entry(s.entryID);
    if (!entry) return;
    ctx.closeSheet();
    setTimeout(() => ctx.openSheet(editorSheet(ctx, { entry })), 120);
  },
  'tt-detail-note': (ctx, el) => {
    const { store, entry, scope } = detailContext(ctx, el);
    if (entry) store.setNote(el.value, entry, scope);
  },
  'tt-detail-test': (ctx, el) => {
    const { store, entry, scope } = detailContext(ctx, el);
    if (entry) store.setTest(el.checked, entry, scope);
  },
  'tt-att-menu': (ctx, el) => {
    const base = `${el.dataset.sheet}-${el.dataset.scope}`;
    ctx.openMenu(el, [
      { label: 'Scegli un file…', icon: 'file', run: () => document.getElementById(`${base}-file`)?.click() },
      { label: 'Scegli una foto…', icon: 'image', run: () => document.getElementById(`${base}-photo`)?.click() },
    ], { align: 'start' });
  },
  'tt-att-files': async (ctx, el) => {
    const { store, entry, scope } = detailContext(ctx, el);
    const files = [...(el.files ?? [])];
    el.value = '';
    if (!entry) return;
    for (const file of files) {
      try {
        await store.attach(file, entry, scope, el.dataset.photo ? photoName(file) : file.name);
      } catch (error) {
        ctx.confirm({ title: 'Errore', message: `Impossibile allegare «${file.name}»: ${error.message}`, confirmLabel: 'OK', cancelLabel: null });
        return;
      }
    }
  },
  'tt-att-open': async (ctx, el) => {
    const { s, store, entry } = detailContext(ctx, el);
    if (!entry) return;
    const list = el.dataset.scope === 'day' ? store.occurrence(entry.id, s.day).attachments : entry.attachments;
    const attachment = list.find((a) => a.id === el.dataset.att);
    if (attachment) ctx.openFile(await store.openAttachment(attachment));
  },
  'tt-att-remove': (ctx, el) => {
    const { s, store, entry, scope } = detailContext(ctx, el);
    if (!entry) return;
    const list = el.dataset.scope === 'day' ? store.occurrence(entry.id, s.day).attachments : entry.attachments;
    const attachment = list.find((a) => a.id === el.dataset.att);
    if (attachment) store.removeAttachment(attachment, entry, scope);
  },
  'context-tt-attachment': (ctx, el, event) => {
    ctx.openMenu({ x: event?.clientX ?? 0, y: event?.clientY ?? 0 }, [
      { label: 'Rimuovi', icon: 'trash', destructive: true, run: () => timetableSheetActions['tt-att-remove'](ctx, el) },
    ], { align: 'start' });
  },

  // Editor
  'tt-ed-field': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.draft[el.dataset.field] = el.value;
  },
  'tt-ed-kind': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const d = s.draft;
    const kind = el.dataset.value;
    if (kind === d.kind) return;
    d.kind = kind;
    if (kind === 'breakTime') {
      if (!d.title) d.title = 'Intervallo';
      if (duration(d) > 30) d.end = d.start + 10;
    } else {
      if (d.title === 'Intervallo') d.title = '';
      if (usesAutomatic(ctx.model.timetable, d) && !isAutoAligned(d)) align(d);
    }
  },
  'tt-ed-suggest': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const store = ctx.model.timetable;
    ctx.openMenu(el, suggestions(ctx).map((sug) => ({
      label: sug.name, subtitle: sug.teacher ?? undefined,
      run: () => {
        const d = s.draft;
        d.title = sug.name;
        const key = normalized(sug.name);
        const existing = store.timetable.entries.find((e) => e.id !== d.id && matchKey(e) === key);
        if (existing) {
          d.subjectId = existing.subjectId ?? sug.subjectId;
          if (!d.teacher) d.teacher = existing.teacher;
          if (!d.room) d.room = existing.room;
          if (!d.color && existing.color && existing.color.type !== 'series') d.color = { ...existing.color };
        } else {
          d.subjectId = sug.subjectId;
          if (!d.teacher && sug.teacher) d.teacher = sug.teacher;
        }
        ctx.update();
      },
    })));
  },
  'tt-ed-weekday': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const w = Number(el.dataset.weekday);
    if (s.weekdays.has(w)) s.weekdays.delete(w); else s.weekdays.add(w);
    if (s.weekdays.size) s.draft.weekday = Math.min(...s.weekdays);
  },
  'tt-ed-live': (ctx, el) => {
    sheetState(ctx, el.dataset.sheet, {}).draft.liveActivity = LiveActivityChoice[el.value] ? el.value : null;
  },
  'tt-ed-day': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.draft.weekday = Number(el.value);
    s.weekdays = new Set([s.draft.weekday]);
  },
  'tt-ed-start-auto': (ctx, el) => {
    const d = sheetState(ctx, el.dataset.sheet, {}).draft;
    const length = duration(d);
    d.start = Math.min(Number(el.value), 1440 - length);
    d.end = d.start + length;
  },
  'tt-ed-duration': (ctx, el) => {
    const d = sheetState(ctx, el.dataset.sheet, {}).draft;
    const length = Number(el.dataset.value);
    d.start = Math.min(d.start, 1440 - length);
    d.end = d.start + length;
  },
  'tt-ed-start': (ctx, el) => {
    const d = sheetState(ctx, el.dataset.sheet, {}).draft;
    const value = TimeOfDay.parse(el.value);
    if (value == null) return;
    const length = Math.max(1, duration(d));
    d.start = value;
    d.end = Math.min(1440, value + length);
  },
  'tt-ed-end': (ctx, el) => {
    const d = sheetState(ctx, el.dataset.sheet, {}).draft;
    const value = TimeOfDay.parse(el.value);
    if (value == null) return;
    d.end = value === 0 ? 1440 : value;
  },
  'tt-ed-color': (ctx, el) => ctx.pushSheet(colorPickerSheet(ctx, el.dataset.sheet)),
  'tt-ed-save': (ctx, el) => saveEditor(ctx, el.dataset.sheet),
  'tt-ed-delete': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const entry = ctx.model.timetable.entry(s.draft.id);
    if (entry) deleteEntryDialog(ctx, { ...entry, title: s.draft.title || entry.title }, () => ctx.closeSheet());
  },

  // Colori
  'tt-color-pick': (ctx, el) => {
    const d = sheetState(ctx, el.dataset.sheet, {}).draft;
    if (!d) return;
    switch (el.dataset.type) {
      case 'auto': d.color = null; break;
      case 'pastel': d.color = { type: 'pastel', index: Number(el.dataset.index) }; break;
      default: d.color = { type: 'custom', hex: Number(el.dataset.hex) };
    }
  },
  'tt-color-custom': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).custom = el.value; },
  'tt-color-use': (ctx, el) => {
    const hex = parseHex(sheetState(ctx, el.dataset.sheet, {}).custom);
    sheetState(ctx, el.dataset.editor, {}).draft.color = { type: 'custom', hex };
  },
  'tt-color-save': (ctx, el) => {
    const hex = parseHex(sheetState(ctx, el.dataset.sheet, {}).custom);
    ctx.model.timetable.saveCustomColor(hex);
    sheetState(ctx, el.dataset.editor, {}).draft.color = { type: 'custom', hex };
  },
  'context-tt-color': (ctx, el, event) => {
    const hex = Number(el.dataset.hex);
    ctx.openMenu({ x: event?.clientX ?? 0, y: event?.clientY ?? 0 }, [
      { label: 'Elimina colore', icon: 'trash', destructive: true, run: () => ctx.model.timetable.deleteCustomColor(hex) },
    ], { align: 'start' });
  },
  'tt-palette-edit': (ctx, el) => ctx.pushSheet(paletteEditorSheet(ctx, ctx.model.timetable.palette(el.dataset.palette))),
  'context-tt-palette': (ctx, el, event) => {
    const palette = ctx.model.timetable.palette(el.dataset.palette);
    ctx.openMenu({ x: event?.clientX ?? 0, y: event?.clientY ?? 0 }, [
      { label: 'Modifica', icon: 'edit', run: () => ctx.pushSheet(paletteEditorSheet(ctx, palette)) },
    ], { align: 'start' });
  },
  'tt-palette-new': (ctx, el) => {
    const colors = el.dataset?.colors ? el.dataset.colors.split(',').map((c) => parseInt(c, 16)) : [0xA6D8F2, 0x2F6FB5];
    ctx.pushSheet(paletteEditorSheet(ctx, { id: newID(), name: '', colors, isGradient: true }));
  },
  'tt-pal-name': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).palette.name = el.value; },
  'tt-pal-gradient': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).palette.isGradient = el.checked; },
  'tt-pal-color': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).palette.colors[Number(el.dataset.index)] = parseHex(el.value); },
  'tt-pal-up': (ctx, el) => {
    const colors = sheetState(ctx, el.dataset.sheet, {}).palette.colors;
    const i = Number(el.dataset.index);
    [colors[i - 1], colors[i]] = [colors[i], colors[i - 1]];
  },
  'tt-pal-remove': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).palette.colors.splice(Number(el.dataset.index), 1); },
  'tt-pal-add': (ctx, el) => {
    const colors = sheetState(ctx, el.dataset.sheet, {}).palette.colors;
    colors.push(colors.at(-1) ?? 0x8FA3B8);
  },
  'tt-pal-save': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const palette = { ...s.palette, name: s.palette.name.trim() || 'La mia palette' };
    ctx.model.timetable.savePalette(palette);
    ctx.closeSheet();
  },
  'tt-pal-delete': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    ctx.confirm({
      title: `Eliminare la palette «${s.palette.name}»?`, message: 'Gli eventi colorati con questa palette torneranno al colore automatico.',
      confirmLabel: 'Elimina', destructive: true,
      onConfirm: () => { ctx.model.timetable.deletePalette(s.palette.id); ctx.closeSheet(); },
    });
  },

  // Colora una giornata
  'tt-series-day': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.weekday = Number(el.value);
    s.chosen = new Set();
    s.anchor = null;
  },
  'tt-series-palette': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).paletteID = el.dataset.palette; },
  'tt-series-toggle': (ctx, el, event) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const id = el.dataset.entry;
    if (event?.shiftKey && s.anchor) {
      const lessons = ctx.model.timetable.entries(s.weekday, false).filter((e) => !isBreak(e)).sort(order);
      const a = lessons.findIndex((e) => e.id === s.anchor);
      const b = lessons.findIndex((e) => e.id === id);
      if (a >= 0 && b >= 0) {
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) s.chosen.add(lessons[i].id);
        return;
      }
    }
    if (s.chosen.has(id)) s.chosen.delete(id);
    else { s.chosen.add(id); s.anchor = id; }
  },
  'tt-series-all': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.chosen = new Set(ctx.model.timetable.entries(s.weekday, false).filter((e) => !isBreak(e)).map((e) => e.id));
  },
  'tt-series-none': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.chosen = new Set();
    s.anchor = null;
  },
  'tt-series-apply': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const store = ctx.model.timetable;
    const paletteID = store.palette(s.paletteID) ? s.paletteID : builtInPalettes[1].id;
    store.applyPalette(paletteID, [...s.chosen]);
    ctx.closeSheet();
  },
  'tt-series-clear': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    ctx.model.timetable.applyPalette(null, [...s.chosen]);
    ctx.closeSheet();
  },

  // Sposta gli orari
  'tt-shift-step': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const weekday = Number(el.dataset.weekday) || null;
    leaveMinutesField();
    navigator.vibrate?.(4);
    setShiftMinutes(s, weekday, shiftValue(s, weekday) + Number(el.dataset.delta));
  },
  // Toccando i minuti si scrive un valore nuovo: il numero di prima è già selezionato.
  'tt-shift-focus': (ctx, el) => { requestAnimationFrame(() => { if (document.activeElement === el) el.select(); }); },
  'tt-shift-sign': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const weekday = Number(el.dataset.weekday) || null;
    setShiftMinutes(s, weekday, -shiftValue(s, weekday));
  },
  'tt-shift-type': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const weekday = Number(el.dataset.weekday) || null;
    const digits = el.value.replace(/\D/g, '');
    if (digits !== el.value) el.value = digits;
    const typed = Math.min(Number(digits) || 0, SHIFT_LIMIT);
    setShiftMinutes(s, weekday, shiftValue(s, weekday) < 0 ? -typed : typed);
  },
  'tt-shift-shortcut': (ctx, el) => {
    leaveMinutesField();
    navigator.vibrate?.(4);
    setShiftMinutes(sheetState(ctx, el.dataset.sheet, {}), null, Number(el.dataset.value));
  },
  'tt-shift-breaks': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).includesBreaks = el.checked; },
  'tt-shift-day': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const weekday = Number(el.dataset.weekday);
    if (s.expanded.has(weekday)) s.expanded.delete(weekday);
    else s.expanded.add(weekday);
  },
  'tt-shift-entry': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    navigator.vibrate?.(4);
    if (s.excluded.has(el.dataset.entry)) s.excluded.delete(el.dataset.entry);
    else s.excluded.add(el.dataset.entry);
  },
  'tt-shift-apply': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const store = ctx.model.timetable;
    const moves = shiftMoves(store, s);
    if (!moves.size) return;
    navigator.vibrate?.(10);
    store.shift(moves, { freeAlignment: shiftLeavesAutomatic(store, moves) });
    ctx.closeSheet();
  },

  // Generatore
  'tt-gen-first': (ctx, el) => {
    const v = TimeOfDay.parse(el.value);
    if (v != null) sheetState(ctx, el.dataset.sheet, {}).settings.firstHourStart = v;
  },
  'tt-gen-first-pick': (ctx, el) => {
    const input = el.closest('.gen-tile').querySelector('input');
    input.focus();
    // Dove manca (o il browser non vuole) si scrive nel campo.
    try { input.showPicker?.(); } catch { /* resta il fuoco */ }
  },
  'tt-gen-choice': (ctx, el) => {
    const { settings } = sheetState(ctx, el.dataset.sheet, {});
    const { options, value, set } = generationChoices[el.dataset.choice];
    const current = value(ctx.prefs, settings);
    ctx.openMenu(el, options.map(([v, label, subtitle]) => ({
      label: capFirst(label), subtitle, checked: v === current, run: () => { set(ctx.prefs, settings, v); ctx.update(); },
    })), { align: 'start' });
  },
  'tt-gen-break-select': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.selectedBreak = s.selectedBreak === el.dataset.id ? null : el.dataset.id;
  },
  'tt-gen-break-between': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    navigator.vibrate?.(5);
    addBreak(s, s.settings.firstHourStart + s.settings.hourLength * Number(el.dataset.hour) - 10, true);
  },
  'tt-gen-length': (ctx, el) => {
    const g = sheetState(ctx, el.dataset.sheet, {}).settings;
    g.hourLength = Math.min(120, Math.max(30, g.hourLength + Number(el.dataset.delta)));
  },
  'tt-gen-break-start': (ctx, el) => {
    const v = TimeOfDay.parse(el.value);
    if (v != null) sheetState(ctx, el.dataset.sheet, {}).settings.breaks[Number(el.dataset.index)].start = v;
  },
  'tt-gen-break-dur': (ctx, el) => {
    const b = sheetState(ctx, el.dataset.sheet, {}).settings.breaks[Number(el.dataset.index)];
    b.duration = Math.min(60, Math.max(5, b.duration + Number(el.dataset.delta)));
  },
  'tt-gen-break-remove': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    s.settings.breaks.splice(Number(el.dataset.index), 1);
    s.selectedBreak = null;
  },
  'tt-gen-break-add': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const g = s.settings;
    const last = g.breaks.reduce((max, b) => Math.max(max, b.start), -1);
    addBreak(s, last >= 0 ? last + 120 : (s.suggestedBreakStart?.() ?? g.firstHourStart + g.hourLength * 3 - 10), !!el.dataset.select);
  },
  'tt-gen-break-clear': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).settings.breaks = []; },
  'tt-gen-run': (ctx, el) => runGenerator(ctx, el.dataset.sheet),

  // Class Timetable
  'ct-week': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).week = Number(el.value); },
  'ct-colors': (ctx, el) => { const s = sheetState(ctx, el.dataset.sheet, {}); s.includesColors = !s.includesColors; },
  'ct-import': (ctx, el) => {
    const id = el.dataset.sheet;
    if (ctx.model.timetable.isEmpty) {
      applyClassTimetable(ctx, id, true);
      return;
    }
    ctx.confirm({
      title: 'Hai già un orario',
      message: "Sostituendolo, eventi, note, file e verifiche segnate a mano dell'orario attuale verranno eliminati.",
      actions: [
        { label: "Sostituisci l'orario attuale", destructive: true, run: () => applyClassTimetable(ctx, id, true) },
        { label: 'Aggiungi solo dove è libero', run: () => applyClassTimetable(ctx, id, false) },
        { label: 'Annulla', cancel: true },
      ],
    });
  },

  // Verifiche nascoste e regole
  'tt-hidden-past': (ctx, el) => { const s = sheetState(ctx, el.dataset.sheet, {}); s.showsPast = !s.showsPast; },
  'tt-hidden-reset': (ctx, el) => ctx.model.timetable.resetTestOverride(Number(el.dataset.id)),
  'tt-rules-open': (ctx) => ctx.pushSheet(rulesSheet(ctx)),
  'tt-rule-weekday': (ctx, el) => updateRules(ctx, (r) => {
    const w = Number(el.dataset.weekday);
    r.weekdays = el.checked ? [...new Set([...r.weekdays, w])] : r.weekdays.filter((x) => x !== w);
  }),
  'tt-rule-teacher': (ctx, el) => updateRules(ctx, (r) => {
    const v = el.dataset.value;
    r.teachers = el.checked ? [...new Set([...r.teachers, v])] : r.teachers.filter((x) => x !== v);
  }),
  'tt-rule-subject': (ctx, el) => updateRules(ctx, (r) => {
    const v = el.dataset.value;
    r.subjects = el.checked ? [...new Set([...r.subjects, v])] : r.subjects.filter((x) => x !== v);
  }),
  'tt-rule-pick': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const from = el.dataset.which === 'from';
    ctx.openDatePicker({
      selection: from ? s.from : s.to,
      min: from ? null : s.from,
      onPick: (day) => {
        if (!from) {
          s.to = day;
          return;
        }
        s.from = day;
        if (s.to < s.from) s.to = s.from;
      },
    });
  },
  'tt-rule-period-add': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    updateRules(ctx, (r) => { r.periods.push({ id: newID(), start: startOfDay(s.from), end: startOfDay(s.to < s.from ? s.from : s.to) }); });
  },
  'tt-rule-period-remove': (ctx, el) => updateRules(ctx, (r) => { r.periods = r.periods.filter((p) => p.id !== el.dataset.id); }),
  'tt-rule-word': (ctx, el) => { sheetState(ctx, el.dataset.sheet, {}).word = el.value; },
  'tt-rule-word-add': (ctx, el) => {
    const s = sheetState(ctx, el.dataset.sheet, {});
    const word = s.word.trim();
    if (!word) return;
    updateRules(ctx, (r) => { if (!r.keywords.includes(word)) r.keywords.push(word); });
    s.word = '';
    // Il campo ha ancora il fuoco (Invio) e il morph non ne cambia il valore: va svuotato qui,
    // o la parola aggiunta resterebbe scritta, con "Aggiungi" attivo.
    const input = el.querySelector?.('input');
    if (input) input.value = '';
  },
  'tt-rule-word-remove': (ctx, el) => updateRules(ctx, (r) => { r.keywords.splice(Number(el.dataset.index), 1); }),
  'tt-rule-unmatched': (ctx, el) => updateRules(ctx, (r) => { r.unmatched = el.checked; }),
  'tt-rules-clear': (ctx) => ctx.model.timetable.setTestRules(noRules()),
};

export { pill };
