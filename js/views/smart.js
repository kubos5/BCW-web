// Le schermate delle funzioni intelligenti (4.2, come in BCW per Android): la voce di un evento con ciò
// che ha capito BCW, il riassunto della giornata, "Cosa studiare", il piano di studio e la previsione
// della media. La logica sta in `js/smart/`.

import {
  agendaEventRow, connectedGroup, dateBadge, emptyState, filterChip, gradeBadge, gradeColorValue, iconBadge,
  listGroup, listItem, loadingCard, pill, segCell, spinner, statTile, statusBanner, statusChip, subjectColor, subjectTag,
} from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { smartLockedPage } from '../plus.js';
import { shape } from '../shapes.js';
import { smartCaption } from '../smart/agenda.js';
import { FORECAST_MINIMUM } from '../smart/forecast.js';
import { forecastReport, studyGuideOf, studyLessons, summaryOf } from '../smart/model.js';
import { shortSubject, subjectInSentence } from '../smart/names.js';
import { StudySearch, StudyStep, studySearchURL } from '../smart/study.js';
import { isActiveTest } from '../smart/summary.js';
import { elided, joined } from '../smart/text.js';
import { Weekday } from '../timetable.js';
import { capFirst, dayKey, daysBetween, esc, fmt, GradeFormat, groupBy, isToday, plural, startOfDay, startOfWeek } from '../util.js';

/** Quante voci di un elenco lungo si vedono prima di "Mostra tutti". */
const FEW = 6;

const today = () => startOfDay(new Date());
const formIcon = (name) => `<span class="form-icon">${icon(name)}</span>`;

// MARK: - Eventi

/**
 * Compito, verifica o evento in una lista segmentata, con le sue azioni: la casella del compito, il testo
 * tagliato che si apre, il menu tenendo premuto e, dalla 4.2, le domande di BCW e "Cosa studiare".
 */
export function agendaCell(ctx, event, { scope = '', showsDate = false } = {}) {
  const done = ctx.prefs.isCompleted(event);
  const extra = smartQuestion(event) + (!done && canStudy(ctx.prefs, event)
    ? `<button class="study-link" data-action="navigate" data-to="study/${event.id}">${icon('book')}<span>Cosa studiare</span></button>` : '');
  return segCell(agendaEventRow(event, { done, showsDate, scope, extra, expanded: ctx.app.viewState.get('expanded')?.has(`${scope}${event.id}`) }));
}

/** Si può preparare: una prova da oggi in avanti, di una materia che si conosce. */
const canStudy = (prefs, event) => prefs.smartStudy && isActiveTest(event) && event.subjectName != null && event.day >= today();

/** Sotto un evento su cui BCW non è sicuro: la domanda con le due risposte, finché c'è tempo per rispondere. */
export function smartQuestion(event) {
  const q = event.smart?.question;
  if (!q || event.day < today()) return '';
  let text = 'È una verifica?';
  let yes = 'Sì';
  let no = 'No';
  if (q.type === 'isOnDay') {
    const target = `${Weekday.lower(Weekday.of(q.day))} ${fmt.dayMonth(q.day)}`;
    text = q.lesson ? `${fmt.weekdayLong(event.day)} non hai ${subjectInSentence(event.title)}. La verifica è ${target}?` : `Nel testo c'è un altro giorno. La verifica è ${target}?`;
    yes = elided(`Sposta al ${q.day.getDate()}`);
    no = 'Resta qui';
  }
  const answer = (label, value, cls) => `<button class="btn xs ${cls}" data-action="smart-answer"${data({ id: event.id, value })}>${esc(label)}</button>`;
  return `<div class="smart-question" data-key="q-${event.id}"><span>${esc(text)}</span><div>${answer(yes, 'yes', 'filled')}${answer(no, 'no', 'text')}</div></div>`;
}

/** Aggiunge qualcosa alla correzione già fatta dall'utente per un evento. */
const correct = (ctx, event, change) => ctx.model.correct(event, { ...ctx.prefs.eventCorrections.get(event.id), ...change, asIs: false });

