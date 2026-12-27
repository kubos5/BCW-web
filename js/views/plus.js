// La schermata di BCW+ (foglio): cosa comprende e l'acquisto, l'attesa della conferma del pagamento, il
// ringraziamento, i dettagli di chi ce l'ha già e il recupero da un altro account BCW. Lo stato è
// `model.plus` (`js/plus-state.js`); il pagamento avviene su una pagina di Stripe.

import { BCWServer } from '../cloud.js';
import { button, listGroup, listItem, select, spinner } from '../components.js';
import { icon } from '../icons.js';
import { PLUS_PRICE, PlusAvatarStyle, loadPlusOffer } from '../plus.js';
import { shape } from '../shapes.js';
import { SupportTopic, loginErrorBox, supportHelpLink } from '../support.js';
import { esc, fmt } from '../util.js';
import { cloudLoginSheet } from './login.js';

export const PLUS_SHEET = 'plus';
const RECOVER_SHEET = 'plus-recover';
const REFUNDS_URL = 'https://bcw.kubos5.com/refunds/';

const STORE_NAMES = { app_store: "nell'App Store", google_play: 'su Google Play', web: 'sul web' };

export function plusSheet(model) {
  return {
    id: PLUS_SHEET,
    onClose: () => model.plus.sheetClosed(),
    render: (ctx) => {
      loadPlusOffer(ctx);
      return { title: '', label: 'BCW+', size: 'plus', ...content(ctx) };
    },
  };
}

/** Le parti del foglio per lo stato in cui è BCW+. */
function content(ctx) {
  const { plus, isCloud } = ctx.model;
  if (plus.active) return plus.celebrating ? thanks(ctx) : details(ctx);
  if (plus.phase === 'confirming') return confirming();
  if (plus.isLate) return late(ctx);
  if (plus.returnedSignedOut && !isCloud) return signInAfterPayment();
  return offer(ctx);
}

// MARK: - Parti comuni

/** In cima: il marchio di BCW+ (o un'icona in una forma) su un contenitore con forme che ruotano piano. */
function hero({ title, text, art, tone = '' }) {
  const mark = art ?? `<span class="plus-mark" role="img" aria-label="BCW+"><span aria-hidden="true">BCW</span><span class="shaped" aria-hidden="true">${shape('cookie9Sided')}${icon('plus')}</span></span>`;
  return `<div class="plus-hero ${tone}">
    <span class="plus-hero-deco a" aria-hidden="true">${shape('cookie12Sided')}</span><span class="plus-hero-deco b" aria-hidden="true">${shape('clover4Leaf')}</span>
    ${mark}${title ? `<h3>${esc(title)}</h3>` : ''}<p>${esc(text)}</p></div>`;
}

const heroArt = (name, inner) => `<span class="plus-hero-art shaped" aria-hidden="true">${shape(name)}${inner}</span>`;

const feature = (iconName, shapeName, tint, title, subtitle) => listItem({
  title, subtitle, cls: 'plus-feature',
  leading: `<span class="plus-feature-art shaped" style="--shape-fill:color-mix(in srgb, ${tint} 18%, transparent);color:${tint}" aria-hidden="true">${shape(shapeName)}${icon(iconName)}</span>`,
});

const body = (html) => `<div class="plus-sheet">${html}</div>`;
const footer = (html) => `<div class="plus-footer">${html}</div>`;

// MARK: - Acquisto

