// Quale copia di BCW è questa. Il sito ufficiale, che GitHub Pages pubblica dal ramo `main`, è come le build
// dell'App Store e di Google Play: orario e funzioni intelligenti richiedono BCW+. Ogni altra copia
// (`node server.js`, un sito proprio) ha tutto sbloccato, come le build delle app su GitHub.
//
// I file sono gli stessi: decide solo l'indirizzo da cui si apre BCW, così non c'è niente da configurare né
// da una parte né dall'altra. Cambiando il dominio del sito (`CNAME`) va cambiato anche qui.

/** Gli indirizzi del sito ufficiale: il suo dominio e quello di GitHub Pages, che ci rimanda. */
const OFFICIAL_HOSTS = ['app.bcw.kubos5.com', 'kubos5.github.io'];

export const isOfficialHost = (hostname) => OFFICIAL_HOSTS.includes(String(hostname ?? '').toLowerCase());

export const isOfficialSite = isOfficialHost(globalThis.location?.hostname);