/** Le voci del menu di un evento per correggere come lo legge BCW ("Che cos'è"). */
export function correctionItems(ctx, event) {
  if (!ctx.prefs.smartEvents || event.notice) return [];
  const correction = ctx.prefs.eventCorrections.get(event.id);
  const kind = (label, iconName, value) => ({ label, icon: iconName, checked: event.kind === value, run: () => { if (event.kind !== value) correct(ctx, event, { kind: value }); } });
  const items = [
    { section: "Che cos'è" }, kind('Verifica', 'test', 'test'), kind('Compito', 'book', 'homework'), kind('Evento', 'calendar', 'event'),
    { label: 'Cambia giorno…', icon: 'editCalendar', run: () => ctx.openDatePicker({ selection: event.day, onPick: (day) => { if (dayKey(day) !== dayKey(event.day)) correct(ctx, event, { day }); } }) },
  ];
  // Il docente ha più materie e BCW non sa quale: la dice l'utente.
  const chosen = correction?.subjectId != null ? ctx.model.subjects.find((s) => s.id === correction.subjectId) : null;
  for (const s of [...(event.smart?.subjectOptions ?? []), ...(chosen ? [chosen] : [])]) {
    items.push({ label: `È ${subjectInSentence(s.name)}`, icon: 'library', checked: s.id === event.subjectId, run: () => correct(ctx, event, { subjectId: s.id }) });
  }
  if (event.smart && event.smart.source !== 'user' && smartCaption(event)) items.push({ label: "Lascia com'è sul registro", icon: 'arrowUturn', run: () => ctx.model.correct(event, { asIs: true }) });
  if (correction) items.push({ label: 'Togli la correzione', icon: 'arrowUturn', run: () => ctx.model.correct(event, null) });
  return items;
}

/** Le prime voci del menu di un evento: il promemoria della Bacheca e "Cosa studiare". */
export function smartItems(ctx, event) {
  const items = [];
  if (event.notice) {
    items.push({ label: 'Apri la comunicazione', icon: 'megaphone', run: () => ctx.navigate(`noticeboard/${event.notice.noticeID}`) });
    items.push({ label: 'Togli il promemoria', icon: 'trash', run: () => ctx.model.noticeDates.forget(event.id) });
  }
  if (canStudy(ctx.prefs, event)) items.push({ label: 'Cosa studiare', icon: 'book', run: () => ctx.navigate(`study/${event.id}`) });
  return items;
}

const findEvent = (ctx, el) => ctx.model.agenda.find((e) => String(e.id) === el.dataset.id);

