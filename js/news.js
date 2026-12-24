// Notifiche delle novità: dopo ogni aggiornamento si confrontano voti, comunicazioni, note,
// assenze e compiti/verifiche futuri con quelli già visti (per account) e si notificano solo i
// tipi attivi in Impostazioni › Notifiche. La prima volta si ricorda senza notificare; più di
// 4 novità di un tipo diventano una notifica riassuntiva. Mai nella demo.
//
// Dalla 4.1 (come nell'app) ogni tipo parte appena i suoi dati sono arrivati (`process(model, kinds)`
// da `AppModel.refreshAll`), senza aspettare una fonte lenta come i compiti del modulo Compiti; con
// "Nascondi i dettagli" (`notificationsHideDetails`) le notifiche dicono solo cosa c'è di nuovo:
// niente voti, testi, titoli o docenti.

import { NewsKind } from './prefs.js';
import { AbsenceKind, NoteCategory } from './models.js';
import { subjectInSentence } from './smart/names.js';
import { elided } from './smart/text.js';
import { Reminders } from './reminders.js';
import { fmt, sentenceCased, startOfDay } from './util.js';

const MAX_SEEN = 3000;
/** Oltre questo numero di novità dello stesso tipo arriva una notifica sola, riassuntiva. */
const MAX_SINGLE = 4;
const key = (owner, kind) => `bcw.seenNews.${owner}.${kind}`;

function read(k) {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
}

function write(k, value) {
  try { localStorage.setItem(k, JSON.stringify(value)); } catch { /* archiviazione piena */ }
}

const lower = (text) => text.toLocaleLowerCase('it-IT');

/** Testo delle notifiche senza dettagli. */
function privateBody(kind) {
  switch (kind) {
    case 'grades': return 'Apri BCW per vederlo';
    case 'notices': case 'notes': return 'Apri BCW per leggerla';
    default: return 'Apri BCW per i dettagli';
  }
}

/**
 * Elementi attuali di ogni tipo, con id, titolo e testo della notifica; `privateTitle` è il titolo
 * senza dettagli (es. "Nuovo voto di matematica") e `privateSummary` quello che il riepilogo senza
 * dettagli può dire (la materia di un voto).
 */
function items(model, kind) {
  switch (kind) {
    case 'grades':
      return model.grades.filter((g) => !g.canceled).map((g) => {
        const subject = sentenceCased(g.subjectName);
        return {
          id: `${g.id}`,
          title: `${subject}: ${g.displayValue}`,
          body: [g.componentName, g.notes].filter(Boolean).join(' · '),
          privateTitle: `Nuovo voto di ${subjectInSentence(subject)}`,
          privateSummary: subject,
        };
      });
    case 'notices':
      return model.notices.map((n) => ({ id: `${n.id}`, title: n.title, body: n.category ?? '', privateTitle: 'Nuova comunicazione' }));
    case 'notes':
      return model.notes.map((n) => {
        const singular = NoteCategory[n.category]?.singular ?? 'Nota';
        return {
          id: `${n.category}-${n.id}`,
          title: `${singular} · ${n.authorName}`,
          body: n.text ?? '',
          privateTitle: `${n.category === 'NTWN' ? 'Nuovo' : 'Nuova'} ${lower(singular)}`,
        };
      });
    case 'absences':
      return model.absences.map((a) => ({
        id: `${a.id}`,
        title: `${AbsenceKind[a.kind].title} del ${fmt.shortDay(a.date)}`,
        body: a.isJustified ? 'Giustificata' : 'Da giustificare',
        privateTitle: a.kind === 'absence' ? 'Nuova assenza' : 'Nuovo evento in Assenze e ritardi',
      }));
    case 'agenda': {
      // Solo compiti e verifiche futuri: quelli passati aggiunti in ritardo non servono.
      const today = startOfDay(new Date());
      return model.agenda.filter((e) => (e.kind !== 'event' || e.smart?.change?.type === 'notice') && e.begin >= today).map((e) => {
        // L'avviso di una verifica spostata o annullata (dalla 4.2 non conta più come una verifica).
        const change = e.smart?.change;
        if (change?.type === 'notice') {
          const what = change.cancelled ? 'annullata' : change.to ? elided(`spostata al ${fmt.shortDay(change.to)}`) : 'rinviata';
          return {
            id: `${e.id}`,
            title: `Verifica di ${subjectInSentence(e.title)} ${what}`,
            body: e.notes,
            privateTitle: change.cancelled ? 'Verifica annullata' : 'Verifica spostata',
            privateSummary: fmt.shortDay(e.begin),
          };
        }
        const isTest = e.kind === 'test';
        return {
          id: `${e.id}`,
          title: `${isTest ? 'Verifica' : 'Compiti'} di ${subjectInSentence(e.title)} · ${fmt.shortDay(e.begin)}`,
          body: e.notes,
          privateTitle: isTest ? 'Nuova verifica' : 'Nuovi compiti',
          privateSummary: fmt.shortDay(e.begin),
        };
      });
    }
    default: return [];
  }
}

