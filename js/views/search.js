// Ricerca globale su compiti, voti, lezioni, comunicazioni, materiale, note e assenze. Sui telefoni si
// apre dalla barra in cima alla Dashboard (i risultati prendono il posto della pagina); sugli schermi
// larghi dal campo nella barra in alto. Dalla 4.2 capisce le frasi (`js/smart/query.js`): ciò che ha
// capito sta nei chip sotto la barra, che si tolgono con un tocco.

import {
  gradeBadge, subjectTag, filterChip, emptyState, listGroup, listItem, loadingCard, segCell, statusBanner, iconBadge,
} from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { AbsenceKind, NoteCategory } from '../models.js';
import { hasAllLessons, loadYearLessons, searchIndex } from '../smart/model.js';
import { subjectInSentence } from '../smart/names.js';
import { SearchKind, SmartQuery } from '../smart/query.js';
import { sorted } from '../smart/search.js';
import { isActiveTest } from '../smart/summary.js';
import { addMonths, esc, fmt, startOfDay, uniqueSorted } from '../util.js';
import { agendaCell } from './smart.js';

const kinds = [['Verifiche', 'test'], ['Interrogazioni', 'person'], ['Compiti', 'book'], ['Comunicazioni', 'megaphone']];
const agendaKinds = ['tests', 'homework', 'events'];
/** Quanti risultati si vedono per ogni tipo prima di "Mostra tutti". */
const SHOWN = 10;
const chevron = icon('chevronRight', { cls: 'trailing-icon' });

/** `asked`: la frase letta; `expanded`: i gruppi aperti con "Mostra tutti"; `requested`: la frase cercata per significato. */
function searchState(ctx) {
  const s = ctx.state('search', { query: '' });
  s.expanded ??= new Set();
  return s;
}

// MARK: - Lavori che partono quando si smette di scrivere

/** Gli argomenti delle lezioni di tutto l'anno: `{ query, timer, isLoading }`. */
let lessons = null;
/** La ricerca per significato: `{ key, timer, abort, docs, isWorking, error }`. */
let related = null;

function stopRelated() {
  clearTimeout(related?.timer);
  related?.abort.abort();
  related = null;
}

function stopSearch() {
  if (!lessons?.isLoading) {
    clearTimeout(lessons?.timer);
    lessons = null;
  }
  stopRelated();
}

/** Gli argomenti delle lezioni si scaricano solo se servono, quando si smette di scrivere. */
function loadLessons(ctx, query) {
  if (lessons?.isLoading || lessons?.query === query || hasAllLessons(ctx.model)) return;
  clearTimeout(lessons?.timer);
  const job = { query, isLoading: false };
  job.timer = setTimeout(async () => {
    job.isLoading = true;
    ctx.update();
    try { await loadYearLessons(ctx.model); } catch { /* senza rete restano quelle già scaricate */ } finally {
      job.isLoading = false;
      ctx.update();
    }
  }, 600);
  lessons = job;
}

/** Cerca per significato; `delay`: in automatico si aspetta che l'utente smetta di scrivere. */
function findRelated(ctx, key, asked, index, delay) {
  if (related?.key === key) return;
  stopRelated();
  const job = { key, abort: new AbortController(), docs: [], isWorking: true, error: null };
  job.timer = setTimeout(async () => {
    try {
      job.docs = await ctx.model.smart.findRelated(asked, index, job.abort.signal);
    } catch (error) {
      if (!job.abort.signal.aborted) job.error = error.message;
    } finally {
      job.isWorking = false;
      if (related === job) ctx.update();
    }
  }, delay);
  related = job;
}

// MARK: - Righe

/** La riga di una cosa trovata. */
function resultRow(ctx, doc) {
  const { item } = doc;
  const link = (title, subtitle, leading, to) => listItem({ title, subtitle, action: 'navigate', params: { to }, leading, trailing: chevron });
  switch (doc.kind) {
    case 'grades':
      return segCell(`<div class="search-grade">${gradeBadge(item, 44)}
        <div class="grow">${subjectTag(item.subjectName, item.subjectId)}<p class="row-caption">${esc([item.kind, fmt.shortDay(item.date), item.notes].filter(Boolean).join(' · '))}</p></div></div>`);
    case 'lessons':
      return segCell(`${subjectTag(item.subjectName, item.subjectId)}<p class="study-topic">${esc(item.topic)}</p>
        <p class="row-caption">${esc([fmt.relativeDayName(item.day), item.authorName].filter(Boolean).join(' · '))}</p>`);
    case 'notices':
      return link(item.title, [item.category, item.publishedAt ? fmt.shortDay(item.publishedAt) : null].filter(Boolean).join(' · '), iconBadge('megaphone', 'var(--primary)', 40), `noticeboard/${item.id}`);
    case 'files':
      return link(item.content.name, `${item.teacher.name} · ${item.folder}`, iconBadge(item.content.icon, 'var(--tertiary)', 40), 'didactics');
    case 'notes':
      return listItem({ title: item.text, subtitle: `${NoteCategory[item.category].singular} · ${fmt.shortDay(item.date)}`, leading: iconBadge('messageAlert', 'var(--poor)', 40), cls: 'multiline' });
    case 'absences':
      return link(AbsenceKind[item.kind].title, [fmt.shortDayWithYear(item.date), item.justificationReason].filter(Boolean).join(' · '), iconBadge(AbsenceKind[item.kind].icon, 'var(--secondary)', 40), 'absences');
    default:
      return agendaCell(ctx, item, { scope: 'se', showsDate: true });
  }
}

