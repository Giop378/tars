// Test di integrazione del flusso di generazione e visualizzazione delle spiegazioni (IT-13 – IT-28,
// IT-34, IT-36 – IT-43, IT-50, IT-53 – IT-56, IT-58).
// Moduli reali: explainCodeCommand.js con agent.js e agentUtils.js, constructsRetriever.js (con il
// provider dei simboli reale dell'editor e la ricerca reale dei file importati nella cartella
// di lavoro), cache.js, extensionUtils.js, toggleDecorationsCommand.js, vectorRetriever.js e
// vectorStore.js. Sostituiti: il modello OpenAI, gli embedding di Ollama e le notifiche.
// Gli oracoli seguono la specifica di Explain Code nella Pre-Modification Test Specification.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sinon = require('sinon');
const vscode = require('vscode');
const { OutputParserException } = require('@langchain/core/output_parsers');
const h = require('./helpers');

// Unità di spiegato.js nell'ordine in cui le restituisce il provider dei simboli, con la riga
// (da 0) su cui inizia ciascuna e il codice inviato al modello.
const RIGHE_SPIEGATO = fs.readFileSync(path.join(h.CARTELLA_DI_LAVORO, 'spiegato.js'), 'utf-8').split('\n');
const righe = (da, a) => RIGHE_SPIEGATO.slice(da, a + 1).join('\n').trim();
const UNITA = [
	{ nome: 'importato', riga: 1, codice: righe(1, 1) },
	{ nome: 'totaleCarrello', riga: 3, codice: righe(3, 9) },
	{ nome: 'Carrello', riga: 11, codice: righe(11, 11) },
	{ nome: '<unknown>', riga: 17, codice: righe(17, 17) },
	{ nome: 'aggiungi', riga: 12, codice: righe(12, 14) },
];
const VIOLA = 'rgba(128, 0, 255, 1)';
const GIALLO = 'rgb(255, 255, 112)';
const CODICE_SCONTO = 'function calcolaSconto(totale) {\n\tconst scontato = totale > 100 ? totale * 0.9 : totale;\n\treturn arrotonda(scontato);\n}';

/** Decorazioni attese con la risposta predefinita (la prima riga di ogni unità spiegata). */
const decorazioniAttese = () => UNITA
	.map((u, i) => ({
		riga: u.riga,
		testo: `Spiegazione di ${u.codice.split('\n')[0].trim()}`,
		colore: (i + 1) % 2 === 0 ? GIALLO : VIOLA,
	}))
	.sort((a, b) => a.riga - b.riga);

const rispostaNonConforme = () => new OutputParserException('Failed to parse. Text: "risposta non conforme"');

const senzaDocumento = (decorazioni) => decorazioni.map(({ riga, testo, colore }) => ({ riga, testo, colore }));