/** Titolo e testo della notifica di un elemento, con o senza dettagli. */
function text(kind, item, hidingDetails) {
  if (hidingDetails) return { title: item.privateTitle, body: privateBody(kind) };
  return { title: item.title, body: item.body || NewsKind[kind].title };
}

/** Testo del riepilogo di più novità: senza dettagli al più le materie dei voti, senza ripetizioni. */
function summary(kind, fresh, hidingDetails) {
  if (hidingDetails) {
    const subjects = kind === 'grades' ? [...new Set(fresh.map((i) => i.privateSummary).filter(Boolean))] : [];
    return subjects.length ? subjects.slice(0, 5).join(', ') + (subjects.length > 5 ? '…' : '') : privateBody(kind);
  }
  return fresh.slice(0, 5).map((i) => i.title).join('\n') + (fresh.length > 5 ? '\n…' : '');
}

/** Segna come già viste le voci dell'agenda scelte, se le novità dell'agenda sono già state viste una volta. */
function remember(model, owner, isChosen) {
  const stored = read(key(owner, 'agenda'));
  if (!Array.isArray(stored)) return;
  const seen = new Set(stored);
  const fresh = items(model, 'agenda').map((i) => i.id).filter((id) => isChosen(id) && !seen.has(id));
  if (fresh.length) write(key(owner, 'agenda'), [...stored, ...fresh].slice(-MAX_SEEN));
}

