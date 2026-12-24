// Riconosce le materie dell'anno nei testi ("verifica di mate", "test d'inglese") e dal docente. I nomi
// del registro sono lunghi ("Lingua e cultura straniera (inglese)") e nessuno li scrive così.
// Da `SchoolSubjects.kt` di BCW per Android. Una materia ha `name` (anche scelto dall'utente) e `registerName`.

import { normalized } from '../util.js';
import { escapeRegExp, findAll, overlaps, words } from './text.js';

/** `[parole nei testi, nomi nel registro (vale il primo che ne trova almeno una), esclusi]`. */
const alias = (text, names, not) => ({ text, whole: new RegExp(`^(?:${text})$`), regex: new RegExp(`\\b(?:${text})\\b`, 'g'), names, not: not ? new RegExp(not) : null });

/** Prima i nomi più lunghi: "storia dell'arte" non è storia, "educazione fisica" non è fisica. */
const aliases = [
  alias('educazione fisica|ed\\.? ?fisica|ginnastica|motoria|motorie|scienze motorie(?: e sportive)?', ['motori', 'educazione fisica', 'sportiv']),
  alias('scienze umane|psicologia|pedagogia|sociologia|antropologia', ['scienze umane', 'psicolog', 'pedagog', 'sociolog']),
  alias("storia dell'arte|storia dell' arte|arte|disegno", ['arte', 'disegno']),
  alias('scienze della terra', ['terra', 'scienze naturali', 'scienze integrate', 'scienze'], 'motori|umane'),
  alias('economia aziendale', ['aziendale', 'econom']),
  alias('educazione civica|ed\\.? ?civica|civica', ['civica']),
  alias('geostoria|storia e geografia', ['geostoria', 'storia e geografia', 'storia'], 'arte'),
  alias('matematica|mate|matem|mat\\.|algebra|geometria|trigonometria|goniometria|aritmetica|probabilita|statistica', ['matematic']),
  alias('fisica|fis\\.', ['fisica'], 'motori|educazione'),
  alias('italiano|italiana|ita|grammatica italiana|antologia|epica|promessi sposi|divina commedia', ['italian', 'lettere', 'antologia']),
  alias('latino|latina|lat\\.', ['latin']),
  alias('greco|greca', ['grec']),
  alias('inglese|ing|english|ingl\\.?', ['ingles', 'english']),
  alias('francese|francais', ['frances']),
  alias('tedesco|deutsch', ['tedesc']),
  alias('spagnolo|espanol', ['spagnol']),
  alias('cinese', ['cines']),
  alias('russo', ['russ']),
  alias('filosofia|filo', ['filosof']),
  alias('storia', ['storia'], 'arte'),
  alias('geografia|geo', ['geograf', 'geostoria']),
  alias('chimica', ['chimic', 'scienze naturali', 'scienze integrate', 'scienze'], 'motori|umane'),
  alias('biologia|bio|anatomia', ['biolog', 'anatom', 'scienze naturali', 'scienze integrate', 'scienze'], 'motori|umane'),
  alias('scienze(?: naturali)?|sc\\.', ['scienze naturali', 'scienze integrate', 'scienze'], 'motori|umane'),
  alias('informatica|info', ['informatic']),
  alias('diritto', ['diritto', 'giuridic']),
  alias('economia', ['econom', 'diritto']),
  alias('religione|irc', ['religion']),
  alias('musica', ['music']),
  alias('tecnologia|tecnica', ['tecnolog', 'tecnic']),
  alias('tpsit|tps|tpsee', ['progettazione', 'tpsit', 'tps']),
  alias('sistemi(?: e reti)?', ['sistemi']),
  alias('telecomunicazioni|tlc|tele', ['telecomunic']),
  alias('gpoi|gestione progetto', ['gestione progetto', 'gpoi']),
  alias('elettronica|elettrotecnica', ['elettron', 'elettrotecn']),
];
/** Le materie che un docente ha in più della sua: contano solo se il testo le nomina. */
const extra = /\b(?:civica|cittadinanza|sostegno|potenziament|compresenz|orientament|pcto|alternanza scuola|comportament|condotta|supplenz|sostituzion|sorveglianz|a disposizion|coordinament|assemblea|uscita didattica|visita guidata|attivita (?:didattic|integrativ|vari[ea]|extra))/;
const cover = /\b(?:supplen|sostituzion)/;
/** Parole dei nomi delle materie che non le distinguono. */
const generic = new Set(['lingua', 'cultura', 'straniera', 'letteratura', 'scienze', 'storia', 'educazione', 'laboratorio', 'tecnologie', 'progettazione',
  'tecnica', 'applicata', 'applicate', 'integrate', 'seconda', 'terza', 'prima', 'attivita', 'alternativa', 'materia', 'civica', 'disciplina', 'naturali', 'fisica', 'generale', 'terra']);
