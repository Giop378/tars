# Come contribuire

Regole di lavoro sul repository: valgono per chiunque contribuisca.

## Flusso di lavoro

Ogni modifica segue il flusso **issue → branch → pull request**:

1. si apre una issue con uno dei template (Change Request, test, attività);
2. si lavora su un branch dedicato, creato da `master`;
3. si apre una pull request verso `master` di questo repository, mai verso il repository originale.

`master` è protetto: non si fa push diretto e ogni pull request richiede l'approvazione di almeno
un altro membro del gruppo. Si usa solo il *merge commit*; i branch non si cancellano dopo il merge.

## Issue

- Titoli: `[CR-0N] <titolo breve>` per un'attività di una Change Request, `[TEST] …` per la
  suite di test, `[TASK] …` per configurazione e altro lavoro.
- Etichette: `implementazione` (CR), `test`, `task`, `documentation`.
- Testo breve: il repository è pubblico. Mai chiavi API o dati personali.

## Branch

- Test della versione di partenza: un branch per issue di test (per esempio `test-baseline`).
- Change Request: `cr-0N-<descrizione-breve>` (per esempio `cr-01-accesso-modelli`).

## Commit

Il messaggio dice **prima cosa cambia, poi il riferimento**.

**Titolo**

- Una frase con il verbo alla terza persona, al massimo circa 70 caratteri, senza punto finale.
- Il verbo iniziale indica il tipo di modifica:
  - `Corregge …`: correzione di un difetto;
  - `Aggiunge / Modifica / Rimuove i test …`: lavoro sulla suite di test;
  - `Introduce / Modifica / Rimuove …`: codice di una Change Request;
  - `Configura / Aggiorna …`: ambiente, dipendenze, documentazione del repository.

**Corpo** (facoltativo): il motivo della modifica in una o due righe, quando non è ovvio.

**Ultima riga**: i riferimenti, sempre nella forma `Rif. <ID>`, separati da virgole:

- `Rif. CR-0N`: codice di una Change Request;
- `Rif. TI-NN`: correzione di un difetto rilevato da un test;
- `Rif. #N`: lavoro di una issue.

Una Change Request grande si divide in più commit.

### Esempi

```
Corregge il salvataggio del profilo vuoto nel questionario

Rilevato da UT-07: un salvataggio senza risposte lasciava il profilo
nello stato precedente.

Rif. TI-02, #3
```

```
Aggiunge i test di unità di cache.js (UT-01–UT-06)

Rif. #3
```

```
Introduce il punto di accesso unico ai modelli linguistici

Rif. CR-01
```

## Test falliti e difetti

- Ogni fallimento di un **test completo** si registra come **incident** (`TI-NN`) e se ne individua la
  causa: difetto del sistema, errore nel test o problema dell'ambiente. Non si registrano gli errori di
  stesura di un test nuovo, corretti prima del suo primo commit; i difetti del sistema si registrano
  sempre. Per i test falliti **non si apre una issue**.
- Un difetto si corregge nel **branch in cui è stato rilevato**, con **un commit per difetto** che
  contiene solo la correzione e cita il suo `TI-NN`; la pull request del branch elenca i difetti
  corretti.
- Un difetto già descritto in una Change Request resta un **difetto noto** e si corregge con quella
  Change Request.

## Test

- Mocha (`suite`/`test`) con `assert` di Node.js. Cartelle `test/unit/<package>/`,
  `test/integration/` e `test/system/`, file `*.test.js`.
- Ogni test riporta nel nome il proprio ID: `UT-NN` (unità), `IT-NN` (integrazione), `TC_NN` (sistema).
- Nessuna chiamata reale a OpenAI o Ollama: nei test di unità e integrazione gli stub si fanno con
  Sinon (`sinon.restore()` dopo ogni test); nei test di sistema i servizi sono sostituiti da server
  stub.
- I test di unità e integrazione si eseguono con `npm test`; quelli di sistema con ExTester, sempre con
  una cartella delle estensioni separata.
- Le versioni sono fissate per tutto il progetto: Node.js 24 (`.nvmrc`), VS Code 1.150.0 per tutti i
  livelli (`.vscode-test.mjs` e `test/system/run.mjs`), ExTester 8.32.0. Non si cambiano senza una
  decisione del gruppo. Preparazione dell'ambiente e comandi sono nel [README](README.md#-sviluppo-e-test).

## Tag

- `baseline`: versione di partenza con la suite di test, dopo le correzioni.
- `cr-0N`: versione accettata dopo il merge dell'ultima pull request di ogni Change Request.
