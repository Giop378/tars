// Test di integrazione del flusso di indicizzazione e recupero documentale (IT-01 – IT-06, IT-35).
// Moduli reali: indexProjectDocumentsCommand.js → vectorStore.js → embeddingsModel.js e
// vectorRetriever.js → vectorStore.js, con il caricamento reale dei PDF (DirectoryLoader, PDFLoader)
// e la suddivisione reale del testo. Sostituiti: il calcolo degli embedding di Ollama e le notifiche.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sinon = require('sinon');
const h = require('./helpers');

suite('Integrazione: indicizzazione e recupero documentale', () => {
	let cartella;
	let notifiche;
	let indexProjectCommand;
	let retrieve;
	let flushDB;

	setup(() => {
		// Moduli ricaricati: l'archivio dei documenti in memoria riparte vuoto.
		h.scaricaModuliTars();
		({ indexProjectCommand } = h.carica('src/commands/indexProjectDocumentsCommand.js'));
		({ retrieve } = h.carica('src/vectorDB/vectorRetriever.js'));
		({ flushDB } = h.carica('src/vectorDB/vectorStore.js'));
		cartella = h.cartellaTemporanea();
		h.impostaCartellaDiLavoro(cartella);
		notifiche = h.stubNotifiche();
	});

	teardown(() => {
		sinon.restore();
		flushDB();
		h.scaricaModuliTars();
		fs.rmSync(cartella, { recursive: true, force: true });
	});

	/** Cartella di lavoro con il manuale di prova in una sottocartella e un file non PDF. */
	function preparaCartellaConPdf() {
		fs.mkdirSync(path.join(cartella, 'docs'));
		h.scriviPdf(path.join(cartella, 'docs', 'manuale.pdf'));
		fs.writeFileSync(path.join(cartella, 'note.txt'), 'Questo file non è un PDF', 'utf-8');
	}

	test('IT-01 Index Project carica i PDF della cartella di lavoro, li divide in frammenti e li memorizza calcolandone gli embedding', async () => {
		preparaCartellaConPdf();
		const { documenti } = h.stubEmbedding();

		await indexProjectCommand({});

		assert.ok(documenti.calledOnce, 'gli embedding dei frammenti sono calcolati in una sola richiesta');
		const frammenti = documenti.firstCall.args[0];
		assert.ok(frammenti.length > 1, 'il testo del manuale (circa 800 caratteri) è diviso in più frammenti');
		for (const frammento of frammenti) {
			assert.ok(frammento.length > 0 && frammento.length <= 512, `frammento di ${frammento.length} caratteri`);
			assert.ok(!/\s{2,}/.test(frammento), 'gli spazi multipli sono ridotti a uno');
		}
		assert.ok(frammenti[0].startsWith('Manuale del modulo sconti'));
		assert.ok(frammenti.some((f) => f.includes('cinquanta euro')), 'anche la fine del testo è indicizzata');
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Project Completely Indexed']);
		assert.strictEqual(notifiche.errore.callCount, 0);
		assert.strictEqual(notifiche.avviso.callCount, 0);
	});

	test('IT-02 retrieve restituisce i tre frammenti indicizzati più simili alla query, con il PDF di origine', async () => {
		preparaCartellaConPdf();
		h.scriviPdf(path.join(cartella, 'promozioni.pdf'), ['Lo sconto di benvenuto vale per il primo acquisto.']);
		h.scriviPdf(path.join(cartella, 'consegne.pdf'), ['Le spedizioni internazionali richiedono dieci giorni.']);
		const { documenti, query } = h.stubEmbedding();
		await indexProjectCommand({});
		const frammenti = documenti.firstCall.args[0];
		const pertinenti = frammenti.filter((f) => f.toLowerCase().includes('sconto'));
		assert.strictEqual(pertinenti.length, 3);
		assert.ok(frammenti.length > pertinenti.length, 'sono indicizzati anche frammenti non pertinenti');

		const risultati = await retrieve('calcolaSconto');

		assert.ok(query.calledOnceWithExactly('calcolaSconto'));
		assert.deepStrictEqual(risultati.map(([d]) => d.pageContent).sort(), [...pertinenti].sort());
		// Il frammento che parla solo di sconti è il più simile; gli altri due vengono dal manuale.
		const manuale = path.join(cartella, 'docs', 'manuale.pdf');
		assert.deepStrictEqual(risultati.map(([d]) => d.metadata.source), [path.join(cartella, 'promozioni.pdf'), manuale, manuale]);
		const punteggi = risultati.map(([, p]) => p);
		assert.ok(punteggi.every(Number.isFinite), 'ogni frammento ha un punteggio numerico');
		assert.deepStrictEqual(punteggi, [...punteggi].sort((a, b) => b - a));
	});

	test('IT-03 senza PDF nella cartella di lavoro Index Project avvisa e non contatta Ollama; l\'archivio resta vuoto', async () => {
		fs.writeFileSync(path.join(cartella, 'note.txt'), 'Questo file non è un PDF', 'utf-8');
		const { documenti } = h.stubEmbedding();

		await indexProjectCommand({});

		assert.deepStrictEqual(h.testiNotifiche(notifiche.avviso), ['No PDF documents found.']);
		assert.strictEqual(documenti.callCount, 0);
		assert.strictEqual(notifiche.info.callCount, 0);
		assert.deepStrictEqual(await retrieve('calcolaSconto'), []);
	});

	test('IT-04 con Ollama non raggiungibile Index Project notifica l\'errore, non conferma l\'indicizzazione e non popola l\'archivio', async () => {
		preparaCartellaConPdf();
		const { documenti, query } = h.stubEmbedding({ errore: new Error('connect ECONNREFUSED 127.0.0.1:11434') });

		await indexProjectCommand({});

		assert.ok(documenti.calledOnce);
		assert.strictEqual(notifiche.errore.callCount, 1);
		// VS Code mostra solo un testo: con un oggetto Error la notifica non comparirebbe.
		const [messaggio] = notifiche.errore.firstCall.args;
		assert.strictEqual(typeof messaggio, 'string');
		assert.ok(messaggio.includes('ECONNREFUSED'));
		assert.ok(!h.testiNotifiche(notifiche.info).includes('Project Completely Indexed'),
			'dopo un errore non compare la conferma dell\'indicizzazione');
		// Ollama torna raggiungibile: l'archivio è vuoto.
		query.resetBehavior();
		query.callsFake(async (testo) => h.vettore(testo));
		assert.deepStrictEqual(await retrieve('calcolaSconto'), []);
	});

	test('IT-05 dopo flushDB i frammenti indicizzati non sono più recuperati e l\'archivio accetta nuovi documenti', async () => {
		preparaCartellaConPdf();
		h.stubEmbedding();
		await indexProjectCommand({});
		assert.strictEqual((await retrieve('calcolaSconto')).length, 3);

		flushDB();

		assert.deepStrictEqual(await retrieve('calcolaSconto'), []);
		// retrieve restituisce [] anche in caso di errore: una nuova indicizzazione dimostra che l'archivio
		// è vuoto e ancora utilizzabile, senza i frammenti precedenti.
		fs.rmSync(path.join(cartella, 'docs', 'manuale.pdf'));
		h.scriviPdf(path.join(cartella, 'consegne.pdf'), ['Le spedizioni internazionali richiedono dieci giorni.']);
		await indexProjectCommand({});
		assert.deepStrictEqual((await retrieve('spedizioni')).map(([d]) => d.pageContent), ['Le spedizioni internazionali richiedono dieci giorni.']);
	});

	test('IT-06 se Ollama non risponde durante il recupero, retrieve restituisce un insieme vuoto senza notifiche', async () => {
		preparaCartellaConPdf();
		const { query } = h.stubEmbedding();
		await indexProjectCommand({});
		notifiche.info.resetHistory();
		query.rejects(new Error('connect ECONNREFUSED 127.0.0.1:11434'));

		let risultati;
		const righe = await h.catturaConsole(async () => {
			risultati = await retrieve('calcolaSconto');
		});

		assert.deepStrictEqual(risultati, []);
		assert.ok(righe.some((r) => r.metodo === 'error' && r.testo.includes('Failed to retrieve documents')));
		assert.strictEqual(notifiche.errore.callCount, 0);
		assert.strictEqual(notifiche.info.callCount, 0);
	});

	test('IT-35 una nuova indicizzazione con l\'archivio già popolato rende disponibili i nuovi documenti e mantiene i precedenti', async () => {
		preparaCartellaConPdf();
		const { documenti } = h.stubEmbedding();
		await indexProjectCommand({});
		// Senza il primo PDF nella cartella, i suoi frammenti possono venire solo dall'archivio già popolato.
		fs.rmSync(path.join(cartella, 'docs', 'manuale.pdf'));
		h.scriviPdf(path.join(cartella, 'consegne.pdf'), ['Le spedizioni internazionali richiedono dieci giorni.']);

		await indexProjectCommand({});

		assert.strictEqual(documenti.callCount, 2);
		assert.deepStrictEqual(documenti.secondCall.args[0], ['Le spedizioni internazionali richiedono dieci giorni.']);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Project Completely Indexed', 'Project Completely Indexed']);
		assert.strictEqual(notifiche.errore.callCount, 0);
		const [[nuovo]] = await retrieve('spedizioni');
		assert.strictEqual(nuovo.metadata.source, path.join(cartella, 'consegne.pdf'));
		const [[precedente]] = await retrieve('calcolaSconto');
		assert.ok(precedente.pageContent.includes('calcolaSconto applica uno sconto'));
	});
});
