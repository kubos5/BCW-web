// Impostazioni › Debug › Modello (4.2, come in BCW per Android): che cosa si chiede al modello, con quali parametri e
// che cosa vede, da leggere, cambiare e provare. Le modifiche stanno in `SmartDebug` e valgono subito; ciò che BCW ha
// già letto si rifà con "Rileggi tutto". Una sottopagina per ogni domanda (`SmartTask`) e una per le ultime fatte.

import { collapsible, listGroup, listItem, segCell, select, stepper } from '../components.js';
import { DebugOverrides } from '../debug.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { effectiveSubjects } from '../smart/effective.js';
import { EngineKind } from '../smart/engine/assistant.js';
import { EngineError } from '../smart/engine/cloud.js';
import * as prompts from '../smart/engine/prompts.js';
import { SmartDebug, SmartDetail, SmartTask, SmartValue, slotsOf } from '../smart/engine/tuning.js';
import { TimetableEvidence } from '../smart/evidence.js';
import { NoticeAction, readNotice } from '../smart/notice-reader.js';
import { registerNameOf } from '../smart/subjects.js';
import { isActiveTest } from '../smart/summary.js';
import { testTopic } from '../smart/topic.js';
import { lessonKey, Weekday } from '../timetable.js';
import { addDays, daysBetween, esc, fmt, startOfDay } from '../util.js';

const STATE = 'debug-model';
const FREE = 'free';
const icons = { events: 'test', phrases: 'bookText', timetable: 'timetable', subjects: 'library', notices: 'megaphone', similar: 'target', search: 'search' };

/** `texts`: ciò che si scrive nelle prove; `answers`: l'ultima risposta di ogni pagina; `open`: le domande lunghe aperte. */
const stateOf = (ctx) => ctx.state(STATE, () => ({ texts: {}, answers: {}, working: null, open: new Set(), weekday: null, loadingLessons: false }));