function offer(ctx) {
  const { model } = ctx;
  const { plus } = model;
  const refunded = plus.purchase?.revokedAt != null ? plus.purchase : null;
  const opening = plus.phase === 'opening';
  // Chi l'ha già comprata nell'app non deve pagare due volte: appena il server controlla quel negozio
  // l'app può abbinarla.
  const linksFromApp = plus.sells('app_store') || plus.sells('google_play');
  const inApp = `Se l'hai già comprata nell'app${plus.canBuy ? ' non ricomprarla:' : ','} ${linksFromApp ? "abbinala al tuo account BCW dall'app." : 'presto potrai abbinarla al tuo account BCW.'}`;
  const parts = [
    hero({ text: 'Un pagamento unico, niente abbonamenti' }),
    refunded ? `<p class="plus-info">${icon('info')}<span>L'acquisto del ${esc(fmt.dayMonthYear(new Date(refunded.purchasedAt)))} è stato rimborsato: BCW+ non è più attiva. L'orario che hai creato resta salvato.</span></p>` : '',
    listGroup([
      feature('timetable', 'cookie9Sided', 'var(--subject-3)', 'Orario', 'Le materie della settimana con note, file e verifiche, nei tuoi colori'),
      feature('sparkles', 'softBurst', 'var(--subject-4)', 'Funzioni intelligenti', 'Riconosce le verifiche segnate male, riassume la giornata, prevede la media e ti aiuta a studiare'),
      feature('cloud', 'puffy', 'var(--subject-7)', 'In ogni browser', "È legata al tuo account BCW: la ritrovi dove entri con quello"),
      feature('person', 'cookie12Sided', 'var(--primary)', 'Immagine profilo', "L'emblema di BCW+ attorno al tuo avatar, in Tu"),
      feature('favorite', 'sunny', 'var(--subject-1)', 'Sostieni BCW', 'Voti, agenda e bacheca restano gratis per tutti'),
    ]),
    `<p class="plus-note">Per ora vale sul web, non nelle app. ${esc(inApp)}</p>`,
  ];
  if (plus.error) parts.push(loginErrorBox(plus.error, SupportTopic.plus));
  if (!plus.canBuy) {
    return { body: body(`${parts.join('')}${plus.isAvailable && model.isCloud ? recoverButton() : ''}`), footer: footer(`<p>${esc(notForSale(plus))}</p>`) };
  }
  parts.push(`<p class="plus-note">Paghi su una pagina di Stripe, che gestisce la vendita e manda la ricevuta: BCW non vede i dati della carta. Rimborso completo entro 14 giorni. Se hai meno di 18 anni, chiedi prima a un genitore. <a href="${REFUNDS_URL}" target="_blank" rel="noopener">Acquisti e rimborsi</a></p>`);
  if (model.isCloud) {
    parts.push(recoverButton());
    return {
      body: body(parts.join('')),
      footer: footer(`<button class="btn filled m wide" data-action="plus-buy"${opening ? ' disabled' : ''}>${opening ? `${spinner()}<span>Apro il pagamento…</span>` : `<span>Acquista per ${PLUS_PRICE}</span>`}</button>
        <p>Per l'account BCW ${esc(model.cloudUser?.username ?? '')}</p>`),
    };
  }
  return {
    body: body(parts.join('')),
    footer: footer(`<p><strong>Serve un account BCW.</strong> Bastano un nome utente e una password.</p>
      <div class="plus-footer-row">${button('Ho già un account', { action: 'plus-sign-in', style: 'tonal', cls: 'm' })}${button('Crea un account', { action: 'plus-sign-in', params: { register: '1' }, style: 'filled', cls: 'm' })}</div>`),
  };
}

/** Perché qui BCW+ non si può comprare. */
function notForSale(plus) {
  if (plus.isSelfHosted) return "In questa copia di BCW è già tutto sbloccato: non c'è niente da comprare.";
  if (!BCWServer.isOfficial) return "BCW+ si compra e si controlla con il server ufficiale: per usarla rimettilo in Impostazioni › Account › Server BCW.";
  if (!globalThis.isSecureContext) return 'BCW+ funziona solo da una pagina sicura: apri BCW da https://app.bcw.kubos5.com.';
  if (plus.offerFailed) return 'Il server di BCW non risponde. Controlla la connessione e riprova.';
  return plus.isSupported && !plus.currentOffer ? 'Chiedo al server di BCW…' : 'BCW+ non è ancora in vendita sul web.';
}

const recoverButton = () => button('Recupera BCW+ da un altro account', { action: 'plus-recover', style: 'text', cls: 's plus-recover', iconName: 'history' });

// MARK: - Dopo il pagamento

const confirming = () => ({
  body: body(`${hero({ title: 'Aspetto la conferma', text: 'Il pagamento è andato a buon fine. Di solito bastano pochi secondi.', art: heroArt('softBurst', spinner()) })}
    <p class="plus-note center">Puoi anche chiudere: BCW+ si attiva da sola.</p>`),
});