/** Il testo breve sopra un'icona toccata (suggerimento semplice di Material 3): sparisce da solo o al tocco dopo. */
function showTooltip(anchor, text) {
  document.querySelector('.tooltip')?.remove();
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  document.body.append(tip);
  const rect = anchor.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(rect.left + rect.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8))}px`;
  const above = rect.top - tip.offsetHeight - 6;
  tip.style.top = `${above >= 8 ? above : rect.bottom + 6}px`;
  const close = () => {
    clearTimeout(timer);
    tip.remove();
    removeEventListener('pointerdown', close, true);
    removeEventListener('scroll', close, true);
  };
  const timer = setTimeout(close, 3500);
  addEventListener('pointerdown', close, true);
  addEventListener('scroll', close, true);
}

/** Azioni degli eventi, disponibili in tutte le pagine (`commonActions`). */
export const smartActions = {
  'smart-mark': (ctx, el) => showTooltip(el, el.dataset.text),
  'smart-answer': (ctx, el) => {
    const event = findEvent(ctx, el);
    const q = event?.smart?.question;
    if (!q) return;
    navigator.vibrate?.(4);
    const isYes = el.dataset.value === 'yes';
    if (q.type === 'isOnDay') correct(ctx, event, { day: isYes ? q.day : event.day });
    else correct(ctx, event, { kind: isYes ? 'test' : event.kind === 'test' ? 'event' : event.kind });
  },
  'session-toggle': (ctx, el) => {
    navigator.vibrate?.(8);
    ctx.prefs.toggleStudySession(Number(el.dataset.id), new Date(Number(el.dataset.time)));
  },
  'forecast-open': (ctx, el) => ctx.navigate(`forecast/${el.dataset.subject}_${el.dataset.period}`),
};

// MARK: - Riassunto della giornata

/** Sotto al giorno in grande: poche frasi composte dai dati (`daySummary`). */
export function daySummaryCard(ctx, day) {
  const sentences = summaryOf(ctx.model, day);
  return sentences.length ? summaryCard(sentences) : '';
}

export function summaryCard(sentences) {
  return `<div class="day-summary"><span class="shaped">${shape('cookie9Sided')}${icon('sparkles')}</span><p>${esc(sentences.join(' '))}</p></div>`;
}

// MARK: - Cosa studiare

const STUDY = 'study';

export const study = {
  title: 'Cosa studiare',

  render(ctx) {
    const { model } = ctx;
    if (!model.plus.isUnlocked) return smartLockedPage(this.title);
    const test = model.agenda.find((e) => String(e.id) === ctx.route.param);
    const { state: s } = ctx.pageState(STUDY, () => ({ lessons: null, error: null, showsAll: false, search: 'video' }));
    const page = (body) => ({ title: 'Cosa studiare', body: `<div class="stack gap-24">${body}</div>`, narrow: true, refresh: () => model.refreshAll() });
    if (!test) return page(emptyState('Verifica non trovata', 'test', "Forse il docente l'ha tolta dal registro."));
    ctx.task(`study-${test.id}-${dayKey(test.day)}-${model.lastUpdated?.getTime() ?? 0}`, async () => {
      try {
        s.lessons = await studyLessons(model, test);
        s.error = null;
      } catch (error) {
        s.lessons ??= [];
        s.error = error.message;
      }
      ctx.update();
      if (!model.didactics.length) await model.loadDidactics();
    });
    const guide = s.lessons && studyGuideOf(model, test, s.lessons);
    const error = s.error ? statusBanner(`Non riesco a leggere le lezioni: ${s.error}`, 'alertTriangle') : '';
    return page(studyHero(model, test) + error + (guide ? studyParts(ctx, test, guide, s) : loadingCard('Leggo le lezioni…')));
  },

  actions: {
    'study-all': (ctx) => { const { state } = ctx.pageState(STUDY); state.showsAll = !state.showsAll; },
    'study-search': (ctx, el) => { ctx.pageState(STUDY).state.search = el.dataset.value; },
  },
};

function studyHero(model, test) {
  const days = daysBetween(today(), test.day);
  const left = model.studyPlan.sessions.filter((x) => x.test.id === test.id && !x.isDone).length;
  const chips = [
    statusChip(days < 0 ? 'Già fatta' : days === 0 ? 'Oggi' : days === 1 ? 'Domani' : `Tra ${days} giorni`, 'calendarClock', 'tertiary'),
    isActiveTest(test) ? '' : statusChip('Non si fa più quel giorno', 'calendarMinus', 'poor'),
    left ? statusChip(plural(left, '1 sessione da fare', '# sessioni da fare'), 'target') : '',
  ];
  return `<div class="card study-hero"><div class="row gap-14"><span class="study-art shaped" style="--tint:${subjectColor(test.subjectId)}">${shape('cookie9Sided')}${icon('test')}</span>
    <div class="grow"><h2>${esc(shortSubject(test.title))}</h2><p class="secondary">${esc(fmt.longDay(test.day))}</p></div></div>
    <p class="study-notes">${esc(test.notes)}</p><div class="chip-flow">${chips.join('')}</div></div>`;
}

function studyParts(ctx, test, guide, s) {
  // Gli argomenti di cui parla il testo della verifica per primi: sono quasi certamente da sapere.
  const lessons = [...guide.lessons].sort((a, b) => b.isMentioned - a.isMentioned);
  const since = guide.previousTest ? elided(`Dopo l'ultima verifica, del ${fmt.dayMonth(guide.previousTest)}.`) : elided(`Dal ${fmt.dayMonth(guide.from)}: prima non risulta un'altra verifica.`);
  const rows = (s.showsAll ? lessons : lessons.slice(0, FEW)).map(({ lesson, isMentioned }) =>
    segCell(`<div class="study-topic">${esc(lesson.topic)}</div><div class="study-topic-meta"><span>${esc(fmt.relativeShortDayName(lesson.date))}</span>${isMentioned ? pill('Nel testo della verifica', { color: 'var(--tertiary)', cls: 'small' }) : ''}</div>`,
      { attrs: ` data-key="st-${lesson.id}"` }));
  const parts = [lessons.length
    ? listGroup([...rows, lessons.length > FEW ? moreRow('study-all', s.showsAll ? 'Mostra meno' : `Mostra tutti (${lessons.length})`, s.showsAll) : ''],
      { header: 'Argomenti a lezione', footer: `${since}${test.day > today() ? " L'elenco si aggiorna con le prossime lezioni." : ''}` })
    : listGroup([listItem({ title: 'Nessun argomento sul registro', subtitle: since, leading: formIcon('bookText'), cls: 'multiline' })], { header: 'Argomenti a lezione' })];
  if (guide.homework.length) parts.push(listGroup(guide.homework.slice(0, 8).map((e) => agendaCell(ctx, e, { scope: 'study', showsDate: true })), { header: 'Compiti da ripassare' }));
  if (guide.grades.length) {
    parts.push(listGroup(guide.grades.map((g) => listItem({
      title: g.notes || g.skillDescription || g.kind, subtitle: `${g.kind} · ${fmt.shortDayWithYear(g.date)}`, leading: gradeBadge(g, 44), cls: 'multiline',
    })), { header: 'Voti su argomenti simili' }));
  }
  if (guide.materials.length) {
    const opening = ctx.app.viewState.get('didactics')?.opening;
    parts.push(listGroup(guide.materials.map(({ content, folder, isMentioned }) => listItem({
      title: content.name, subtitle: [folder, content.sharedAt && fmt.shortDay(content.sharedAt)].filter(Boolean).join(' · '), cls: 'multiline',
      leading: formIcon(content.icon), action: 'didactics-open', params: { id: content.id },
      trailing: opening === content.id ? spinner() : isMentioned ? pill('In tema', { color: 'var(--tertiary)', cls: 'small' }) : '',
    })), { header: 'Materiale dei docenti' }));
  }
  if (guide.searches.length) {
    const kind = StudySearch[s.search];
    parts.push(`<section class="list-section"><h3 class="list-header">Cerca altro materiale</h3>
      ${connectedGroup(Object.values(StudySearch).map((k) => [k.id, `${icon(k.icon)}<span>${k.title}</span>`]), s.search, 'study-search', { height: 48, cls: 'with-icons' })}
      <div class="list-group">${guide.searches.map((text) => listItem({ title: text, href: studySearchURL(text, s.search), leading: formIcon(kind.icon), trailing: icon('externalLink', { cls: 'trailing-icon' }), cls: 'multiline' })).join('')}</div>
      <p class="list-footer">Si apre una ricerca su ${s.search === 'video' ? 'YouTube' : 'Google'} con le parole prese dal registro. BCW non conosce i risultati: controlla che siano affidabili.</p></section>`);
  }
  return parts.join('');
}

/** "Mostra tutti (12)" in fondo a un elenco. */
const moreRow = (action, label, isOpen = false) => `<button class="list-item more-row" data-action="${action}">${icon(isOpen ? 'chevronUp' : 'chevronDown')}<span>${esc(label)}</span></button>`;

// MARK: - Piano di studio

/** "Settimana pesante" o "Due verifiche lo stesso giorno", con i giorni: `[titolo, testo]`. */
function heavyText({ tests, isOneDay, from }) {
  const names = tests.map((t) => subjectInSentence(t.title));
  if (isOneDay) return [`${tests.length} verifiche nello stesso giorno`, `${fmt.relativeDayName(tests[0].day)}: ${joined(names)}.`];
  const weeks = daysBetween(startOfWeek(today()), from) / 7;
  const when = weeks === 0 ? 'Questa settimana' : weeks === 1 ? 'La prossima settimana' : elided(`La settimana del ${fmt.dayMonth(from)}`);
  return [`${when} hai ${tests.length} verifiche`, `${capFirst(joined(tests.map((t, i) => `${names[i]} ${Weekday.lower(Weekday.of(t.day))}`)))}.`];
}

/** Una sessione di studio: il cerchio la segna come fatta (dal suo giorno in poi: il piano può ancora cambiare), la riga apre "Cosa studiare". */
function sessionRow({ test, day, step, number, total, isDone }) {
  const color = subjectColor(test.subjectId);
  const lead = day <= today()
    ? `<button class="check ${isDone ? 'done' : ''}" style="--tint:${isDone ? 'var(--good)' : color}" data-action="session-toggle"${data({ id: test.id, time: day.getTime() })} aria-label="${isDone ? 'Sessione fatta' : 'Sessione da fare'}" aria-pressed="${isDone}">${icon(isDone ? 'checkCircleFill' : 'circle')}</button>`
    : `<span class="agenda-lead" style="--tint:${color}">${icon('schedule')}</span>`;
  return `<div class="list-item session-row" data-key="ses-${test.id}-${dayKey(day)}" data-action="navigate" data-to="study/${test.id}" role="button" tabindex="0">${lead}
    <span class="li-text"><strong class="${isDone ? 'secondary' : ''}">${esc(shortSubject(test.title))}</strong><small>${StudyStep[step]}${total > 1 ? ` · ${number} di ${total}` : ''}</small></span>
    <span class="session-test"><small>Verifica</small><strong>${esc(fmt.relativeShortDayName(test.day))}</strong></span></div>`;
}

export const studyPlan = {
  title: 'Piano di studio',

  render(ctx) {
    const { model, prefs } = ctx;
    if (!model.plus.isUnlocked) return smartLockedPage(this.title);
    const plan = model.studyPlan;
    const page = { title: 'Piano di studio', refresh: () => model.refreshAll(), bottomInset: true };
    if (!plan.tests.length) return { ...page, body: emptyState('Nessuna verifica in arrivo', 'target', 'Quando un docente ne segna una, BCW distribuisce lo studio nei giorni prima.') };
    const heavy = plan.heavy.map((period) => {
      const [title, text] = heavyText(period);
      return `<div class="heavy-card">${icon('alertTriangle')}<div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`;
    }).join('');
    const days = [...groupBy(plan.sessions, (x) => dayKey(x.day)).values()].map((sessions) => {
      const { day } = sessions[0];
      return `<div class="upcoming-day" data-key="plan-${dayKey(day)}">${dateBadge(day, { today: isToday(day) })}<div class="upcoming-body"><strong class="plan-day">${esc(fmt.relativeDayName(day))}</strong>
        <div class="list-group">${sessions.map(sessionRow).join('')}</div></div></div>`;
    }).join('');
    const main = days ? `<div class="stack gap-16">${days}</div>` : emptyState('Per ora niente da studiare', 'checkSeal', 'Il piano comincia circa una settimana prima di ogni verifica.');
    const tests = listGroup(plan.tests.map((t) => listItem({
      title: shortSubject(t.title), subtitle: fmt.relativeDayName(t.day), action: 'navigate', params: { to: `study/${t.id}` },
      leading: iconBadge('test', subjectColor(t.subjectId)), trailing: icon('chevronRight', { cls: 'trailing-icon' }),
    })), { header: 'Verifiche in arrivo' });
    const daysOff = `<section class="list-section"><h3 class="list-header">Giorni liberi</h3>
      <div class="flow-chips days-off">${[1, 2, 3, 4, 5, 6, 7].map((d) => filterChip(Weekday.shortName(d), { selected: prefs.studyDaysOff.has(d), action: 'study-day-off', params: { day: d } })).join('')}</div>
      <p class="list-footer">Nei giorni scelti non si studia, se c'è un altro giorno. Il piano riparte ogni giorno da oggi: ciò che non hai fatto si sposta da solo.</p></section>`;
    const side = `<div class="stack gap-24">${tests}${daysOff}</div>`;
    if (ctx.splitWide) return { ...page, split: { sideWidth: 360, side, main: `<div class="stack gap-20">${heavy}${main}</div>` } };
    return { ...page, body: `<div class="stack gap-24">${heavy}${main}${side}</div>` };
  },

  actions: { 'study-day-off': (ctx, el) => ctx.prefs.toggleStudyDayOff(Number(el.dataset.day)) },
};