const seconds = (millis) => `${(millis / 1000).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const formIcon = (name, color) => `<span class="form-icon"${color ? ` style="color:${color}"` : ''}>${icon(name)}</span>`;
const linkRow = (title, subtitle, pane, iconName, color) => listItem({
  title, subtitle, action: 'settings-sub', params: { pane }, cls: 'multiline', leading: formIcon(iconName, color), trailing: icon('chevronRight', { cls: 'trailing-icon' }),
});
const actionRow = (title, subtitle, action, iconName, { disabled = false, destructive = false, params = {} } = {}) => listItem({
  title, subtitle, action, params, disabled, leading: formIcon(iconName), cls: `form-button multiline ${destructive ? 'danger' : ''}`,
});
const raw = (text) => `<pre class="debug-raw">${esc(text)}</pre>`;
const copyButton = (text, label = 'Copia') => `<button class="btn text xs" data-action="debug-copy-text"${data({ text })}>${label}</button>`;

function engineName(id, smart) {
  if (id == null) return 'Solo regole';
  if (id === smart.gemma.id) return 'Gemma 4';
  return id.startsWith('cloud-') ? smart.service.model : id;
}

/** La voce nel menu di debug. */
export const modelSection = () => listGroup([
  linkRow('Domande e parametri', SmartDebug.isDefault ? 'Il prompt, i valori e ciò che il modello vede' : 'Hai cambiato qualcosa', 'debug-model', 'memory'),
  linkRow('Ultime domande', "Con la risposta, così com'è", 'debug-model-log', 'history'),
], { header: 'Modello', footer: 'Le domande cambiate restano salvate in questo browser finché non le ripristini.' });

// MARK: - Pagina principale

function modelPage(ctx, h) {
  const { smart } = ctx.model;
  const s = stateOf(ctx);
  const generator = smart.engine();
  const gemmaState = {
    missing: smart.gemma.isSupported ? 'Da scaricare' : 'Non supportato', downloading: 'In arrivo', checking: 'Controllo…', ready: smart.gemma.isLoaded ? 'In memoria' : 'Pronto', failed: 'Errore',
  }[smart.gemma.state.type];
  // Il servizio online vuole prima il consenso, che si dà nelle Impostazioni.
  const kinds = Object.entries(EngineKind).filter(([kind]) => kind === smart.chosen || (kind === 'cloud' ? smart.hasConsent : kind !== 'device' || smart.gemma.isSupported)).map(([kind, k]) => [kind, k.title]);
  const engine = [
    h.row('Motore', select(kinds, smart.chosen, 'debug-model-engine', { label: 'Motore' }), { iconName: 'tune' }),
    h.valueRow('Risponde adesso', smart.isPaused ? 'In pausa' : engineName(generator?.id, smart), { iconName: 'sparkles' }),
    h.valueRow('Gemma 4', gemmaState, { iconName: 'download' }),
    h.toggleRow('Simula il risparmio energetico', DebugOverrides.powerSaving, 'debug-power', { iconName: 'leaf', subtitle: 'Finché la pagina resta aperta' }),
  ];
  if (smart.gemma.isLoaded) engine.push(actionRow('Libera la memoria', 'Gemma riparte alla prossima domanda', 'debug-model-unload', 'x'));
  const tasks = Object.entries(SmartTask).map(([task, t]) => {
    const changed = SmartDebug.isChanged(task);
    return linkRow(t.title, SmartDebug.isOff(task) ? 'Spenta: decidono le regole' : changed ? 'Cambiata' : t.detail, `debug-model-${task}`, icons[task], changed ? 'var(--primary)' : null);
  });
  const actions = [
    actionRow('Rileggi tutto', 'Rifà le domande con ciò che hai cambiato', 'debug-model-again', 'refresh'),
    linkRow('Ultime domande', null, 'debug-model-log', 'history'),
  ];
  if (!SmartDebug.isDefault) actions.push(actionRow('Ripristina domande e parametri', null, 'debug-model-reset', 'arrowUturn', { destructive: true }));
  const text = s.texts[FREE] ?? '';
  return listGroup(engine, { header: 'Al lavoro', footer: (generator && smart.errorOf(generator.id)) ?? 'Download, consenso e chiave si gestiscono in Funzioni intelligenti.' })
    + listGroup(tasks, { header: 'Domande', footer: 'Tocca una domanda per leggere e cambiare il prompt, vedere quali dati riceve il modello e provarla.' })
    + listGroup(valueRows(Object.keys(SmartValue).filter((v) => !SmartValue[v].tasks.length)), {
      header: 'Parametri', footer: 'Con temperatura 0 e Top-K 1 la stessa domanda ha sempre la stessa risposta: è ciò che serve a BCW. Cambiando contesto Gemma riparte.',
    })
    + listGroup(actions, { header: 'Azioni', footer: 'Le risposte avute con le domande di serie restano da parte: ripristinandole BCW non deve chiedere tutto di nuovo.' })
    + listGroup([
      trialCell(s, FREE, { label: 'Domanda', text, canAsk: Boolean(text.trim()) }), answerCell(s, FREE),
    ], { header: 'Domanda libera', footer: "Va al modello così com'è, senza i tuoi dati. La risposta si ferma a 256 token." });
}

// MARK: - Parametri

const hints = {
  temperature: 'Quanto si allontana dalla risposta più probabile', topK: 'Tra quante parole sceglie', contextSize: 'Domanda e risposta insieme, in token', idle: "Dopo l'ultima domanda",
  pastDays: 'Contando da oggi', phraseDays: 'Contando da oggi', testDays: 'Contando da oggi',
};
const valueText = (name) => (v) => (name === 'temperature' || name === 'topP' ? (v / 10).toLocaleString('it-IT', { minimumFractionDigits: 1 }) : name === 'idle' ? `${v} s` : String(v));

const numberRow = (title, value, { normal, min, max, step }, hint, format, action) => `<div class="list-item form-row multiline"><span class="li-text"><strong${value === normal ? '' : ' style="color:var(--primary)"'}>${esc(title)}</strong>${
  value !== normal || hint ? `<small>${esc(value === normal ? hint : `Di serie ${format(normal)}`)}</small>` : ''}</span>${stepper(value, { action, min, max, step, format })}</div>`;

const valueRows = (names) => names.map((name) => numberRow(SmartValue[name].title, SmartDebug.value(name), SmartValue[name], hints[name], valueText(name), `debug-model-value" data-name="${name}`));

// MARK: - Una domanda

/** Che cosa finisce in ogni posto tra graffe. */
const slots = {
  '{avvisi}': 'I testi degli avvisi, numerati', '{giorno}': 'Il giorno della settimana', '{materie}': 'I nomi delle materie', '{ore}': "Per ogni ora, quante settimane c'è stata ogni materia",
  '{titolo}': 'Il titolo della comunicazione', '{frasi}': 'Solo le frasi con una data, numerate', '{materia}': 'La materia della prossima verifica', '{argomento}': "L'argomento della prossima verifica",
  '{prove}': 'Gli argomenti delle prove già fatte, mai i voti', '{ricerca}': 'Le parole cercate',
};

function taskPage(ctx, h, task) {
  const t = SmartTask[task];
  const off = SmartDebug.isOff(task);
  const prompt = SmartDebug.prompt(task);
  const missing = slotsOf(task).filter((slot) => !prompt.includes(slot));
  const details = Object.entries(SmartDetail).filter(([, d]) => d.task === task);
  const on = [h.toggleRow('Chiedi al modello', !off, 'debug-model-task', { iconName: icons[task], subtitle: off ? 'Decidono solo le regole' : null, params: { task } })];
  if (SmartDebug.isChanged(task)) on.push(actionRow('Ripristina questa domanda', null, 'debug-model-restore', 'arrowUturn', { params: { task } }));
  return listGroup(on, { footer: `${t.detail}.` })
    + listGroup([`<div class="list-item debug-cell"><textarea class="text-input" rows="12" data-input="debug-model-prompt" data-task="${task}" aria-label="Prompt" spellcheck="false">${esc(prompt)}</textarea>
      ${missing.length ? `<small class="debug-error">Manca ${esc(missing.join(' e '))}: il modello non vede quei dati.</small>` : ''}
      ${prompt === t.prompt ? '' : `<button class="btn text xs" data-action="debug-model-prompt" data-task="${task}">Torna al prompt di serie</button>`}</div>`], {
      header: 'Prompt', footer: 'Le parole tra graffe sono il posto dei dati. BCW capisce solo risposte nel formato chiesto qui.',
    })
    + listGroup([
      ...slotsOf(task).map((slot) => listItem({ title: slots[slot], subtitle: slot, leading: formIcon('eye'), cls: 'multiline' })),
      ...details.map(([name, d]) => h.toggleRow(d.title, SmartDebug.shows(name), 'debug-model-detail', { iconName: SmartDebug.shows(name) ? 'eye' : 'visibilityOff', params: { name } })),
    ], {
      header: 'Cosa vede il modello',
      footer: `Mai i voti né i dati dell'account.${details.some(([, d]) => d.local) ? ' Materia, docente e giorno vanno solo a un modello su questo computer, mai al servizio online.' : ''}`,
    })
    + listGroup([
      ...valueRows(Object.keys(SmartValue).filter((v) => SmartValue[v].tasks.includes(task))),
      numberRow('Risposta al massimo', SmartDebug.maxTokens(task), { normal: t.maxTokens, min: 20, max: 1000, step: 20 }, 'In token', String, `debug-model-tokens" data-task="${task}`),
    ], { header: 'Limiti', footer: 'Una risposta troppo lunga si interrompe.' })
    + (task === 'timetable' ? timetableTrial(ctx) : textTrial(ctx, task));
}

