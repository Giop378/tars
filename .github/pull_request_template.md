## Descrizione

<!-- Cosa cambia e perché. -->

## Change Request e issue

- CR: <!-- CR-01 / CR-02 / CR-03 / CR-04 / nessuna -->
- Chiude: <!-- Closes #N, solo se questa PR completa la issue (una riga per issue) -->
- Parte di: <!-- #N, issue a cui contribuisce senza chiuderle -->
- Difetti corretti in questo ramo: <!-- TI-NN (Closes #N), uno per riga, oppure nessuno -->
- Difetti noti risolti dalla CR: <!-- TI-NN (Closes #N), uno per riga, oppure nessuno -->

## Modifiche principali

<!-- Moduli/file modificati, creati o rimossi: servono per l'impact analysis e il Report di modifica. -->

-

## Test

- [ ] `npm test` eseguito (include ESLint)
- [ ] Nessuna chiamata reale a OpenAI o Ollama nei test (solo stub)
- [ ] Un incident (TI-NN) per ogni test fallito

Se in questo ramo sono stati corretti difetti:
- [ ] Ogni correzione approvata dal gruppo, con un commit dedicato che cita il suo TI-NN
- [ ] Test interessati rieseguiti e superati

Solo per l'ultima PR di una Change Request:
- [ ] Test della modifica aggiunti o aggiornati e superati
- [ ] Regressione: intera suite rieseguita (unità, integrazione, sistema) e confrontata con la versione accettata precedente
- [ ] Nessuna regressione aperta

<!-- Esiti, casi di test aggiunti (UT-NN, IT-NN, TC_NN) ed eventuali incident aperti. -->

## Documentazione

- [ ] Nessun aggiornamento necessario
- [ ] Da aggiornare: <!-- titolo del documento e sezione -->

## Controlli finali

- [ ] Nessuna chiave API o dato personale nel codice, nei test o nei log
- [ ] `dist/` e `.vsix` aggiornati solo se previsto