// MARK: - Previsione della media

/** Un valore previsto ha un decimale solo: di più sembrerebbe una certezza. */
const oneDecimal = (value) => GradeFormat.average(Math.round(value * 10) / 10).slice(0, -1);

/** "7,1 – 7,6", o "tra 7,1 e 7,6" dentro a una frase. */
function forecastRange(forecast, spoken = false) {
  const low = oneDecimal(forecast.low);
  const high = oneDecimal(forecast.high);
  return low === high ? `circa ${low}` : spoken ? `tra ${low} e ${high}` : `${low} – ${high}`;
}

const forecastGrades = (forecast) => (forecast.newGrades === 1 ? 'con il prossimo voto' : `con i prossimi ${forecast.newGrades} voti`);

/** La previsione sul grafico dell'andamento (`forecast` di `chartPlaceholder`). */
export const chartForecast = (forecast) => forecast && {
  low: forecast.low, high: forecast.high, expected: forecast.expected, label: forecastRange(forecast), detail: [forecastGrades(forecast), 'previsione'],
};

function forecastIcon({ direction }) {
  const [name, tone] = direction === 1 ? ['trendingUp', 'good'] : direction === -1 ? ['trendingDown', 'poor'] : ['timeline', 'neutral'];
  return `<span class="forecast-icon shaped" style="--shape-fill:var(--${tone}-container);color:var(--on-${tone}-container)">${shape('cookie9Sided')}${icon(name)}</span>`;
}