const late = (ctx) => ({
  body: body(`${hero({ title: 'La conferma tarda', text: 'Il pagamento risulta fatto, ma BCW+ non è ancora arrivata. Non pagare di nuovo.', art: heroArt('softBurst', icon('hourglass')) })}
    ${ctx.model.plus.error ? loginErrorBox(ctx.model.plus.error) : ''}
    <p class="plus-note center">Riprova tra qualche minuto. Se non arriva, scrivi all'assistenza con la ricevuta e il nome utente del tuo account BCW.</p>
    <div class="plus-center">${supportHelpLink(SupportTopic.plus)}</div>`),
  footer: footer(button('Controlla di nuovo', { action: 'plus-check', style: 'filled', cls: 'm wide', iconName: 'refresh' })),
});

const signInAfterPayment = () => ({
  body: body(`${hero({ title: 'Pagamento ricevuto', text: "Accedi con l'account BCW con cui hai comprato BCW+ per trovarla anche in questo browser.", art: heroArt('softBurst', icon('check')) })}`),
  footer: footer(button("Accedi con l'account BCW", { action: 'plus-sign-in', style: 'filled', cls: 'm wide' })),
});

/** L'immagine profilo di chi ha BCW+ (4.1, come nell'app), anche in Impostazioni › Generale › BCW+. */
export const plusAvatarRow = (ctx) => `<div class="list-item form-row"><span class="form-icon">${icon('person')}</span><span class="li-text"><strong>Immagine profilo</strong><small>In Tu</small></span>${select(Object.entries(PlusAvatarStyle), ctx.prefs.plusAvatarStyle, 'pref-plus-avatar', { label: 'Immagine profilo' })}</div>`;