// MARK: - Prove

const NOT_UNDERSTOOD = 'Non capito: decidono le regole';
const byDistance = (a, b) => Math.abs(daysBetween(new Date(), a.day)) - Math.abs(daysBetween(new Date(), b.day));

/**
 * Una prova con i testi scritti a mano, d'esempio o presi dal registro: `prompt(righe)` compone la domanda, `read(risposta,
 * righe)` dice che cosa ne ha capito BCW (coppie testo, significato).
 */
const trials = {
  events: {
    label: 'Un avviso per riga', example: 'Verifica di storia sul Risorgimento\nSentirò chi manca sul capitolo 4\nPortare il modulo firmato per la gita',
    register: (m) => [...m.registerAgenda].sort(byDistance).slice(0, SmartDebug.value('batch')).sort((a, b) => a.day - b.day).map((e) => prompts.promptEvent(e, m.smart.generator()?.isRemote ?? false)),
    prompt: prompts.classifyPrompt,
    read(answer, lines) {
      const kinds = prompts.readClasses(answer, lines.length);
      return lines.map((text, i) => [text, { test: 'Verifica', homework: 'Compito', event: 'Evento' }[kinds.get(i)] ?? NOT_UNDERSTOOD]);
    },
  },
  phrases: {
    label: 'Un evento per riga', example: 'INCONTRO ESPERTO SICUREZZA STRADALE\nFoto annuario palestra',
    register: (m) => m.registerAgenda.filter((e) => e.kind === 'event' && e.notes.trim()).sort(byDistance).slice(0, SmartDebug.value('batch')).map((e) => e.notes),
    prompt: prompts.phrasesPrompt,
    read(answer, lines) {
      const said = prompts.readPhrases(answer, lines);
      return lines.map((text, i) => [text, said.get(i) || "Scartata: resta il testo dell'avviso"]);
    },
  },
  subjects: {
    label: 'Una materia per riga', example: 'Lingua e cultura greca\nTecnologie e progettazione di sistemi informatici',
    register: (m) => m.subjects.map(registerNameOf),
    prompt: prompts.subjectNamesPrompt,
    read(answer, lines) {
      const names = prompts.readSubjectNames(answer, lines);
      return lines.map((text, i) => [text, names.get(i) ?? 'Scartato: resta il nome lungo']);
    },
  },
  notices: {
    label: 'Il titolo, poi una frase per riga', example: 'Viaggio di istruzione a Napoli\nIl saldo va versato entro il 12 marzo\nIl ritrovo è il 20 marzo alle 7:30 davanti alla scuola',
    register(m) {
      for (const n of m.notices) {
        const { doubts } = readNotice(n.title, [], n.publishedAt ?? new Date());
        if (doubts.length) return [n.title, ...doubts.map((d) => d.quote)];
      }
      return [];
    },
    prompt: ([title, ...sentences]) => prompts.noticeDatesPrompt(title, sentences),
    read(answer, [, ...sentences]) {
      const actions = prompts.readNoticeDates(answer, sentences.length);
      return sentences.map((text, i) => [text, NoticeAction[actions.get(i)]?.title ?? 'Nessun promemoria']);
    },
  },
  similar: {
    label: 'Materia, argomento, poi una prova per riga', example: 'Storia\nLa Seconda guerra mondiale\nIl Risorgimento\nIl fascismo in Italia\nLa Prima guerra mondiale',
    register(m) {
      for (const test of m.agenda.filter((e) => isActiveTest(e) && e.day >= startOfDay(new Date())).sort((a, b) => a.day - b.day)) {
        const topic = testTopic(test.notes);
        const past = topic ? m.smart.pastTopics(test) : [];
        if (past.length >= 2) return [test.subjectName ?? '', topic, ...past.map((p) => p.text)];
      }
      return [];
    },
    prompt: ([subject, topic = '', ...past]) => prompts.similarPrompt(topic, subject, past),
    read(answer, [, topic = '', ...past]) {
      const found = [...prompts.readNumbers(answer, past.length)].map((i) => [past[i], 'Da ripassare']);
      return found.length ? found : [[topic, 'Nessuna prova vicina']];
    },
  },
  search: {
    label: 'Che cosa cerchi', example: 'treno a vapore',
    prompt: (lines) => prompts.relatedPrompt(lines.join(' ')),
    read(answer, lines) {
      const query = lines.join(' ');
      return [[query, prompts.readRelated(answer, query).join(', ') || 'Nessuna parola in più']];
    },
  },
};