const forecastHead = (forecast) => `${forecastIcon(forecast)}<span class="li-text"><strong>Previsione</strong><small>${capFirst(forecastGrades(forecast))}</small></span>`;

/** Sotto al grafico: con quanti voti è fatta la previsione e la pagina con i dettagli. */
export const forecastLink = (forecast, subjectId, period) => (forecast ? `<button class="forecast-link" data-action="forecast-open"${data({ subject: subjectId ?? 'all', period: period ?? 'year' })}
  aria-label="Previsione: ${forecastRange(forecast, true)} ${forecastGrades(forecast)}" title="Mostra da dove viene">${forecastHead(forecast)}${icon('chevronRight', { cls: 'trailing-icon' })}</button>` : '');

/** "Tra 7,1 e 7,6": dove arriverà la media con le prossime prove. La fascia è l'intervallo, il punto la media di adesso. */
function forecastCard(forecast, subject) {
  const start = Math.max(1, Math.floor(Math.min(forecast.low, forecast.current) * 2 - 0.3) / 2);
  const end = Math.min(10, Math.ceil(Math.max(forecast.high, forecast.current) * 2 + 0.3) / 2);
  const x = (value) => `${Math.min(100, Math.max(0, ((value - start) / (end - start)) * 100)).toFixed(1)}%`;
  const direction = { 1: 'Gli ultimi voti spingono la media in su.', '-1': 'Gli ultimi voti tirano la media in giù.' }[forecast.direction] ?? 'Gli ultimi voti sono in linea con la media.';
  const upcoming = subject == null ? 'alle prossime prove' : 'alla prossima prova';
  const similar = forecast.similarGrades === 0 ? '' : forecast.similarGrades === 1 ? ` Conta di più il voto su un argomento vicino ${upcoming}.` : ` Contano di più i ${forecast.similarGrades} voti su argomenti vicini ${upcoming}.`;
  const grades = forecast.newGrades === 1 ? 'il prossimo voto' : `i prossimi ${forecast.newGrades} voti`;
  return `<div class="card forecast-card"><div class="row gap-12">${forecastHead(forecast)}<strong class="numeral forecast-range">${forecastRange(forecast)}</strong></div>
    <div aria-hidden="true"><div class="forecast-bar"><i class="band" style="left:${x(forecast.low)};right:calc(100% - ${x(forecast.high)});background:${gradeColorValue(forecast.expected)}"></i><i class="now" style="left:clamp(10px, ${x(forecast.current)}, calc(100% - 10px))"></i></div>
      <div class="forecast-scale numeral"><span>${GradeFormat.short(start)}</span><span>Adesso ${GradeFormat.average(forecast.current)}</span><span>${GradeFormat.short(end)}</span></div></div>
    <p class="secondary">Se continui così, con ${grades} la media ${subject == null ? 'generale' : `di ${esc(subjectInSentence(subject))}`} sarà ${forecastRange(forecast, true)}. ${direction}${similar}</p></div>`;
}

