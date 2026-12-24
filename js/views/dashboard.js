// Dashboard: compiti, verifiche ed eventi del giorno scelto (di default domani), con la
// settimana o il mese, le presenze e, per i giorni passati, le lezioni in una sezione separata.
// In alto la barra di ricerca (sui telefoni) e la settimana come gruppo di pulsanti; sotto il
// giorno in grande con i chip di stato e le sezioni segmentate. Scorrendo di lato si passa al
// giorno prima o dopo, con la transizione ad asse condiviso.

import {
  absenceRow, lessonRow, loadingCard, statusBanner, sectionHeader, collapsible, chevron,
  segmentedSection, segCell, statusChip, dateBadge, axisPage, dayHero, dayStage,
} from '../components.js';
import { calendarBar } from '../calendar-bar.js';
import { icon } from '../icons.js';
import { shape } from '../shapes.js';
import {
  addDays, addMonths, esc, fmt, isToday, isTomorrow, isWeekend, startOfDay, startOfMonth, startOfWeek, groupBy, dayKey, plural,
} from '../util.js';
import { DashboardMode } from '../prefs.js';
import { withShortcut } from '../keyboard.js';
import { agendaCell, daySummaryCard } from './smart.js';
import { AbsenceKind } from '../models.js';

function dashState(ctx) {
  return ctx.state('dashboard', () => {
    const selected = addDays(startOfDay(new Date()), 1);
    return { selected, dir: 0, weekDir: 0, monthDir: 0, collapsedDays: new Set() };
  });
}

/** Cambia il giorno scelto, nel verso giusto per la transizione. */
function select(ctx, day) {
  const s = dashState(ctx);
  const target = startOfDay(day);
  if (target.getTime() === s.selected.getTime()) return;
  navigator.vibrate?.(4);
  s.dir = Math.sign(target - s.selected);
  // La settimana (o il mese) scorre solo quando cambia.
  if (startOfWeek(target).getTime() !== startOfWeek(s.selected).getTime()) s.weekDir = s.dir;
  if (startOfMonth(target).getTime() !== startOfMonth(s.selected).getTime()) s.monthDir = s.dir;
  s.selected = target;
  s.collapsedDays.clear();
}

/**
 * Il giorno chiesto da un collegamento (4.1: "Mostra in Dashboard" dell'Orario, `#/dashboard?giorno=…`).
 * Con la Dashboard già in vista cambia con la transizione, altrimenti compare già sul giorno, in cima.
 */
function consumeLink(ctx) {
  const link = ctx.takeLink('dashboard');
  if (!link) return;
  const target = startOfDay(link.day ?? addDays(startOfDay(new Date()), 1));
  if (link.animated) {
    select(ctx, target);
    return;
  }
  const s = dashState(ctx);
  s.selected = target;
  s.dir = 0;
  s.weekDir = 0;
  s.monthDir = 0;
  s.collapsedDays.clear();
  ctx.afterRender(() => {
    const scroller = ctx.pageScroller();
    if (scroller) ctx.scrollQuietly(scroller, 0);
  });
}

// MARK: - Pagina