const linesOf = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const trialText = (s, task) => s.texts[task] ?? trials[task].example;

/** Il testo da mandare, con "Chiedi" e, se c'è, "Prendi dal registro". */
const trialCell = (s, key, { label, text, canAsk, hasRegister = false }) => `<div class="list-item debug-cell"><label class="field"><span class="field-label">${esc(label)}</span>
  <textarea class="text-input" rows="3" data-input="debug-model-text" data-key="text-${key}" data-task="${key}">${esc(text)}</textarea></label>
  <div class="debug-buttons"><button class="btn filled xs" data-action="debug-model-ask" data-task="${key}"${s.working || !canAsk ? ' disabled' : ''}>${s.working === key ? 'Aspetto la risposta…' : 'Chiedi'}</button>
  ${hasRegister ? `<button class="btn text xs" data-action="debug-model-register" data-task="${key}">Prendi dal registro</button>` : ''}</div></div>`;

function answerCell(s, key) {
  const a = s.answers[key];
  if (!a) return '';
  if (a.error) return `<div class="list-item debug-cell"><p class="debug-error">${esc(a.error)}</p></div>`;
  return `<div class="list-item debug-cell">${a.understood.length ? `<h4>BCW ha capito</h4>${a.understood.map(([what, meaning]) => `<p><small>${esc(what)}</small><strong>${esc(meaning)}</strong></p>`).join('')}` : ''}
    <h4>Risposta in ${seconds(a.millis)}</h4>${raw(a.text)}<div class="debug-buttons">${copyButton(a.text)}</div></div>`;
}