suite('Integrazione: generazione e visualizzazione delle spiegazioni (Explain Code)', () => {
	let contesto;
	let notifiche;
	let embedding;
	let pannelli;
	let explainCodeCommand;
	let extensionState;

	/** Carica i moduli di TARS dai sorgenti, ripartendo dallo stato iniziale. */
	function caricaModuli() {
		h.scaricaModuliTars();
		({ explainCodeCommand } = h.carica('src/commands/explainCodeCommand.js'));
		({ extensionState } = h.carica('src/utils/extensionUtils.js'));
	}

	setup(() => {
		h.eliminaCache();
		caricaModuli();
		contesto = h.creaContestoFinto({ tarsConfiguration: h.CONFIGURAZIONE, userMind: h.PROFILO });
		notifiche = h.stubNotifiche();
		embedding = h.stubEmbedding();
		pannelli = h.stubPannelli(sinon, vscode);
	});

	teardown(async () => {
		sinon.restore();
		await h.chiudiEditor();
		h.eliminaCache();
		h.scaricaModuliTars();
	});

	/** Apre spiegato.js e osserva le decorazioni mostrate su di esso. */
	async function apriSpiegato() {
		return h.osservaDecorazioni(await h.apriFile('spiegato.js'));
	}

	test('IT-13 senza un editor attivo Explain Code non contatta i servizi, non apre pannelli e non mostra notifiche', async () => {
		const chiamate = h.stubModello();
		const decorazioni = await apriSpiegato();
		decorazioni.nessunEditor();

		// Senza configurazione né profilo: con un editor attivo si aprirebbe un pannello.
		await explainCodeCommand(h.creaContestoFinto());

		assert.strictEqual(chiamate.length, 0);
		assert.strictEqual(embedding.query.callCount, 0);
		assert.strictEqual(pannelli.length, 0);
		assert.strictEqual(notifiche.info.callCount, 0);
		assert.strictEqual(notifiche.avviso.callCount, 0);
		assert.strictEqual(notifiche.errore.callCount, 0);
	});

	test('IT-14 su un file con funzioni, classi e metodi invia al modello configurato una richiesta per unità e decora ogni parte spiegata', async () => {
		const chiamate = h.stubModello();
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Starting Agent...']);
		// Una richiesta per unità, con il codice dell'unità, il profilo e senza contesto documentale.
		assert.deepStrictEqual(chiamate.map((c) => c.codice), UNITA.map((u) => u.codice));
		for (const chiamata of chiamate) {
			assert.strictEqual(chiamata.modello.model, h.CONFIGURAZIONE.llmName);
			assert.strictEqual(chiamata.modello.apiKey, h.CONFIGURAZIONE.apiKey);
			assert.ok(chiamata.profilo.includes('- experience: Beginner'));
			assert.ok(chiamata.profilo.includes('- tone: Friendly'));
			assert.strictEqual(chiamata.contesto, undefined);
		}
		// Il recupero documentale usa il nome di ogni unità come query.
		assert.deepStrictEqual(embedding.query.getCalls().map((c) => c.args[0]), UNITA.map((u) => u.nome));
		// Una decorazione per unità, con la spiegazione e il bordo di colore alternato.
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		assert.strictEqual(extensionState.decorations.length, UNITA.length);
		assert.ok(extensionState.visibleEditors.has(vscode.window.activeTextEditor));
		assert.strictEqual(notifiche.errore.callCount, 0);
	});

	test('IT-15 la richiesta di un\'unità contiene il codice delle sole funzioni importate che usa, letto dal file importato', async () => {
		const chiamate = h.stubModello();
		await apriSpiegato();

		await explainCodeCommand(contesto);

		const perUnita = Object.fromEntries(chiamate.map((c, i) => [UNITA[i].nome, c.codiceImportato]));
		assert.strictEqual(perUnita.totaleCarrello, CODICE_SCONTO);
		for (const nome of ['importato', 'Carrello', '<unknown>', 'aggiungi']) {
			assert.strictEqual(perUnita[nome], '', `nessun codice importato per ${nome}`);
		}
	});

	test('IT-16 con una selezione spiega solo il testo selezionato, usato anche come query del recupero', async () => {
		const chiamate = h.stubModello();
		const editorReale = await h.apriFile('spiegato.js');
		const decorazioni = h.osservaDecorazioni(editorReale);
		const riga = editorReale.document.lineAt(8);
		editorReale.selection = new vscode.Selection(8, riga.firstNonWhitespaceCharacterIndex, 8, riga.text.length);
		const selezionato = 'return importato.calcolaSconto(totale);';

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(chiamate.map((c) => c.codice), [selezionato]);
		assert.strictEqual(chiamate[0].codiceImportato, CODICE_SCONTO);
		assert.ok(embedding.query.calledOnceWithExactly(selezionato));
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), [
			{ riga: 8, testo: `Spiegazione di ${selezionato}`, colore: VIOLA },
		]);
	});

	test('IT-17 su un documento senza funzioni, classi o metodi spiega l\'intero documento come un\'unica unità', async () => {
		const chiamate = h.stubModello();
		const documento = await vscode.workspace.openTextDocument({
			content: 'Elenco delle attività\n- scrivere i test\n- eseguire la suite',
			language: 'plaintext',
		});
		const decorazioni = h.osservaDecorazioni(await vscode.window.showTextDocument(documento));

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(chiamate.map((c) => c.codice), [documento.getText()]);
		assert.deepStrictEqual(embedding.query.args, [[documento.getText()]], 'la documentazione è cercata con il testo del documento');
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), [
			{ riga: 0, testo: 'Spiegazione di Elenco delle attività', colore: VIOLA },
		]);
	});

	test('IT-18 dopo Index Project ogni richiesta contiene il contesto documentale recuperato dai PDF per la sua unità', async () => {
		// Tre documenti di un solo frammento per ciascuna delle due unità verificate.
		const documentazione = {
			totaleCarrello: [
				'Il carrello conserva i prezzi dei prodotti scelti.',
				'Il totale del carrello si ottiene sommando i prezzi.',
				'Un carrello vuoto ha totale zero.',
			],
			aggiungi: [
				'Il metodo aggiungi inserisce un prezzo in coda.',
				'Senza un prezzo aggiungi non modifica la lista.',
				'Dopo aggiungi la lista contiene un nuovo prezzo.',
			],
		};
		const cartella = h.cartellaTemporanea();
		try {
			Object.values(documentazione).flat().forEach((testo, i) => h.scriviPdf(path.join(cartella, `documento${i}.pdf`), [testo]));
			h.impostaCartellaDiLavoro(cartella);
			const { indexProjectCommand } = h.carica('src/commands/indexProjectDocumentsCommand.js');
			await indexProjectCommand({});
			const chiamate = h.stubModello();
			await apriSpiegato();

			await explainCodeCommand(contesto);

			assert.strictEqual(chiamate.length, UNITA.length);
			for (const chiamata of chiamate) {
				assert.ok(chiamata.contesto, 'ogni richiesta ha la sezione Documentation Context');
				assert.strictEqual(chiamata.contesto.split('\n\n\n').length, 3, 'tre frammenti separati da righe vuote');
			}
			for (const [nome, frammenti] of Object.entries(documentazione)) {
				const { contesto: ricevuto } = chiamate[UNITA.findIndex((u) => u.nome === nome)];
				assert.deepStrictEqual(ricevuto.split('\n\n\n').sort(), [...frammenti].sort(), `documentazione di ${nome}`);
			}
		} finally {
			fs.rmSync(cartella, { recursive: true, force: true });
		}
	});

	test('IT-19 se Ollama non risponde durante il recupero la spiegazione è completata senza contesto documentale e senza errori', async () => {
		embedding.query.rejects(new Error('connect ECONNREFUSED 127.0.0.1:11434'));
		const chiamate = h.stubModello();
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.strictEqual(embedding.query.callCount, UNITA.length);
		assert.strictEqual(chiamate.length, UNITA.length);
		assert.ok(chiamate.every((c) => c.contesto === undefined));
		assert.strictEqual(decorazioni.visibili().length, UNITA.length);
		assert.strictEqual(notifiche.errore.callCount, 0);
	});

	test('IT-20 dopo un riavvio le spiegazioni sono lette dalla cache su file, senza nuove richieste al modello', async () => {
		h.stubModello();
		await apriSpiegato();
		await explainCodeCommand(contesto);
		assert.strictEqual(Object.keys(h.leggiCache()).length, UNITA.length, 'una voce di cache per unità');
		// Riavvio: moduli ricaricati, la cache in memoria si ricostruisce dal file.
		sinon.restore();
		await h.chiudiEditor();
		caricaModuli();
		notifiche = h.stubNotifiche();
		embedding = h.stubEmbedding();
		const chiamate = h.stubModello(() => ({ results: [{ text: 'testo diverso', description: 'Non dalla cache' }] }));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, 0);
		assert.strictEqual(embedding.query.callCount, UNITA.length, 'il recupero avviene comunque per ogni unità');
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		assert.ok(!h.testiNotifiche(notifiche.info).some((t) => t.includes('No match found')));
	});

	test('IT-21 con un profilo diverso le spiegazioni in cache non sono riusate', async () => {
		const chiamate = h.stubModello();
		await apriSpiegato();
		await explainCodeCommand(contesto);
		await contesto.globalState.update('userMind', { ...h.PROFILO, 'What is your programming experience level?': 'Expert' });

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, 2 * UNITA.length);
		assert.ok(chiamate.slice(UNITA.length).every((c) => c.profilo.includes('- experience: Expert')));
		assert.strictEqual(Object.keys(h.leggiCache()).length, 2 * UNITA.length);
	});

	test('IT-22 una risposta con più parti decora ciascuna parte; le parti No exp non mostrano testo; una risposta vuota non decora nulla', async () => {
		h.stubModello((codice) => (codice.startsWith('function totaleCarrello') ? {
			results: [
				{ text: 'function totaleCarrello(prezzi) {', description: 'No exp' },
				{ text: 'for (const prezzo of prezzi) {\n\t\ttotale += prezzo;\n\t}', description: 'Somma i prezzi uno alla volta' },
				{ text: 'return importato.calcolaSconto(totale);', description: 'Applica lo sconto' },
			],
		} : { results: [] }));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), [
			{ riga: 3, testo: '', colore: VIOLA },
			// La descrizione è distribuita sulle tre righe del blocco.
			{ riga: 5, testo: 'Somma i', colore: GIALLO },
			{ riga: 6, testo: 'prezzi uno', colore: GIALLO },
			{ riga: 7, testo: 'alla volta', colore: GIALLO },
			{ riga: 8, testo: 'Applica lo sconto', colore: VIOLA },
		]);
		assert.ok(!h.testiNotifiche(notifiche.info).some((t) => t.includes('No match found')));
	});

	test('IT-23 una parte il cui testo non compare nel codice produce No match found e nessuna decorazione', async () => {
		h.stubModello(() => ({ results: [{ text: 'const inesistente = 42;', description: 'Testo inventato' }] }));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		const nessunRiscontro = h.testiNotifiche(notifiche.info).filter((t) => t.includes('No match found'));
		assert.strictEqual(nessunRiscontro.length, UNITA.length);
		assert.ok(nessunRiscontro.every((t) => t.includes('const inesistente = 42;')));
		assert.deepStrictEqual(decorazioni.visibili(), []);
		assert.strictEqual(extensionState.decorations.length, 0);
	});

	test('IT-24 un errore del servizio OpenAI è notificato con Error during Agent execution e gestito dal comando, senza decorazioni né spiegazioni in cache', async () => {
		const chiamate = h.stubModello(() => new Error('Invalid API key (stub)'));
		const editorReale = await h.apriFile('spiegato.js');
		const decorazioni = h.osservaDecorazioni(editorReale);
		editorReale.selection = new vscode.Selection(8, 1, 8, editorReale.document.lineAt(8).text.length);

		// L'eventuale eccezione del comando è conservata e verificata alla fine, dopo gli altri controlli.
		const eccezione = await explainCodeCommand(contesto).then(() => null, (errore) => errore);

		assert.strictEqual(chiamate.length, 1);
		const errori = h.testiNotifiche(notifiche.errore);
		assert.strictEqual(errori.length, 1);
		assert.ok(errori[0].startsWith('Error during Agent execution'));
		assert.ok(errori[0].includes('Invalid API key (stub)'));
		assert.deepStrictEqual(decorazioni.visibili(), []);
		assert.deepStrictEqual(h.leggiCache(), {}, 'nessuna spiegazione salvata in cache');
		assert.ifError(eccezione);
	});

	test('IT-25 un\'unità con la risposta sempre non conforme al formato riceve tre richieste, è saltata con una notifica e le altre sono spiegate', async () => {
		const chiamate = h.stubModello((codice, n) => (n < 3 ? rispostaNonConforme() : h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		const errori = h.testiNotifiche(notifiche.errore);
		assert.strictEqual(errori.length, 1);
		assert.ok(errori[0].startsWith('Error during Agent execution'));
		assert.ok(errori[0].includes('lines 2-2'), 'la notifica indica le righe dell\'unità saltata');
		const [saltata, ...altre] = UNITA.map((u) => u.codice);
		assert.deepStrictEqual(chiamate.map((c) => c.codice), [saltata, saltata, saltata, ...altre]);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()).map((d) => d.riga), [3, 11, 12, 17]);
	});

	test('IT-26 dopo Explain Code, Toggle Decorations nasconde le decorazioni e poi le mostra di nuovo', async () => {
		h.stubModello();
		const decorazioni = await apriSpiegato();
		const { toggleDecorations } = h.carica('src/commands/toggleDecorationsCommand.js');
		await explainCodeCommand(contesto);
		const mostrate = decorazioni.visibili();
		assert.deepStrictEqual(senzaDocumento(mostrate), decorazioniAttese());

		toggleDecorations(contesto);
		assert.deepStrictEqual(decorazioni.visibili(), []);
		assert.ok(!extensionState.visibleEditors.has(vscode.window.activeTextEditor));

		toggleDecorations(contesto);
		assert.deepStrictEqual(decorazioni.visibili(), mostrate);
		assert.ok(extensionState.visibleEditors.has(vscode.window.activeTextEditor));
	});

	test('IT-27 una nuova esecuzione sullo stesso documento sostituisce le decorazioni, che Toggle Decorations nasconde tutte', async () => {
		h.stubModello((codice, n) => ({
			results: [{ text: codice.split('\n')[0], description: n < UNITA.length ? 'Prima spiegazione' : 'Seconda spiegazione' }],
		}));
		const decorazioni = await apriSpiegato();
		const { toggleDecorations } = h.carica('src/commands/toggleDecorationsCommand.js');
		await explainCodeCommand(contesto);
		// Il profilo cambia perché la seconda esecuzione non usi la cache e produca spiegazioni nuove.
		await contesto.globalState.update('userMind', { ...h.PROFILO, 'What tone do you prefer from the assistant?': 'Professional' });

		await explainCodeCommand(contesto);

		const visibili = decorazioni.visibili();
		assert.deepStrictEqual(visibili.map((d) => d.riga), UNITA.map((u) => u.riga).sort((a, b) => a - b),
			'una sola decorazione per unità');
		assert.ok(visibili.every((d) => d.testo === 'Seconda spiegazione'), 'sono mostrate le nuove spiegazioni');
		toggleDecorations(contesto);
		assert.deepStrictEqual(decorazioni.visibili(), [], 'Toggle Decorations nasconde tutte le decorazioni');
	});

	test('IT-28 dopo la spiegazione di un documento, un altro documento con le unità nelle stesse posizioni viene decorato', async () => {
		h.stubModello();
		const decorazioni = await apriSpiegato();
		await explainCodeCommand(contesto);
		const copia = await vscode.workspace.openTextDocument({ content: RIGHE_SPIEGATO.join('\n'), language: 'javascript' });
		decorazioni.usa(await vscode.window.showTextDocument(copia));
		await h.attendiSimboli(copia);

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili(copia)), decorazioniAttese());
	});

	test('IT-34 con un altro documento attivo Toggle Decorations non vi mostra le spiegazioni del documento spiegato', async () => {
		h.stubModello();
		const decorazioni = await apriSpiegato();
		const { toggleDecorations } = h.carica('src/commands/toggleDecorationsCommand.js');
		await explainCodeCommand(contesto);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		toggleDecorations(contesto);
		assert.deepStrictEqual(decorazioni.visibili(), [], 'le spiegazioni sono nascoste');
		const altro = await h.apriFile('importato.js');
		decorazioni.usa(altro);

		toggleDecorations(contesto);

		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili(altro.document)), []);
		// Lo stato delle spiegazioni originali non è cambiato: sul loro documento il comando le mostra di nuovo.
		const spiegato = await h.apriFile('spiegato.js');
		decorazioni.usa(spiegato);
		toggleDecorations(contesto);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili(spiegato.document)), decorazioniAttese());
	});

	test('IT-36 nella stessa sessione, con il profilo invariato, le spiegazioni sono lette dalla cache in memoria', async () => {
		const chiamate = h.stubModello();
		const decorazioni = await apriSpiegato();
		await explainCodeCommand(contesto);
		assert.strictEqual(chiamate.length, UNITA.length);
		// Senza il file su disco le spiegazioni possono arrivare solo dalla memoria.
		h.eliminaCache();

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, UNITA.length, 'nessuna nuova richiesta al modello');
		assert.strictEqual(embedding.query.callCount, 2 * UNITA.length, 'il recupero avviene comunque per ogni unità');
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
	});

	test('IT-37 le parti di una risposta con testo vuoto o di soli spazi sono ignorate e le altre parti sono decorate', async () => {
		// Una sola parte ignorata per unità: se fosse contata, i colori delle parti decorate non si alternerebbero.
		const chiamate = h.stubModello((codice, n) => ({
			results: [
				{ text: n % 2 === 0 ? '' : ' \n\t', description: 'Parte senza testo' },
				...h.spiegaPrimaRiga(codice).results,
			],
		}));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, UNITA.length);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		assert.strictEqual(notifiche.errore.callCount, 0);
		assert.ok(!h.testiNotifiche(notifiche.info).some((t) => t.includes('No match found')));
	});

	test('IT-38 le parti non trovate nel codice sono segnalate e non alterano l\'alternanza dei colori delle altre', async () => {
		h.stubModello((codice) => ({
			results: [
				{ text: 'codice inesistente', description: 'Parte non trovata' },
				...h.spiegaPrimaRiga(codice).results,
			],
		}));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		const nonTrovate = h.testiNotifiche(notifiche.info).filter((t) => t.includes('No match found'));
		assert.strictEqual(nonTrovate.length, UNITA.length);
	});

	test('IT-39 (CR-01) con un altro modello le spiegazioni in cache non sono riusate; tornando al modello precedente sì', async () => {
		const chiamate = h.stubModello((codice, n) => ({
			results: [{ text: codice.split('\n')[0], description: n < UNITA.length ? 'Primo modello' : 'Secondo modello' }],
		}));
		const decorazioni = await apriSpiegato();
		await explainCodeCommand(contesto);
		await contesto.globalState.update('tarsConfiguration', { ...h.CONFIGURAZIONE, llmName: 'gpt-4o' });

		await explainCodeCommand(contesto);

		// Nuove richieste per tutte le unità, inviate al modello appena configurato.
		assert.deepStrictEqual(chiamate.slice(UNITA.length).map((c) => c.codice), UNITA.map((u) => u.codice));
		assert.ok(chiamate.slice(UNITA.length).every((c) => c.modello.model === 'gpt-4o'));
		assert.strictEqual(decorazioni.visibili().length, UNITA.length);
		assert.ok(decorazioni.visibili().every((d) => d.testo === 'Secondo modello'));

		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, 2 * UNITA.length, 'nessuna nuova richiesta con il modello precedente');
		assert.strictEqual(decorazioni.visibili().length, UNITA.length);
		assert.ok(decorazioni.visibili().every((d) => d.testo === 'Primo modello'));
	});

	test('IT-40 (CR-03) se dopo una risposta non conforme la successiva è valida, tutte le unità sono spiegate senza notifiche di errore', async () => {
		const chiamate = h.stubModello((codice, n) => (n === 0 ? rispostaNonConforme() : h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();

		assert.strictEqual(await explainCodeCommand(contesto), true);

		assert.strictEqual(chiamate.length, UNITA.length + 1);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
		assert.strictEqual(notifiche.errore.callCount, 0);
	});

	test('IT-41 (CR-03) un\'unità saltata non è salvata in cache e, rilanciando il comando, è l\'unica richiesta', async () => {
		const chiamate = h.stubModello((codice, n) => (n < 3 ? rispostaNonConforme() : h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();
		await explainCodeCommand(contesto);
		assert.strictEqual(Object.keys(h.leggiCache()).length, UNITA.length - 1);
		const richieste = chiamate.length;

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(chiamate.slice(richieste).map((c) => c.codice), [UNITA[0].codice]);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
	});

	test('IT-42 (CR-03) dopo un errore del servizio sulla seconda unità non partono altre richieste e la prima spiegazione resta nell\'editor e in cache', async () => {
		const chiamate = h.stubModello((codice, n) => (n === 1 ? new Error('Invalid API key (stub)') : h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();

		assert.strictEqual(await explainCodeCommand(contesto), false);

		assert.deepStrictEqual(chiamate.map((c) => c.codice), UNITA.slice(0, 2).map((u) => u.codice));
		const errori = h.testiNotifiche(notifiche.errore);
		assert.strictEqual(errori.length, 1);
		assert.ok(errori[0].includes('Invalid API key (stub)'));
		assert.deepStrictEqual(decorazioni.visibili().map((d) => d.riga), [UNITA[0].riga]);
		assert.deepStrictEqual(Object.values(h.leggiCache()), [h.spiegaPrimaRiga(UNITA[0].codice).results]);
	});

	test('IT-43 (CR-03) dopo il cambio di indirizzo, a parità di modello, le spiegazioni sono richieste di nuovo', async () => {
		const servizio = { llmName: 'modello-prova', llmType: 'openai-compatible', baseUrl: 'https://uno.example/v1' };
		await contesto.globalState.update('tarsConfiguration', servizio);
		await contesto.secrets.store('tarsApiKey', 'sk-test-compatibile');
		const chiamate = h.stubModello();
		await apriSpiegato();
		await explainCodeCommand(contesto);
		await contesto.globalState.update('tarsConfiguration', { ...servizio, baseUrl: 'https://due.example/v1' });

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, 2 * UNITA.length);
		assert.deepStrictEqual(chiamate.slice(UNITA.length).map((c) => c.codice), UNITA.map((u) => u.codice));
		assert.ok(chiamate.slice(UNITA.length).every((c) => c.modello.clientConfig.baseURL === 'https://due.example/v1'));
	});

	test('IT-50 (CR-03) un\'unità con un elenco di spiegazioni vuoto è saltata con una notifica e, rilanciando il comando, è l\'unica richiesta', async () => {
		const chiamate = h.stubModello((codice, n) => (n < 3 ? { results: [] } : h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();
		await explainCodeCommand(contesto);
		const errori = h.testiNotifiche(notifiche.errore);
		assert.strictEqual(errori.length, 1);
		assert.ok(errori[0].includes('lines 2-2'), 'la notifica indica le righe dell\'unità saltata');
		assert.strictEqual(Object.keys(h.leggiCache()).length, UNITA.length - 1);
		const richieste = chiamate.length;

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(chiamate.slice(richieste).map((c) => c.codice), [UNITA[0].codice]);
		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese());
	});

	test('IT-53 (CR-02, TI-34) un\'unità con una parte che non compare nel codice è decorata ma non salvata in cache e, rilanciando il comando, è l\'unica richiesta', async () => {
		const chiamate = h.stubModello((codice, n) => (n === 0
			? { results: [...h.spiegaPrimaRiga(codice).results, { text: 'codice inesistente', description: 'Parte non trovata' }] }
			: h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(senzaDocumento(decorazioni.visibili()), decorazioniAttese(), 'le parti trovate sono decorate');
		const nonTrovate = h.testiNotifiche(notifiche.info).filter((t) => t.includes('No match found'));
		assert.strictEqual(nonTrovate.length, 1);
		assert.strictEqual(Object.keys(h.leggiCache()).length, UNITA.length - 1, 'l\'unità non è salvata');
		const richieste = chiamate.length;

		await explainCodeCommand(contesto);

		assert.deepStrictEqual(chiamate.slice(richieste).map((c) => c.codice), [UNITA[0].codice]);
	});

	test('IT-54 (CR-02, TI-34) una risposta con spazi e a capo diversi dal codice o con una parte No exp è salvata in cache', async () => {
		const chiamate = h.stubModello((codice) => {
			const primaRiga = codice.split('\n')[0];
			return {
				results: [
					{ text: `  ${primaRiga.trim().replace(/ /g, '   ')}\n`, description: `Spiegazione di ${primaRiga.trim()}` },
					{ text: primaRiga, description: 'No exp' },
				],
			};
		});
		await apriSpiegato();

		await explainCodeCommand(contesto);
		assert.strictEqual(Object.keys(h.leggiCache()).length, UNITA.length);
		const richieste = chiamate.length;

		await explainCodeCommand(contesto);

		assert.strictEqual(chiamate.length, richieste, 'nessuna nuova richiesta');
	});

	test('IT-55 (CR-02, TI-35) se il testo del modello ha rientri diversi ogni unità è decorata su tutte e sole le sue righe', async () => {
		// per totaleCarrello il modello riporta tutto il codice, con otto spazi al posto di ogni tabulazione
		h.stubModello((codice) => (codice === UNITA[1].codice
			? { results: [{ text: codice.replace(/\t/g, '        '), description: 'Calcola il totale scontato' }] }
			: h.spiegaPrimaRiga(codice)));
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		const righeAttese = [1, 3, 4, 5, 6, 7, 8, 9, 11, 12, 17];
		assert.deepStrictEqual(decorazioni.visibili().map((d) => d.riga), righeAttese);
		assert.strictEqual(h.testiNotifiche(notifiche.info).filter((t) => t.includes('No match found')).length, 0);
	});

	test('IT-56 (CR-02) con Ollama non raggiungibile compare una sola notifica, nessuna richiesta di spiegazione parte e nulla è salvato', async () => {
		await contesto.globalState.update('tarsConfiguration', { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' });
		const verifica = sinon.stub(globalThis, 'fetch').rejects(new TypeError('fetch failed'));
		const chiamate = h.stubModello(h.spiegaPrimaRiga, { ollama: true });
		const decorazioni = await apriSpiegato();

		const esito = await explainCodeCommand(contesto).then((completato) => completato, (errore) => errore);

		assert.strictEqual(esito, false, 'il comando si ferma senza eccezioni');
		assert.strictEqual(chiamate.length, 0);
		assert.ok(verifica.calledOnce, 'nessun\'altra unità elaborata');
		const errori = h.testiNotifiche(notifiche.errore);
		assert.strictEqual(errori.length, 1);
		assert.ok(errori[0].includes('Ollama is not reachable at http://localhost:11434. Start Ollama and try again'));
		assert.deepStrictEqual(decorazioni.visibili(), []);
		assert.deepStrictEqual(h.leggiCache(), {});
	});

	test('IT-58 (CR-02, TI-37) se due unità hanno una parte con lo stesso testo, ciascuna mostra la propria spiegazione una sola volta', async () => {
		// totaleCarrello: prima riga, ciclo e parentesi finale; aggiungi: prima riga e parentesi finale
		const ciclo = righe(5, 7);
		h.stubModello((codice) => {
			const nome = UNITA.find((u) => u.codice === codice).nome;
			const parti = [{ text: codice.split('\n')[0], description: `Inizio di ${nome}` }];
			if (nome === 'totaleCarrello') parti.push({ text: ciclo, description: 'Somma i prezzi' });
			if (codice.endsWith('\n}') || codice.endsWith('\n\t}')) parti.push({ text: '}', description: `Fine di ${nome}` });
			return { results: parti };
		});
		const decorazioni = await apriSpiegato();

		await explainCodeCommand(contesto);

		const testi = decorazioni.visibili().filter((d) => d.testo).map((d) => [d.riga, d.testo]);
		assert.deepStrictEqual(testi, [
			[1, 'Inizio di importato'],
			[3, 'Inizio di totaleCarrello'],
			[5, 'Somma'], [6, 'i'], [7, 'prezzi'],
			[9, 'Fine di totaleCarrello'],
			[11, 'Inizio di Carrello'],
			[12, 'Inizio di aggiungi'],
			[14, 'Fine di aggiungi'],
			[17, 'Inizio di <unknown>'],
		]);
	});
});
