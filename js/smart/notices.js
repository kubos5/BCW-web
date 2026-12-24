// Le date trovate nelle circolari (`notice-reader.js`) e i promemoria scelti dall'utente. BCW legge una circolare solo
// quando l'utente la apre, perché aprirla la segna come letta. Ciò che ha trovato resta nella cache dell'account; i
// promemoria stanno in questo browser, fuori dalla sincronizzazione, e se ne vanno con l'account.
// Da `NoticeDates.kt` di BCW per Android.

import { paragraphText, readOffice } from '../office.js';
import { StableID, addDays, dayKey, parseDate, startOfDay } from '../util.js';
import { NoticeAction, isDeadline, noticeDateTitle, readNotice } from './notice-reader.js';
import { pdfText } from './pdf-text.js';

const PATH = 'smart/notices';
const MAX_FILES = 3;
const MAX_SIZE = 12_000_000;
/** Oltre a questi, i PDF. */
const textFiles = /\.(docx|doc|odt|rtf)$/;
const remindersKey = (owner) => `bcw.noticeReminders.${owner}`;

const encodeDate = (d) => ({ ...d, day: dayKey(d.day), to: d.to ? dayKey(d.to) : null });

function decodeDate(o) {
  const day = parseDate(o?.day);
  if (!day || !Object.hasOwn(NoticeAction, o.action) || typeof o.title !== 'string') return null;
  return {
    day, to: parseDate(o.to), time: Number.isInteger(o.time) ? o.time : null, action: o.action, title: o.title,
    amount: typeof o.amount === 'string' ? o.amount : null, quote: typeof o.quote === 'string' ? o.quote : '',
  };
}

const reminderID = (noticeID, date) => StableID.make('notice', String(noticeID), dayKey(date.day), date.action);

/** Una data che l'utente vuole ricordare (`{ noticeID, noticeTitle, date }`) tra gli eventi dell'agenda. */
export function reminderEvent(reminder) {
  const { date } = reminder;
  const begin = new Date(date.day);
  begin.setMinutes(date.time ?? 0);
  const title = noticeDateTitle(date);
  return {
    id: reminderID(reminder.noticeID, date), code: 'BCWNT', begin, end: begin, day: startOfDay(date.day), isFullDay: date.time == null, notes: date.quote,
    authorName: title, title, classDescription: null, subjectId: null, subjectName: null, homeworkId: null, kind: 'event', notice: reminder,
  };
}

/** Il testo di un allegato; vuoto se BCW non sa leggerlo. */
async function fileText(file) {
  if (file.blob.size > MAX_SIZE) return '';
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  if (!textFiles.test(file.name.toLowerCase())) return pdfText(bytes);
  const document = await readOffice(bytes, file.name, file.type);
  if (document?.kind !== 'text') return '';
  return document.blocks.map((block) => {
    if (block.type === 'p') return paragraphText(block);
    return block.type === 'table' ? block.rows.map((row) => row.map((cell) => cell.map(paragraphText).join(' ')).join(' ')).join('\n') : '';
  }).join('\n');
}

const published = (notice) => startOfDay(notice.publishedAt ?? notice.validFrom ?? new Date());

export class NoticeDates {
  constructor(model) {
    this.model = model;
    this.owner = null;
    this.reminders = [];
    this.reset();
  }

  reset() {
    /** Id della comunicazione → `{ dates, attachments }`; `attachments`: letti anche gli allegati. */
    this.readings = new Map();
    /** Le date che si capiscono già dal titolo ("Sciopero del 22 gennaio"), senza aprire la circolare. */
    this.fromTitles = new Map();
    this.loaded = null;
  }

  /** Le date ancora da venire, dalla circolare aperta o almeno dal titolo. */
  upcoming(notice) {
    if (!this.model.preferences.smartNotices) return [];
    const today = startOfDay(new Date());
    return (this.readings.get(notice.id)?.dates ?? this.fromTitles.get(notice.id) ?? []).filter((d) => (d.to ?? d.day) >= today);
  }

  hasReadAttachments(notice) { return this.readings.get(notice.id)?.attachments === true; }

  // MARK: Lettura

  async readTitles() {
    const session = this.model.client;
    if (!session) return;
    const recent = addDays(startOfDay(new Date()), -120);
    const found = new Map(this.model.notices.filter((n) => published(n) >= recent).map((n) => [n.id, readNotice(n.title, [], published(n)).dates]).filter(([, dates]) => dates.length));
    const saved = this.loaded === session ? null : await session.cache.load(PATH);
    if (this.model.client !== session) return;
    this.fromTitles = found;
    if (this.loaded !== session) {
      this.readings = new Map([...this.decode(saved), ...this.readings]);
      this.loaded = session;
    }
    this.model.onChange?.();
  }