export const News = {
  privateBody,

  /** Esempio di notifica per le anteprime delle Impostazioni e dell'introduzione, con o senza dettagli. */
  sample(kind, hidingDetails) {
    switch (kind) {
      case 'grades':
        return hidingDetails ? { title: 'Nuovo voto di matematica', body: privateBody(kind) } : { title: 'Matematica: 8½', body: 'Scritto · Equazioni di secondo grado' };
      case 'notices':
        return hidingDetails ? { title: 'Nuova comunicazione', body: privateBody(kind) } : { title: 'Uscita didattica al museo', body: 'Circolari' };
      case 'notes':
        return hidingDetails ? { title: 'Nuova annotazione', body: privateBody(kind) } : { title: 'Annotazione · Rossi Maria', body: 'Ha dimenticato il materiale' };
      case 'absences':
        return hidingDetails ? { title: 'Nuovo ritardo', body: privateBody(kind) } : { title: 'Ritardo del 2 dic', body: 'Da giustificare' };
      default:
        return hidingDetails ? { title: 'Nuova verifica', body: privateBody(kind) } : { title: 'Verifica di fisica · 4 dic', body: 'Capitolo 5: la dinamica' };
    }
  },

  /**
   * Controlla le novità dei tipi indicati (quelli i cui dati sono appena arrivati; di serie tutti).
   * Senza `establishingBaseline` un tipo mai visto per l'account resta com'è (non si ricorda nulla):
   * serve per l'agenda, notificata prima con i soli eventi e poi di nuovo con i compiti del modulo
   * Compiti, che la prima volta non vanno presi per novità.
   */
  async process(model, kinds = Object.keys(NewsKind), { establishingBaseline = true } = {}) {
    const owner = model.activeAccountID;
    if (!owner || model.isDemo) return;
    const prefs = model.preferences;
    const toNotify = [];
    for (const kind of Object.keys(NewsKind)) {
      if (!kinds.includes(kind)) continue;
      if (kind === 'agenda') this.markFirstReading(owner, model);
      const current = items(model, kind);
      const stored = read(key(owner, kind));
      if (!Array.isArray(stored)) {
        // Prima volta: si ricorda tutto senza notificare (solo se i dati sono arrivati).
        if (establishingBaseline && current.length) write(key(owner, kind), current.map((i) => i.id).slice(-MAX_SEEN));
        continue;
      }
      const seen = new Set(stored);
      const fresh = current.filter((i) => !seen.has(i.id));
      if (!fresh.length) continue;
      write(key(owner, kind), [...stored, ...fresh.map((i) => i.id)].slice(-MAX_SEEN));
      if (prefs.newsEnabled(kind)) toNotify.push({ kind, fresh });
    }
    if (!toNotify.length || Reminders.permission !== 'granted') return;
    const hidingDetails = prefs.notificationsHideDetails;
    // Il browser non ha il sottotitolo: con più account il nome va in cima al testo.
    const account = model.accounts.length > 1 ? model.activeAccount?.name : null;
    const withAccount = (body) => [account, body].filter(Boolean).join('\n');
    for (const { kind, fresh } of toNotify) {
      if (fresh.length > MAX_SINGLE) {
        await Reminders.show(`${NewsKind[kind].title}: ${fresh.length}`, withAccount(summary(kind, fresh, hidingDetails)), `bcw.news.${kind}.${Date.now()}`);
      } else {
        for (const item of fresh) {
          const { title, body } = text(kind, item, hidingDetails);
          await Reminders.show(title, withAccount(body), `bcw.news.${kind}.${item.id}`);
        }
      }
    }
  },

  /**
   * Passando alla 4.2 BCW riconosce come verifiche eventi che c'erano già: la prima volta si ricordano senza
   * notificarli (una volta per account).
   */
  markFirstReading(owner, model) {
    const flag = `bcw.smartNewsBaseline.${owner}`;
    if (read(flag)) return;
    write(flag, true);
    this.markRecognizedSeen(owner, model);
  },

  /** Le verifiche che BCW riconosce negli eventi del registro c'erano già: non sono novità. */
  markRecognizedSeen(owner, model) {
    // Un avviso ancora in dubbio resta fuori: se poi si capisce che è una verifica, è una novità.
    const recognized = new Set(model.agenda.filter((e) => e.smart?.registerKind === 'event').map((e) => `${e.id}`));
    remember(model, owner, (id) => recognized.has(id));
  },

  /**
   * Le prime risposte di un modello, di questo browser o arrivate con l'account BCW, parlano di eventi che c'erano già
   * (una volta per account). Quelle dopo valgono come novità: il docente ha appena scritto quell'avviso.
   */
  markFirstGuesses(model) {
    const owner = model.activeAccountID;
    const flag = `bcw.smartGuessBaseline.${owner}`;
    if (!owner || model.isDemo || !model.smart.guesses.size || read(flag) || !Array.isArray(read(key(owner, 'agenda')))) return;
    write(flag, true);
    this.markRecognizedSeen(owner, model);
  },

  /** Dopo una correzione dell'utente (`AppModel.correct`): un evento diventato verifica a mano non è una novità. */
  markAgendaSeen(model) {
    if (model.activeAccountID && !model.isDemo) remember(model, model.activeAccountID, () => true);
  },

  /**
   * Menu di debug: una notifica d'esempio di quel tipo (`null` = un promemoria della sera prima)
   * tra `delay` secondi. `false` senza il permesso delle notifiche.
   */
  async sendTest(kind, hidingDetails, delay = 5) {
    if (Reminders.permission !== 'granted') return false;
    const { title, body } = kind ? this.sample(kind, hidingDetails) : Reminders.sample(hidingDetails, { short: true });
    setTimeout(() => Reminders.show(title, body, `bcw.debug.${Date.now()}`), Math.max(1, delay) * 1000);
    return true;
  },

  /**
   * Menu di debug: dimentica l'ultimo elemento visto di ogni tipo per l'account attivo, così al
   * prossimo aggiornamento arriva di nuovo come novità (solo con un account vero). Quanti tipi.
   */
  forgetLatest(model) {
    const owner = model.activeAccountID;
    if (model.isDemo || !owner) return 0;
    let count = 0;
    for (const kind of Object.keys(NewsKind)) {
      const stored = read(key(owner, kind));
      if (!Array.isArray(stored) || !stored.length) continue;
      write(key(owner, kind), stored.slice(0, -1));
      count += 1;
    }
    return count;
  },
};