function thanks(ctx) {
  const done = (cls) => button('Fine', { action: 'sheet-close', style: 'filled', cls });
  return {
    body: body(`${hero({ title: 'Grazie!', text: ctx.model.isCloud ? `BCW+ è attiva sull'account BCW ${ctx.model.cloudUser?.username ?? ''}: orario e funzioni intelligenti sono sbloccati.` : 'BCW+ è attiva: orario e funzioni intelligenti sono sbloccati.', art: heroArt('heart', icon('check')), tone: 'thanks' })}
      ${listGroup([plusAvatarRow(ctx)])}
      <p class="plus-note center">La ritrovi in ogni browser in cui entri con il tuo account BCW.</p>`),
    // Senza un account Classeviva abbinato c'è ancora la schermata di accesso, e nell'introduzione l'orario arriva dopo.
    footer: footer(ctx.model.phase === 'signedIn' && !ctx.app.onboarding
      ? `<div class="plus-footer-row">${button("Apri l'orario", { action: 'plus-timetable', style: 'tonal', cls: 'm' })}${done('m')}</div>`
      : done('m wide')),
  };
}

// MARK: - Chi ha già BCW+

function details(ctx) {
  const { model } = ctx;
  const { purchase, confirmed } = model.plus;
  const value = (label, text, iconName) => `<div class="list-item form-row value-row"><span class="form-icon">${icon(iconName)}</span><span class="li-text"><strong>${label}</strong></span><span class="form-value">${esc(text)}</span></div>`;
  return {
    body: body(`${hero({ text: 'BCW+ è attiva. Grazie per il supporto!' })}
      ${listGroup([
    model.isCloud ? value('Account BCW', model.cloudUser?.username ?? '', 'cloud') : '',
    purchase ? value('Acquistata', [fmt.shortDayWithYear(new Date(purchase.purchasedAt)), STORE_NAMES[purchase.source]].filter(Boolean).join(', '), 'calendar') : '',
    confirmed?.test ? value('Acquisto di prova', `fino al ${fmt.shortDayWithYear(new Date(confirmed.expiresAt))}`, 'timer') : '',
    plusAvatarRow(ctx),
  ])}
      <p class="plus-note">La ritrovi in ogni browser in cui entri con questo account BCW. Per rimborsi e ricevute vedi <a href="${REFUNDS_URL}" target="_blank" rel="noopener">Acquisti e rimborsi</a>.</p>`),
  };
}

// MARK: - Recupero

const recoverState = (ctx) => ctx.state(RECOVER_SHEET, { loading: false, error: null, accounts: null });

function recoverSheet(ctx) {
  return {
    id: RECOVER_SHEET,
    closesOnSessionChange: true,
    onClose: () => ctx.app.viewState.delete(RECOVER_SHEET),
    render: (c) => {
      const s = recoverState(c);
      const { model } = c;
      const profile = model.isDemo ? null : model.activeAccount?.name;
      const username = model.cloudUser?.username ?? '';
      const choices = s.accounts && listGroup(s.accounts.map((name) => listItem({
        title: name, subtitle: 'Ha BCW+', action: 'plus-recover-pick', params: { name }, disabled: s.loading,
        leading: `<span class="form-icon">${icon('cloud')}</span>`, trailing: icon('chevronRight', { cls: 'trailing-icon' }),
      })), { header: 'Da quale account BCW?' });
      return {
        title: 'Recupera BCW+',
        size: 'medium',
        body: `<div class="stack gap-14 sheet-pad">
          <p class="body-text">Non riesci più a entrare nell'account BCW che ha BCW+? Puoi spostarla qui, sull'account ${esc(username)}.</p>
          <p class="body-text">${profile
    ? `La prova è l'account Classeviva che stai usando, ${esc(profile)}: deve essere abbinato anche all'altro account BCW. Si sposta solo BCW+: password e dati dell'altro account restano suoi.`
    : "Per farlo apri un account Classeviva abbinato anche all'altro account BCW: è la prova che è tuo."}</p>
          ${s.error ? loginErrorBox(s.error) : ''}
          ${choices || button(s.loading ? 'Cerco…' : 'Cerca BCW+', { action: 'plus-recover-search', style: 'filled', cls: 'm wide', iconName: 'search', disabled: s.loading || !profile })}
        </div>`,
      };
    },
  };
}

async function recover(ctx, from) {
  const s = recoverState(ctx);
  if (s.loading) return;
  s.loading = true;
  s.error = null;
  ctx.update();
  try {
    s.accounts = await ctx.model.plus.recover(from);
    // Spostata: si torna alla schermata di BCW+, che ringrazia.
    if (ctx.model.plus.active && ctx.app.sheet?.id === RECOVER_SHEET) ctx.closeSheet();
  } catch (error) {
    s.error = error.message;
    s.accounts = null;
  } finally {
    s.loading = false;
    ctx.update();
  }
}

export const plusSheetActions = {
  'plus-sheet': (ctx) => {
    const { plus } = ctx.model;
    plus.error = null;
    // Lo stato più recente: BCW+ può essere arrivata da un altro browser.
    if (!plus.active && !plus.phase) plus.refresh({ force: true });
    // La prima volta il server può non aver risposto.
    if (plus.offerFailed) plus.loadOffer();
    ctx.openSheet(plusSheet(ctx.model));
  },
  'plus-buy': async (ctx) => {
    const url = await ctx.model.plus.openCheckout();
    if (url) location.assign(url);
  },
  'plus-check': (ctx) => ctx.model.plus.confirm(),
  // L'accesso si apre sopra: finito, si torna qui.
  'plus-sign-in': (ctx, el) => ctx.pushSheet(cloudLoginSheet({ register: el.dataset.register === '1' })),
  'plus-timetable': (ctx) => {
    ctx.closeSheet();
    ctx.selectSection('timetable');
  },
  'plus-recover': (ctx) => (ctx.app.sheet ? ctx.pushSheet(recoverSheet(ctx)) : ctx.openSheet(recoverSheet(ctx))),
  'pref-plus-avatar': (ctx, el) => { if (PlusAvatarStyle[el.value]) ctx.prefs.set('plusAvatarStyle', el.value); },
  'plus-recover-search': (ctx) => recover(ctx, null),
  'plus-recover-pick': (ctx, el) => {
    const { name } = el.dataset;
    ctx.confirm({
      title: `Spostare BCW+ da ${name}?`,
      message: `BCW+ passa all'account ${ctx.model.cloudUser?.username ?? ''} e ${name} non ce l'avrà più.`,
      confirmLabel: 'Sposta',
      onConfirm: () => recover(ctx, name),
    });
  },
};