  decode(saved) {
    try {
      return Object.entries(JSON.parse(saved) ?? {}).map(([id, r]) => [Number(id), { dates: r.dates.map(decodeDate).filter(Boolean), attachments: r.attachments === true }]);
    } catch {
      return [];
    }
  }

  /** Legge la circolare aperta e, se `attachments`, anche i suoi allegati. Restituisce se negli allegati c'era del testo. */
  async read(notice, detail, attachments) {
    const { model } = this;
    const session = model.client;
    if (!session) return false;
    let isComplete = attachments;
    const files = [];
    for (const attachment of attachments ? this.readable(notice) : []) {
      try {
        const file = await model.downloadAttachment(attachment, notice);
        URL.revokeObjectURL(file.url);
        files.push(await fileText(file));
      } catch {
        isComplete = false;
      }
    }
    const { dates, doubts } = readNotice(detail.title?.trim() || notice.title, [detail.text, ...files].filter(Boolean), published(notice));
    const keep = (list) => {
      // Senza rete gli allegati già letti contano ancora.
      if (model.client !== session || (!isComplete && this.hasReadAttachments(notice))) return;
      this.readings = new Map(this.readings).set(notice.id, { dates: list, attachments: isComplete });
      const known = new Set([...model.notices.map((n) => n.id), notice.id]);
      session.cache.store(JSON.stringify(Object.fromEntries([...this.readings].filter(([id]) => known.has(id))
        .map(([id, r]) => [id, { attachments: r.attachments, dates: r.dates.map(encodeDate) }]))), PATH);
      model.onChange?.();
    };
    keep(dates);
    if (doubts.length) {
      const answers = await model.smart.readNoticeDates(notice, doubts);
      if (answers.size) {
        keep([...dates, ...doubts.flatMap((d, i) => {
          const action = answers.get(i);
          return action ? [{ ...d, action, title: isDeadline({ action }) ? NoticeAction[action].title : d.title }] : [];
        })].sort((a, b) => a.day - b.day));
      }
    }
    return files.some((text) => text.trim());
  }

  /** Gli allegati di cui BCW sa leggere il testo. */
  readable(notice) {
    return notice.attachments.filter((a) => {
      const name = a.fileName.toLowerCase().replace(/\.p7m$/, '');
      return name.endsWith('.pdf') || textFiles.test(name);
    }).slice(0, MAX_FILES);
  }

  // MARK: Promemoria

  load(owner) {
    this.owner = owner;
    const limit = addDays(startOfDay(new Date()), -60);
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(remindersKey(owner))) ?? []; } catch { /* rovinato: si riparte da vuoto */ }
    this.reminders = !owner || !Array.isArray(saved) ? [] : saved.flatMap((o) => {
      const date = decodeDate(o);
      return date && date.day >= limit && Number.isInteger(o.notice) ? [{ noticeID: o.notice, noticeTitle: String(o.noticeTitle ?? ''), date }] : [];
    });
  }

  removeData(owner) {
    try { localStorage.removeItem(remindersKey(owner)); } catch { /* archiviazione bloccata */ }
    if (owner === this.owner) this.reminders = [];
  }

  /** I promemoria tra gli eventi dell'agenda. */
  events() { return this.reminders.map(reminderEvent); }

  isReminded(notice, date) {
    const id = reminderID(notice.id, date);
    return this.reminders.some((r) => reminderID(r.noticeID, r.date) === id);
  }

  remind(notice, date) { this.save([...this.without(reminderID(notice.id, date)), { noticeID: notice.id, noticeTitle: notice.title, date }]); }
  forget(id) { this.save(this.without(id)); }
  forgetDate(notice, date) { this.forget(reminderID(notice.id, date)); }

  without(id) { return this.reminders.filter((r) => reminderID(r.noticeID, r.date) !== id); }

  save(list) {
    if (!this.owner) return;
    this.reminders = list;
    try {
      localStorage.setItem(remindersKey(this.owner), JSON.stringify(list.map((r) => ({ notice: r.noticeID, noticeTitle: r.noticeTitle, ...encodeDate(r.date) }))));
    } catch { /* archiviazione piena: valgono finché BCW è aperta */ }
    this.model.remindersChanged();
  }
}
