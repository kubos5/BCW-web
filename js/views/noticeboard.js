// Bacheca: elenco delle comunicazioni con filtri e ricerca; apertura con adesione, firma,
// risposta e anteprima degli allegati. Su schermi larghi elenco e dettaglio sono affiancati.

import {
  localSearchField, card, chipRow, filterChip, pill, eyebrow, iconBadge, loadingCard, statusBanner, emptyState, spinner, button, listGroup,
} from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { Reminders } from '../reminders.js';
import { NoticeAction, isDeadline, noticeDateShort, noticeDateTitle, noticeDateWhen } from '../smart/notice-reader.js';
import { contains, esc, fmt, uniqueSorted } from '../util.js';

function listState(ctx) {
  return ctx.state('noticeboard', { search: '', category: null, onlyUnread: false, selection: null, readingAll: false });
}

/** "Leggi tutto", dopo la conferma: un avviso mentre lavora e uno con l'esito. */
async function readAll(ctx) {
  const s = listState(ctx);
  const count = ctx.model.unreadNoticesCount;
  if (!count || s.readingAll) return;
  s.readingAll = true;
  ctx.toast('Segno le comunicazioni come lette…', 'doneAll');
  try {
    const failed = await ctx.model.markAllNoticesRead();
    if (failed === 0) {
      navigator.vibrate?.(10);
      ctx.toast(count === 1 ? 'Comunicazione segnata come letta' : `${count} comunicazioni segnate come lette`, 'doneAll');
    } else {
      ctx.toast(failed === 1 ? 'Una comunicazione non è stata segnata: riprova più tardi'
        : `${failed} comunicazioni non sono state segnate: riprova più tardi`, 'alertCircle');
    }
  } finally {
    s.readingAll = false;
    ctx.update();
  }
}

function detailState(ctx, id) {
  return ctx.state(`notice-${id}`, { detail: null, error: null, loading: true, downloading: null, reply: '', sending: false, readingFiles: false });
}

// MARK: - Date da ricordare (4.2)

let titlesOf = null;

/** Le date che si capiscono già dai titoli, quando cambia l'elenco delle comunicazioni. */
function readTitles(ctx) {
  const { model } = ctx;
  if (!model.preferences.smartNotices || titlesOf === model.notices) return;
  titlesOf = model.notices;
  model.noticeDates.readTitles();
}

/** Gli allegati si leggono da soli solo se scaricarli non costa. */
const isMetered = () => navigator.connection?.saveData === true || navigator.connection?.type === 'cellular';

/** Cerca le scadenze negli allegati; `asked`: l'ha chiesto l'utente, quindi gli si dice com'è andata. */
async function readFiles(ctx, notice, { asked = false } = {}) {
  const s = detailState(ctx, notice.id);
  const { noticeDates } = ctx.model;
  if (!s.detail || s.readingFiles) return;
  const before = noticeDates.upcoming(notice).length;
  s.readingFiles = true;
  ctx.update();
  try {
    const hasText = await noticeDates.read(notice, s.detail, true);
    if (!asked) return;
    if (!noticeDates.hasReadAttachments(notice)) ctx.toast('Non riesco a scaricare gli allegati: riprova più tardi.', 'alertCircle');
    else if (!hasText) ctx.toast('Gli allegati non hanno testo da leggere: forse sono scansioni.', 'fileSearch');
    else if (noticeDates.upcoming(notice).length <= before) ctx.toast("Nessun'altra scadenza negli allegati.", 'fileSearch');
  } finally {
    s.readingFiles = false;
    ctx.update();
  }
}

/** Legge la circolare aperta e, se scaricarli non costa, anche i suoi allegati. */
async function readDates(ctx, notice) {
  const s = detailState(ctx, notice.id);
  const { noticeDates } = ctx.model;
  if (!s.detail || !ctx.prefs.smartNotices) return;
  readTitles(ctx);
  await noticeDates.read(notice, s.detail, false);
  if (noticeDates.readable(notice).length && !noticeDates.hasReadAttachments(notice) && !isMetered()) await readFiles(ctx, notice);
}

/**
 * "Da ricordare" in una circolare aperta: le date trovate da BCW, ognuna con la frase da cui viene e la
 * campanella che la mette nella Dashboard e nel promemoria della sera prima.
 */
