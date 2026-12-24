// I nomi delle materie come li dice uno studente ("Lingua e letteratura italiana" è "Italiano") e quelli scelti
// dall'utente. Da `SubjectNames.kt` di BCW per Android.

import { normalized } from '../util.js';
import { lowerFirst } from './text.js';

/** Il nome più lungo che si può scrivere. */
export const MAX_SUBJECT_NAME = 40;

const rules = [
  ['conversazion\\w*.*(?:ingles)', 'Conversazione inglese'], ['conversazion\\w*.*(?:frances)', 'Conversazione francese'],
  ['conversazion\\w*.*(?:tedesc)', 'Conversazione tedesca'], ['conversazion\\w*.*(?:spagnol)', 'Conversazione spagnola'],
  ['italian.*latin', 'Italiano e latino'], ['italian.*\\bstoria', 'Italiano e storia'], ['matematic\\w* e fisic', 'Matematica e fisica'], ['latin.*grec', 'Latino e greco'], ['storia e geografia|geostoria', 'Geostoria'],
  ['italian|lettere', 'Italiano'], ['latin', 'Latino'], ['grec', 'Greco'], ['ingles|english', 'Inglese'], ['frances', 'Francese'],
  ['tedesc', 'Tedesco'], ['spagnol', 'Spagnolo'], ['cines', 'Cinese'], ['russ', 'Russo'],
  ['disegno.*arte', 'Arte'], ['arte', "Storia dell'arte"], ['motori|educazione fisica|sportiv', 'Educazione fisica'],
  ['scienze umane', 'Scienze umane'], ['scienze integrate.*fisic', 'Fisica'], ['scienze integrate.*chimic', 'Chimica'], ['scienze della terra', 'Scienze della terra'],
  ['scienze (?:naturali|integrate)', 'Scienze'], ['scienze e tecnologie applicate', 'STA'],
  ['matematic', 'Matematica'], ['progettazione di sistemi|tpsit', 'TPSIT'], ['progettazione (?:di|dei) (?:sistemi )?elettr\\w*', 'TPSEE'], ['gestione (?:del )?progett', 'GPOI'],
  ['rappresentazion\\w* grafic', 'TTRG'], ['sistemi e reti', 'Sistemi e reti'], ['religion', 'Religione'], ['educazione civica', 'Educazione civica'],
  ['economia aziendale', 'Economia aziendale'], ['diritto.*economia', 'Diritto ed economia'], ['storia,? (?:e )?cittadinanza', 'Storia'],
  ['fisica e laboratorio', 'Fisica'], ['chimica e laboratorio', 'Chimica'], ['informatica e laboratorio', 'Informatica'],
].map(([pattern, name]) => [new RegExp(`\\b(?:${pattern})`), name]);

const OR = ' o ';

/** I nomi di un `eitherSubject` ("Religione cattolica o attività alternative" non lo è). */
function alternatives(name) {
  if (!name.includes(OR)) return null;
  const parts = name.split(OR);
  return parts.every((p) => p && shortSubject(p) === p) ? parts : null;
}

/** Un nome di una parola sola (anche scelto dall'utente) resta com'è, e così quelli per cui non ce n'è uno più corto. */
export function shortSubject(name) {
  const plain = String(name ?? '').trim();
  if (!plain.includes(' ') || alternatives(plain)) return plain || name;
  const n = normalized(plain);
  const rule = rules.find(([regex]) => regex.test(n));
  if (rule && rule[1].length <= plain.length) return rule[1];
  return plain.split('(')[0].trim() || plain;
}

/** Il nome dentro a una frase: "la verifica di storia", ma "la verifica di TPSIT". */
export function subjectInSentence(name) {
  const parts = alternatives(String(name ?? '').trim());
  if (parts) return parts.map(subjectInSentence).join(OR);
  const s = shortSubject(name);
  return s.length > 1 && /\p{Lu}/u.test(s[1]) ? s : lowerFirst(s);
}

/** "Matematica o Fisica", quando il docente ne ha più di una e non si capisce quale. */
export const eitherSubject = (subjects) => [...new Set(subjects.map((s) => shortSubject(s.name)))].join(OR);

/**
 * Un nome più corto, se c'è, per le materie a cui l'utente non ne ha già dato uno (`extra`: quelli di un modello,
 * id → nome); quelle che finirebbero per chiamarsi allo stesso modo restano come sono. `Map` id → nome.
 */
export function subjectNameProposals(subjects, extra = new Map()) {
  const proposal = (s) => {
    if (s.name !== s.registerName) return s.name;
    const short = shortSubject(s.name);
    return short !== s.name ? short : extra.get(s.id) ?? s.name;
  };
  const all = subjects.map((s) => [s, proposal(s)]);
  const times = new Map();
  for (const [, n] of all) times.set(normalized(n), (times.get(normalized(n)) ?? 0) + 1);
  return new Map(all.filter(([s, n]) => n !== s.name && times.get(normalized(n)) === 1).map(([s, n]) => [s.id, n]));
}

/**
 * I nomi scelti dall'utente per le materie (`subjectNames` nelle preferenze: nome del registro, normalizzato → nome),
 * messi al posto di quelli del registro in tutto ciò che BCW mostra. Chi deve riconoscere una materia nei testi dei
 * docenti usa ancora il nome del registro (`registerName` delle materie, `registerSubject` degli eventi).
 */
export class SubjectNaming {
  constructor(names = {}) {
    this.names = names;
    this.isEmpty = !Object.keys(names).length;
  }

  of(registerName) { return this.isEmpty ? registerName : this.names[normalized(registerName)] ?? registerName; }

  subjects(list) { return list.map((s) => ({ ...s, registerName: s.name, name: this.of(s.name) })); }

  /** Voti e lezioni: hanno `subjectName`. */
  renamed(list) {
    if (this.isEmpty) return list;
    return list.map((x) => {
      const name = this.of(x.subjectName);
      return name === x.subjectName ? x : { ...x, subjectName: name };
    });
  }

  agenda(list) {
    if (this.isEmpty) return list;
    return list.map((e) => {
      const name = e.subjectName == null ? null : this.of(e.subjectName);
      return name === e.subjectName ? e : { ...e, title: name, subjectName: name, registerSubject: e.subjectName };
    });
  }
}