const FORECAST = 'forecast';

/**
 * Da dove viene la previsione: la card con l'intervallo e i dati usati. Per una materia i voti, con quanto conta
 * ognuno; per la media generale le materie, ognuna con la sua previsione. Per tutte e due le prove in agenda contate.
 */
export const forecast = {
  title: 'Previsione della media',

  render(ctx) {
    const { model } = ctx;
    if (!model.plus.isUnlocked) return smartLockedPage(this.title);
    const [subject, period] = (ctx.route.param ?? '').split('_').map((x) => (/^-?\d+$/.test(x) ? Number(x) : null));
    const { state: s } = ctx.pageState(FORECAST, { grades: false, tests: false });
    const report = forecastReport(model, subject, period ?? null);
    const page = (body) => ({ title: 'Previsione della media', body: `<div class="stack gap-24">${body}</div>`, narrow: true, refresh: async () => { await model.loadGrades(); await model.loadAgenda(); } });
    if (!report) return page(emptyState('Nessuna previsione', 'timeline', `Servono almeno ${FORECAST_MINIMUM} voti che fanno media in un periodo ancora aperto.`));
    const { basis, tests, subjects, subjectName } = report;
    const parts = [`<div class="stack gap-8">${forecastCard(report.forecast, subjectName)}${forecastNumbers(report)}</div>`];
    const few = (list, isOpen, action, label) => (isOpen || list.length <= FEW + 2 ? [list, ''] : [list.slice(0, FEW), moreRow(action, `${label} (${list.length})`)]);
    if (basis) {
      const [shown, more] = few(basis.grades, s.grades, 'forecast-grades', 'Mostra tutti');
      parts.push(listGroup([...shown.map(countedGrade), more], {
        header: 'Voti usati', footer: `La barra dice quanto conta ogni voto: i più recenti contano di più${basis.grades.some((g) => g.isSimilar) ? ', e ancora di più quelli su argomenti vicini alla prossima prova.' : '.'}`,
      }));
    }
    if (subjects.length) {
      parts.push(listGroup(subjects.map((x) => forecastSubjectRow(x, period)), {
        header: 'Materie', footer: `Ogni materia ha la sua previsione, e la media generale viene da tutte. Con meno di ${FORECAST_MINIMUM} voti una materia resta com'è adesso.`,
      }));
    }
    if (tests.length) {
      const [shown, more] = few(tests, s.tests, 'forecast-tests', 'Mostra tutte');
      parts.push(listGroup([...shown.map((t) => agendaCell(ctx, t, { scope: 'fc', showsDate: true })), more], {
        header: 'Prove contate', footer: `Ogni prova in agenda vale un voto in più.${subjectName == null ? ' Per le materie senza prove BCW ne conta una.' : ''}`,
      }));
    }
    const none = tests.length ? '' : subjectName != null
      ? 'In agenda non ci sono altre prove di questa materia: BCW ne conta una sola, la prossima. '
      : 'In agenda non ci sono altre prove: BCW ne conta una sola per ogni materia, la prossima. ';
    parts.push(`<p class="list-footer">${none}Fa tutto BCW nel browser, con un calcolo e mai con un modello. Circa 8 volte su 10 la media finisce nell'intervallo; non può sapere quanto studierai.${
      report.forecast.similarGrades ? " Quali argomenti si somigliano lo dicono le parole in comune o, se l'hai scelto, il modello." : ''}</p>`);
    return page(parts.join(''));
  },

  actions: {
    'forecast-grades': (ctx) => { ctx.pageState(FORECAST).state.grades = true; },
    'forecast-tests': (ctx) => { ctx.pageState(FORECAST).state.tests = true; },
  },
};