function datesGroup(ctx, notice, s) {
  if (!ctx.prefs.smartNotices) return '';
  const { noticeDates } = ctx.model;
  const dates = noticeDates.upcoming(notice);
  const rows = dates.map((d, i) => {
    const on = noticeDates.isReminded(notice, d);
    const color = isDeadline(d) ? 'var(--tertiary)' : 'var(--primary)';
    return `<button class="list-item notice-date" data-action="notice-remind"${data({ id: notice.id, index: i })} aria-pressed="${on}" data-key="nd-${notice.id}-${i}">
      ${iconBadge(NoticeAction[d.action].icon, color, 40)}
      <span class="li-text"><strong>${esc(noticeDateTitle(d))}</strong><span class="notice-when" style="color:${color}">${esc(noticeDateWhen(d))}</span><small>“${esc(d.quote)}”</small></span>
      <span class="notice-bell ${on ? 'on' : ''}" title="${on ? 'Togli il promemoria' : 'Ricordamelo'}">${icon(on ? 'bellActive' : 'bell')}</span></button>`;
  });
  if (s.readingFiles) rows.push(`<div class="list-item">${spinner()}<span class="li-text"><strong>Leggo gli allegati…</strong></span></div>`);
  else if (s.detail && noticeDates.readable(notice).length && !noticeDates.hasReadAttachments(notice)) {
    rows.push(`<button class="list-item form-button" data-action="notice-read-files"${data({ id: notice.id })}><span class="form-icon">${icon('fileSearch')}</span><span class="li-text"><strong>Cerca le scadenze negli allegati</strong></span></button>`);
  }
  if (!rows.length) return '';
  return listGroup(rows, {
    header: 'Da ricordare',
    footer: dates.length ? 'Date trovate da BCW: controlla sempre il testo della scuola. La campanella le mette nella Dashboard e nel promemoria della sera prima.' : undefined,
  });
}

function filtered(ctx) {
  const s = listState(ctx);
  return ctx.model.notices.filter((n) => (s.category == null || n.category === s.category) &&
    (!s.onlyUnread || !n.isRead) && contains(n.title, s.search));
}

export const noticeboard = {
  title: 'Bacheca',

  render(ctx) {
    const model = ctx.model;
    readTitles(ctx);
    if (ctx.route.param) {
      const notice = model.notices.find((n) => String(n.id) === ctx.route.param);
      return { title: ctx.wide ? 'Comunicazione' : '', body: notice ? noticeDetail(ctx, notice) : emptyState('Comunicazione non trovata', 'megaphone') };
    }
    const s = listState(ctx);
    const unread = model.unreadNoticesCount;
    const search = { value: s.search, placeholder: 'Cerca nelle comunicazioni', input: 'notice-search' };
    const isSplit = ctx.wide && ctx.mainWidth >= 820;
    const page = {
      title: 'Bacheca',
      subtitle: ctx.wide && unread ? (unread === 1 ? '1 da leggere' : `${unread} da leggere`) : null,
      // "Leggi tutto" (4.0, come nell'app), dopo una conferma. Dalla 4.1 solo le due spunte nel
      // colore primario, come BCW per Android e l'app senza Liquid Glass.
      actions: [{ label: 'Leggi tutto', icon: 'doneAll', cls: 'primary', action: 'notice-read-all', disabled: unread === 0 || s.readingAll, help: 'Segna come lette tutte le comunicazioni' }],
      // Su schermi larghi il campo sta in cima all'elenco: nella barra c'è la ricerca generale.
      search: ctx.wide ? null : search,
      refresh: () => model.loadNotices(),
    };
    if (isSplit) {
      const selected = model.notices.find((n) => n.id === s.selection);
      page.full = `<div class="mail-split">
        <div class="mail-list" data-scroll="list"><div class="column">${list(ctx, true)}</div></div>
        <div class="mail-detail" data-scroll="detail">${selected
          ? `<div class="column" data-key="nd-${selected.id}">${noticeDetail(ctx, selected)}</div>`
          : emptyState('Nessuna comunicazione aperta', 'megaphone', "Scegli una comunicazione dall'elenco per leggerla.")}</div></div>`;
      return page;
    }
    page.body = list(ctx, false);
    return page;
  },

  actions: {
    'notice-search': (ctx, el) => { listState(ctx).search = el.dataset.clear ? '' : el.value; },
    'notice-unread': (ctx) => { const s = listState(ctx); s.onlyUnread = !s.onlyUnread; },
    'notice-read-all': (ctx) => {
      const unread = ctx.model.unreadNoticesCount;
      if (!unread || listState(ctx).readingAll) return;
      ctx.confirm({
        title: 'Segnare tutto come letto?',
        message: unread === 1
          ? 'La comunicazione da leggere verrà segnata come letta, anche su Classeviva. Le adesioni e le firme richieste restano da fare.'
          : `Le ${unread} comunicazioni da leggere verranno segnate come lette, anche su Classeviva. Le adesioni e le firme richieste restano da fare.`,
        confirmLabel: 'Leggi tutto',
        onConfirm: () => readAll(ctx),
      });
    },
    'notice-category': (ctx, el) => {
      const s = listState(ctx);
      const value = el.dataset.value || null;
      s.category = el.dataset.toggle && s.category === value ? null : value;
    },
    'notice-open': (ctx, el) => {
      const id = Number(el.dataset.id);
      if (ctx.wide && ctx.mainWidth >= 820 && ctx.route.name === 'noticeboard' && !ctx.route.param) listState(ctx).selection = id;
      else ctx.navigate(`noticeboard/${id}`);
    },
    'notice-join': (ctx, el) => ctx.confirm({
      title: 'Confermi?', message: 'La tua adesione verrà inviata alla scuola.', confirmLabel: 'Aderisci',
      onConfirm: () => perform(ctx, Number(el.dataset.id), { join: true }),
    }),
    'notice-sign': (ctx, el) => ctx.confirm({
      title: 'Confermi?', message: 'Confermerai la presa visione della comunicazione.', confirmLabel: 'Conferma e firma',
      onConfirm: () => perform(ctx, Number(el.dataset.id), { sign: true }),
    }),
    'notice-reply-input': (ctx, el) => { detailState(ctx, el.dataset.id).reply = el.value; },
    'notice-reply': (ctx, el) => {
      const s = detailState(ctx, el.dataset.id);
      return perform(ctx, Number(el.dataset.id), { text: s.reply });
    },
    'notice-remind': (ctx, el) => {
      const { noticeDates, notices } = ctx.model;
      const notice = notices.find((n) => n.id === Number(el.dataset.id));
      const date = notice && noticeDates.upcoming(notice)[Number(el.dataset.index)];
      if (!date) return;
      navigator.vibrate?.(10);
      if (noticeDates.isReminded(notice, date)) return noticeDates.forgetDate(notice, date);
      // Nella Dashboard compare comunque; il permesso serve solo alla notifica.
      noticeDates.remind(notice, date);
      Reminders.requestAuthorization();
      ctx.toast('Te lo ricordo nella Dashboard e la sera prima.', 'bellActive');
    },
    'notice-read-files': (ctx, el) => {
      const notice = ctx.model.notices.find((n) => n.id === Number(el.dataset.id));
      if (notice) readFiles(ctx, notice, { asked: true });
    },
    'notice-attachment': async (ctx, el) => {
      const notice = ctx.model.notices.find((n) => n.id === Number(el.dataset.id));
      const attachment = notice?.attachments.find((a) => a.number === Number(el.dataset.number));
      if (!notice || !attachment) return;
      const s = detailState(ctx, notice.id);
      s.downloading = attachment.number;
      ctx.update();
      try {
        ctx.openFile(await ctx.model.downloadAttachment(attachment, notice));
      } catch (error) {
        s.error = error.message;
      } finally {
        s.downloading = null;
        ctx.update();
      }
    },
  },
};