const directBefore = new RegExp(
  '(?:^ (?:- |• )?|\\b(?:verific[ah]e?|verif\\.?|compit[oi]|test|prov[ae]|interrogazion[ei]|interrogat[oiae]|oral[ei]|scritt[oi]|simulazion[ei]|recuper[oi]|parziale|eserciz\\w+|studiare|ripass\\w+|quiz|tema|versione)'
  + "(?: (?:in classe|scritt[aeio]|oral[ei]|pratic[aeho]+|sommativ\\w+|formativ\\w+|programmat\\w+|comun[ei]|parallel\\w+|strutturat\\w+|di recupero|per casa|assenti|finale))*,? ?(?:di |d'|in |per |della |dell'|del )?)$");

/** Un'attività di tutti (educazione civica, sostegno, orientamento…), che si registra nelle ore di un'altra materia. */
export const isSharedSubject = (name) => extra.test(normalized(name));

/** Il tipo di lezione dice che è una supplenza: la materia registrata può non essere quella dell'ora. */
export const isCoverLesson = (type) => cover.test(normalized(type));

/** Il nome di una materia sul registro (le materie senza un nome scelto dall'utente hanno solo `name`). */
export const registerNameOf = (s) => s.registerName ?? s.name;

const teacherKey = (name) => [...new Set(words(name))].sort().join(' ');

export class SchoolSubjects {
  constructor(subjects) {
    this.subjects = subjects;
    const named = subjects.map((s) => [s, normalized(registerNameOf(s)).replace(/’/g, "'")]);
    this.index = [];
    // Il nome scelto dall'utente, se non è già quello di un'altra materia.
    for (const s of subjects) {
      const n = normalized(s.name);
      if (s.name !== registerNameOf(s) && n.length >= 3 && !aliases.some((a) => a.whole.test(n))) this.index.push([new RegExp(`\\b${escapeRegExp(n)}\\b`, 'g'), [s]]);
    }
    for (const a of aliases) {
      const found = a.names.map((name) => named.filter(([, n]) => n.includes(name) && !a.not?.test(n))).find((l) => l.length);
      if (found) this.index.push([a.regex, found.map(([s]) => s)]);
    }
    // Le parole proprie del nome ("estimo", "topografia", "accoglienza"…), se sono di una materia sola.
    const byWord = new Map();
    for (const [s, n] of named) for (const w of words(n)) if (w.length >= 5 && !generic.has(w)) byWord.set(w, (byWord.get(w) ?? new Set()).add(s));
    for (const [word, list] of byWord) if (list.size === 1) this.index.push([new RegExp(`\\b${escapeRegExp(word)}\\b`, 'g'), [...list]]);
    this.teachers = new Map();
    for (const s of subjects) {
      for (const t of s.teachers) {
        const key = teacherKey(t);
        if (!this.teachers.has(key)) this.teachers.set(key, []);
        if (!this.teachers.get(key).includes(s)) this.teachers.get(key).push(s);
      }
    }
  }

  /** Le materie di un docente. Il registro a volte scrive un secondo nome solo da una parte: basta che nome e cognome ci siano. */
  byTeacher(name) {
    const key = teacherKey(name);
    if (!key) return [];
    if (this.teachers.has(key)) return this.teachers.get(key);
    const mine = key.split(' ');
    if (mine.length < 2) return [];
    const found = [...this.teachers].filter(([k]) => {
      const other = k.split(' ');
      return other.length >= 2 && (mine.every((w) => other.includes(w)) || other.every((w) => mine.includes(w)));
    });
    return found.length === 1 ? found[0][1] : [];
  }

  /** Senza educazione civica, sostegno e simili, se il docente ha anche una materia sua. */
  own(list) {
    const own = list.filter((s) => !isSharedSubject(registerNameOf(s)));
    return own.length ? own : list;
  }

  named(name) {
    const n = normalized(name);
    return this.subjects.find((s) => normalized(s.name) === n || normalized(registerNameOf(s)) === n) ?? null;
  }

  /**
   * Le materie nominate in una frase già passata da `ruleText`, senza sovrapposizioni: `{ subjects, start, end, direct }`.
   * `subjects` ne ha più di una se il nome non basta a distinguerle; `direct`: dice di che materia è la prova.
   */
  mentions(text) {
    const found = [];
    for (const [regex, subjects] of this.index) {
      for (const m of findAll(regex, text)) {
        if (!found.some((x) => overlaps(x, m))) found.push({ subjects, start: m.start, end: m.end, direct: directBefore.test(text.slice(0, m.start)) });
      }
    }
    return found.sort((a, b) => a.start - b.start);
  }
}

let last = null;
/** Le materie cambiano di rado e i loro nomi diventano molte regole: si rifanno solo quando servono. */
export function schoolSubjects(list) {
  if (last?.subjects !== list) last = new SchoolSubjects(list);
  return last;
}
