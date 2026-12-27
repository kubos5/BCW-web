<p align="center">
  <img width="1920" height="480" alt="web" src="https://github.com/user-attachments/assets/e480ea62-9c85-4563-9580-4a53a45b99d4" />
</p>


<h1 align="center">BCW: Classeviva, in Material Design</h1>

<p align="center">
  <strong>Un client per iOS, Android e Web per il registro elettronico <a href="https://web.spaggiari.eu">Classeviva</a> di Spaggiari</strong>
</p>

<p align="center">
  BCW non è affiliata a Gruppo Spaggiari Parma S.p.A.
</p>

<p align="center">
  <a href="https://github.com/kubos5/BCW">BCW per iOS</a> ·
  <strong><a href="https://github.com/kubos5/BCW-web">BCW per Web</a></strong> ·
  <a href="https://github.com/kubos5/BCW-android">BCW per Android</a> ·
  <a href="https://github.com/kubos5/BCW-api">Backend</a> ·
  <a href="https://github.com/kubos5/BCW-lp">Landing Page</a>
</p>

<br><br>

## Avvio

Serve [Node.js](https://nodejs.org) 18 o successivo, nient'altro.

```
git clone https://github.com/kubos5/BCW-web
cd BCW-web
node server.js
```

Poi apri http://localhost:8080. Per usare un'altra porta: `PORT=3000 node server.js`.

Per provare l'app senza un account usa "Prova la demo": i dati di esempio sono generati nel browser, quindi la demo funziona anche aprendo l'app da un qualsiasi hosting statico.

### Perché serve un server

Il browser non può contattare direttamente Classeviva: il server di Spaggiari non accetta richieste da altri siti (CORS) e l'API vuole lo User-Agent dell'app ufficiale, che il browser non permette di impostare. `server.js` pubblica l'app e fa da proxy, inoltrando le richieste solo verso `web.spaggiari.eu` e gli archivi `webYY.spaggiari.eu`. Non salva nulla: credenziali e token passano e basta.

### Hosting statico (GitHub Pages, Netlify…)

GitHub Pages pubblica solo file statici: l'app si apre, la demo funziona, ma l'accesso con un account reale fallisce (Pages risponde `405` alle richieste di login) perché manca il proxy. In questo caso BCW lo segnala nella schermata di accesso. Il proxy può girare gratis come Cloudflare Worker:

1. su [dash.cloudflare.com](https://dash.cloudflare.com) apri Workers e Pages › Crea, scegli "Inizia con Hello World", dagli un nome (es. `bcw-proxy`) e premi Distribuisci
2. premi Modifica codice, sostituisci tutto il contenuto con quello di `proxy/cloudflare-worker.js` e premi Distribuisci
3. in Impostazioni › Variabili e segreti aggiungi la variabile `ALLOWED_ORIGINS` con l'origine del sito, senza percorso finale: per GitHub Pages `https://tuonome.github.io`
4. scrivi l'indirizzo del Worker in `config.json`, nella radice del repository (vedi sotto)

Una copia pubblicata a un indirizzo proprio ha tutte le funzioni sbloccate, come quella avviata con `node server.js` (vedi BCW+).

Per controllare che il Worker funzioni apri `https://bcw-proxy.tuonome.workers.dev/ping` nel browser: deve rispondere `{"ok":true}`.

Quando `proxy/cloudflare-worker.js` cambia, ripeti il punto 2 per aggiornare il Worker. Ad esempio, dalla versione che segue i reindirizzamenti di Classeviva si scaricano gli allegati della Bacheca serviti da un altro indirizzo, e dalla 4.0 il proxy sa leggere anche dal sito di Classeviva (`/w1/…` e `/site-login`) i compiti assegnati con il modulo Compiti, se l'API dell'app non li dà. Con un proxy non aggiornato quei compiti semplicemente non compaiono.

### Proxy predefinito

Il proxy che BCW usa di base si imposta in `config.json`, così chi apre il sito non deve configurarlo:

```
{
  "proxy": "https://bcw-proxy.tuonome.workers.dev",
  "api": "https://bcw-api.tuonome.workers.dev"
}
```

`api` è l'indirizzo del server per gli account BCW (vedi sotto); senza, l'accesso con un account BCW chiede di impostarlo.

All'avvio BCW sceglie, in ordine: l'indirizzo inserito a mano dall'utente ("Usa un altro proxy" in fondo alla schermata di accesso, oppure Impostazioni › Server), il proxy del sito stesso se c'è (con `node server.js`), poi quello di `config.json`. Lasciando vuoto il campo si torna al predefinito.

Anche `server.js` accetta richieste da altri siti se imposti `ALLOWED_ORIGINS`.

### Account BCW

Con un account BCW (nome utente e password) si abbinano uno o più account Classeviva e si entra in tutti con un solo accesso, su ogni dispositivo e anche nell'app per iPhone e iPad. Si sincronizzano le impostazioni (tranne blocco, promemoria e notifiche, legati al browser), l'aspetto e l'orario di ogni account abbinato con i file allegati. Nella schermata di accesso (sui computer un pannello in due colonne, sui telefoni come nell'app, compatta con la tastiera aperta) un gruppo di pulsanti sceglie tra Classeviva e Account BCW; da Impostazioni › Account si accede o si crea un account anche con un account Classeviva già aperto, e gli account salvati nel browser si possono abbinare subito. In Impostazioni › Account › Da sincronizzare si sceglie, per ogni browser, cosa sincronizzare: impostazioni, aspetto, compiti fatti, risposte del modello e orario (come nell'app, che ha in più l'icona dell'app); una voce spenta resta com'è nel browser e non cambia sugli altri dispositivi, e riaccendendola si riprendono i valori dell'account BCW (per l'orario vince il lato cambiato nel frattempo).

Chi entra con un account Classeviva vede in Impostazioni › Account a quali account BCW è abbinato e può scollegarsi da ognuno: basta l'accesso a Classeviva.

Il server è [BCW-api](https://github.com/kubos5/BCW-api), un Cloudflare Worker con un database D1. Il suo indirizzo predefinito si imposta in `config.json`, alla voce `api`; ognuno può cambiarlo da Impostazioni › Account › Server BCW (o da "Usa un altro server BCW" in fondo alla schermata di accesso, scegliendo Account BCW). BCW-api fa anche da proxy per Classeviva, quindi può stare anche nella voce `proxy`.

### BCW+

BCW+ è un acquisto unico (2,99 €). Nelle app sblocca orario, attività in diretta, widget e funzioni intelligenti; sul web orario e funzioni intelligenti. Voti, agenda, bacheca e il resto sono gratis per tutti.

I file sono uguali per tutti: BCW guarda da quale indirizzo è aperta (`js/edition.js`).

- Ovunque, di serie: è tutto sbloccato, come nelle build delle app su GitHub. Vale per `node server.js` e per qualsiasi sito proprio, senza configurare nulla
- Sul sito ufficiale (https://app.bcw.kubos5.com, pubblicato da GitHub Pages): orario e funzioni intelligenti richiedono BCW+, come nelle app degli store. Il blocco comincia quando in `js/plus-keys.js` ci sono le chiavi del server; fino ad allora è tutto sbloccato anche lì, e un banner nelle Impostazioni e un avviso nell'Orario lo spiegano

Senza BCW+ l'orario già creato resta salvato e si può esportare da Impostazioni › Orario; con BCW+ si ritrova com'era.

Sul sito ufficiale BCW+ si compra con un account BCW, su una pagina di Stripe: BCW non vede i dati della carta. L'acquisto resta sull'account BCW e vale in ogni browser in cui si entra con quello. Chi non riesce più a entrare nel suo account BCW può spostare BCW+ su un altro ("Recupera BCW+ da un altro account"), se tutti e due sono abbinati allo stesso account Classeviva. Chi ha BCW+ ha in Tu l'immagine profilo con l'emblema (Emblema, Contorno o Semplice).

Il server dà una conferma firmata, valida 90 giorni, che BCW controlla con le chiavi pubbliche di `js/plus-keys.js` e rinnova una volta al giorno, così funziona anche offline. Conta solo quella del server ufficiale: un server proprio non può dare BCW+. Finché l'elenco delle chiavi è vuoto, BCW+ non si compra e non parte nessuna richiesta. In una copia propria il menu di debug può farla sembrare il sito ufficiale, senza BCW+ (con un pagamento finto) o con BCW+; dove BCW+ serve davvero, quella scelta non c'è.

### Funzioni intelligenti

BCW legge i testi del registro e ne ricava ciò che serve: le verifiche segnate come eventi, la materia che manca, le prove spostate, le scadenze nelle circolari. Lo fa con regole scritte a mano (`js/smart/`), le stesse di BCW per Android, che funzionano in ogni browser, senza rete e senza modelli. Sul registro non cambia nulla, e ogni lettura si può correggere.

Chi vuole può farsi aiutare da un modello, da Impostazioni › Funzioni intelligenti. Il modello aggiunge soltanto: se non risponde o sbaglia formato resta ciò che dicono le regole, e non scrive mai voti o date.

- Su questo computer: Gemma 4, lo stesso file alleggerito che BCW usa sui telefoni ([960 MB](https://huggingface.co/kubos5/bcw-gemma-4)). Si scarica una volta, anche in più riprese, e i testi non escono dal computer. Con una scheda grafica che il browser fa usare (WebGPU) risponde in fretta, altrimenti lavora il processore e ogni risposta può volere un minuto o più. Con il risparmio energetico o la batteria quasi scarica si mette in pausa e lavorano le regole: i browser non dicono se il risparmio è acceso, quindi BCW lo stima (vedi sotto). Su telefoni e tablet non si propone: lì c'è l'app. La libreria che lo fa lavorare, LiteRT-LM di Google, arriva da jsDelivr
- Servizio con la tua chiave: indirizzo, modello e chiave di un servizio compatibile con le API di OpenAI. Il browser gli parla direttamente, senza passare dal proxy o dal server di BCW, e prima BCW dice che cosa manda e chiede il permesso. Un servizio che non accetta richieste dai siti web non si può usare, e BCW lo spiega. La chiave si può tenere nel browser o solo finché la pagina è aperta
- Le risposte di un altro dispositivo: con un account BCW, ciò che un modello ha capito sul telefono arriva anche qui, senza un modello e senza i testi del registro (si sincronizza solo la risposta, per esempio "è una verifica"). Si spegne da Impostazioni › Account › Da sincronizzare

Come BCW capisce che il computer è in risparmio energetico: con il risparmio Chrome, Edge e Safari disegnano la pagina circa 30 volte al secondo invece di 60, e Chrome ed Edge dicono anche quanta batteria resta e se è in carica. Se il computer è staccato dalla corrente e lo schermo va a metà velocità, o la batteria è al 20% o meno, il modello si ferma. Firefox non dà nessuno dei due indizi e lì la pausa non scatta. Se la stima sbaglia, per esempio con uno schermo da 30 Hz, in Funzioni intelligenti › Modello c'è "Riprendi lo stesso".

### Installazione come app

BCW è una Progressive Web App: in Safari su iPhone e iPad usa Condividi › Aggiungi alla schermata Home, in Chrome ed Edge il pulsante Installa nella barra degli indirizzi. Installata, si apre a tutto schermo e funziona anche offline con gli ultimi dati scaricati.

---

## Funzioni

Le stesse dell'app nativa:

- Dashboard con la settimana (vista Lista) o il mese (vista Calendario) come fila di pulsanti, aperta di default sul giorno dopo (la vista si sceglie a parte per il layout dei telefoni e per quello degli schermi larghi, in Impostazioni › Dashboard); il giorno in grande con i chip di stato e, sotto, compiti, verifiche, eventi, presenze e, per i giorni passati, le lezioni, ognuno in una sezione segmentata comprimibile
- toccando il periodo sopra la settimana si sceglie una data qualsiasi dal selettore della data; frecce e scorrimento di lato sulla settimana cambiano settimana (o mese), con le due frecce accanto al giorno in grande (sempre allo stesso posto), con i tasti ← e → o scorrendo di lato sul giorno si passa al giorno prima o dopo, con la transizione ad asse condiviso
- "Nei prossimi giorni" come la vista Programma di Google Calendar: la data in un riquadro (solo toccando quella si va al giorno), il nome del giorno che comprime gli elementi e gli elementi in una lista segmentata, con le stesse azioni del giorno scelto
- ricerca dalla barra in cima alla Dashboard, con la vista e l'avatar dell'account (che apre gli account): toccandola diventa il campo e i risultati prendono il posto della pagina
- toccando di nuovo la scheda aperta si torna in cima alla pagina in vista (anche a una pagina aperta dentro la scheda, poi alla pagina principale); se si è già in cima, la Dashboard va a domani, l'Orario al giorno con il prossimo evento e i Voti tornano alla media dell'anno
- dalla Dashboard "Mostra in Orario" apre lo stesso giorno nell'Orario, e dall'Orario "Mostra in Dashboard" il contrario; anche dall'indirizzo (`#/timetable?giorno=2026-12-10`, `#/dashboard?giorno=…`)
- gli eventi dell'agenda letti da BCW: una verifica segnata come evento diventa una verifica, i compiti diventano compiti, la materia che manca viene dal testo, dal docente o dall'orario, e una prova spostata o annullata non resta nel giorno sbagliato; una piccola icona accanto al titolo dice che cosa è cambiato e perché, e da lì si corregge
- il riassunto della giornata in due o tre frasi, solo con verifiche, compiti, eventi e voti (si toglie da Impostazioni › Dashboard)
- "Cosa studiare" per ogni verifica: gli argomenti spiegati dopo la prova precedente, il materiale dei docenti in tema, ricerche pronte di video, esercizi e appunti e i voti su argomenti vicini; e in Tu un piano di studio con le sessioni nei giorni che servono, i giorni liberi e l'avviso per le settimane piene
- puoi segnare i compiti come fatti e, opzionalmente, nasconderli
- anche i compiti assegnati con il modulo Compiti di Classeviva (non solo come annotazioni dell'agenda) compaiono insieme agli altri, con il numero di allegati del docente (da aprire su Classeviva); quelli segnati come fatti su Classeviva diventano fatti anche in BCW
- Voti con la media in primo piano e i periodi in un gruppo di pulsanti collegati, grafico dell'andamento (toccandolo o trascinando si legge la media di quel giorno, con la data su una riga sola che si accorcia se non ci sta), schede Ultimi voti (divisi per mese, espandibili e filtrabili per materia) e Materie
- previsione della media, della materia e generale: nel grafico il tratteggio dopo l'ultimo voto e, toccandola, una pagina che spiega da dove viene (è statistica sui tuoi voti, mai un modello)
- effetto di ogni voto sulla media della materia (▲/▼) e grafico dei voti di ogni materia
- dato un obiettivo di media, il voto necessario nelle prossime 1-5 prove; nella pagina di una materia "Obiettivo" ed "E se prendessi…" sono due card collegate, chiuse all'inizio, e da chiusa l'obiettivo riassume il risultato
- "E se prendessi…": come cambierebbe la media (della materia e generale) con uno o più voti ipotetici, nei Voti (scegliendo la materia di ogni voto tra tutte quelle dell'anno, anche senza voti) e nella pagina di ogni materia; i voti ipotetici non vengono salvati
- media delle medie (di serie, anche nell'andamento) o media di tutti i voti, con o senza pesi
- Tu con il profilo al centro (Gestisci account, Cambia o Aggiungi), statistiche collegate, "Da vedere" (comunicazioni e note da leggere, assenze da giustificare) e tutte le altre sezioni in liste segmentate; le Impostazioni si aprono dall'ingranaggio
- bacheca con filtri e ricerca, "Leggi tutto" (dopo una conferma segna come lette tutte le comunicazioni, anche su Classeviva), adesione, firma e risposta alle comunicazioni e anteprima degli allegati: immagini da ingrandire (pulsanti, pizzico, doppio tocco, Ctrl + rotellina, tasti + − 0) e scorrere, adatte alla finestra o alla larghezza, anteprima a schermo intero con i controlli in alto, apertura in una nuova scheda senza scaricare e Scarica
- anteprima semplificata dei documenti d'ufficio, letti nel browser (il file non va da nessuna parte): Word, Excel e PowerPoint (anche i file di Office 97-2003), OpenDocument, RTF, CSV e l'immagine d'anteprima di Pages, Numbers e Keynote. Testi con titoli, elenchi, tabelle e immagini; presentazioni una card per diapositiva; fogli in una griglia con lettere e numeri fermi, un foglio per scheda
- nelle circolari, anche in PDF e nei documenti d'ufficio, le scadenze, i pagamenti e gli appuntamenti con la frase da cui vengono; la campanella li mette nella Dashboard e nel promemoria della sera prima. BCW legge solo le comunicazioni che apri
- note disciplinari e annotazioni, assenze e ritardi con le presenze dell'anno in percentuale, quante assenze si possono ancora fare (di serie un quarto dei giorni di lezione, oppure il limite della scuola) e quelli da giustificare; con un account genitore, se la scuola le usa, le giustificazioni online (motivo, date o orario e le altre informazioni che chiede la scuola), che restano "In approvazione" finché la scuola non le approva o le respinge
- scrutini e pagelle con riepilogo per periodo e insufficienze
- anni precedenti: pagelle dall'archivio di Classeviva e accesso al sito per il resto
- materiale didattico per docente e cartella, registro delle lezioni per giorno o per materia, agenda completa, materie e docenti (con nomi più corti proposti da BCW o scelti a mano, che valgono ovunque), libri di testo, calendario scolastico con il conto alla rovescia alle prossime vacanze
- ricerca globale su compiti, voti, comunicazioni, materiale, note e lezioni, anche con una frase ("verifiche di matematica a gennaio", "voti sotto il 6") e con errori di battitura
- promemoria la sera prima di compiti e verifiche, all'orario scelto
- aggiunta al Calendario di compiti, verifiche ed eventi (file .ics), anche di tutta l'agenda con gli avvisi già impostati
- blocco dell'app con una passkey (Face ID, Touch ID, Windows Hello o lo sblocco del dispositivo), oppure con un codice
- consultazione offline con i dati dell'ultima volta
- account genitore con più figli, più account salvati e passaggio dall'uno all'altro (anche tenendo premuta la scheda Tu), con una dissolvenza tra i dati di un account e quelli dell'altro; con un account BCW nel popup degli account c'è anche "Esci da BCW"
- account BCW: account Classeviva abbinati con un solo accesso, impostazioni e orario sincronizzati tra i dispositivi (scegliendo cosa sincronizzare), scollegamento dagli account BCW anche dal lato Classeviva
- modalità demo con dati di esempio, anche con un account già collegato (uscendo si torna all'account, toccandolo; senza account salvati "Esci dalla demo" nel menu degli account)
- notifiche per nuovi voti, comunicazioni, note, assenze e compiti, da attivare in Impostazioni › Notifiche, con un'anteprima; "Nascondi i dettagli" le fa dire solo cosa c'è di nuovo ("Nuovo voto di matematica"), anche nei promemoria, che hanno la loro pagina con l'orario
- sotto gli errori di accesso (Classeviva o account BCW) "Hai bisogno di aiuto?" apre la domanda giusta del [sito di supporto](https://bcw.kubos5.com/support); il server ufficiale di BCW si chiama così invece che con il suo indirizzo
- impostazioni divise in Generale, Aspetto, Funzioni intelligenti, Voti, Dashboard, Orario, Notifiche e Account; in Generale anche la versione, le note di rilascio, BCW+, "Rivedi l'introduzione", le scorciatoie da tastiera e i collegamenti su GitHub (BCW per iOS, Web e Android, il backend, l'autore e mikqsdev, che contribuisce a BCW per Android)
- un menu di debug, di serie nascosto (si mostra da Impostazioni › Generale › BCW+ o toccando 7 volte la versione), per provare l'interfaccia: il sito ufficiale senza BCW+ (con un pagamento finto) o con BCW+, un'ora del giorno, rete lenta o assente, la demo come account genitore, l'introduzione da un passaggio, le note di rilascio, notifiche di prova, il modello (domande, limiti, prove, ultime risposte e risparmio energetico simulato) e la diagnostica da copiare; cambia solo come BCW si mostra
- dopo un aggiornamento un foglio mostra le note della release di GitHub di quella versione (mai alla prima apertura); si riaprono da Impostazioni › Generale › Note di rilascio
- alla prima apertura un'introduzione guida tra colori (quello che hai già ha un bordo), tema (sugli schermi larghi anche la spaziatura della barra laterale, con un'anteprima per ogni scelta), vista della Dashboard (con quella consigliata per lo schermo), funzioni, notifiche, funzioni intelligenti (con dati di esempio) e modello, accesso a Classeviva, account BCW e orario ricavato dalle lezioni (saltato se un orario c'è già, anche nell'account BCW): BCW parte in bianco e nero e i colori arrivano con un cerchio che si allarga dal colore scelto, con il bordo del nuovo colore come nell'app. Le funzioni dell'account BCW girano attorno a una nuvola, spiegate a turno in una card; rivedendo l'introduzione con un accesso già fatto, "Sei già dentro" mostra gli account (per aggiungerne, uscire o scollegarli) e l'account BCW. "Salta" chiede conferma; sugli schermi larghi l'introduzione è un pannello in due colonne (titolo e forma a sinistra, scelte a destra)
- aspetto personalizzabile (Impostazioni › Aspetto): tema chiaro, scuro o automatico, colore d'accento (campioni o un colore qualsiasi) da cui si generano tutti i colori del sito, stile dei colori (Tonale, Vivace, Espressivo, Fedele, Neutro, Arcobaleno, Macedonia), contrasto, angoli più o meno arrotondati, animazioni espressive, standard o ridotte, caratteri arrotondati; "Ripristina l'aspetto di BCW" riporta tutto com'era

### Orario

La scheda Orario contiene l'orario settimanale, che si compila a mano o si genera dalle lezioni registrate:

- due viste: Lista (la settimana in alto e il giorno in grande con le lezioni in una lista segmentata) e Giorno (le ore della giornata, a blocchi pieni nella tinta; su schermi larghi l'intera settimana)
- in cima la settimana è una fila di pulsanti, come nella Dashboard; scorrendo di lato si passa al giorno prima o dopo
- si apre su oggi finché c'è un evento da finire, altrimenti sul primo giorno successivo con eventi (finite le lezioni di oggi, o nel fine settimana); a quel giorno riportano anche il pulsante accanto al giorno in grande ("Oggi", "Domani" o il giorno della settimana), Alt+T e un nuovo tocco sulla scheda Orario
- la scheda Orario si può nascondere da Impostazioni › Orario (l'orario resta salvato e sincronizzato)
- oggi una scheda in cima mostra la lezione in corso (quanto manca, con l'avanzamento, contando come una sola le ore uguali di seguito) e quella dopo, oppure la prossima lezione; si può nascondere da Impostazioni › Orario
- toccando un evento si vedono i dettagli e si aggiungono note, file e foto, per un solo giorno o per ogni settimana
- le verifiche segnate dai docenti su Classeviva compaiono da sole sulla lezione della materia e si possono nascondere; altre verifiche si segnano a mano, per un giorno o per ogni settimana
- Verifiche nascoste (dal menu dell'orario): l'elenco delle verifiche nascoste, con il motivo, da cui si possono mostrare di nuovo, e le regole per nasconderle in automatico (per docente, materia, giorno della settimana, periodo, parole nel testo o materie che quel giorno non sono in orario: quest'ultima è attiva di serie, perché di solito sono verifiche segnate nel giorno sbagliato)
- modificando un evento si può applicare la modifica a tutti quelli con lo stesso nome
- gli eventi uguali di seguito (es. due ore di matematica) sono una card sola, con gli orari a sinistra, la linea del colore per tutta l'altezza e accanto a ogni ora ciò che riguarda solo lei (verifica, nota, file, ora in corso); toccando si apre l'ora toccata e il menu contestuale la sceglie in un sottomenu. Gli eventi contemporanei sono affiancati
- intervalli che nella vista Giorno stanno sopra le lezioni senza cambiarne la durata e nella vista Lista sono una pillola con l'orario tra due linee ondulate
- le verifiche nella vista Lista si possono togliere spegnendo "Mostra le verifiche" (Impostazioni o menu dell'orario)
- il pulsante + apre un menu con nuovo evento, nuovo intervallo, Modifica orario e generazione dalle lezioni
- modalità Modifica orario, nella vista Giorno, con una barra degli strumenti flottante in basso (allineamento, spostamento degli orari, intervalli, Fine) al posto della barra di navigazione: gli eventi si spostano trascinandoli (sul telefono dopo averli tenuti premuti; su schermi larghi anche da un giorno all'altro), si allungano dal bordo inferiore, se ne crea uno nuovo con un doppio tocco su un'ora vuota e toccandoli si modificano gli orari a mano
- spostamento degli orari, in Modifica orario: alcuni o tutti gli eventi, con o senza intervalli, di un numero di minuti a tua scelta, uguale per tutti o diverso per ogni giorno della settimana (per esempio tutto avanti di 5 minuti), vedendo prima i nuovi orari; la durata non cambia
- allineamento dell'orario: automatico (eventi da 30 minuti o un'ora, alla mezz'ora) o libero (qualsiasi orario e durata); passando all'automatico gli eventi non allineati vengono allineati dopo una conferma; gli intervalli si posizionano sempre liberamente
- colori: quelli delle lezioni, colori personalizzati salvati, colori presi dalle palette (anche personalizzate) oppure una palette a sfumatura applicata a una serie di eventi di una giornata
- generazione automatica di una bozza dell'orario dalle lezioni registrate (contando per ogni ora la materia del suo docente, quindi senza supplenze e attività di tutti), mostrata in anteprima prima di applicarla: pillole morbide con un'onda di luce che attraversa la giornata, che applicando si assestano nell'orario; Applica, Scarta e Rigenera stanno in una barra degli strumenti al posto della barra di navigazione. Con ore che non iniziano all'ora o alla mezz'ora (es. dalle 8:10, o da 50 minuti) gli orari restano esatti e applicando l'orario passa da solo all'allineamento libero
- per ogni evento, intervalli compresi, la scelta per l'attività in diretta dell'app per iPhone (Segui default, Mostra, Non mostrare): il web non ha attività in diretta, ma la scelta si salva nell'orario e si sincronizza
- backup dell'orario da esportare e reimportare dalle Impostazioni (con i file allegati), compatibile con l'app BCW per iPhone e iPad
- importazione da Class Timetable (Impostazioni › Orario › Da un'altra app, file `.timetable`): prima un'anteprima della settimana, con la scelta della settimana se l'orario ne alterna più di una, dei colori e degli intervalli da aggiungere; poi l'orario si sostituisce o si aggiunge dove è libero

L'orario è salvato nel browser, separato per ogni account (il documento in `localStorage`, i file in IndexedDB); con un account BCW si sincronizza anche con il server.

### Su schermi larghi

Il layout dell'app adattato a uno schermo largo, come le app Google sul web: in alto la barra con il logo, la barra di ricerca, Aggiorna, Impostazioni e l'avatar dell'account (che apre il menu degli account); a sinistra la barra di navigazione espansa con le sezioni e i contatori delle cose da leggere o giustificare (si riduce alle sole icone con il pulsante in alto; i gruppi Comunicazioni, Valutazioni, Frequenza e Didattica si chiudono toccandone il titolo; la spaziatura delle voci si sceglie in Impostazioni › Aspetto › Barra laterale: Spaziosa, Normale o Compatta); la pagina in un pannello con gli angoli ampi. Pagine a due colonne (Dashboard con la settimana o il mese e i prossimi giorni accanto al giorno, Orario, Voti, dettaglio materia, Scrutini, Anni precedenti, Lezioni), bacheca e impostazioni con elenco e dettaglio affiancati, elenchi in più colonne. In Bacheca, Agenda e Materiale la ricerca della pagina sta nel contenuto. Nelle pagine a più colonne le barre di scorrimento non compaiono, così le colonne mantengono la loro larghezza.

La barra di navigazione si può riordinare: da "Personalizza", in fondo alla barra o in Impostazioni › Aspetto › Barra laterale, le voci si trascinano (o si spostano con ↑ e ↓) anche da un gruppo all'altro, i gruppi cambiano ordine e ciò che non serve si nasconde; lo stesso dal menu contestuale di una voce. Dashboard e Tu ci sono sempre. Bacheca, Note, Assenze, Agenda e le altre sezioni sono pagine di Tu, con la freccia indietro che ci riporta, quindi una voce nascosta si apre comunque da lì. Con un account BCW la disposizione si sincronizza tra i browser, insieme all'aspetto.

BCW si usa anche con la sola tastiera: `?` apre l'elenco di tutte le scorciatoie (anche da Impostazioni › Generale e dal menu dell'account), scritte come sulla tastiera del computer. Le principali:

- Ctrl+K (⌘K sul Mac), Ctrl+F o `/` per cercare; con ↓ si passa ai risultati
- in Dashboard e Orario ← e → per il giorno prima e quello dopo, Maiusc+← e Maiusc+→ per la settimana, Alt+T per il giorno predefinito, Alt+G per scegliere una data, Alt+V per cambiare vista
- Alt+1…4 per Dashboard, Orario, Voti e Tu, nell'ordine in cui compaiono (Alt+1…3 se una è nascosta), Alt+5…9 per Bacheca, Note, Assenze, Agenda e Materiale, ovunque siano nella barra laterale
- nell'Orario Alt+N per un nuovo evento, Alt+E per Modifica orario, Invio per finire
- Alt+R per aggiornare, Alt+A per gli account, Alt+I per le Impostazioni, Alt+B per la barra laterale, Alt+M per il menu di un elemento, Esc per chiudere o tornare indietro

Le lettere e `?` si riconoscono dal carattere e non dalla posizione del tasto, così valgono con ogni layout: `?` è Maiusc+' su una tastiera italiana e Maiusc+/ su una americana.

Sotto gli 840 pixel di larghezza l'app usa il layout dei telefoni, uguale a quello dell'app per iPhone, con la barra di navigazione flottante in basso (una pillola con i nomi delle quattro schede; quella aperta è piena nel colore primario, con l'icona, e scivola da una scheda all'altra); tra 600 e 840 pixel le schede stanno in una barra laterale.

### Differenze dovute al web

- le credenziali sono salvate nel browser (`localStorage`) invece che nel Portachiavi, e inviate solo ai server di Classeviva tramite il proxy (con un account BCW anche al server di BCW, che le conserva cifrate)
- le notifiche arrivano mentre BCW è aperta, anche in una scheda in secondo piano o installata come app; per avvisi sempre affidabili conviene esportare l'agenda nel Calendario
- niente widget, attività in diretta, Liquid Glass e scelta dell'icona: sono dell'app per iPhone e iPad (le loro scelte salvate nell'orario e nell'account BCW restano)
- BCW+ serve solo sul sito ufficiale; in una copia propria è tutto sbloccato (vedi sopra)
- niente avviso delle versioni nuove: il sito si aggiorna da solo
- nella schermata di accesso, oltre al server BCW, c'è il collegamento per cambiare il proxy di Classeviva (senza un proxy funzionante l'accesso non parte)
- su iPhone e iPad le notifiche web funzionano solo con BCW aggiunta alla schermata Home

### Design

Il sito segue [Material 3 Expressive](https://m3.material.io/):

- colori generati con material-color-utilities (schema Tonal Spot) dal rosso mattone di BCW `#A23E2F`, con tema chiaro e scuro; materie e stati (bene, sufficiente, insufficiente) hanno le loro palette tonali. Scegliendo un altro colore d'accento lo schema viene rigenerato nel browser (`js/theme.js`) e salvato, così all'apertura si applica subito
- font Google Sans Flex (incluso nel sito), con l'asse ROND per titoli e numeri arrotondati; anche il logo è scritto con questo font
- icona come quella dell'app per iPhone dalla 3.3: la scritta BCW e sotto la barra del marchio (`js/app-icon.js`, `icons/icon.svg`); il favicon è solo la linea del marchio, nel colore del tema scelto nell'app (chiaro o scuro e colore d'accento)
- icone Material Symbols Rounded
- angoli ampi, liste segmentate, sezioni segmentate comprimibili, chip di stato, gruppi di pulsanti collegati, schede, barra di ricerca in alto, menu del pulsante d'azione flottante, barra degli strumenti flottante, selettore della data, barra di navigazione flottante e barra di navigazione laterale, fogli dal basso e dialoghi
- forme che si trasformano l'una nell'altra nell'introduzione, e un cerchio che si allarga cambiando colori o tema chiaro e scuro, con un anello del nuovo colore sul bordo (View Transitions)
- transizioni di Material 3: asse condiviso tra i giorni e tra le schede dei Voti, dissolvenza incrociata verso la ricerca e tra le viste Lista e Giorno dell'orario; sui telefoni, cambiando scheda, le pagine salgono dal basso
- forme espressive (MaterialShapes): i voti in un "biscotto" a nove lobi, l'indicatore di caricamento che cambia forma ruotando, avatar e stati vuoti nelle forme di Material
- medie in anelli con la parte piena ondulata e barre di avanzamento ondulate (lisce finché la parte piena è corta, poi l'onda cresce con lei)
- animazioni a molla (pulsanti che stringono gli angoli alla pressione, selezioni che diventano pillole)

---

## Struttura del codice

```
index.html            Pagina dell'app
css/bcw.css           Design system Material 3 Expressive: colori, tipografia, forme, componenti, layout
fonts/                Google Sans Flex (licenza OFL)
js/
├── app.js            Shell: navigazione, barre, menu, fogli, dialoghi, scorciatoie
├── api.js            Client Classeviva, proxy, cache offline (IndexedDB)
├── keyboard.js       Tastiera: scorciatoie, layout, fuoco
├── sidebar.js        Barra laterale: ordine dei gruppi e delle voci, voci nascoste
├── cloud.js          Account BCW: server, richieste a BCW-api, sincronizzazione di impostazioni, orario e file
├── models.js         Modelli decodificati in modo tollerante
├── smart/            Funzioni intelligenti: regole per agenda, circolari, ricerca, studio, previsione e orario
│   └── engine/       Modelli: Gemma nel browser, servizio con la propria chiave, risposte sincronizzate
├── store.js          Stato dell'app, account, caricamento dei dati, archivi
├── timetable.js      Orario: modello, salvataggio, gruppi, verifiche, colori, generatore, backup
├── news.js           Notifiche delle novità
├── gradebook.js      Medie, andamento, voto necessario
├── prefs.js          Preferenze
├── reminders.js      Promemoria
├── calendar-export.js Esportazione .ics
├── lock.js           Blocco con passkey o codice
├── theme.js          Aspetto: colori dal colore d'accento, angoli, animazioni, caratteri
├── theme-boot.js     Applica l'aspetto salvato prima del primo disegno (alla prima apertura il bianco e nero)
├── class-timetable.js Lettura degli orari di Class Timetable (ZIP e property list XML o binaria)
├── onboarding.js     Introduzione: passaggi, forme che si trasformano, colori scelti con il cerchio
├── edition.js        Sito ufficiale o copia propria, dall'indirizzo
├── plus.js           BCW+: banner delle Impostazioni, pagine bloccate, avviso dell'Orario ed emblema sull'avatar
├── plus-state.js     BCW+ dell'account BCW: conferma firmata, acquisto e recupero
├── plus-keys.js      Chiavi pubbliche con cui si controlla la conferma di BCW+
├── support.js        Domande del sito di supporto e "Hai bisogno di aiuto?" sotto gli errori
├── debug.js          Prove del menu di debug (BCW+, ora e rete simulate, demo come genitore)
├── notification-previews.js Anteprime delle notifiche nelle Impostazioni e nell'introduzione
├── updates.js        Versione e note di rilascio da GitHub
├── vendor/           material-color-utilities (licenza Apache 2.0), raccolta in un file
├── demo.js, pdf.js   Server demo e PDF di esempio
├── components.js     Componenti (liste e sezioni segmentate, chip, badge voto, anelli ondulati, righe agenda…)
├── calendar-bar.js   Settimana e mese come gruppo di pulsanti
├── date-picker.js    Selettore della data di Material 3
├── icons.js, shapes.js, logo.js  Icone Material Symbols, forme di M3 Expressive, logo (testo e barra)
├── app-icon.js       Icona di BCW (tracciati della scritta e della barra), da cui icons/icon.svg e i PNG
├── viewer.js         Anteprima dei file con zoom e schermo intero, e dei documenti d'ufficio
├── office.js         Lettura dei documenti d'ufficio: Office Open XML, OpenDocument, RTF, CSV, iWork
├── office-legacy.js  Lettura dei file di Office 97-2003 (doc, xls, ppt), caricata solo quando serve
├── charts.js         Grafici SVG
├── dom.js            Aggiornamento del DOM per confronto
└── views/            Dashboard, Orario, Voti, Tu e sottosezioni, Bacheca, Cerca, Impostazioni, Accesso, giustificazioni, menu di debug
config.json           Proxy e server BCW predefiniti
server.js             Server statico e proxy (Node, senza dipendenze)
proxy/                Proxy come Cloudflare Worker
test/                 Prove delle funzioni intelligenti, delle scorciatoie, della barra laterale e di BCW+ (`npm test`, senza dipendenze)
sw.js                 Service worker per l'uso offline
logo/                 Logo (la scritta BCW con la barra sotto), in SVG
icons/                Icona dell'app (dai tracciati di js/app-icon.js) e favicon con la linea
```

Le viste producono HTML a partire dallo stato; `dom.js` applica al documento solo le differenze, così restano intatti fuoco, scorrimento e animazioni.

---

## Licenza

Distribuito con licenza MIT. Vedi [LICENSE](LICENSE).