/** Tre numeri in una griglia collegata: per una materia il prossimo voto atteso, la tendenza e quanto variano i voti. */
function forecastNumbers({ basis, forecast: f, subjects }) {
  const flat = Math.abs(f.trend) < 0.05;
  const trend = (corners) => statTile('Tendenza a ogni voto', `${flat ? '' : f.trend > 0 ? '+' : '−'}${oneDecimal(Math.abs(f.trend))}`,
    flat ? 'timeline' : f.trend > 0 ? 'trendingUp' : 'trendingDown', flat ? 'var(--neutral)' : f.trend > 0 ? 'var(--good)' : 'var(--poor)', 'sunny', { corners, vertical: true });
  const tiles = basis
    ? [statTile('Prossimo voto atteso', oneDecimal(basis.nextGrade), 'test', gradeColorValue(basis.nextGrade), 'cookie9Sided', { corners: 'l', vertical: true }), trend('c'),
      statTile('Quanto variano i voti', `±${oneDecimal(basis.spread)}`, 'chart', 'var(--neutral)', 'clover4Leaf', { corners: 'r', vertical: true })]
    : [statTile('Materie contate', String(subjects.filter((x) => x.forecast).length), 'library', 'var(--primary)', 'cookie9Sided', { corners: 'l', vertical: true }),
      statTile('Voti in più', String(f.newGrades), 'test', 'var(--tertiary)', 'clover4Leaf', { corners: 'c', vertical: true }), trend('r')];
  return `<div class="stat-grid connected three">${tiles.join('')}</div>`;
}

