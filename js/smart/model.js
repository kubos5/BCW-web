// Le funzioni intelligenti sopra ai dati di `AppModel`: qui si raccolgono i dati, la logica sta nei file accanto.
// Da `SmartModel.kt` di BCW per Android.

import { addDays, groupBy, schoolYear, startOfDay } from '../util.js';
import { expectedGrades, forecastBasis, forecastOverall, forecastSubject } from './forecast.js';
import { SearchIndex } from './search.js';
import { previousTest, similarGrades, studyGuide, studyStart } from './study.js';
import { daySummary, isActiveTest } from './summary.js';
import { sameDay } from './text.js';

const today = () => startOfDay(new Date());
const byDay = (a, b) => a.day - b.day;

/** Le frasi del riassunto di un giorno; vuoto se è spento o se non c'è niente da dire. */
export function summaryOf(model, day) {
  const { preferences } = model;
  if (!preferences.smartSummary) return [];
  // L'orario dice solo a che ora è una prova: con la scheda nascosta non conta.
  const entries = model.calendarStatus(day)?.isHoliday || !preferences.showsTimetableTab ? [] : model.timetable.entriesOn(day, false);
  const until = addDays(day, 21);
  return daySummary({
    day, entries, events: model.events(day), isDone: (e) => preferences.isCompleted(e),
    nextTests: model.agenda.filter((e) => isActiveTest(e) && e.day > day && e.day <= until).sort(byDay),
    grades: model.grades.filter((g) => sameDay(g.date, day)), phrases: model.smart.phrases,
  });
}

/** Le lezioni che servono per una prova: da dopo la prova precedente fino a oggi. */
export async function studyLessons(model, test) {
  const from = studyStart(test, previousTest(test, model.agenda, model.grades), schoolYear(test.day).start);
  const to = test.day < today() ? test.day : today();
  return from > to ? [] : model.fetchLessons(from, to);
}

export const studyGuideOf = (model, test, lessons) => studyGuide({
  test, agenda: model.agenda, lessons, didactics: model.didactics, grades: model.grades, subjects: model.subjects,
  yearStart: schoolYear(test.day).start, similar: model.smart.similarGrades.get(test.id),
});

// MARK: - Previsione della media

/** Le prove in agenda di ogni materia, da domani alla fine del periodo (o dell'anno). */
function testsAhead(model, period) {
  const end = (period != null && model.periods.find((p) => p.position === period)?.end) || schoolYear().end;
  return groupBy(model.agenda.filter((e) => isActiveTest(e) && e.day > today() && e.day <= end && e.subjectId != null).sort(byDay), (e) => e.subjectId);
}

/** I voti su argomenti vicini alla prossima prova di ogni materia: con parole in comune, o secondo il modello. */
function similarToNext(model, subjectId = null) {
  const tests = model.agenda.filter((e) => isActiveTest(e) && e.day > today() && e.subjectId != null && (subjectId == null || e.subjectId === subjectId)).sort(byDay);
  const next = new Map([...tests].reverse().map((e) => [e.subjectId, e]));
  return new Set([...next.values()].flatMap((test) => similarGrades(test, model.grades, model.smart.similarGrades.get(test.id)).map((g) => g.id)));
}

/** Un periodo già finito non ha più niente da prevedere. */
const isOver = (model, period) => period != null && model.periods.find((p) => p.position === period)?.end < today();

/** La previsione della media di una materia, contando le prove in agenda (almeno una); `null` se i voti sono pochi. */
export function subjectForecast(model, subjectId, period = null) {
  if (!model.preferences.smartForecast || isOver(model, period)) return null;
  const book = model.gradeBook;
  const count = expectedGrades(testsAhead(model, period).get(subjectId)?.length ?? 0);
  return forecastSubject(book.gradesIn(period).filter((g) => g.subjectId === subjectId), count, book.weighted, similarToNext(model, subjectId));
}

/** La previsione della media generale (di un periodo o dell'anno). */
export function overallForecast(model, period = null) {
  if (!model.preferences.smartForecast || isOver(model, period)) return null;
  const book = model.gradeBook;
  const tests = testsAhead(model, period);
  return forecastOverall(book, period, new Map(book.subjects(period).map((s) => [s.subjectId, expectedGrades(tests.get(s.subjectId)?.length ?? 0)])), similarToNext(model));
}

/**
 * Una previsione con i dati da cui viene, per la sua pagina: `{ forecast, subjectName (null = media generale), periodName,
 * tests (le prove in agenda contate), basis (i voti di una materia), subjects (le materie della media generale, ognuna
 * con la sua previsione, o senza se i voti sono pochi) }`.
 */
export function forecastReport(model, subjectId, period = null) {
  const book = model.gradeBook;
  const periodName = period == null ? null : book.activePeriods.find((p) => p.position === period)?.name ?? null;
  const tests = testsAhead(model, period);
  const subjects = book.subjects(period).filter((s) => s.average != null);
  if (subjectId != null) {
    const forecast = subjectForecast(model, subjectId, period);
    const summary = subjects.find((s) => s.subjectId === subjectId);
    if (!forecast || !summary) return null;
    return { forecast, subjectName: summary.name, periodName, tests: tests.get(subjectId) ?? [], basis: forecastBasis(summary.grades, similarToNext(model, subjectId)), subjects: [] };
  }
  const forecast = overallForecast(model, period);
  if (!forecast) return null;
  const each = subjects.map((summary) => ({ summary, forecast: subjectForecast(model, summary.subjectId, period) }));
  const counted = each.filter((s) => s.forecast).flatMap((s) => tests.get(s.summary.subjectId) ?? []);
  return { forecast, subjectName: null, periodName, tests: counted.sort(byDay), basis: null, subjects: each };
}

// MARK: - Ricerca

/** Il registro pronto per la ricerca. Si rifà solo quando cambia qualcosa di ciò in cui si cerca. */
export function searchIndex(model) {
  return model.memo('searchIndex', [
    model.agenda, model.grades, model.notices, model.notes, model.didactics, model.lessonsByDay, model.absences, model.subjects, model.periods,
  ], (agenda, grades, notices, notes, didactics, lessons, absences, subjects, periods) => new SearchIndex({
    agenda, grades, notices, notes, didactics, lessons: [...lessons.values()].flat(), absences, subjects, periods,
  }));
}

/** I mesi dell'anno scolastico fino a oggi: `[primo giorno, ultimo]`. */
function yearMonths() {
  const months = [];
  for (let from = schoolYear().start; from <= today(); from = new Date(from.getFullYear(), from.getMonth() + 1, 1)) {
    const last = new Date(from.getFullYear(), from.getMonth() + 1, 0);
    months.push([from, last < today() ? last : today()]);
  }
  return months;
}

const isMissing = (model) => ([from, to]) => !model.hasLoadedLessons(from) || !model.hasLoadedLessons(to);

export const hasAllLessons = (model) => !yearMonths().some(isMissing(model));

/** Le lezioni di tutto l'anno, un mese alla volta dal più recente; quelle già scaricate non si ripetono. */
export async function loadYearLessons(model) {
  for (const [from, to] of yearMonths().filter(isMissing(model)).reverse()) await model.ensureLessons(from, to);
}