/** I risultati di un tipo; oltre i primi si aprono con "Mostra tutti". */
function resultGroup(ctx, s, docs, title) {
  const showsAll = s.expanded.has(title);
  const rows = (showsAll ? docs : docs.slice(0, SHOWN)).map((d) => resultRow(ctx, d));
  if (docs.length > SHOWN) {
    rows.push(`<button class="list-item more-row" data-action="search-more" data-title="${esc(title)}" aria-expanded="${showsAll}">${icon(showsAll ? 'chevronUp' : 'chevronDown')}<span>${showsAll ? 'Mostra meno' : `Mostra tutti (${docs.length})`}</span></button>`);
  }
  return listGroup(rows, { header: docs.length > SHOWN ? `${title} · ${docs.length}` : title });
}

/** Prima di scrivere: scorciatoie per tipo, esempi di frasi e le materie. */
function suggestions(ctx) {
  const { model } = ctx;
  const today = startOfDay(new Date());
  const chips = (title, content) => `<section class="list-section"><h3 class="list-header">${title}</h3><div class="flow-chips">${content}</div></section>`;
  const parts = [chips('Cerca per tipo', kinds.map(([label, iconName]) =>
    `<button class="btn tonal" data-action="search-suggestion" data-value="${esc(label)}">${icon(iconName)}<span>${esc(label)}</span></button>`).join(''))];
  if (ctx.prefs.smartSearch) {
    const subject = model.agenda.find((e) => isActiveTest(e) && e.day >= today)?.subjectName ?? model.subjects[0]?.name;
    const examples = [subject ? `Verifiche di ${subjectInSentence(subject)}` : null, 'Voti sotto il 6', 'Compiti della prossima settimana',
      `Lezioni di ${addMonths(today, -1).toLocaleDateString('it-IT', { month: 'long' })}`].filter(Boolean);
    parts.push(listGroup(examples.map((title) => listItem({ title, action: 'search-suggestion', params: { value: title, done: 1 }, leading: `<span class="form-icon">${icon('search')}</span>` })), { header: 'Prova a scrivere' }));
  }
  const subjects = uniqueSorted(model.grades.map((g) => g.subjectName)).slice(0, 10);
  if (subjects.length) parts.push(chips('Materie', subjects.map((t) => filterChip(t, { action: 'search-suggestion', params: { value: t } })).join('')));
  return `<div class="stack gap-20 search-suggestions">${parts.join('')}</div>`;
}

/** Ciò che BCW ha capito della frase: toccando un chip quel pezzo sparisce dal campo. */
function termChips(asked) {
  if (!asked.terms.length && !asked.corrected) return '';
  return `<div class="stack gap-8" data-key="terms">${asked.corrected ? `<p class="secondary small">Risultati per "${esc(asked.text.trim())}"</p>` : ''}
    ${asked.terms.length ? `<div class="flow-chips">${asked.terms.map((t, i) => `<button class="chip selected" data-action="search-term"${data({ index: i })} aria-label="Togli ${esc(t.label)}">${icon(t.icon)}<span>${esc(t.label)}</span>${icon('x')}</button>`).join('')}</div>` : ''}</div>`;
}

