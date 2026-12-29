## Descrizione

<!-- Cosa cambia e perché. -->

## Change Request e issue

- CR: <!-- CR-01 / CR-02 / CR-03 / CR-04 / nessuna -->
- Chiude: <!-- Closes #N, solo se questa PR completa la issue (una riga per issue) -->
- Parte di: <!-- #N, issue a cui contribuisce senza chiuderle -->
- Difetti corretti in questo ramo: <!-- TI-NN, uno per riga, oppure nessuno -->
- Difetti noti risolti dalla CR: <!-- TI-NN, uno per riga, oppure nessuno -->
- Difetti noti rilevati e non corretti: <!-- TI-NN → CR-0N, uno per riga, oppure nessuno -->

## Modifiche principali

<!-- Moduli/file modificati, creati o rimossi: servono per l'impact analysis e il Report di modifica. -->

-

## Test

- [ ] `npm test` eseguito (include ESLint)
- [ ] Nessuna chiamata reale a OpenAI o Ollama nei test (solo stub)
- [ ] Ogni test completo fallito registrato come incident (TI-NN) e valutato

Se in questo ramo sono stati corretti difetti:
- [ ] Ogni correzione con un commit dedicato che cita il suo TI-NN
- [ ] Test interessati rieseguiti e superati

Solo per l'ultima PR di una Change Request:
- [ ] Test della modifica aggiunti o aggiornati e superati
- [ ] Test di sistema eseguiti con ExTester
- [ ] Regressione: intera suite rieseguita (unità, integrazione, sistema) e confrontata con la versione accettata precedente
- [ ] Nessuna regressione aperta

<!-- Esiti, casi di test aggiunti (UT-NN, IT-NN, TC_NN) ed eventuali incident registrati. -->

## Incident

<!-- Una riga per ogni test completo fallito, qualunque sia la causa; altrimenti scrivere "nessuno".
Causa: difetto del sistema, errore nel test o problema d'ambiente.
Esito: corretto nel commit <hash>, difetto noto della CR-0N, test corretto, ambiente sistemato. -->

| ID | Test | Risultato atteso | Risultato ottenuto | Causa | Esito |
|---|---|---|---|---|---|
| TI-NN | UT-NN / IT-NN / TC_NN |  |  |  |  |

## Documentazione

- [ ] Nessun aggiornamento necessario
- [ ] Da aggiornare: <!-- titolo del documento e sezione -->

## Controlli finali

- [ ] Commit con il riferimento finale (`Rif. CR-0N`, `Rif. TI-NN`, `Rif. #N`) come in `CONTRIBUTING.md`
- [ ] Nessuna chiave API o dato personale nel codice, nei test o nei log
- [ ] Nessun file generato nel commit (`dist/`, `.vsix`, `coverage/`)