export const dashboard = {
  title: 'Dashboard',

  render(ctx) {
    consumeLink(ctx);
    const s = dashState(ctx);
    const day = s.selected;
    // Layout mobile e desktop (da 840 px) hanno ognuno la sua vista (4.1.2, come BCW per Android).
    const mode = ctx.prefs.dashboardModeFor(ctx.wide);
    const model = ctx.model;
    const banner = model.lastError ? statusBanner(model.lastError, model.isOffline ? 'wifiOff' : 'alertTriangle') : '';
    const month = mode === 'calendar';
    const bar = calendarBar(ctx, {
      selected: day, month, action: 'day-select', shiftAction: month ? 'month-shift' : 'week-shift', pickAction: 'day-pick',
      dir: month ? s.monthDir : s.weekDir,
    });
    const jump = { title: 'Domani', action: 'day-tomorrow', help: withShortcut('Vai a domani', 'defaultDay'), label: 'Vai a domani', hidden: isTomorrow(day) };
    const detail = dayDetail(ctx, day);
    // "Nei prossimi giorni" come la vista Programma di Google Calendar (solo nella vista Lista
    // sui telefoni; sugli schermi larghi c'è spazio accanto al giorno anche con il mese).
    const showsUpcoming = ctx.prefs.showUpcomingDays && (mode === 'list' || ctx.wide);
    const upcoming = showsUpcoming ? upcomingDays(ctx, day) : '';
    const actions = [{ icon: DashboardMode[mode].icon, label: 'Vista e filtri', help: withShortcut('Vista e filtri', 'view'), action: 'dashboard-menu' }];

    if (ctx.wide) {
      return {
        title: 'Dashboard',
        actions,
        split: ctx.splitWide
          ? { sideWidth: 380, side: bar + upcoming, main: banner + dayStage(axisPage('dashboard-day', s.dir, `day-${dayKey(day)}`, detail), 'day-shift', jump) }
          : { side: bar, main: banner + dayStage(axisPage('dashboard-day', s.dir, `day-${dayKey(day)}`, detail + upcoming), 'day-shift', jump) },
        refresh: () => model.refreshAll(),
      };
    }
    return {
      title: 'Dashboard',
      searchBar: { prompt: 'Cerca nel registro' },
      actions,
      fixed: bar,
      body: `${banner ? `<div class="banner-slot">${banner}</div>` : ''}${dayStage(`<div class="day-swipe" data-day-swipe="day-shift">${axisPage('dashboard-day', s.dir, `day-${dayKey(day)}`, `<div class="stack gap-20">${detail}${upcoming}</div>`)}</div>`, 'day-shift', jump)}`,
      refresh: () => model.refreshAll(),
    };
  },

  /** Nuovo tocco sulla scheda: in cima, poi a domani. */
  /** Nuovo tocco sulla scheda, già in cima (`selectSection`): la giornata di domani. */
  reselect(ctx) {
    select(ctx, addDays(new Date(), 1));
  },

  actions: {
    'day-shift': (ctx, el) => select(ctx, addDays(dashState(ctx).selected, Number(el.dataset.delta))),
    'day-today': (ctx) => select(ctx, new Date()),
    'day-tomorrow': (ctx) => select(ctx, addDays(new Date(), 1)),
    'day-select': (ctx, el) => select(ctx, new Date(Number(el.dataset.time))),
    'day-pick': (ctx) => ctx.openDatePicker({ selection: dashState(ctx).selected, onPick: (day) => select(ctx, day) }),
    'week-shift': (ctx, el) => select(ctx, addDays(dashState(ctx).selected, 7 * Number(el.dataset.delta))),
    'month-shift': (ctx, el) => {
      const s = dashState(ctx);
      const target = addMonths(s.selected, Number(el.dataset.delta));
      // Stesso numero del giorno, se il mese ce l'ha.
      const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      select(ctx, new Date(target.getFullYear(), target.getMonth(), Math.min(s.selected.getDate(), last)));
    },
    'dashboard-menu': (ctx, el) => {
      const prefs = ctx.prefs;
      const mode = prefs.dashboardModeFor(ctx.wide);
      const items = [{ section: 'Vista' }];
      for (const [key, value] of Object.entries(DashboardMode)) {
        items.push({ label: value.title, icon: value.icon, checked: mode === key, run: () => prefs.set(prefs.dashboardModeKey(ctx.wide), key) });
      }
      items.push({ divider: true });
      items.push({ label: 'Vai a oggi', icon: 'sun', run: () => { select(ctx, new Date()); ctx.update(); } });
      // Lo stesso giorno nell'Orario (4.1, come nell'app), se la scheda c'è.
      if (prefs.showsTimetableTab) {
        items.push({ label: 'Mostra in Orario', icon: 'timetable', run: () => ctx.openLink({ tab: 'timetable', day: dashState(ctx).selected }) });
      }
      items.push({ label: 'Nascondi compiti fatti', icon: 'checkCircle', checked: prefs.hideCompletedHomework,
        run: () => prefs.set('hideCompletedHomework', !prefs.hideCompletedHomework) });
      if (mode === 'list' || ctx.wide) {
        items.push({ label: 'Mostra i prossimi giorni', icon: 'timeline', checked: prefs.showUpcomingDays,
          run: () => prefs.set('showUpcomingDays', !prefs.showUpcomingDays) });
      }
      ctx.openMenu(el, items);
    },
    // Con la tastiera (Alt+V): dalla Lista al Calendario e ritorno.
    'dashboard-other-mode': ({ prefs, wide }) => {
      const modes = Object.keys(DashboardMode);
      prefs.set(prefs.dashboardModeKey(wide), modes[(modes.indexOf(prefs.dashboardModeFor(wide)) + 1) % modes.length]);
    },
    'upcoming-day-toggle': (ctx, el) => {
      const s = dashState(ctx);
      const time = Number(el.dataset.time);
      navigator.vibrate?.(4);
      if (s.collapsedDays.has(time)) s.collapsedDays.delete(time); else s.collapsedDays.add(time);
    },
  },
};