export const search = {
  title: 'Cerca',

  render(ctx) {
    const { model, prefs } = ctx;
    const s = searchState(ctx);
    ctx.task('search-didactics', () => (model.didactics.length ? null : model.loadDidactics()));
    const q = s.query.trim();
    if (!q) {
      stopSearch();
      return { title: 'Cerca', body: suggestions(ctx) };
    }

    const today = startOfDay(new Date());
    const index = searchIndex(model);
    const asked = prefs.smartSearch ? index.parse(q, today) : SmartQuery.plain(q);
    s.asked = asked;

    const wantsLessons = prefs.smartSearch && q.length >= 4 && (asked.kinds.includes('lessons') || (!asked.kinds.length && asked.words.length > 0));
    if (wantsLessons) loadLessons(ctx, q);
    const loadingLessons = wantsLessons && lessons?.isLoading === true;

    // La ricerca per significato si aggiunge a quella per parole. Se tutto resta sul computer parte da
    // sola quando si smette di scrivere, altrimenti la chiede l'utente.
    const mode = model.smart.meaningSearch;
    const canAsk = asked.meaning.length >= 3;
    if (canAsk && (mode === 'automatic' || (mode === 'onRequest' && s.requested === q))) {
      // Le lezioni che stanno arrivando cambierebbero tutto: si aspettano.
      if (!loadingLessons) findRelated(ctx, `${q}|${index.docs.length}`, asked, index, mode === 'automatic' ? 900 : 0);
    } else {
      stopRelated();
    }

    let found = index.search(asked, today);
    // Nessuno risponde a tutta la frase: le stesse parole, ovunque siano.
    const isLoose = !found.length && asked.hasFilters;
    if (isLoose) found = index.search(asked.loose(), today);
    const shown = new Set(found.flatMap(([, docs]) => docs.map((d) => d.key)));
    const others = (related?.docs ?? []).filter((d) => !shown.has(d.key));

    const parts = [termChips(asked)];
    const byMeaning = () => {
      if (others.length) parts.push(resultGroup(ctx, s, others, found.length ? "Potrebbero c'entrare" : 'Per significato'));
      if (related?.error) parts.push(statusBanner(related.error, 'info'));
      else if (related?.isWorking) parts.push(loadingCard('Cerco anche per significato…'));
      else if (related && mode === 'onRequest' && !others.length) parts.push(statusBanner("Per significato non c'è altro.", 'search'));
      else if (!related && mode === 'onRequest' && canAsk) {
        parts.push(listGroup([listItem({
          title: 'Cerca anche per significato', subtitle: `Manda a ${model.smart.serviceHost} solo le parole cercate`, action: 'search-meaning',
          leading: `<span class="form-icon">${icon('sparkles')}</span>`, cls: 'form-button multiline',
        })]));
      }
    };

    if (!found.length) {
      if (loadingLessons) parts.push(loadingCard('Cerco negli argomenti delle lezioni…'));
      else {
        if (!related?.isWorking && !others.length) {
          parts.push(emptyState(`Nessun risultato per "${q}"`, 'search', asked.terms.length
            ? 'Prova a togliere uno dei filtri qui sopra.' : "Controlla l'ortografia o prova con un'altra ricerca."));
        }
        byMeaning();
      }
      return { title: 'Cerca', body: `<div class="search-results">${parts.join('')}</div>` };
    }

    if (isLoose) parts.push(statusBanner('Niente risponde a tutta la frase: ecco dove compaiono le parole.', 'search'));
    const inAgenda = found.filter(([kind]) => agendaKinds.includes(kind));
    const agenda = inAgenda.flatMap(([, docs]) => docs);
    if (agenda.length) {
      // Il titolo dice cosa si è cercato: "Verifiche", o "Agenda" se c'è di tutto.
      parts.push(inAgenda.length > 1 ? resultGroup(ctx, s, sorted(agenda, asked, today), 'Agenda') : resultGroup(ctx, s, agenda, SearchKind[inAgenda[0][0]].title));
    }
    for (const [kind, docs] of found) if (!agendaKinds.includes(kind)) parts.push(resultGroup(ctx, s, docs, SearchKind[kind].title));
    if (loadingLessons) parts.push(loadingCard('Cerco negli argomenti delle lezioni…'));
    else byMeaning();
    return { title: 'Cerca', body: `<div class="search-results">${parts.join('')}</div>` };
  },

  actions: {
    'search-input': (ctx, el) => {
      if (el.dataset.clear) setQuery(ctx, '');
      else searchState(ctx).query = el.value;
    },
    'search-suggestion': (ctx, el) => setQuery(ctx, el.dataset.value, { focus: !el.dataset.done }),
    'search-term': (ctx, el) => {
      const { asked } = searchState(ctx);
      const term = asked?.terms[Number(el.dataset.index)];
      if (term) setQuery(ctx, asked.without(term), { focus: false });
    },
    'search-more': (ctx, el) => {
      const { expanded } = searchState(ctx);
      if (!expanded.delete(el.dataset.title)) expanded.add(el.dataset.title);
    },
    'search-meaning': (ctx) => {
      const s = searchState(ctx);
      s.requested = s.query.trim();
    },
  },
};

/**
 * Testo scelto dall'app (X, suggerimenti, filtri tolti): va scritto anche nel campo, perché il morph non
 * cambia il valore di un campo con il fuoco e il campo lo riprende subito. Con una frase già completa
 * (`focus: false`) la tastiera si chiude, così si vedono i risultati.
 */
function setQuery(ctx, value, { focus = true } = {}) {
  searchState(ctx).query = value;
  const input = document.querySelector('.search-app-bar input, .global-search input');
  if (!input) return;
  input.value = value;
  if (focus) input.focus();
  else input.blur();
}