/** Una voce lunga che si apre toccandola. */
function openCell(s, key, head, content) {
  const open = s.open.has(key);
  return segCell(`<button class="debug-open" data-action="debug-model-open"${data({ key })} aria-expanded="${open}">${head}${icon(open ? 'chevronUp' : 'chevronDown')}</button>${collapsible(open, `<div class="debug-cell">${content}</div>`, { spacing: 8 })}`);
}

/** La domanda come arriva al modello, con i dati al loro posto. */
const promptCell = (s, task, prompt) => openCell(s, `prompt-${task}`, `<span class="li-text"><strong>Domanda completa</strong><small>${prompt.length} lettere</small></span>`, `${raw(prompt)}<div class="debug-buttons">${copyButton(prompt)}</div>`);

function textTrial(ctx, task) {
  const s = stateOf(ctx);
  const text = trialText(s, task);
  const lines = linesOf(text);
  return listGroup([
    trialCell(s, task, { label: trials[task].label, text, canAsk: lines.length > 0, hasRegister: Boolean(trials[task].register) }),
    promptCell(s, task, lines.length ? trials[task].prompt(lines) : ''), answerCell(s, task),
  ], { header: 'Prova', footer: 'Usa il motore al lavoro e ciò che hai cambiato qui sopra, senza toccare i dati di BCW.' });
}

/** Le lezioni già scaricate come le vede il modello. */
const taughtOf = ({ model }) => new TimetableEvidence(effectiveSubjects([...model.lessonsByDay.values()].flat(), model.subjects));