async function perform(ctx, id, options) {
  const notice = ctx.model.notices.find((n) => n.id === id);
  if (!notice) return;
  const s = detailState(ctx, id);
  s.sending = true;
  ctx.update();
  try {
    s.detail = await ctx.model.openNotice(notice, options);
    s.error = null;
  } catch (error) {
    s.error = error.message;
  } finally {
    s.sending = false;
    ctx.update();
  }
}

function list(ctx, isSplit) {
  const s = listState(ctx);
  const model = ctx.model;
  const categories = uniqueSorted(model.notices.map((n) => n.category));
  const field = ctx.wide ? localSearchField(s.search, 'Cerca nelle comunicazioni', 'notice-search') : '';
  const chips = field + chipRow(
    filterChip('Da leggere', { iconName: 'circleFill', selected: s.onlyUnread, action: 'notice-unread' }) +
    filterChip('Tutte', { selected: s.category == null, action: 'notice-category', params: { value: '' } }) +
    categories.map((c) => filterChip(c, { selected: s.category === c, action: 'notice-category', params: { value: c, toggle: 1 } })).join(''),
  );
  const items = filtered(ctx);
  if (!items.length) {
    return `<div class="stack gap-16">${chips}${model.notices.length
      ? emptyState('Nessun risultato', 'megaphone', 'Prova a cambiare i filtri.')
      : emptyState('Bacheca vuota', 'megaphone', 'Le comunicazioni della scuola appariranno qui.')}</div>`;
  }
  return `<div class="stack gap-16">${chips}<div class="list-group">${items.map((n) => noticeRow(ctx, n, isSplit && s.selection === n.id)).join('')}</div></div>`;
}

