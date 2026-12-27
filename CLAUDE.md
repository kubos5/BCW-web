# CLAUDE.md — BCW web

Versione web di BCW (Better ClasseViVa, https://github.com/kubos5/BCW), client per il registro Classeviva.
Rispondi all'utente in **italiano**. Testi UI e commenti in italiano.

- HTML + JavaScript (moduli ES) senza dipendenze né build. Avvio: `node server.js` → http://localhost:8080.
- `server.js` serve i file pubblici e fa da proxy (`/api/v1/*` → `web.spaggiari.eu/rest/v1/*`,
  `/api/archive/YY/*` → `webYY.spaggiari.eu`), aggiungendo User-Agent e Z-Dev-Apikey. Variante: `proxy/cloudflare-worker.js`.
- Le viste (`js/views/*`) restituiscono un descrittore di pagina (`title`, `subtitle`, `actions`, `body` o `split` o `full`,
  `search`, `refresh`, `fixed` (parte ferma sopra l'area che scorre, sui telefoni), `searchBar` (barra di ricerca al posto
  della barra superiore), `fabMenu`, `fab`, `toolbar` + `hidesNav`, `reselect`); `js/app.js` costruisce la shell e applica
  l'HTML con `dom.js` (morph).
  Azioni delegate via `data-action` / `data-input` / `data-change` / `data-context` / `data-longpress` / `data-dblclick`;
  ogni vista esporta `actions`. `ctx.afterRender(fn)` esegue codice dopo il disegno (es. scorrere a un'ora).
- Stato locale delle viste con `ctx.state(key, init)`; operazioni asincrone una tantum con `ctx.task(key, fn)`.
  Stato di una pagina aperta sopra un'altra con `ctx.pageState(nome, init)` (`{ key, state }`): si cancella quando la
  pagina esce dalla pila (`forgetPages` in `back`, nuovo tocco sulla scheda, `popstate`, `resetNavigation`), come lo
  `@State` di una pagina nell'app (es. i voti ipotetici di una materia).
  Fogli: `openSheet` (sostituisce), `pushSheet` (sopra, chiudendo si torna indietro); i fogli dell'Orario tengono lo
  stato in `sheet:<id>` e lo cancellano in `onClose`. `confirm({ actions })` per dialoghi con più scelte.
- Proxy predefinito in `config.json` (`{"proxy": "https://…", "api": "https://…"}`, letto una volta da `loadConfig()`);
  `Proxy.init()` all'avvio: indirizzo dell'utente (localStorage) > proxy del sito stesso (`/api/ping` con `X-BCW-Proxy`)
  > `config.json`. `api` è il server degli account BCW (BCW-api, https://github.com/kubos5/BCW-api), `BCWServer` in
  `js/cloud.js` (cambiabile da Impostazioni › Account › Server BCW, `bcw.api`).
- Account BCW (`js/cloud.js`, metodi `cloud…` di `AppModel`): `model.cloud` = `{ token, user }` (`bcw.cloud.session`).
  Con l'account BCW `model.accounts` sono gli account Classeviva abbinati (id del server, con le credenziali, in
  `bcw.cloud.accounts`, attivo in `bcw.cloud.activeAccount`); quelli del browser restano in `bcw.accounts` e tornano
  uscendo da BCW. Senza account abbinati la schermata di accesso chiede di abbinare il primo. `signIn` con l'account BCW
  abbina sul server (`POST /accounts`); il cestino diventa "Scollega" (`unlinkAccount`). `refreshCloud` (all'avvio, con
  Aggiorna, tornando sulla pagina, al massimo ogni 30 s) allinea gli account; un 401 fa uscire con `cloudNotice`.
  Lato Classeviva: `classevivaLinks()`/`removeClassevivaLink()` con il token di Classeviva (`linksSection` in
  Impostazioni; senza account BCW l'elenco si carica solo con "Mostra gli account BCW abbinati", perché il server
  riceve il token). Sincronizzazione (`CloudSync`): impostazioni di `SYNCED_PREFERENCES` con unione a tre vie (validate prima
  di applicarle), orario per account (vince il lato cambiato, entrambi = questo dispositivo, la prima volta il server) con
  i file caricati prima dell'orario; `Preferences.onPersist` e `TimetableStore.onSaved` avvisano, `applyRemote` non
  avvisa. Una chiave che l'ultima sincronizzazione non conosceva conta come cambiata solo se il server non ce l'ha (come
  nell'app: il valore predefinito di un browser appena aggiornato non cancella la scelta fatta su un altro dispositivo).
  Da sincronizzare (3.2.1, come nell'app): Impostazioni › Account › Da sincronizzare (`syncChoicesSection`, solo con
  l'account BCW) sceglie per questo browser le voci `SyncCategory` di `cloud.js`: Impostazioni, Aspetto (anche chiaro o
  scuro), Compiti fatti, Orario (niente "Icona dell'app": `appIconColor` resta sul server per gli altri dispositivi);
  `Preferences.unsyncedCategories` è locale, `syncCategoryOf(key)` dà la voce di ogni chiave (le nuove vanno in
  Impostazioni). `CloudSync` toglie le chiavi spente da ciò che invia e applica (`syncedKeys`) e non carica né scarica
  l'orario (`syncsTimetable`); `categoryChanged` toglie le chiavi spente dall'ultima sincronizzazione, così
  riaccendendole vince l'account BCW; riaccendendo l'orario si allinea come sempre. In Impostazioni › Orario ›
  Sincronizzazione lo stesso interruttore dell'orario ("Sincronizza l'orario", non nella demo).
  Per provarla in locale: BCW-api con `npm start` e il suo indirizzo in Server BCW (provata così la 3.2.1: voci spente,
  cambi dal server e riaccensione).
- Design dell'app iOS (3.3; Material 3 Expressive, senza Liquid Glass) e solo componenti di https://m3.material.io. Il Mac non
  c'è più: il layout degli schermi larghi è un adattamento libero di quello dell'app. Quello che il web non ha (widget,
  attività in diretta, Liquid Glass, icona dell'app) resta nell'app: i suoi valori salvati (es. `liveActivity` degli
  eventi, `appIconColor`) si conservano.
- Design Material 3 Expressive: colori come variabili CSS (`--primary`, `--surface-container…`, `--good/--fair/--poor/
  --neutral` con `-container`, `--subject-N`); alias brevi `--bg`, `--card`, `--ink`, `--ink2`, `--accent`. Font Google
  Sans Flex in `fonts/` (asse ROND per i titoli). Icone Material Symbols Rounded incorporate in `js/icons.js` (varianti
  `…Fill`; icone che non sono Material Symbols, come `github`, con il loro riquadro in `viewBoxes`); forme in
  `js/shapes.js` (`shape(name)` dentro un `.shaped`); logo come testo (`js/logo.js`: "BCW" in Google Sans Flex e la linea
  in `--brand`; `stacked` con la barra sotto, come nell'introduzione e nell'icona dell'app), così segue il tema scelto
  nell'app. Icona (3.3, come l'icona dell'app per iPhone): la scritta e la barra sotto, tracciati di `AppIcon.icon`
  dell'app in `js/app-icon.js` (`appIconSVG`, `drawAppIcon`); da lì `icons/icon.svg` e i PNG (tema Mattone: sfondo
  `primary-container`, scritta `on-surface`, barra `brand`) e `logo/bcw-logo.svg`. Il favicon invece è solo la linea
  orizzontale del marchio (`icons/favicon.svg`, chiaro e scuro), ridisegnata nel colore `--brand` del tema scelto da
  `js/theme-boot.js` e `Theme.updateFavicon()` (`faviconSVG`, anche in PNG). Movimento con le molle `--spring`, `--spring-fast`, `--effects` (approssimate con `linear()`).
- Larghezze: sotto 600 px barra di navigazione flottante (3.3, come nell'app: `floatingNavBar` in `app.js`, una pillola
  di 56 px sospesa sul contenuto, 14 px sopra il bordo o 10 px dentro lo spazio sicuro, con i nomi delle quattro schede:
  Dashboard, Orario, Voti, Tu; tre con l'Orario nascosto, vedi Orario). La scheda aperta è una pillola piena nel primario
  con l'icona; cambiando scheda la pillola scivola con la molla (`captureNavTabs`/`animateNavTabs`, FLIP con le Web
  Animations; le altre schede stanno sopra la pillola, così i nomi restano leggibili). Le pagine lasciano libero
  `--nav-space` in fondo e il FAB sta sopra la barra. La ricerca è la
  barra in cima alla Dashboard (`page.searchBar`; `openSearch()` / `app.searching`: i risultati di `views/search.js`
  prendono il posto della pagina e la barra di navigazione si nasconde). 600–839 le stesse schede in una barra laterale.
  Le pagine principali delle schede hanno il titolo grande (34 px) nella riga dei pulsanti; quelle aperte da un'altra il
  titolo piccolo e la freccia. Le Impostazioni si aprono dall'ingranaggio di Tu.
  Nuovo tocco sulla scheda (o sulla sezione) aperta (`selectSection`, 3.3 come nell'app): il primo porta in cima la pagina
  in vista, anche una aperta dentro la scheda; il successivo, già in cima, torna alla pagina principale e poi fa
  `view.reselect` (Dashboard: domani; Orario: il giorno predefinito; Voti: la media dell'anno se era scelto un periodo).
  `reselectSkipsTop` salta il primo passo (vista Giorno dell'Orario, già scorsa all'ora; Voti sugli schermi larghi).
  Il popup degli account (`accountSwitcherSheet`) con l'account BCW ha anche "Esci da BCW".
- Da 840 px (come le app Google sul web): barra superiore con logo (un link all'indirizzo base, `goHome()`: Dashboard
  dall'inizio, chiude ricerca e pagine aperte; con Ctrl/⌘/Maiusc resta un link, `data-spa`), ricerca generale (fuori dalla `.page`, così non perde il
  fuoco), Aggiorna, Impostazioni e avatar (menu degli account); barra di navigazione espansa con le sezioni
  (riducibile, gruppi comprimibili, voci da spostare e nascondere, vedi 5.0; tra 840 e 1000 si apre sopra il contenuto); pagina in un pannello con angoli ampi; ricerche di pagina nel
  contenuto (`localSearchField`); Impostazioni e Bacheca con elenco e dettaglio affiancati.
- Accesso (`views/login.js`): sui telefoni come nell'app; con un campo attivo (tastiera aperta, `pointer: coarse`)
  disposizione compatta in alto (logo piccolo e titolo su una riga, gruppo Classeviva/Account BCW, campi, Accedi);
  il titolo sta sulla linea di base del logo, alzato perché il centro del testo visibile coincida con quello di "BCW"
  (metriche di Google Sans Flex nel commento del CSS; misurare con `measureText` e la linea di base, non con le scatole).
  Dalla 3.3 un'intestazione sola nelle due disposizioni (`loginHeader`): con la tastiera chiusa il logo ha la barra sotto
  (`stacked`, parte alta 0,31 sotto la linea di base) e tra la barra e le maiuscole del titolo lo stesso vuoto che tra la
  scritta e la barra (13,6 px); aperta, la barra va a destra. Logo e titolo cambiano posto di scatto, come il resto
  dell'accesso (3.3.1: l'animazione dell'app iOS sul web non serve, non reintrodurla); un titolo che va a capo (`wraps`,
  da `fitLoginTitles`, al massimo tre righe) è centrato sotto il logo o a sinistra accanto al logo piccolo. Note in basso
  ridotte: con un accesso già fatto (aggiunta di un account, primo account da abbinare, account BCW dalle Impostazioni)
  nessuna, altrimenti l'affiliazione e i collegamenti "Rivedi l'introduzione" (`ob-replay`, 3.3.1) e "Usa un altro
  server BCW" o, solo nel web, "Usa un altro proxy" (senza indirizzo); le spiegazioni restano nel pannello largo.
  Il gruppo ha `data-keep-focus` (toccarlo non toglie il fuoco: i campi dei due moduli hanno le stesse chiavi
  `f-user`/`f-pass`, quindi il cursore resta e cambia solo il valore); `data-blank-blur` chiude la tastiera toccando
  lo spazio vuoto; le note dei due moduli occupano sempre l'altezza delle più lunghe. Safari (e Chrome su Android) non
  rimpiccioliscono la pagina con la tastiera ma la fanno scorrere: ogni tocco su un campo dà il fuoco dall'app
  (`focus({ preventScroll })`, al primo dopo aver applicato la disposizione compatta), `fitKeyboard()` dà alla pagina
  l'altezza e la posizione di `visualViewport` (`--keyboard-viewport`, `--keyboard-top`) e `revealLoginField()` fa
  scorrere solo l'accesso, quanto basta per il campo attivo e il pulsante (registrazione su schermi bassi). Da 840 px un pannello in due
  colonne (logo, titolo e spiegazione a sinistra, modulo a destra) con note e server sotto.
- Settimana e mese di Dashboard e Orario: `calendarBar()` (`js/calendar-bar.js`), gruppo di pulsanti fermo sopra l'area che
  scorre (`page.fixed`; sugli schermi larghi nella colonna laterale). Il giorno scelto è pieno e più largo; il titolo
  del periodo apre il selettore della data (`ctx.openDatePicker`, `js/date-picker.js`). Vista Lista = settimana, vista
  Calendario della Dashboard = mese; l'Orario ha solo Lista e Giorno.
- Giorni e schede cambiano con la transizione ad asse condiviso: `axisPage(nome, verso, chiave, html)`; la pagina nuova
  entra con `.axis-in`, quella vecchia la ridisegna `animateAxisExits()` dopo il morph. Il giorno accanto si raggiunge
  scorrendo di lato (`data-day-swipe`). Il verso resta nello stato della vista, quindi `axis-in`/`slide-±1` tornano a
  ogni disegno: `settleNewSlides()` annulla l'animazione delle pagine in un contenitore appena creato (cambio di scheda,
  ritorno da un'altra pagina), così cambiando scheda tutto sale dal basso (`page-in`, anche la parte ferma
  `.page-fixed`, ma solo in una pagina nuova: chiudendo la ricerca non sale da sola) e non in diagonale. Un'animazione
  CSS annullata non riparte finché la classe non cambia. Con la stessa regola le caselle dei compiti fatti (`.check`)
  saltano solo se c'erano già (quando le si tocca); la pagina che esce, rimessa nel documento da `animateAxisExits()`, ha le animazioni dei suoi
  elementi annullate (altrimenti ripartirebbero). Lista e Giorno dell'Orario sui telefoni hanno contenitori diversi
  (`.view-swap`, chiave per vista, assi `tt-day`/`tt-grid`) e si scambiano con la dissolvenza, non di lato; tornando
  alla Lista si riparte dall'alto (`tt-mode`).
- Componenti dell'app: `dayHero` (giorno in grande e chip, dentro `dayStage` con "Domani" e le frecce del giorno, vedi 5.0;
  il nome che non ci sta si rimpicciolisce fino al 70% con `fitDayTitles()` in `app.js`, come `minimumScaleFactor`
  nell'app, rimisurato a ogni disegno), `statusChip`, `segmentedSection` + `segCell`, `listGroup`
  (anche con `background`), `dateBadge`, `connectedGroup`, `primaryTabs`, `statTile` con `corners`, menu del FAB
  (`page.fabMenu`, voci con un'azione) e barra degli strumenti flottante (`floatingToolbar`, vivace nella modifica
  dell'orario, che nasconde la barra di navigazione).
- Barra superiore colorata (`.app-bar.scrolled`) solo quando l'utente scorre il contenuto: gli scorrimenti fatti
  dall'app passano da `ctx.scrollQuietly(el, top)`, le aree con `data-bar-ignore` non contano (la ricerca, la griglia
  dell'Orario) e dopo ogni disegno il colore si toglie se il contenuto non è più scorso. Dalla 4.1 (come nell'app) la
  parte ferma in alto (`.page-fixed.scrolled`, la settimana o il mese) e la barra di ricerca della Dashboard
  (`.search-app-bar.scrolled`) prendono lo stesso colore insieme alla barra: una superficie sola.
- Orario: logica in `js/timetable.js` (stesso JSON dell'app iOS: minuti dalla mezzanotte, giorni 1 = lunedì, UUID
  maiuscoli, date senza millisecondi, backup `com.bcw.timetable-backup`), viste in `views/timetable.js` e fogli in
  `views/timetable-sheets.js`. Un documento per account in `localStorage` (`bcw.timetable.<account>`), file in IndexedDB
  (`BlobStore`, spazio `ttfile-<account>`); la demo usa `demo` e si cancella uscendo.
  Giorno iniziale (`defaultTimetableDay(store)`, stessa regola dell'app iOS e dei widget): oggi se c'è ancora un evento
  non finito (fine > adesso), altrimenti il primo dei 7 giorni successivi con eventi, se no oggi; contano solo gli eventi
  dell'orario salvato (non intervalli, bozza o verifiche di Classeviva). Si sceglie alla prima apertura della scheda in
  una sessione. Dalla 3.2.1 (come l'app) è il giorno predefinito ovunque: il pulsante accanto al giorno in grande (nella
  modifica e nella vista Giorno degli schermi larghi nella barra; sui telefoni la vista Giorno non ce l'ha, come
  nell'app) si chiama come quel giorno ("Oggi", "Domani", "Lunedì", `jumpTitle`) e ci porta (`tt-jump`, anche Alt+T),
  come un nuovo tocco sulla scheda. Il giorno mostrato non cambia da solo quando finisce l'ultimo evento, il pulsante sì
  (ridisegno ogni 30 s). Il selettore della data ha ancora "Oggi".
  La barra di avanzamento della giornata della 3.2.1 non c'è più (tolta anche nell'app, 3.3): `showsDayProgress` si
  toglie dalle preferenze e non si sincronizza (sul server resta).
  Verifiche nella Lista accese di serie (3.3, `timetableShowsTests`): un browser che arriva dalla 3.2.1 (preferenze
  senza `timetableShowsNowCard`) con `false`, il vecchio valore di serie salvato con gli altri, passa ad accese.
  Card "Adesso" (`nowCard`): le ore uguali di seguito sono una lezione sola (`timetableLayout(…, { splitAtBreaks: true })`,
  blocchi), con una barra fino alla fine dell'ultima; toccandola si apre l'ora in corso. Si nasconde da Impostazioni ›
  Orario › Oggi (`timetableShowsNowCard`, sincronizzata come impostazione).
  Ore uguali di seguito nella Lista (4.1, `EntryGroupCard` dell'app): una card sola (`groupCard`), con gli orari in
  una colonna a sinistra (inizio e fine in evidenza, i passaggi piccoli sul confine tra due fasce), la linea della
  tinta per tutta l'altezza, materia e dettagli comuni a destra e ciò che riguarda una sola ora (in corso, verifica,
  nota, file, docente o aula diversi) a metà della sua fascia; fasce uguali di almeno 52 px (`--min-band`), il titolo
  largo quanto lo lasciano le parti accanto (`fitGroupTitles`). Un tocco apre l'ora toccata, il menu contestuale la
  sceglie in un sottomenu (`submenu` delle voci dei menu in `app.js`, con la voce per tornare indietro). Tra eventi
  contemporanei (versione stretta, `blockCard` compatto) la barretta arriva al bordo verso le ore accanto
  (`join-up`/`join-down`, margini negativi) e forma una barra a segmenti con 4 px di stacco.
  Anteprima della bozza (3.3, al posto del bordo tratteggiato): pillole più piene nella tinta (`.tt-run.draft`,
  `.tt-block.draft`, `.tt-seg.draft`), che compaiono a scaglioni (`draft-in`, `--draft-delay`), con un'onda al posto della
  barretta (maschera SVG ripetuta) e un'onda di luce (`draftSheen`: ritardo dall'ora di inizio, così sembra una sola onda
  che scende lungo la giornata). Applicando la classe `draft` sparisce dagli stessi elementi e angoli, spazi e barretta
  si assestano con la molla. In alto `draftHeader` (contenitore terziario, forma che ruota), in basso `draftToolbar`
  (barra vivace, modalità temporanea con `hidesNav`: Rigenera, Scarta, Applica). La bozza tiene gli orari esatti
  (`makeTimetableDraft` in `timetable-sheets.js`, comune al foglio e all'introduzione); con ore fuori dalle mezz'ore
  `applyDraft` passa all'allineamento libero (`draftNeedsFreeAlignment`, detto nell'intestazione e sotto le ore).
  Sposta gli orari (3.3, `shiftSheet`, dalla barra della modifica, dove non c'è più la palette, che resta nel menu
  dell'orario): minuti per tutti i giorni (scorciatoie ±5/10/15 o scritti; il segno si cambia toccandolo) e per ogni giorno
  (`minutes`, solo quelli cambiati a mano; cambiando il valore in cima si azzerano), eventi da togliere aprendo un giorno,
  interruttore per gli intervalli; `store.shift(minuti per id, { freeAlignment })` con `shiftedEntry` (stessa durata,
  dentro la giornata). Con l'allineamento automatico e una lezione che non cadrebbe più alla mezz'ora, un avviso e
  l'orario passa a quello libero.
  Attività in diretta per evento (3.3, `liveActivity`: `null` = segue l'impostazione dell'iPhone, `show`, `hide`;
  `LiveActivityChoice`): il web non ha attività in diretta ma conserva il campo (un valore sconosciuto vale `null`),
  lo mostra nell'editor ("Attività in diretta", con la spiegazione per l'app) e lo propaga agli eventi con lo stesso nome.
  Scheda Orario nascosta (`showsTimetableTab`, Impostazioni › Orario › Scheda, sincronizzata come impostazione):
  `visibleTabs()` in `app.js` per la barra di navigazione e la barra laterale; `leaveHiddenSections()` porta alla
  Dashboard se l'Orario è aperto (anche da `#/timetable` o dall'ultima sezione salvata) e `selectSection('timetable')`
  va alla Dashboard. Scorciatoie (`sectionShortcut`): le destinazioni principali numerate come compaiono (Alt+1–3 con
  l'Orario nascosto, come ⌘1–⌘3 nell'app), le altre sezioni tengono la loro, ovunque stiano nella barra (le altre scorciatoie: vedi 5.0, tastiera).
- Cambi di sessione (account, demo) con `model.changeSession(fn)`: dissolvenza, cambio dei dati e ritorno quando ci
  sono (al massimo 3 s). La demo non è un account: si apre anche con un account collegato e uscendo si torna a quello.
- `dom.js`: i nodi con `data-key` scomparsi vanno tolti prima di quelli nuovi; spostare un nodo gli toglie il fuoco.
  Niente stato negli attributi aggiunti a mano (il morph li toglie), tranne `data-signature` dei grafici.
- Nomi dei file: le liste dei blocchi di pubblicità e tracciamento (EasyPrivacy, AdGuard) fermano i file per nome, e basta un
  modulo fermato perché BCW non parta (5.0: `fingerprint.js`, ora `text-hash.js`; pagina nera segnalata dall'utente).
  Evitare nomi come `fingerprint`, `analytics`, `tracking`, `ads`, `banner`. Se un file non arriva, `index.html` mostra
  `#not-started` invece di una pagina vuota.
- Aree scorrevoli: niente scorrimento orizzontale (eccezioni: immagini ingrandite, tabelle e fogli dell'anteprima dei
  documenti, schede dei fogli); nelle pagine a più aree (colonne, bacheca, barra laterale,
  settimana dell'orario) le barre di scorrimento sono nascoste.
- Colori solo dalle variabili CSS, mai nero/bianco puri come sfondo (i colori scelti dall'utente nell'orario passano
  da `light-dark()`).
- Aspetto (Impostazioni › Aspetto, `js/theme.js`): con un colore d'accento, stile o contrasto diversi dai predefiniti
  si genera con `js/vendor/material-color-utilities.js` un `<style id="bcw-theme">` con le stesse variabili di
  `css/bcw.css` (chiaro e scuro), salvato in `bcw.theme` e applicato all'avvio da `js/theme-boot.js`. Angoli, animazioni
  e caratteri sono attributi su `<html>` (`data-corners`, `data-motion`, `data-rounded`): usare `--r-*` per gli angoli,
  `--spring*` per il movimento e `"ROND" var(--rond)` per i titoli.
- Anteprima dei file in `js/viewer.js` (`openFile(file)`): immagini con zoom relativo alla dimensione adattata
  (`zoom`, `fit`), schermo intero (`full`), apertura in una nuova scheda e Scarica; documenti d'ufficio (4.1.2, vedi
  sotto).
- Voti (3.3): "E se prendessi…" (`gradeSimulator` in `views/grades.js`, come `GradeSimulator` nell'app): voti ipotetici
  (`newHypothetical`, `GradeBook.adding`: datati oggi, nel periodo scelto o nell'ultimo) sulla media della materia e su
  quella generale o del periodo. Nei Voti comprimibile, dopo l'andamento, con la materia di ogni voto tra tutte quelle
  dell'anno (`model.subjects`, più quelle dei soli voti); nella pagina della materia aperto, dopo l'obiettivo, con
  `ctx.pageState` (sparisce uscendo). Le azioni (`sim-…`) trovano lo stato con `data-sim`.
- Introduzione (3.3, `js/onboarding.js`, come nell'app): alla prima apertura (`isFirstRun`: niente
  `bcw.onboardingCompleted`, account, account BCW né demo; chi aggiorna non la vede) e da Impostazioni › Generale ›
  Rivedi l'introduzione. Sta in `app.onboarding` (non nello stato delle viste, che si azzera cambiando sessione) e copre
  tutto: sotto non si disegna altro, fogli e dialoghi le stanno sopra. Passaggi (4.1, vedi sotto): accoglienza, colori,
  tema e contrasto ("Com'è la tua app?"), vista della Dashboard, funzioni, notifiche, funzioni intelligenti e modello (5.0), Classeviva, account BCW, orario
  dalle lezioni (con la scheda Orario e un account; bozza tenuta nella pagina, `weekGlance`), fine con i coriandoli di
  forme. Bianco e nero: `data-mono` su
  `<html>` (blocchi `:root[data-mono]` in fondo al CSS, che battono anche il tema generato), messo già da
  `js/theme-boot.js` con la stessa regola; tocca solo i ruoli di M3. Cerchio dei colori: `revealTheme(punto, changes)` in
  `app.js` (`ctx.revealTheme`) con le View Transitions (la pagina nuova in un `circle()` che cresce, 1,15 s, curva
  "emphasized"; sul bordo l'anello del nuovo primario come `ThemeReveal` dell'app: `.reveal-ring` con un suo
  `view-transition-name`, sopra le due fotografie, spessore 26→2 px e opacità 0→0,5→0,3→0; cerchio e anello leggono
  lo stesso raggio, le proprietà registrate `--reveal-r`/`--reveal-w` animate insieme su `<html>` e sulla pagina nuova:
  un `clip-path` animato a parte va avanti nel compositore e lascia indietro l'anello; dissolvenza con le
  animazioni ridotte; senza View Transitions cambia e basta): scegliere un colore,
  chiaro o scuro, riaprire e finire l'introduzione. Forme che si trasformano (`animateMorphShapes`, dopo ogni disegno):
  180 punti per forma, ricavati a mano dai tracciati di `shapes.js` (`getPointAtLength` costava 0,2 s per forma),
  interpolati con una molla; gli SVG hanno `data-morph-skip`. Le pagine usano `axisPage` (asse condiviso) e
  `.stagger` (comparsa a scaglioni); gli interruttori riusano le azioni delle Impostazioni. Ogni passaggio dà le sue
  parti (`stepParts`: titolo, spiegazione, contenuto, azioni; accoglienza e fine `center`; `key` per le due pagine
  dell'orario, che scorrono come passaggi con `ob.dir`) e `renderOnboarding` le dispone. Da 840 px (`ctx.wide`), come
  la shell: barra in alto sullo sfondo `surface-container` e pannello `surface` in due colonne (5:7, al massimo
  1240 × 820 px); a sinistra titolo e spiegazione (asse `ob-aside`) con sotto la forma, più grande (`--wide`, limitata
  da `21vw`/`33vh`), che scivola con `data-flip` quando cambia posto; a destra il contenuto che scorre e le azioni in
  riga in fondo a destra (la principale per ultima, `.ob-row` con `display: contents`). Accoglienza e fine: la forma al
  centro a sinistra, titolo, testo e pulsanti a destra. Sugli schermi larghi la tastiera non nasconde la forma
  (`isTyping`).
- 4.0.1 (in pari con l'app iOS 4.0/4.0.1; la 4.0.1 di iOS non aggiunge nulla, serviva per l'App Store). Versione in
  `js/updates.js` (`VERSION`, riesportata da `views/settings.js`); a ogni versione nuova cambiare anche la cache di `sw.js`.
  - BCW+ (`js/plus.js`): nell'app è un acquisto unico (2,99 €, `PLUS_PRICE`) per orario, attività in diretta e widget.
    Sul web serve solo sul sito ufficiale (vedi "BCW+ sul web"): `plusBanner` in cima alle Impostazioni
    (come "Build GitHub" dell'app e il banner di Android; nella colonna stretta degli schermi larghi i testi vanno sotto
    l'icona, container query) e, sul sito ufficiale prima del blocco, `plusTimetableNotice` in cima all'Orario (non nella
    modifica né nella bozza). Si nascondono con la X (`showsPlusBanner`, `showsTimetablePlusNotice`, solo in questo browser) e
    si rimostrano da Impostazioni › Generale › BCW+; l'invito all'acquisto ("Acquista BCW+") non si nasconde.
  - Spaziatura della barra laterale (solo web, richiesta dell'utente): `railDensity` (`RailDensity` in `theme.js`:
    Spaziosa = le voci di 56 px di prima, Normale = 44 px di serie, Compatta = 36 px), attributo `data-rail` su
    `<html>` (anche da `theme-boot.js`), variabili `--rail-*` in `.rail` (anche per la barra ridotta). Solo in questo
    browser (non è in `SYNCED_PREFERENCES`), riportata a Normale da "Ripristina l'aspetto di BCW". In Impostazioni ›
    Aspetto › Barra laterale solo sugli schermi larghi; nell'introduzione dentro "Com'è la tua app?" (dove l'app chiede
    lo stile dell'interfaccia, Liquid Glass), solo con `ctx.wide`: con il layout dei telefoni la barra non c'è
    (`railChoices`, tre anteprime `railPreview`, la barra in piccolo a metà misura accanto al pannello).
  - Gruppi della barra laterale comprimibili (richiesta dell'utente): Comunicazioni, Valutazioni, Frequenza e Didattica
    (`sectionGroups` con `id`) si chiudono toccandone il titolo (`rail-group-toggle`, `collapsible`), salvati in
    `bcw.railGroupsCollapsed` (solo in questo browser); il gruppo senza titolo in cima resta sempre in vista. Da
    chiuso il titolo porta la somma dei contatori e, se dentro c'è la sezione aperta, lo sfondo della scelta.
    Ridotta alle icone (o chiusa tra 840 e 1000 px) la barra mostra anche quelle dei gruppi chiusi.
  - Compiti del modulo Compiti (issue 16 dell'app): `homeworks/index` (`parseHomeworksResponse` in `models.js`),
    eventi dell'agenda di tipo compito con codice NEWDC nel giorno di consegna e id negativo (`homeworkEventID`);
    `AppModel.updateAgenda` unisce `agenda/all` e i compiti (`agendaSources`, `mergeAgenda` non ripete un compito
    che l'agenda ha già con il suo `homeworkId`); errori fuori dal banner. `ClassevivaClient.homework()` prova
    l'API dell'app, il sito con il token (`/w1/…` del proxy) e il sito con la sua sessione (`ClassevivaWebSession`:
    `/site-login` entra con le credenziali, i cookie tornano in `X-BCW-Session` e restano in memoria) e ricorda la
    prima strada che risponde; le strade del sito solo con il proxy vero (`usesOfficialServer`) e con `quiet` (un
    proxy che non le ha, es. BCW-api, non viene segnato come mancante). `server.js` e il Worker hanno `/w1/…` (solo
    GET, senza reindirizzamenti) e `/site-login` (AuthApi4.php, `aLoginPwd` e `aLoginSam` con l'ident). Quelli fatti
    su Classeviva diventano fatti una volta sola (`importDoneHomework`, `bcw.classevivaDoneHomework`); la riga dice
    "N allegati su Classeviva". La demo ha `homeworks/index`. Non provato con un account vero (il sito di Classeviva
    non è raggiungibile dall'ambiente delle prove), come nell'app.
  - Note di rilascio (`js/updates.js`, come `UpdateChecker`/`ReleaseSheet` dell'app ma con le release di BCW-web):
    `bcw.lastRunVersion`; dopo un aggiornamento (non alla prima apertura; chi arriva dalla 3.3.1 non ha la versione e
    le vede) `bcw.pendingReleaseNotes` finché la release di quella versione (o l'ultima, se non più vecchia) non si
    mostra; `presentReleaseNotesIfNeeded` in `app.js` dopo ogni disegno, mai sopra introduzione, blocco, fogli o
    dialoghi (una ricerca per apertura). Impostazioni › Generale › Note di rilascio (`release-notes`). Markdown con
    `releaseNotesHTML` (titoli, elenchi, citazioni, testo in riga; il primo titolo si salta). Niente avviso delle
    versioni nuove (il sito si aggiorna da solo).
  - Come nell'app 4.0: "Leggi tutto" nella Bacheca (`markAllNoticesRead`, quattro `noticeboard/read` alla volta, dopo
    una conferma); "Obiettivo" ed "E se prendessi…" nella pagina di una materia comprimibili, chiusi all'inizio
    (`ctx.pageState`) e collegati (`.connected-cards`, 2 px, angoli `--r-xs` all'interno; da chiuso l'obiettivo riassume
    il risultato); mikqsdev in Su GitHub (`volunteer`); versione e codici dell'account in monospazio (`valueRow(…,
    { mono })`); descrizioni delle Impostazioni accorciate (al massimo 3–4 righe: i dettagli vanno qui, non nell'app);
    l'introduzione, andando avanti dall'account BCW, guarda se c'è già un orario (`hasTimetableData`, anche sul
    server, al massimo 4 s) e allora salta il passaggio dell'orario. La barra di navigazione flottante aveva già una
    pillola sola che scivola (come la 4.0 dell'app e Android). Testi: BCW è femminile.
  - Transizione tra i passaggi dell'introduzione (sfarfallio segnalato dall'utente): la pagina che esce passava in un
    livello sopra tutto (`axis-exit-layer` in `body`) e perdeva altezza e stili che dipendono da dove sta (azioni in
    fondo, titoli e pulsanti degli schermi larghi): per un fotogramma "Continua" saltava a metà pagina. Ora
    `axisPage(…, { inPlace: true })` la rimette nel suo contenitore con la sua altezza e i suoi scorrimenti
    (`data-exiting`, che il morph di `dom.js` salta finché non si toglie da sola) e i tempi sono quelli dell'asse
    condiviso di M3: esce svanendo in 90 ms, la nuova entra da 64 px (come `sharedAxisX(distance: 64)` dell'app)
    comparendo dopo, così le due pagine non si vedono insieme. Lo spazio in cima dell'accoglienza e della fine ha la
    sua chiave (`ob-top-spacer`): senza, il morph lo riusava come contenitore delle pagine e la pagina compariva di
    colpo. Le altre pagine ad asse condiviso (giorni, schede dei Voti) usano ancora il livello sopra.
- 4.1 (in pari con l'app iOS e BCW per Android 4.1; restano fuori le funzioni solo dell'iPhone o di Android: Liquid
  Glass, attività in diretta e notifiche della lezione in corso, widget, acquisto di BCW+, iPad e iPhone in orizzontale,
  Wear OS, aggiornamento in background, animazioni lente del menu di debug, "Apri con BCW"). Versione in `js/updates.js`,
  cache `bcw-v21` in `sw.js` (con i moduli nuovi nella `SHELL`).
  - Notifiche (Impostazioni › Notifiche, come nell'app): in alto le Novità (con "Le notifiche arrivano in ritardo?"), poi
    Privacy con "Nascondi i dettagli" (`notificationsHideDetails`, solo in questo browser: niente voti, testi, titoli o
    docenti, anche nei promemoria) e in fondo la sottopagina Promemoria (`settings-sub`, `remindersPane`: anteprima,
    interruttore, orario sempre al suo posto e spento con i promemoria spenti, esportazione dell'agenda). Anteprime
    delle notifiche finte in `js/notification-previews.js` (`newsPreview`, `reminderPreview`,
    `notificationsOverviewPreview`). `News.process(model, kinds)` parte per ogni tipo appena i suoi dati arrivano
    (`refreshAll`), senza aspettare una fonte lenta come i compiti del modulo Compiti.
  - Aiuto (`js/support.js`, `SupportTopic` dell'app): ogni valore è l'`id` di una domanda di
    https://bcw.kubos5.com/support (`supportURL(topic)` con `#id`, in una nuova scheda). Sotto gli errori di accesso
    (Classeviva e account BCW, anche nell'introduzione) `loginErrorBox(message, help)` con "Hai bisogno di aiuto?";
    `supportForClassevivaLogin(error)` e `supportForCloud(error)` scelgono la domanda.
  - Server BCW: "Server ufficiale di BCW" al posto dell'host (`BCWServer.isOfficial`, `displayName`, `inSentence`);
    l'indirizzo ufficiale scritto a mano vale come il predefinito (non si salva) e nel campo non si mostra.
  - Demo: nel popup degli account "Esci dalla demo" se non ci sono account salvati; con account salvati si esce
    toccandone uno (lo dice la nota sotto gli account).
  - Onde: le barre e gli anelli ondulati sono lisci finché la parte piena è corta e l'onda cresce con lei
    (`waveRamp`, come `WaveRamp` dell'app; `fitWavyProgress` dopo il disegno). L'andamento dei Voti si legge anche
    toccando o trascinando (con il mouse passandoci sopra). "Leggi tutto" della Bacheca è solo l'icona delle due
    spunte nel primario (`.primary`).
  - Contorni delle forme (segnalato dall'utente): mai la forma ingrandita (si allontana nelle rientranze e si
    avvicina sulle punte), ma il bordo della forma gonfiata a distanza fissa, come `MaterialShapeOutline` dell'app:
    `shapeOutline(nome, lato, distanza)` in `js/shapes.js` (tracciato centrato in 0,0, cercato lungo 240 raggi dal
    centro, dall'alto in senso orario; in cache) e `outlineSVG(nome, lato, distanza, riquadro, { cls, pathAttrs })`,
    da disegnare con `stroke` in px. Lo usano il bordo del colore di prima nell'introduzione (5 px, `swatchSide` dà
    il lato e `--side`; scegliendolo il contorno segue la forma con `transition: d`), le funzioni scelte dell'orbita
    (4 px), il contorno dell'elenco delle funzioni (4 px, `pathLength="1"`) e il bordo di BCW+ (`plusRing`). Un SVG
    più grande della sua cella non deve allargarla: `.ob-chip` ha `grid-template: 100% / 100%`. Le due orbite si
    sovrappongono: `.ob-ring` senza tocchi (`pointer-events: none`), le icone con.
  - BCW+ in Tu: con BCW+ (`model.plus.active`) l'avatar di Tu ha il bordo
    (SVG in linea con margine intero, `plusRingPad`: la maschera di prima a densità 1 finiva spostata di mezzo pixel)
    che gira con il biscotto e l'emblema fermo con "BCW+" e "SBLOCCATO" (`plusEmblem` in `js/plus.js`); "Immagine
    profilo" in Generale › BCW+ (`plusAvatarStyle`: Emblema, Contorno, Semplice; sincronizzata come impostazione).
  - Menu di debug (Impostazioni › Debug, `js/debug.js` + `views/debug-menu.js`, come nell'app e in Android): di serie
    nascosto, si mostra da Generale › BCW+ › "Mostra il menu di debug" o con 7 tocchi su "Versione"
    (`bcw.debug.menuVisible`). `DebugOverrides`: BCW+ simulata (`bcw.debug.plus`), ora simulata per l'orario
    (`nowMinute`, usata da `TimeOfDay.nowMinutes()`), rete lenta o assente per le richieste a Classeviva (anche nella
    demo), demo come account genitore (`bcw.debug.demoParent`); ora e rete valgono finché la pagina resta aperta.
    Apre l'introduzione da un passaggio (`presentOnboarding(ctx, { from })`), le note di rilascio, l'errore in cima;
    notifiche di prova e diagnostica da copiare. Cambia solo come BCW si mostra: niente arriva a Classeviva o a BCW-api.
  - Verifiche nascoste: di serie (`emptyRules()`) sono nascoste le verifiche senza lezione in orario (`unmatched: true`,
    di solito segnate nel giorno sbagliato); "Elimina tutte le regole" usa `noRules()`. Chi aggiorna con le regole
    tutte spente (il vecchio valore di serie) riceve quelle nuove una volta per account (`markTestRuleDefaults41`,
    `bcw.testRuleDefaults41`; un account senza orario viene segnato subito).
  - Collegamenti (come i collegamenti `bcw://` dell'app): `#/timetable?giorno=AAAA-MM-GG[&evento=<id>]` e
    `#/dashboard?giorno=…`; `openLink(link)` in `app.js` (`ctx.openLink`) chiude le pagine sopra la scheda e la vista
    prende il collegamento al disegno con `ctx.takeLink(scheda)` (con la transizione solo se era già in vista).
    "Mostra in Orario" nel menu della Dashboard (solo con la scheda Orario) e "Mostra in Dashboard" in quello
    dell'Orario (non nella bozza); con l'Orario nascosto un collegamento all'orario va alla Dashboard.
  - Giustificazioni online (account genitore, `JustificationSheet` dell'app): configurazione della scuola
    (`ClassevivaClient.justificationConfig()`, `parseJustificationConfig` in `models.js`, una volta per sessione e
    con Aggiorna, `null` se non attive), "Giustifica" sotto le assenze, i ritardi e le uscite da giustificare in
    Assenze e ritardi, foglio in `views/justification.js` (motivo della scuola, motivazione, fino a quando per le
    assenze, orario e accompagnatore per ritardi e uscite, altre informazioni) e invio con `model.justify(request)`.
    Dopo l'invio "In approvazione" (`isAwaitingApproval`), poi giustificata o "Respinta" (`isRejected`). Per provarle:
    menu di debug › demo come genitore (`demo.js`). Non provate con un account vero.
  - Importazione da Class Timetable (Impostazioni › Orario › Da un'altra app, richiesta all'app): `js/class-timetable.js`
    legge i file `.timetable` (ZIP con `Events.xml`, o la property list XML o binaria senza ZIP: `parsePropertyList`),
    `readClassTimetable`, `classTimetableEntries(file, settimana, colori)`; foglio `classTimetableSheet` in
    `timetable-sheets.js` con l'anteprima della settimana (`weekGlance`), la settimana della rotazione, i colori e gli
    intervalli da aggiungere (`breaksGroup`, `timetableBreaks`, gli stessi della generazione), poi
    `store.importEntries(entries, replacing)` sostituisce l'orario o aggiunge dove è libero. Nell'anteprima della
    settimana gli intervalli sono pillole sopra le lezioni, staccate da un filo dello sfondo.
  - Introduzione (come l'app 4.1): niente "Forme e movimento" (in Impostazioni › Aspetto); "Salta" chiede conferma
    ("Saltare l'introduzione?") tranne rivedendola con un accesso già fatto, e il cerchio dei colori parte dal
    pulsante del dialogo (`dialog-confirm` passa `{ point }` a `onConfirm`). Colori in righe che riempiono la
    larghezza (`swatchColumns`/`fitSwatches`, al massimo 4 o 6 per riga), il colore di prima (`previousAccent`) con un
    bordo e "Continua" che lo tiene (`ob-colors-next`); "Consigliato" sotto la vista della Dashboard adatta allo
    schermo; "Cosa ti serve?" con i gruppi Orario (Verifiche spenta e grigia senza la scheda) e Sicurezza; passaggio
    "Non perderti le cose importanti" (Novità con il foglio dei tipi e "Nascondi i dettagli", Promemoria con
    l'orario). "Sei già dentro" con un accesso fatto: Classeviva con l'account in grande o più account in card
    (`accountRow`; "Esci da Classeviva…"/"Scollega da BCW…" fa scorrere le card a sinistra fino a metà avatar con
    "Esci" accanto, "Esci da tutti", conferme come nell'app; con l'account BCW si scollega sul server un account alla
    volta) e account BCW ("Rivedi impostazioni" apre `cloudSection(ctx, { showsSignOut: false })`, "Esci da BCW").
    Account BCW senza accesso: le sei funzioni girano attorno alla nuvola (`orbitView`, due orbite, una ondulata;
    `fitOrbit` misura il diametro, `syncOrbitTimer` cambia funzione ogni 4,5 s finché non se ne sceglie una, la
    nuvola riprende il giro) e una card le spiega (`featureCard`, scorrendo di lato o toccandola; sugli schermi larghi
    l'elenco `featureList` con il contorno che si riempie); il server sotto il modulo (`.ob-server`). Sui telefoni la
    parte ferma in alto (`.ob-header`: barra e forma) si colora quando il passaggio le scorre sotto (`ob.scrolled`,
    dall'ascoltatore di scorrimento di `app.js`) e titolo e spiegazione sono centrati; alla fine niente nome per un
    account genitore. I `data-flip` scivolano dai centri (una forma che cambia misura al suo posto non si sposta).
- 4.1.2 (in pari con BCW per Android 4.1.2, branch `claude/jolly-newton-6wvsxb` di BCW-android; fuori le cose solo di
  Android: build del Play Store e impostazioni bloccate della 4.1.1, widget, `liveActivityProgress` della notifica della
  lezione in corso, crash del tema). Versione in `js/updates.js`, cache `bcw-v22` in `sw.js` (con `office.js` e
  `office-legacy.js` nella `SHELL`). "Layout desktop" sul web = da 840 px (`ctx.wide`, barra in alto).
  - Media delle medie di serie (`averageMode` = `subjectAverages`, anche `GradeBook` e l'andamento: `runningAverage`
    senza materia fa la media delle medie delle materie a ogni data). Chi aveva ancora `allGrades` salvato passa al
    nuovo una volta sola (`markDefaultsUpdate('averageModeDefaults412')` in `prefs.js`, elenco in
    `bcw.preferences.defaultsUpdates`; una scelta fatta dopo resta). Il cambio si sincronizza come una modifica locale.
  - Andamento dei Voti: la data del punto scelto su una riga sola, la più lunga che ci sta (`fitText` in `charts.js`,
    `trendDays` in `views/grades.js`: "giovedì 22 ottobre", "gio 22 ottobre", "gio 22/10", "22/10").
  - Orbita dell'account BCW nell'introduzione: l'anello con la funzione scelta sta sopra l'altro (`.ob-ring.front`,
    `.ob-chip-pos.selected`). Il chevron di "Obiettivo" a destra e la demo come genitore c'erano già.
  - Vista della Dashboard per layout: `dashboardMode` (mobile, la chiave di sempre) e `dashboardModeDesktop`
    (`prefs.dashboardModeFor(ctx.wide)`, `dashboardModeKey(desktop)`; Impostazioni › Dashboard con "In uso ora";
    menu della Dashboard e introduzione cambiano quella del layout in vista). Aggiornando, il browser copia la vista
    salvata nella nuova chiave; dal server `upgradedSettings` (in `cloud.js`) la ricava da `dashboardMode` per i
    documenti senza (dispositivi non aggiornati). Sincronizzate tutte e due.
  - Assenze dell'anno (dalla 5.0 in cima ad Assenze e ritardi, prima in Tu › Calendario): la card (`attendanceCard` in
    `views/sections.js`, `attendanceSummary` in `models.js`: giorni di assenza, presenze e assenze in percentuale sui
    giorni di lezione passati, quante se ne possono ancora fare). Limite di serie un quarto dei giorni di lezione
    (`defaultAbsenceLimit`), oppure quello della scuola dal foglio "Assenze consentite" (matita, 0–366 giorni, "Usa il
    valore di serie"): `absenceLimits` (account → giorni, chiave `model.cacheOwner`, quindi `demo` nella demo),
    sincronizzata come impostazione (validata: interi 0–366). Il confronto delle impostazioni in `CloudSync` usa
    `stableJSON` (oggetti con le chiavi in ordine diverso sono uguali).
  - Anteprima dei documenti d'ufficio (`OfficeDocument`/`LegacyOffice`/`OfficeViewer` di Android): `js/office.js`
    (`officeKind`, `readOffice`: Office Open XML, OpenDocument, RTF, CSV, immagine o PDF d'anteprima di iWork; formato
    riconosciuto dai primi byte; ZIP con `DecompressionStream`, XML con `DOMParser` senza DTD, limiti `MAX_PART`
    16 MB, 1000 righe, 52 colonne, 60 immagini; un foglio di Excel si taglia prima della riga 1001 per non passare
    tutto dal lettore XML, `worksheet`) e `js/office-legacy.js` (doc, xls, ppt: Compound File Binary, Word con
    stili, elenchi, campi HYPERLINK e tabelle, BIFF8 con testi condivisi e formule calcolate, PowerPoint con la
    persist directory; importato solo per quei file). Documento: `{ kind: 'text' | 'slides' | 'sheets' | 'picture' |
    'pdf' }` con blocchi `p`/`table`/`image` (commento in cima a `office.js`). Visore: `viewerState` mette
    `office: { status, doc, urls }`, `openFile` chiama `loadOffice` dopo l'apertura; immagini come URL dei blob
    (solo quelle che `createImageBitmap` legge, niente EMF/WMF), liberati da `releaseViewer` (chiusura, Esc, file
    sostituito). Pagina, diapositive e griglia hanno una chiave con l'id dell'anteprima e `data-morph-skip`: si
    disegnano una volta (finché il nodo c'è, il disegno mette un segnaposto vuoto). Fogli: schede scorrevoli
    (`primaryTabs(…, { scrollable: true })`, `viewer-sheet`), lettere e numeri fermi (`position: sticky`). Provati con i
    file di prova di BCW-android (`app/src/test/resources/office`, stessi risultati dei test di Android) e con quelli
    scritti nei suoi test; non provati file veri dei docenti.
- 5.0, funzioni intelligenti (branch `v5.0-ai`, in pari con il ramo `v5.0` di BCW per Android; il documento di riferimento è
  `AGENTS.md` di BCW-android, sezioni 3.4 e 3.7). Versione in `js/updates.js`, cache `bcw-v23` in `sw.js` (con tutti i moduli
  nuovi nella `SHELL`). Principi: le regole fanno tutto da sole e sono il valore di serie; un modello aggiunge soltanto,
  mai voti né date; il registro non cambia; le correzioni dell'utente vincono; una circolare non letta non si apre da
  sola; niente collegamenti inventati. Sul sito ufficiale richiedono BCW+, come
  l'orario (vedi "BCW+ sul web").
  - Regole in `js/smart/` (stessi file e stessi casi di prova di `data/smart` di Android: una regola si cambia nelle tre
    versioni con la sua prova): `text.js` (date, ore, parole), `event-reader.js` e `agenda.js` (che cos'è un evento,
    materia, prove spostate; `event.smart`, descritto in cima ad `agenda.js`), `subjects.js`, `names.js`, `topic.js`, `summary.js`,
    `study.js`, `forecast.js`, `query.js` e `search.js`, `notice-reader.js`, `notices.js`, `pdf-text.js` (con
    `inflate.js`), `effective.js` ed `evidence.js` (orario). `model.js` li collega ad `AppModel`.
    `model.registerAgenda` è l'agenda del registro, `model.agenda` quella letta. Prove: `npm test` (`test/smart`, Node,
    senza dipendenze).
  - Un evento diventa verifica solo se è scritto chiaramente; pagine ed esercizi sono compiti; mai il nome del docente al
    posto della materia se si sa che cosa insegna. Un evento corretto ha solo l'icona accanto al titolo, che dice perché.
    Nel riassunto solo verifiche, compiti, eventi e voti. Il piano di studio sta solo in Tu (scelte dell'utente).
  - Schermate: `views/smart.js` (riassunto, Cosa studiare, Piano di studio, previsione), `views/subject-names.js`,
    `views/smart-settings.js` (Impostazioni › Funzioni intelligenti, la sottopagina Modello, foglio del servizio),
    `views/smart-previews.js` (introduzione e Modello), `views/debug-model.js` (Debug › Modello). Introduzione: passaggi `smart` e
    `model` tra notifiche e Classeviva. Generatore dell'orario con la disposizione di Android (`generationFields`);
    `fitTimeFields` rimpicciolisce l'ora in grande nei browser a 12 ore, dove c'è anche AM o PM.
  - Impostazioni › Funzioni intelligenti (disposizione di Android, richiesta dell'utente): in alto `readerCard`, chi legge il
    registro con il suo stato (tutto il riquadro apre Modello); sotto "Che cosa fa per te", sei riquadri che sono
    interruttori (`SMART_FEATURES`, le stesse dell'introduzione), ognuno con un esempio al posto delle spiegazioni: due
    per riga, tre da 600 px, uno sotto 280 (container query). Tutto ciò che riguarda i modelli sta in Modello
    (`smart-model` in `smartSubpanes`): scelta, un riquadro solo di stato con i comandi, che cosa cambia con un modello.
    Scelta e stato (`engineChoices`, `gemmaStatus`) sono gli stessi dell'introduzione.
  - Risparmio energetico (`power.js`, richiesta dell'utente come su Android): i modelli sul computer vanno in pausa, le
    regole e il servizio online no. `engine()` è il motore scelto anche in pausa (ciò che ha già letto vale), `generator()`
    quello a cui si possono fare domande; una domanda in corso si ferma con `EnginePaused`, che non è un errore, e finito il
    risparmio si legge ciò che era rimasto indietro. Nessun browser dice alle pagine se il risparmio è acceso (proposta
    ferma: w3c/battery, issue 9), quindi è una stima: 40 disegni di `requestAnimationFrame` a metà velocità e regolari
    (`isHalfSpeed`; Chrome, Edge e Safari con il risparmio stanno sui 30 al secondo) o batteria al 20% o meno; in carica mai.
    Si misura tornando su BCW, ogni minuto e prima di una domanda, mai mentre il modello lavora (lo schermo rallenta da
    sé). Firefox non lascia capire nulla. "Riprendi lo stesso" ignora la stima finché non dice che il risparmio è finito
    (`bcw.smart.ignoresPowerSaving`). Debug › Modello lo simula. Provato con prove finte (30 e 60 disegni al secondo,
    batteria finta), non con un computer vero in risparmio.
  - Motore (`js/smart/engine/`): `SmartAssistant` (`model.smart`) usa il motore scelto (`EngineKind`: regole, questo
    computer, servizio), salva le risposte nella cache dell'account e non chiede due volte. Domande e limiti in
    `tuning.js`: sono uguali nelle tre versioni; cambiandole si cambia anche `cache`. Motore, servizio e consenso stanno in
    `bcw.smart.*`, solo in questo browser. Cresce l'elenco di ciò che esce dal browser: aumentare `SENT`, così il
    consenso si chiede di nuovo.
  - Servizio con la chiave (`cloud.js`): solo https, dal browser al servizio, mai dal proxy o da BCW-api. Un rifiuto CORS
    non si distingue da un indirizzo sbagliato: il messaggio lo dice. "Ricorda la chiave" spento la tiene solo in
    memoria.
  - Gemma (`gemma.js`, `gemma-worker.js`): `@litert-lm/core` 0.21.0 da jsDelivr, dentro un worker (che non vede
    `localStorage`), con lo stesso file alleggerito dei telefoni (960 MB, versione fissa su Hugging Face, SHA-256
    controllato) in OPFS (`bcw-models`); il download riprende da dove era rimasto. Solo sui computer (`isComputer`).
    `findGPU` cerca una scheda grafica vera: senza, lavora il processore (`bcw.smart.gemmaOnCPU`). Il service worker
    tiene la libreria in `bcw-gemma-0.21.0`, a parte da `VERSION`: cambiando versione della libreria cambiare entrambi.
    Provato in Chromium su Linux con il solo processore: 56-84 s a risposta. Non provati: una scheda grafica vera,
    Safari, Firefox.
  - Risposte sincronizzate (`readings.js`, chiave `smartReadings`): `"<impronta>|<giorno>|<risposta>"` per eventi, voti
    vicini e circolari, mai i testi; voce "Risposte del modello" di Da sincronizzare. Ordine: correzione dell'utente,
    regole, modello di questo browser, risposta sincronizzata. Con un testo cambiato l'impronta non torna e la risposta
    non vale. Il formato è comune alle tre versioni: non cambiarlo da solo. Provato con il codice di BCW-api e due
    browser (stesso scenario di `SmartSyncTest` di Android), non con un account vero.
- 5.0, tastiera e navigazione (solo web, richiesta dell'utente):
  - `js/keyboard.js` ha la tabella `Shortcuts` (una voce per scorciatoia: tasti, titolo, pagine in cui vale), da cui vengono
    sia i tasti (`shortcutFor`, un solo ascoltatore in `app.js`, sezione "Tastiera") sia il foglio di `?`
    (`views/shortcuts.js`) sia i suggerimenti dei pulsanti (`withShortcut`): una scorciatoia nuova si aggiunge lì.
    Layout: caratteri e lettere si riconoscono da `event.key`, mai dalla posizione (`?` è Maiusc+' in Italia e Maiusc+/
    negli Stati Uniti; con AltGr vale), le cifre da `event.code` perché Maiusc e Option le cambiano. Prove in
    `test/keyboard.test.js` (italiano, americano, tedesco, francese, Mac): aggiungere lì i casi nuovi.
  - Scrivendo in un campo valgono solo le scorciatoie con `typing`, con un foglio o un menu aperto solo quelle con
    `overlay`. Sul Mac Option + una lettera scrive un carattere: si guarda anche `event.code`.
  - Fuoco: `FocusKeeper` ricorda chi ha aperto un foglio o un menu e glielo rende alla chiusura; dentro, Tab non esce
    (`trapTab`), nei menu e negli elenchi valgono ↑ ↓ Home Fine e la prima lettera (`menuKey`). Cambiando sezione da tastiera
    il fuoco va alla `.page`. Il primo Tab degli schermi larghi è "Vai al contenuto".
  - Giorno prima e dopo: `dayStage` (`components.js`) mette "Domani" (`.day-jump`) e le due frecce unite (`dayArrows`: 2 px
    in mezzo, angoli interni `--r-s`) in `.day-nav`, fuori dalla pagina che scorre: durante la transizione restano fermi.
    "Domani" c'è sempre, anche quando non serve (`gone` e `inert`: compare e sparisce al suo posto), così il titolo ha
    sempre lo stesso spazio (`--nav-w`, misurato da `fitDayTitles`); se il titolo non ci sta resta solo l'icona
    (`.short`). La pagina che esce sta in un livello sopra tutto (`axis-exit-layer`): `clearDayNav` le ritaglia via la zona
    dei pulsanti, altrimenti il titolo ci passerebbe sopra. Vista settimana dell'Orario: gli stessi pulsanti nella barra
    in alto.
  - Menu (`positionMenu`): l'origine dell'animazione è il lato del pulsante che l'ha aperto, quindi il menu dell'account
    parte dal suo angolo in alto a destra.
  - Sezioni come pagine di Tu (richiesta dell'utente): tutte tranne Dashboard, Orario e Voti si aprono come `['you',
    sezione]` (`rootStack`), con la freccia che riporta a Tu (`returnToYou`), anche dalla barra laterale, da un indirizzo
    o da una scorciatoia. La voce scelta nella barra è un'altra cosa (`app.nav.current`): da Tu resta Tu, dalla barra è
    quella toccata, se nella barra non c'è è Tu (`railEntry`). Sta anche in `history.state.section`, così ricaricando o
    andando indietro nel browser non cambia (`stackKeyFor`). `sectionOf` dà la sezione di una pagina con un altro nome
    (`study`, `forecast`).
  - Barra laterale personalizzabile (richiesta dell'utente): `js/sidebar.js` è la logica (`{ groups: [{ id, items }], hidden }`,
    prove in `test/sidebar.test.js`), `views/sidebar-settings.js` la pagina Impostazioni › Aspetto › Barra laterale ›
    Personalizza (trascinando la maniglia o con ↑ e ↓ sulla maniglia, gruppi con le frecce, interruttori) e il menu contestuale
    delle voci della barra. Dashboard e Tu si spostano ma non si nascondono (`canHide`); una sezione nascosta si apre
    da Tu, dove Voti e Orario compaiono in "Fuori dalla barra laterale" solo se tolti. Vale solo da 840 px: la barra
    dei telefoni ha sempre le sue quattro schede. Una sezione nuova si aggiunge a `sections-meta.js` e compare anche a chi ha già
    una disposizione salvata, al suo posto di serie (`addMissing`).
    `sidebarLayout` si sincronizza nella voce Aspetto (`null` = di serie); le app per iPhone e Android non lo conoscono e lo
    lasciano sul server. "Ripristina l'aspetto di BCW" non lo tocca: ha il suo ripristino nella pagina. Provata con BCW-api in
    locale e tre browser, non con un account vero.
- BCW+ sul web (richiesta dell'utente, dicembre 2026; server: BCW-api 1.1.0, `src/plus.js`). Acquisto unico legato all'account
  BCW; chi compra nell'app non ha bisogno dell'account BCW.
  - Sito ufficiale e copie proprie (richiesta dell'utente): `js/edition.js`, stessi file ovunque, decide `location.hostname`.
    `OFFICIAL_HOSTS` (il dominio di `CNAME`, controllato da una prova, e `kubos5.github.io`) = come le build degli store: orario e
    funzioni intelligenti richiedono BCW+. Qualsiasi altro indirizzo (`node server.js`, GitHub Pages di altri) = come le build
    GitHub: tutto sbloccato, niente inviti all'acquisto, nessuna richiesta di vendita (`loadOffer`). Lo sbloccato è il valore di
    serie: cambiando dominio va aggiunto a `OFFICIAL_HOSTS`, altrimenti il sito nuovo è sbloccato. È codice pubblico nel
    browser: il blocco è un confine onesto, non una protezione da chi modifica i file.
  - Stati di `PlusAccount`: `isEnforced` = sito ufficiale con le chiavi (il blocco vero); `simulates` = il menu di debug fa come il
    sito ufficiale, solo dove non è `isEnforced`; `isRequired` = uno dei due; `isUnlocked` = non richiesta, attiva o in lettura
    (`isRestoring`, così all'avvio l'orario non lampeggia bloccato). Tutto ciò che dipende dall'acquisto legge
    `isUnlocked`; nelle preferenze passa da `isPlusUnlocked` (`isSmartOn`, i getter `smart*`), nel motore da `engine()`.
    Quando cambia, `model.plusUnlockChanged()` rilegge l'agenda, segna le novità come già viste e rifà i promemoria.
    Le funzioni nuove a pagamento vanno agganciate lì, mai con un controllo proprio su `active`.
  - Senza BCW+ (come le app): `timetableLockedPage`/`smartLockedPage` al posto delle pagine, riquadri con il lucchetto in
    Funzioni intelligenti, `plusRow` nella Dashboard, Impostazioni › Orario con attivi solo l'invito, "Mostra la scheda
    Orario" ed "Esporta un backup dell'orario" (il resto `.locked-options` con `inert`), introduzione con "Scopri BCW+" e
    senza il passaggio del modello. L'orario salvato e le scelte restano e tornano con BCW+.
  - `js/plus-state.js`: `PlusAccount` (`model.plus`). `active` = `isConfirmed` (o simulata dal menu di debug); `isAvailable` =
    il server ufficiale gestisce BCW+, `canBuy` = la vende sul web (`GET /`, `plus.stores`). `readConfirmation` controlla il JWS
    ES256 con le chiavi di `js/plus-keys.js`: firma, `iss`, `sub` = id dell'account BCW, `product`, `exp`. Vale solo dal
    server ufficiale (`BCWServer.isOfficial`): un server proprio potrebbe ripetere una conferma vera dando lo stesso id a
    un altro account. Salvata in `bcw.cloud.plus`, rinnovata una volta al giorno; le risposte numerate (`requests`,
    `applied`) evitano che una vecchia vinca, e contano solo per l'account che le ha chieste.
  - `PLUS_PUBLIC_KEYS` vuoto = BCW+ spenta: niente richieste, niente acquisto, tutto sbloccato anche sul sito ufficiale. Le chiavi pubbliche le stampa
    `npm run plus:keys` di BCW-api (quella in uso e la riserva); la prova `test/plus.test.js` controlla che siano giuste.
    Aggiungerle accende insieme il blocco sul sito ufficiale e l'acquisto, che si vede appena il server vende sul web:
    metterle solo quando la vendita funziona davvero, altrimenti l'orario è bloccato e BCW+ non si può comprare.
    Serve https: con http `crypto.subtle` non c'è e la conferma non si controlla (il foglio di BCW+ lo dice).
  - Acquisto: `openCheckout()` → pagina di Stripe → `?plus=ok` o `?plus=annullato` (`takeCheckoutResult` in `app.js`). Il
    pagamento aperto resta in `bcw.cloud.plusCheckout`: tornando su BCW da qualsiasi strada si controlla, e finché uno
    pagato aspetta la conferma (`isLate`) non se ne apre un altro. `confirm()` chiede per circa 45 s. Chi torna in un browser
    senza account BCW deve accedere (`returnedSignedOut`, `signedIn()`).
  - `js/views/plus.js`: un foglio solo (`plusSheet`, `PLUS_SHEET`) che cambia con lo stato (acquisto, attesa, ritardo,
    ringraziamento, dettagli, rimborso) e il recupero (`recoverSheet`). Si apre da solo con `plus.wantsSheet`
    (`presentPlusIfNeeded`), mai sopra introduzione, blocco o altri fogli. L'accesso si apre sopra (`pushSheet`) e chiudendosi torna lì.
  - Recupero: sposta solo BCW+, provando di avere lo stesso profilo Classeviva abbinato; mai accesso o password dell'altro
    account BCW.
  - Prove: `npm test`; nel browser con il codice di BCW-api, Stripe e Classeviva finti (acquisto, annullo, conferma in
    ritardo, rimborso, ritorno senza account, recupero, server che non vende, chiavi vuote; sito ufficiale simulato servendo i
    file a `app.bcw.kubos5.com` nel browser di prova, bloccato e sbloccato). Mai provata con Stripe vero né con il server
    pubblicato. A mano, in una copia propria: menu di debug › BCW+ › "Sito ufficiale, senza BCW+" o "con BCW+".
  - `:focus-visible` metteva gli angoli a 0 ai fogli aperti da soli (`revert-layer`): il raggio del fuoco ha ora
    specificità zero.
- Per provare usare "Prova la demo" (`js/demo.js`, dati deterministici generati nel browser); nell'Orario "Genera"
  crea la bozza dalle lezioni della demo. Per rivedere la prima apertura: cancellare `bcw.onboardingCompleted` (e gli
  account) dal `localStorage`; nelle prove automatiche impostarlo prima di aprire la pagina, con `bcw.lastRunVersion`
  uguale a `VERSION` (altrimenti, se GitHub risponde, si aprono le note di rilascio). Il menu di debug (7 tocchi su
  Impostazioni › Generale › Versione) apre l'introduzione da un passaggio e simula il sito ufficiale (con o senza BCW+), l'ora,
  la rete e la demo come genitore.
