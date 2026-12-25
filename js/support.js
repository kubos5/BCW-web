// Il sito di supporto di BCW (https://bcw.kubos5.com/support, repository BCW-lp), come
// `SupportTopic` dell'app 4.1: ogni valore è l'`id` di una domanda, che il sito apre da solo quando
// l'indirizzo finisce con `#id`. Sul web si apre in una nuova scheda (nell'app in un foglio).

import { APIError, MISSING_PROXY } from './api.js';
import { CloudError } from './cloud.js';
import { icon } from './icons.js';
import { esc } from './util.js';

export const SupportTopic = {
  /** «Nome utente o password non validi». */
  credentials: 'credenziali',
  /** Genitore con più figli: «Scegli il profilo a cui accedere». */
  profile: 'profilo',
  /** «Sessione scaduta. Accedi di nuovo.» */
  session: 'sessione',
  /** Classeviva non risponde o dà un errore del server. */
  classevivaErrors: 'classeviva-errori',
  /** Tutta la sezione dell'accesso. */
  access: 'accesso',
  /** Solo sul web: manca il proxy, o il sito risponde 405 (hosting statico). */
  proxy: 'proxy',
  /** Tutta la sezione dell'account BCW. */
  bcwAccount: 'account-bcw',
  bcwForgotPassword: 'password-dimenticata',
  /** Accesso bloccato, sessione scaduta, regole di nome utente e password. */
  bcwLocked: 'account-bloccato',
  bcwServer: 'server-bcw',
  /** Tutta la sezione di BCW+. */
  plus: 'bcw-plus',
  /** Le notifiche arrivano in ritardo, o non arrivano. */
  lateNotifications: 'notifiche-ritardo',
};

export const supportURL = (topic) => `https://bcw.kubos5.com/support/#${topic}`;

/** La domanda giusta per un errore dell'account BCW (codici di BCW-api). */
export function supportForCloud(error) {
  if (!(error instanceof CloudError)) return SupportTopic.bcwAccount;
  switch (error.code) {
    case 'invalid_credentials': return SupportTopic.bcwForgotPassword;
    case 'too_many_attempts': case 'unauthorized': case 'invalid_request': case 'username_taken': return SupportTopic.bcwLocked;
    case 'offline': return SupportTopic.bcwServer;
    case 'classeviva_wrong_credentials': return SupportTopic.credentials;
    case 'classeviva_unauthorized': return SupportTopic.session;
    case 'classeviva_unavailable': return SupportTopic.classevivaErrors;
    case 'needs_profile_choice': return SupportTopic.profile;
    default: return SupportTopic.bcwAccount;
  }
}

/** La domanda giusta per un errore dell'accesso a Classeviva. */
export function supportForClassevivaLogin(error) {
  if (error instanceof CloudError) return supportForCloud(error);
  if (!(error instanceof APIError)) return SupportTopic.access;
  if (error.message === MISSING_PROXY || (error.kind === 'server' && error.code === 405)) return SupportTopic.proxy;
  switch (error.kind) {
    case 'wrongCredentials': return SupportTopic.credentials;
    case 'needsProfileChoice': return SupportTopic.profile;
    case 'notAuthenticated': return SupportTopic.session;
    case 'server': case 'unavailable': case 'decoding': case 'offline': return SupportTopic.classevivaErrors;
    default: return SupportTopic.access;
  }
}

/** "Hai bisogno di aiuto?" sotto un errore: apre la domanda del sito di supporto in una nuova scheda. */
export function supportHelpLink(topic, { title = 'Hai bisogno di aiuto?', cls = '' } = {}) {
  return `<a class="help-link ${cls}" href="${esc(supportURL(topic))}" target="_blank" rel="noopener" title="Apre il sito di supporto di BCW">${icon('help')}<span>${esc(title)}</span></a>`;
}

/**
 * Riquadro di un errore dell'accesso (schermata di accesso e introduzione), con "Hai bisogno di
 * aiuto?" che apre la domanda giusta del sito di supporto (4.1, come `LoginErrorBox` dell'app).
 */
export function loginErrorBox(message, help = null) {
  return `<div class="login-error${help ? ' with-help' : ''}"><p>${icon('alertTriangleFill')}<span>${esc(message)}</span></p>${help ? supportHelpLink(help) : ''}</div>`;
}