/** L'orario di un giorno, dalle lezioni già scaricate. */
function timetableTrial(ctx) {
  const s = stateOf(ctx);
  const evidence = taughtOf(ctx);
  const count = [...ctx.model.lessonsByDay.values()].reduce((n, list) => n + list.length, 0);
  const rows = [actionRow(s.loadingLessons ? 'Scarico le lezioni…' : 'Scarica le ultime 8 settimane', `${count} lezioni pronte`, 'debug-model-lessons', 'download', { disabled: s.loadingLessons })];
  if (evidence.weekdays.length) {
    const day = weekdayOf(s, evidence);
    rows.push(
      `<div class="list-item form-row">${formIcon('calendarDay')}<span class="li-text"><strong>Giorno</strong></span>${select(evidence.weekdays.map((d) => [d, Weekday.name(d)]), day, 'debug-model-weekday', { label: 'Giorno' })}</div>`,
      actionRow(s.working === 'timetable' ? 'Aspetto la risposta…' : 'Chiedi', null, 'debug-model-ask', 'send', { disabled: Boolean(s.working), params: { task: 'timetable' } }),
      promptCell(s, 'timetable', evidence.prompt(day)), answerCell(s, 'timetable'),
    );
  }
  return listGroup(rows, { header: 'Prova', footer: "Con le lezioni già scaricate; il generatore dell'orario ne scarica molte di più. Le ore che mancano, o poco credibili, le decidono le regole." });
}

const weekdayOf = (s, evidence) => (evidence.weekdays.includes(s.weekday) ? s.weekday : evidence.weekdays[0]);

/** Che cosa chiede una prova: `{ task, prompt, maxTokens, read }`. */
function questionOf(ctx, key) {
  const s = stateOf(ctx);
  if (key === FREE) return { task: null, prompt: s.texts[FREE].trim(), maxTokens: 256, read: () => [] };
  if (key === 'timetable') {
    const evidence = taughtOf(ctx);
    const day = weekdayOf(s, evidence);
    const read = (answer) => [...evidence.choices(day, answer)].sort(([a], [b]) => a.split('|')[1] - b.split('|')[1])
      .map(([slot, keys]) => [`${slot.split('|')[1]}ª ora`, keys.map((k) => evidence.names.get(k) ?? k).join(' e ') || 'Nessuna lezione']);
    return { task: key, prompt: evidence.prompt(day), read };
  }
  const lines = linesOf(trialText(s, key));
  return { task: key, prompt: trials[key].prompt(lines), read: (answer) => trials[key].read(answer, lines) };
}

// MARK: - Ultime domande

function logPage(ctx, h) {
  const s = stateOf(ctx);
  const { log } = SmartDebug;
  const count = log.length === 0 ? 'Nessuna domanda finora' : log.length === 1 ? 'Una domanda' : `${log.length} domande`;
  const cells = log.map((q) => openCell(s, `log-${q.id}`,
    `<span class="li-text"><strong>${esc(SmartTask[q.task]?.title ?? 'Domanda libera')}</strong><small>${esc(`${fmt.time(q.time)} · ${engineName(q.engine, ctx.model.smart)} · ${seconds(q.millis)}`)}</small>${q.error ? `<small class="debug-error">${esc(q.error)}</small>` : ''}</span>`,
    `${q.answer == null ? '' : `<h4>Risposta</h4>${raw(q.answer)}`}<h4>Domanda</h4>${raw(q.prompt)}<div class="debug-buttons">${copyButton(`${q.prompt}\n\n---\n${q.answer ?? q.error}`, 'Copia tutto')}</div>`));
  return listGroup([actionRow('Svuota', count, 'debug-model-clear-log', 'trash', { disabled: !log.length })], { footer: 'Solo in memoria, finché BCW resta aperta: dentro ci sono i testi del tuo registro.' })
    + (cells.length ? listGroup(cells) : '');
}

/** Le sottopagine del menu di debug, per `subpanes` delle Impostazioni (`h`: i mattoni delle Impostazioni). */
export const modelSubpanes = (h) => ({
  'debug-model': { title: 'Modello', parent: 'debug', render: (ctx) => modelPage(ctx, h) },
  'debug-model-log': { title: 'Ultime domande', parent: 'debug', back: 'debug-model', render: (ctx) => logPage(ctx, h) },
  ...Object.fromEntries(Object.entries(SmartTask).map(([task, t]) => [`debug-model-${task}`, { title: t.title, parent: 'debug', back: 'debug-model', render: (ctx) => taskPage(ctx, h, task) }])),
});