// MARK: - Giorno

/** Chip di stato del giorno: verifiche, compiti, assenze, vacanza o fine settimana, ore di lezione. */
function statusChips(ctx, day, { tests, homework, completed, absences, lessons, isPastOrToday }) {
  const chips = [];
  if (tests) chips.push(statusChip(tests === 1 ? '1 verifica' : `${tests} verifiche`, 'test', 'tertiary'));
  if (homework) {
    const done = completed === homework;
    chips.push(statusChip(done ? 'Compiti fatti' : (homework === 1 ? '1 compito' : `${homework} compiti`), done ? 'checkCircle' : 'book'));
  }
  const kinds = [...new Set(absences.map((a) => a.kind))];
  for (const kind of kinds.sort()) chips.push(statusChip(AbsenceKind[kind]?.title ?? 'Assenza', 'userClock', 'poor'));
  if (!chips.length) {
    if (ctx.model.calendarStatus(day)?.isHoliday) chips.push(statusChip('Vacanza', 'beach', 'good'));
    else if (isWeekend(day)) chips.push(statusChip('Fine settimana', 'sun', 'good'));
  }
  if (isPastOrToday && lessons.length) {
    const hours = lessons.reduce((sum, l) => sum + Math.trunc(l.duration), 0);
    chips.push(statusChip(hours === 1 ? '1 ora di lezione' : `${hours} ore di lezione`, 'bookText', 'surface'));
  }
  return chips;
}

/**
 * Tutto ciò che riguarda un giorno: in cima il giorno in grande con i chip di stato, sotto
 * verifiche ed eventi, compiti, presenze e (per i giorni passati) le lezioni svolte, ognuno in
 * una sezione segmentata.
 */
export function dayDetail(ctx, day) {
  const model = ctx.model;
  const prefs = ctx.prefs;
  const events = model.events(day).filter((e) => !(prefs.hideCompletedHomework && prefs.isCompleted(e)));
  const homework = events.filter((e) => e.kind === 'homework');
  const testsAndEvents = events.filter((e) => e.kind !== 'homework')
    .sort((a, b) => ((a.kind === 'test' ? 0 : 1) - (b.kind === 'test' ? 0 : 1)) || (a.begin - b.begin));
  const absences = model.absencesOn(day);
  const lessons = model.lessons(day);
  const isPastOrToday = startOfDay(day) <= startOfDay(new Date());
  const hasAgenda = homework.length || testsAndEvents.length || absences.length;
  const completed = homework.filter((e) => prefs.isCompleted(e)).length;

  if (isPastOrToday) {
    // Anche dopo ogni aggiornamento completo, che azzera le lezioni già scaricate.
    const week = startOfWeek(day);
    ctx.task(`lessons-${dayKey(week)}-${model.lastUpdated?.getTime() ?? 0}`, () => model.ensureLessons(week, addDays(week, 6)));
  }

  const parts = [];
  if (testsAndEvents.length) {
    parts.push(segmentedSection(ctx, { section: 'testsAndEvents', title: 'Verifiche ed eventi', iconName: 'test', color: 'var(--tertiary)',
      trailing: String(testsAndEvents.length), cells: testsAndEvents.map((e) => agendaCell(ctx, e)) }));
  }
  if (homework.length) {
    parts.push(segmentedSection(ctx, { section: 'homework', title: 'Compiti', iconName: 'book',
      trailing: `${completed}/${homework.length}`, progress: completed / homework.length, cells: homework.map((e) => agendaCell(ctx, e)) }));
  }
  if (absences.length) {
    parts.push(segmentedSection(ctx, { section: 'attendance', title: 'Presenze', iconName: 'userClock', color: 'var(--poor)',
      cells: absences.map((a) => segCell(absenceRow(a))) }));
  }
  if (isPastOrToday) {
    if (lessons.length) {
      const hours = lessons.reduce((sum, l) => sum + Math.trunc(l.duration), 0);
      parts.push(segmentedSection(ctx, { section: 'lessons', title: 'Lezioni', iconName: 'bookText', color: 'var(--secondary)',
        trailing: plural(hours, '1 ora', '# ore'), cells: lessons.map((l) => segCell(lessonRow(l))) }));
    } else if (!model.hasLoadedLessons(day) && !isWeekend(day)) {
      parts.push(loadingCard('Carico le lezioni…'));
    }
  }

  const weekend = isWeekend(day);
  const empty = `<div class="empty-day"><span class="empty-day-art shaped">${shape(weekend ? 'sunny' : 'cookie9Sided')}${icon(weekend ? 'sun' : 'checkSeal')}</span>
    <h3>${weekend ? 'Goditi il weekend' : 'Niente in programma'}</h3><p>Nessun compito, verifica o evento per questo giorno.</p></div>`;
  const showEmpty = !hasAgenda && (!lessons.length || !isPastOrToday);
  const chips = statusChips(ctx, day, { tests: events.filter((e) => e.kind === 'test').length, homework: homework.length, completed, absences, lessons, isPastOrToday });
  return `<div class="stack gap-20">${dayHero(day, { chips })}${daySummaryCard(ctx, day)}${showEmpty ? empty : ''}${parts.join('')}</div>`;
}

