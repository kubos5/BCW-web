// Chiavi pubbliche che firmano le conferme di BCW+ (`js/plus-state.js`): quella in uso sul server
// ufficiale e quella di riserva, così come le stampa `npm run plus:keys` in BCW-api. Le private stanno
// solo nei segreti del server.
//
// Con l'elenco vuoto BCW+ sul web è spenta: nessuna richiesta al server, nessuna schermata di acquisto e
// tutto sbloccato. Mettendo le chiavi si accende sul sito ufficiale (`edition.js`): da quel momento orario e
// funzioni intelligenti lì richiedono BCW+, quindi vanno messe quando si può comprare davvero.

/** Voci `{ kid: '…', spki: '…' }`. */
export const PLUS_PUBLIC_KEYS = [];