export const debugModelActions = {
  'debug-model-engine': (ctx, el) => ctx.model.smart.choose(el.value),
  'debug-power': (ctx, el) => {
    DebugOverrides.powerSaving = el.checked;
    ctx.model.smart.power.update();
  },
  'debug-model-unload': (ctx) => ctx.model.smart.gemma.unload(),
  'debug-model-value': (ctx, el) => SmartDebug.setValue(el.dataset.name, SmartDebug.value(el.dataset.name) + Number(el.dataset.delta)),
  'debug-model-tokens': (ctx, el) => SmartDebug.setTokens(el.dataset.task, Math.min(1000, Math.max(20, SmartDebug.maxTokens(el.dataset.task) + Number(el.dataset.delta)))),
  'debug-model-task': (ctx, el) => {
    SmartDebug.setTask(el.dataset.task, el.checked);
    ctx.model.smart.refresh();
  },
  'debug-model-detail': (ctx, el) => SmartDebug.setDetail(el.dataset.name, el.checked),
  /** Scrivendo cambia il prompt; il pulsante sotto lo riporta a quello di serie. */
  'debug-model-prompt': (ctx, el) => SmartDebug.setPrompt(el.dataset.task, el.value || SmartTask[el.dataset.task].prompt),
  'debug-model-restore': (ctx, el) => {
    SmartDebug.restore(el.dataset.task);
    ctx.model.smart.refresh();
  },
  'debug-model-reset': (ctx) => {
    SmartDebug.reset();
    ctx.model.smart.refresh();
    ctx.toast('Tutto come di serie', 'arrowUturn');
  },
  'debug-model-again': (ctx) => {
    const { smart } = ctx.model;
    smart.askAgain();
    ctx.toast(smart.canWrite ? 'Il modello rilegge agenda e voti' : smart.isPaused ? 'Il modello è in pausa' : 'Nessun modello al lavoro', 'refresh');
  },
  'debug-model-text': (ctx, el) => { stateOf(ctx).texts[el.dataset.task] = el.value; },
  'debug-model-register': (ctx, el) => {
    const { task } = el.dataset;
    // Un testo su più righe sarebbe più di un avviso.
    const found = trials[task].register(ctx.model).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (found.length) stateOf(ctx).texts[task] = found.join('\n');
    else ctx.toast("Nel registro non c'è niente di adatto", 'info');
  },
  'debug-model-open': (ctx, el) => {
    const { open } = stateOf(ctx);
    if (!open.delete(el.dataset.key)) open.add(el.dataset.key);
  },
  'debug-model-weekday': (ctx, el) => { stateOf(ctx).weekday = Number(el.value); },
  'debug-model-lessons': async (ctx) => {
    const s = stateOf(ctx);
    const today = startOfDay(new Date());
    s.loadingLessons = true;
    ctx.update();
    try {
      await ctx.model.ensureLessons(addDays(today, -56), today);
    } catch (error) {
      ctx.toast(error.message, 'alertTriangle');
    } finally {
      s.loadingLessons = false;
      ctx.update();
    }
  },
  'debug-model-ask': async (ctx, el) => {
    const { smart } = ctx.model;
    const key = el.dataset.task;
    const s = stateOf(ctx);
    const generator = smart.generator();
    if (!generator) return void ctx.toast(smart.isPaused ? 'Il modello è in pausa con il risparmio energetico' : 'Nessun modello al lavoro: sceglilo in Motore', 'info');
    const { task, prompt, maxTokens, read } = questionOf(ctx, key);
    s.working = key;
    ctx.update();
    const start = performance.now();
    try {
      const text = await smart.ask(generator, task, prompt, { maxTokens: maxTokens ?? SmartDebug.maxTokens(task) });
      s.answers[key] = { text, millis: performance.now() - start, understood: read(text) };
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      s.answers[key] = { error: error.message };
    } finally {
      s.working = null;
      ctx.update();
    }
  },
  'debug-model-clear-log': () => SmartDebug.clearLog(),
};