function noticeRow(ctx, notice, selected) {
  const date = ctx.model.noticeDates.upcoming(notice)[0];
  const action = notice.requiresAction
    ? pill(notice.needsSign ? 'Da firmare' : (notice.needsJoin ? 'Adesione' : 'Risposta'), { color: 'var(--fair)', cls: 'small' }) : '';
  return `<button class="list-item notice-row ${notice.isRead ? '' : 'unread'} ${selected ? 'selected' : ''}" data-action="notice-open" data-id="${notice.id}" data-key="n-${notice.id}">
    <span class="unread-dot"></span>
    <span class="grow"><span class="notice-title">${esc(notice.title)}</span>
      <span class="notice-meta"><span class="category">${esc(notice.category)}</span>
        ${notice.publishedAt ? `<span>${esc(fmt.shortDayWithYear(notice.publishedAt))}</span>` : ''}
        <span class="flex"></span>
        ${notice.hasAttachments || notice.attachments.length ? icon('paperclip', { cls: 'small' }) : ''}${action}</span>
      ${date ? `<span class="notice-next">${icon(isDeadline(date) ? 'hourglass' : 'calendar')}<span>${esc(`${noticeDateShort(date)} · ${noticeDateTitle(date)}`)}</span></span>` : ''}</span></button>`;
}

export function noticeDetail(ctx, notice) {
  const s = detailState(ctx, notice.id);
  ctx.task(`notice-${notice.id}`, async () => {
    try {
      s.detail = await ctx.model.openNotice(notice);
    } catch (error) {
      s.error = error.message;
    } finally {
      s.loading = false;
      ctx.update();
    }
    await readDates(ctx, notice);
  });

  const detail = s.detail;
  let header = `<div class="stack gap-8">${eyebrow(notice.category, 'var(--accent)')}
    <h2 class="detail-title">${esc(detail?.title?.trim() || notice.title)}</h2>`;
  if (notice.publishedAt) header += `<p class="secondary small">Pubblicata ${esc(fmt.longDay(notice.publishedAt).toLowerCase())} ${notice.publishedAt.getFullYear()}</p>`;
  if (notice.validFrom && notice.validTo) header += `<p class="secondary small">Valida dal ${esc(fmt.shortDay(notice.validFrom))} al ${esc(fmt.shortDayWithYear(notice.validTo))}</p>`;
  header += '</div>';

  let status = '';
  if (s.loading) status = loadingCard();
  else if (s.error) status = statusBanner(s.error, 'alertTriangle');
  let body = '';
  if (!s.loading && detail?.text?.trim()) body = card(`<div class="notice-text">${esc(detail.text)}</div>`);

  const dates = datesGroup(ctx, notice, s);
  let attachments = '';
  if (notice.attachments.length) {
    attachments = listGroup(notice.attachments.map((a) => `<button class="list-item attachment" data-action="notice-attachment" data-id="${notice.id}" data-number="${a.number}">
      ${iconBadge('fileText', 'var(--neutral)', 40)}<span class="li-text"><strong>${esc(a.fileName)}</strong></span>
      ${s.downloading === a.number ? spinner() : `<span style="color:var(--primary)">${icon('download')}</span>`}</button>`), { header: 'Allegati' });
  }

  let actions = '';
  if ((notice.needsJoin || notice.needsSign || notice.needsReply) && detail) {
    let content = eyebrow('Richiesta della scuola');
    if (notice.needsJoin) {
      content += detail.joined
        ? `<div class="status-line" style="color:var(--good)">${icon('checkSealFill')}Hai aderito</div>`
        : button('Aderisci', { action: 'notice-join', params: { id: notice.id }, iconName: 'thumbsUp', style: 'prominent', disabled: s.sending });
    }
    if (notice.needsSign) {
      content += detail.signed
        ? `<div class="status-line" style="color:var(--good)">${icon('checkSealFill')}Presa visione confermata</div>`
        : button('Conferma presa visione', { action: 'notice-sign', params: { id: notice.id }, iconName: 'signature', style: 'prominent', disabled: s.sending });
    }
    if (notice.needsReply) {
      content += detail.replyText
        ? `<p class="secondary">La tua risposta: ${esc(detail.replyText)}</p>`
        : `<textarea class="reply" rows="3" placeholder="Scrivi una risposta" data-input="notice-reply-input" data-id="${notice.id}">${esc(s.reply)}</textarea>
           ${button('Invia risposta', { action: 'notice-reply', params: { id: notice.id }, iconName: 'send', disabled: !s.reply.trim() || s.sending })}`;
    }
    actions = card(`<div class="stack gap-12 align-start">${content}</div>`);
  }

  return `<div class="stack gap-18 notice-detail">${header}${status}${dates}${body}${attachments}${actions}</div>`;
}