// MARK: - Giorni successivi

/** Giorni con compiti o eventi nelle tre settimane dopo `after`. */
function upcomingList(ctx, after) {
  const prefs = ctx.prefs;
  const start = addDays(after, 1);
  const end = addDays(after, 21);
  const upcoming = ctx.model.agenda.filter((e) => e.begin >= start && e.begin < end)
    .filter((e) => !(prefs.hideCompletedHomework && prefs.isCompleted(e)));
  return [...groupBy(upcoming, (e) => e.day.getTime()).entries()].sort(([a], [b]) => a - b);
}

function summary(events) {
  const tests = events.filter((e) => e.kind === 'test').length;
  const homework = events.filter((e) => e.kind === 'homework').length;
  const other = events.length - tests - homework;
  const parts = [];
  if (tests) parts.push(tests === 1 ? '1 verifica' : `${tests} verifiche`);
  if (homework) parts.push(homework === 1 ? '1 compito' : `${homework} compiti`);
  if (other) parts.push(other === 1 ? '1 evento' : `${other} eventi`);
  return parts.join(' · ');
}

/**
 * "Nei prossimi giorni", come la vista Programma di Google Calendar: a sinistra la data in un
 * riquadro (solo toccando quello si va al giorno), a destra il nome del giorno, che comprime gli
 * elementi, e gli elementi in una lista segmentata, con le loro azioni (la casella del compito,
 * il testo tagliato che si apre, il menu tenendo premuto) come nel giorno scelto.
 */
function upcomingDays(ctx, after) {
  const prefs = ctx.prefs;
  const s = dashState(ctx);
  const days = upcomingList(ctx, after);
  if (!days.length) return '';
  const collapsed = prefs.isCollapsed('upcoming');
  const list = days.map(([time, events]) => {
    const day = new Date(time);
    const closed = s.collapsedDays.has(time);
    const sorted = [...events].sort((a, b) => (a.kind === 'test' ? 0 : 1) - (b.kind === 'test' ? 0 : 1));
    const cells = sorted.map((e) => agendaCell(ctx, e, { scope: 'up' }));
    return `<div class="upcoming-day" data-key="upd-${time}">
      <button class="date-badge-btn" data-action="day-select" data-time="${time}" aria-label="Vai a ${esc(fmt.relativeDayName(day))}" title="Vai a ${esc(fmt.relativeDayName(day))}">${dateBadge(day, { highlighted: events.some((e) => e.kind === 'test'), today: isToday(day) })}</button>
      <div class="upcoming-body">
        <button class="upcoming-head" data-action="upcoming-day-toggle" data-time="${time}" aria-expanded="${!closed}">
          <span class="grow"><strong>${esc(fmt.relativeDayName(day))}</strong><small>${esc(summary(events))}</small></span>${chevron(closed)}</button>
        ${collapsible(!closed, `<div class="list-group">${cells.join('')}</div>`)}</div></div>`;
  }).join('');
  return `<div class="upcoming"><button class="section-toggle" data-action="toggle-section" data-section="upcoming" aria-expanded="${!collapsed}">
    ${sectionHeader('Nei prossimi giorni', { trailing: chevron(collapsed) })}</button>
    ${collapsible(!collapsed, `<div class="stack gap-16">${list}</div>`, { spacing: 12 })}</div>`;
}

export { select as selectDashboardDay };