function countedGrade({ grade, isSimilar, importance }) {
  return `<div class="list-item counted-grade" data-key="cg-${grade.id}">${gradeBadge(grade, 42)}<span class="li-text"><strong>${esc(grade.kind)}</strong><small>${esc(fmt.shortDay(grade.date))}</small>${isSimilar ? pill('Argomento vicino', { color: 'var(--tertiary)', cls: 'small' }) : ''}</span>
    <span class="weight-bar" role="img" aria-label="Conta il ${Math.round(importance * 100)} per cento del voto che pesa di più"><i style="width:${Math.max(10, importance * 100).toFixed(0)}%;background:var(--${isSimilar ? 'tertiary' : 'primary'})"></i></span></div>`;
}

function forecastSubjectRow({ summary, forecast: f }, period) {
  const used = plural(summary.grades.filter((g) => g.countsTowardAverage).length, '1 voto', '# voti');
  const text = `<span class="li-text">${subjectTag(summary.name, summary.subjectId)}<small>${f ? `Adesso ${GradeFormat.average(f.current)} · ${used}` : `${used}, troppo pochi`}</small></span>`;
  const key = ` data-key="fs-${summary.subjectId}"`;
  if (!f) return `<div class="list-item"${key}>${text}<strong class="numeral secondary">${GradeFormat.average(summary.average)}</strong></div>`;
  return `<button class="list-item"${key} data-action="forecast-open"${data({ subject: summary.subjectId, period: period ?? 'year' })}>${text}<strong class="numeral" style="color:${gradeColorValue(f.expected)}">${forecastRange(f)}</strong>${icon('chevronRight', { cls: 'trailing-icon' })}</button>`;
}
