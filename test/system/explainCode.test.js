// Test di sistema del comando Explain Code (TC_21…TC_41, TC_60, TC_71…TC_73, TC_90…TC_98, TC_104, TC_105).
const assert = require('assert');
const { openai, compatibile, ollama, RISPOSTE_OPENAI, RISPOSTE_OLLAMA, codiceDaSpiegare, gestoreOllama } = require('./stub/stubServizi');
const {
	C1, C2, C3, P1, SOMMA, PRODOTTO, RICHIESTE_CON_ERRORE, ATTESA_TENTATIVI, pausa, attendi, contenuto, prepara,
	esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche, titoliEditor, compilaConfigurazione, compilaProfilo, apriFile, seleziona,
	leggiDecorazioni, leggiColoriBordi, decorazioniAttese,
	testoRichiesta, codiceImportato, testiOllama, verificaSpiegazioneCompletata, spiegaEsempio,
	verificaContestoDocumentale, richiesteOllama,
} = require('./helpers');

/** Stato Base, con le variazioni date, e file aperto nell'editor. */
async function preparaBase({ file = 'esempio.js', conSimboli = true, ...variazioni } = {}) {
	await prepara({ configurazione: C1, profilo: P1, ...variazioni });
	await apriFile(file, { conSimboli });
}

/** L'unica richiesta a OpenAI il cui codice da spiegare inizia con il testo dato. */
const richiestaCon = (inizio) => {
	const trovate = openai.richieste.filter((r) => codiceDaSpiegare(r).startsWith(inizio));
	assert.strictEqual(trovate.length, 1, `Richieste con "${inizio}"`);
	return trovate[0];
};

suite('Explain Code', () => {
	test('TC_21 con una selezione spiega solo il testo selezionato', async () => {
		await preparaBase();
		await seleziona('return a + b;');

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: ['return a + b;'],
			recuperi: ['return a + b;'],
			decorazioni: decorazioniAttese(['  return a + b;']),
		});
	});

	test('TC_22 spiega le funzioni del documento', async () => {
		await preparaBase();

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata();
		verificaContestoDocumentale(false);
		assert.deepStrictEqual(openai.richieste.map(codiceImportato), ['', '']);
	});

	test('TC_23 senza funzioni, classi o metodi spiega l\'intero documento', async () => {
		await preparaBase({ file: 'istruzioni.js', conSimboli: false });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: [contenuto('istruzioni.js').trim()],
			recuperi: [contenuto('istruzioni.js')],
			decorazioni: decorazioniAttese(['console.log("inizio");']),
		});
	});

	test('TC_24 divide una classe in dichiarazione e metodo', async () => {
		await preparaBase({ file: 'classe.js' });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: [
				'class Contatore {\n  constructor() {\n    this.valore = 0;\n  }',
				'incrementa() {\n    this.valore += 1;\n  }',
			],
			recuperi: ['Contatore', 'incrementa'],
			decorazioni: decorazioniAttese(['class Contatore {', '  incrementa() {']),
		});
	});

	test('TC_25 include nella richiesta il codice della funzione importata usata', async () => {
		await preparaBase({ file: 'principale.js' });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: ['const { somma } = require("./esempio");', 'function calcola(a, b) {\n  return somma(a, b);\n}'],
			recuperi: ['somma', 'calcola'],
			decorazioni: decorazioniAttese(['const { somma } = require("./esempio");', 'function calcola(a, b) {']),
		});
		const importato = codiceImportato(richiestaCon('function calcola'));
		assert.ok(importato.includes(SOMMA), 'Codice di somma assente');
		assert.ok(!importato.includes('prodotto'), 'Codice di prodotto presente, ma non usato');
	});

	test('TC_26 ignora l\'import di un file assente', async () => {
		await preparaBase({ file: 'mancante.js' });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: ['const assente = require("./assente");', 'function usa() {\n  return assente;\n}'],
			recuperi: ['assente', 'usa'],
			decorazioni: decorazioniAttese(['const assente = require("./assente");', 'function usa() {']),
		});
		assert.strictEqual(codiceImportato(richiestaCon('function usa')), '');
	});

	test('TC_27 con il profilo azzerato spiega senza aprire il questionario', async () => {
		await preparaBase({ profilo: null });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({ profilo: {} });
		assert.deepStrictEqual(await titoliEditor(), ['esempio.js']);
		for (const richiesta of openai.richieste) {
			const profilo = testoRichiesta(richiesta).split('User profile:')[1].split('## Imported Code:')[0];
			assert.deepStrictEqual(profilo.trim().split('\n').map((riga) => riga.trim()), [
				'- experience: N/A', '- role: N/A', '- purpose: N/A', '- explanation style: N/A',
				'- languages: N/A', '- goal: N/A', '- tone: N/A',
			]);
		}
	});

	test('TC_28 include nella richiesta i documenti indicizzati', async () => {
		await preparaBase({ documenti: true });

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata();
		verificaContestoDocumentale(true);
	});

	test('TC_29 riusa le spiegazioni salvate in una sessione precedente', async () => {
		await preparaBase();
		await spiegaEsempio();
		await preparaBase({ conservaCache: true });
		openai.gestore = RISPOSTE_OPENAI['R-OA4'];

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({ codici: [] });
	});

	test('TC_30 una nuova esecuzione sostituisce le decorazioni, gestite poi da Toggle Decorations', async () => {
		await preparaBase();
		await spiegaEsempio();
		openai.ripristina();
		ollama.ripristina();

		await esegui('Explain Code');
		await verificaSpiegazioneCompletata({ codici: [] });
		await esegui('Toggle Decorations');

		await attendi(leggiDecorazioni, (elenco) => elenco.length === 0, 'Decorazioni ancora visibili');
	});

	test('TC_31 decora un secondo documento con le unità nelle stesse posizioni', async () => {
		await preparaBase();
		await spiegaEsempio();
		await apriFile('esempio2.js');

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: [
				SOMMA, PRODOTTO,
				'function media(a, b) {\n  return (a + b) / 2;\n}', 'function rapporto(a, b) {\n  return a / b;\n}',
			],
			recuperi: ['somma', 'prodotto', 'media', 'rapporto'],
			decorazioni: decorazioniAttese(['function media(a, b) {', 'function rapporto(a, b) {'], 3),
		});
	});

	test('TC_32 mostra una decorazione per ogni parte, con bordi di colore alternato', async () => {
		await preparaBase();
		openai.gestore = RISPOSTE_OPENAI['R-OA2'];

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			decorazioni: [
				{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1.1' },
				{ riga: '  return a + b;', spiegazione: 'Spiegazione di prova 1.2' },
				{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2.1' },
				{ riga: '  return a * b;', spiegazione: 'Spiegazione di prova 2.2' },
			],
		});
		const colori = await leggiColoriBordi();
		assert.strictEqual(colori.length, 4);
		assert.notStrictEqual(colori[0], colori[1]);
		assert.deepStrictEqual(colori, [colori[0], colori[1], colori[0], colori[1]]);
	});

	test('TC_33 dopo tre risposte senza parti spiegate salta l\'unità e lo notifica', async () => {
		await preparaBase();
		openai.gestore = RISPOSTE_OPENAI['R-OA3'];

		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		const notifiche = await leggiNotifiche();
		const errori = notifiche.filter((n) => n.tipo === 'error').map((n) => n.testo);
		assert.strictEqual(errori.length, 2, `Notifiche: ${JSON.stringify(notifiche)}`);
		assert.ok(errori.every((testo) => testo.startsWith('Error during Agent execution')));
		assert.ok(errori[0].includes('lines 1-3'), errori[0]);
		assert.ok(errori[1].includes('lines 5-7'), errori[1]);
		assert.ok(!notifiche.some((n) => n.testo.includes('No match found')));
		assert.deepStrictEqual(openai.richieste.map(codiceDaSpiegare),
			[SOMMA, SOMMA, SOMMA, PRODOTTO, PRODOTTO, PRODOTTO]);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	test('TC_34 avvisa se il testo spiegato non è nel codice', async () => {
		await preparaBase();
		openai.gestore = RISPOSTE_OPENAI['R-OA4'];

		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		const testi = (await leggiNotifiche()).map((n) => n.testo);
		const avvisi = testi.filter((testo) => testo.includes('No match found'));
		assert.strictEqual(avvisi.length, 2, `Notifiche: ${JSON.stringify(testi)}`);
		assert.ok(avvisi.every((testo) => testo.includes('const testoAssente = 42;')));
		assert.deepStrictEqual(testi.filter((testo) => !avvisi.includes(testo)), ['Starting Agent...', 'Task Completed!']);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	test('TC_35 non mostra il testo delle parti banali', async () => {
		await preparaBase();
		openai.gestore = RISPOSTE_OPENAI['R-OA5'];

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			decorazioni: [
				{ riga: 'function somma(a, b) {', spiegazione: '' },
				{ riga: 'function prodotto(a, b) {', spiegazione: '' },
			],
		});
	});

	test('TC_36 completa la spiegazione anche se il recupero dei documenti fallisce', async function () {
		// Due recuperi, ciascuno con tutti i tentativi del client degli embedding.
		this.timeout(2 * ATTESA_TENTATIVI + 90000);
		await preparaBase();
		ollama.gestore = RISPOSTE_OLLAMA['R-OL3'];

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			recuperi: ['somma', 'prodotto'].flatMap((nome) => Array(RICHIESTE_CON_ERRORE).fill(nome)),
			scadenza: 2 * ATTESA_TENTATIVI,
		});
		verificaContestoDocumentale(false);
	});

	test('TC_37 senza un editor attivo non ha effetto', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await esegui('Explain Code');
		await pausa(3000); // il comando non dà un segnale di fine: tempo per eventuali effetti

		assert.deepStrictEqual(await leggiNotifiche(), []);
		assert.deepStrictEqual(await titoliEditor(), []);
		assert.strictEqual(openai.richieste.length, 0);
		assert.strictEqual(ollama.richieste.length, 0);
	});

	test('TC_38 senza configurazione la richiede e poi prosegue', async () => {
		await preparaBase({ configurazione: null });

		await esegui('Explain Code');
		await attendi(titoliEditor, (titoli) => titoli.includes('TARS Configuration'), 'Pannello di configurazione non aperto');
		await compilaConfigurazione({ chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ notificheIniziali: ['Configuration saved!'] });
		for (const { intestazioni } of openai.richieste) {
			assert.strictEqual(intestazioni.authorization, 'Bearer sk-test-tars');
		}
	});

	test('TC_39 con un profilo mai salvato propone il questionario e poi prosegue', async () => {
		await preparaBase({ profilo: null, datiUtenteNuovi: true });

		await esegui('Explain Code');
		await attendi(titoliEditor, (titoli) => titoli.includes('Theory Of Mind Profiler'), 'Questionario non aperto');
		await compilaProfilo(P1);

		await verificaSpiegazioneCompletata({ notificheIniziali: ['Configuration saved successfully!'] });
	});

	test('TC_40 dopo tre risposte non conformi salta l\'unità ed elabora la successiva', async () => {
		await preparaBase();
		openai.gestore = (richiesta) => RISPOSTE_OPENAI[richiesta.numero <= 3 ? 'R-OA6' : 'R-OA1'](richiesta);

		await esegui('Explain Code');

		const errore = await attendiNotifica(/^Error during Agent execution/);
		assert.strictEqual(errore.tipo, 'error');
		assert.ok(errore.testo.includes('lines 1-3'), errore.testo);
		await attendiNotifica('Task Completed!');
		assert.strictEqual((await leggiNotifiche()).filter((n) => n.tipo === 'error').length, 1);
		assert.deepStrictEqual(openai.richieste.map(codiceDaSpiegare), [SOMMA, SOMMA, SOMMA, PRODOTTO]);
		assert.deepStrictEqual(await leggiDecorazioni(), decorazioniAttese(['function prodotto(a, b) {'], 4));
	});

	test('TC_41 notifica un errore del servizio OpenAI senza ripetere la richiesta', async () => {
		await preparaBase();
		await seleziona('return a + b;');
		openai.gestore = RISPOSTE_OPENAI['R-OA7'];

		await esegui('Explain Code');

		const errore = await attendiNotifica(/^Error during Agent execution/);
		assert.strictEqual(errore.tipo, 'error');
		assert.ok(errore.testo.includes('Invalid API key (stub)'), errore.testo);
		await pausa(3000); // tempo per un eventuale nuovo tentativo
		assert.strictEqual(openai.richieste.length, 1);
		assert.deepStrictEqual(testiOllama(), ['return a + b;']);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	test('TC_60 (CR-01) non riusa le spiegazioni salvate in una sessione precedente con un altro modello', async () => {
		await preparaBase({ configurazione: { ...C1, modello: 'gpt-4.1-mini' } });
		openai.gestore = RISPOSTE_OPENAI['R-OA2'];
		await esegui('Explain Code');
		await verificaSpiegazioneCompletata({
			modello: 'gpt-4.1-mini',
			decorazioni: [
				{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1.1' },
				{ riga: '  return a + b;', spiegazione: 'Spiegazione di prova 1.2' },
				{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2.1' },
				{ riga: '  return a * b;', spiegazione: 'Spiegazione di prova 2.2' },
			],
		});
		await preparaBase({ conservaCache: true }); // ricarica la finestra e configura C1 (gpt-4o)

		await esegui('Explain Code');

		// Due nuove richieste a gpt-4o e le sole spiegazioni nuove, nessuna di quelle in cache.
		await verificaSpiegazioneCompletata();
	});

	test('TC_71 (CR-03) dopo una risposta non conforme ripete la richiesta e completa la spiegazione', async () => {
		await preparaBase();
		openai.gestore = (richiesta) => RISPOSTE_OPENAI[richiesta.numero === 1 ? 'R-OA6' : 'R-OA1'](richiesta);

		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({
			codici: [SOMMA, SOMMA, PRODOTTO],
			decorazioni: decorazioniAttese(['function somma(a, b) {', 'function prodotto(a, b) {'], 2),
		});
	});

	/** Verifica che il comando si sia fermato con una sola notifica di errore, senza finestre né Task Completed!. */
	async function verificaComandoFermato(scadenza) {
		const errore = await attendiNotifica(/^Error during Agent execution/, scadenza);
		await pausa(3000); // tempo per altre notifiche o richieste
		const notifiche = await leggiNotifiche();
		assert.deepStrictEqual(notifiche.map((n) => n.tipo), ['info', 'error']);
		assert.strictEqual(notifiche[0].testo, 'Starting Agent...');
		return errore.testo;
	}

	test('TC_72 (CR-03) un errore del servizio ferma il comando; rilanciandolo si chiede solo la spiegazione mancante', async () => {
		await preparaBase();
		openai.gestore = (richiesta) => RISPOSTE_OPENAI[richiesta.numero === 2 ? 'R-OA7' : 'R-OA1'](richiesta);

		await esegui('Explain Code');

		const errore = await verificaComandoFermato();
		assert.ok(errore.includes('Invalid API key (stub)'), errore);
		assert.deepStrictEqual(openai.richieste.map(codiceDaSpiegare), [SOMMA, PRODOTTO]);
		assert.deepStrictEqual(await leggiDecorazioni(), decorazioniAttese(['function somma(a, b) {']));

		await cancellaNotifiche();
		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		assert.deepStrictEqual(openai.richieste.map(codiceDaSpiegare), [SOMMA, PRODOTTO, PRODOTTO]);
		assert.deepStrictEqual(await leggiDecorazioni(), [
			{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1' },
			{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 3' },
		]);
	});

	test('TC_73 (CR-03) con un servizio non raggiungibile si ferma alla prima unità', async () => {
		await preparaBase({ configurazione: { ...C2, indirizzo: 'http://localhost:8792/v1' } });

		await esegui('Explain Code');

		await verificaComandoFermato(60000);
		assert.deepStrictEqual(testiOllama(), ['somma']);
		assert.strictEqual(openai.richieste.length, 0);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	// CR-02: stato Base-OL, cioè lo stato Base con C3 (Ollama) al posto di C1.
	const preparaBaseOllama = (variazioni = {}) => preparaBase({ configurazione: C3, ...variazioni });
	const verificaOllama = (atteso = {}) => verificaSpiegazioneCompletata({ servizio: ollama, modello: C3.modello, ...atteso });
	const percorsiOllama = () => ollama.richieste.map((r) => r.percorso);

	test('TC_90 (CR-02) con Ollama non raggiungibile si ferma prima di inviare il codice', async () => {
		await preparaBaseOllama({ configurazione: { ...C3, indirizzo: 'http://localhost:11435' } });

		await esegui('Explain Code');

		const errore = await verificaComandoFermato();
		assert.ok(errore.includes('Ollama is not reachable at http://localhost:11435. Start Ollama and try again'), errore);
		assert.deepStrictEqual(testiOllama(), ['somma']);
		assert.deepStrictEqual(percorsiOllama(), ['/api/embed']);
		assert.strictEqual(openai.richieste.length, 0);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	/** TC_91 e TC_92: il modello configurato non è installato o non è utilizzabile. */
	async function verificaModelloRifiutato(modello, messaggio) {
		await preparaBaseOllama({ configurazione: { ...C3, modello } });

		await esegui('Explain Code');

		const errore = await verificaComandoFermato();
		assert.ok(errore.includes(messaggio), errore);
		assert.deepStrictEqual(testiOllama(), ['somma']);
		assert.deepStrictEqual(percorsiOllama(), ['/api/embed', '/api/tags'], 'nessuna spiegazione e nessun modello scaricato');
		assert.strictEqual(openai.richieste.length + compatibile.richieste.length, 0);
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	}

	test('TC_91 (CR-02) con un modello non installato si ferma e indica come installarlo', () => verificaModelloRifiutato(
		'modello-assente', 'The model modello-assente is not installed in Ollama. Run "ollama pull modello-assente" and try again'));

	test('TC_92 (CR-02) con un modello di embedding si ferma e chiede di sceglierne un altro', () => verificaModelloRifiutato(
		'modello-embedding', 'The model modello-embedding cannot be used for explanations. Choose another model'));

	test('TC_93 (CR-02) dopo tre risposte non conformi di Ollama salta l\'unità ed elabora la successiva', async () => {
		await preparaBaseOllama();
		ollama.gestore = gestoreOllama({ chat: (n) => (n <= 3 ? 'R-OC2' : 'R-OC1') });

		await esegui('Explain Code');

		const errore = await attendiNotifica(/^Error during Agent execution/);
		assert.ok(errore.testo.includes('lines 1-3'), errore.testo);
		await attendiNotifica('Task Completed!');
		assert.strictEqual((await leggiNotifiche()).filter((n) => n.tipo === 'error').length, 1);
		assert.deepStrictEqual(richiesteOllama('/api/chat').map(codiceDaSpiegare), [SOMMA, SOMMA, SOMMA, PRODOTTO]);
		assert.deepStrictEqual(percorsiOllama().filter((p) => p !== '/api/embed'),
			['/api/tags', '/api/chat', '/api/tags', '/api/chat', '/api/tags', '/api/chat', '/api/tags', '/api/chat']);
		assert.deepStrictEqual(await leggiDecorazioni(), decorazioniAttese(['function prodotto(a, b) {'], 4));
	});

	test('TC_94 (CR-02) dopo una risposta non conforme di Ollama ripete la richiesta e completa la spiegazione', async () => {
		await preparaBaseOllama();
		ollama.gestore = gestoreOllama({ chat: (n) => (n === 1 ? 'R-OC2' : 'R-OC1') });

		await esegui('Explain Code');

		await verificaOllama({
			codici: [SOMMA, SOMMA, PRODOTTO],
			decorazioni: decorazioniAttese(['function somma(a, b) {', 'function prodotto(a, b) {'], 2),
		});
	});

	test('TC_95 (CR-02) un\'unità con una parte non trovata non è salvata; rilanciando il comando è l\'unica richiesta', async () => {
		await preparaBaseOllama();
		ollama.gestore = gestoreOllama({ chat: (n) => (n === 1 ? 'R-OC3' : 'R-OC1') });

		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		const avvisi = (await leggiNotifiche()).map((n) => n.testo).filter((t) => t.includes('No match found'));
		assert.strictEqual(avvisi.length, 1);
		assert.ok(avvisi[0].includes('testo assente'), avvisi[0]);
		assert.deepStrictEqual(await leggiDecorazioni(), [
			{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1.1' },
			{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2' },
		]);

		await cancellaNotifiche();
		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		assert.ok(!(await leggiNotifiche()).some((n) => n.testo.includes('No match found')));
		assert.deepStrictEqual(richiesteOllama('/api/chat').map(codiceDaSpiegare), [SOMMA, PRODOTTO, SOMMA]);
		assert.deepStrictEqual(await leggiDecorazioni(), [
			{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 3' },
			{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2' },
		]);
	});

	test('TC_96 (CR-02) con rientri diversi decora tutte e sole le righe di ogni funzione', async () => {
		await preparaBaseOllama();
		ollama.gestore = gestoreOllama({ chat: () => 'R-OC4' });

		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		const decorazioni = await leggiDecorazioni();
		assert.deepStrictEqual(decorazioni.map((d) => d.riga),
			['function somma(a, b) {', '  return a + b;', '}', 'function prodotto(a, b) {', '  return a * b;', '}']);
		const spiegazione = (parti) => parti.map((d) => d.spiegazione).filter(Boolean).join(' ');
		assert.strictEqual(spiegazione(decorazioni.slice(0, 3)), 'Spiegazione di prova 1');
		assert.strictEqual(spiegazione(decorazioni.slice(3)), 'Spiegazione di prova 2');
		assert.ok(!(await leggiNotifiche()).some((n) => n.testo.includes('No match found')));
	});

	test('TC_97 (CR-02) non riusa le spiegazioni salvate con lo stesso nome di modello ma un altro servizio', async () => {
		await preparaBase({ configurazione: { ...C2, modello: C3.modello } });
		compatibile.gestore = RISPOSTE_OPENAI['R-OA2'];
		await esegui('Explain Code');
		await attendiNotifica('Task Completed!');
		await preparaBaseOllama({ conservaCache: true }); // ricarica la finestra e configura C3

		await esegui('Explain Code');

		await verificaOllama();
	});

	test('TC_98 (CR-02) riusa le spiegazioni di Ollama salvate in una sessione precedente, senza richieste a Ollama', async () => {
		await preparaBaseOllama();
		await esegui('Explain Code');
		await verificaOllama();
		await preparaBaseOllama({ conservaCache: true });
		ollama.gestore = gestoreOllama({ chat: () => 'R-OC3' });

		await esegui('Explain Code');

		await verificaOllama({ codici: [] });
	});

	test('TC_104 (CR-02) non riusa le spiegazioni ottenute con il ragionamento acceso se ora è spento', async () => {
		const configurazione = { ...C3, modello: 'modello-ragionante' };
		await preparaBaseOllama({ configurazione: { ...configurazione, ragionamento: true } });
		ollama.gestore = gestoreOllama({ tags: 'R-OT2' });
		await esegui('Explain Code');
		await verificaOllama({ modello: configurazione.modello, ragionamento: true });
		await preparaBaseOllama({ configurazione, conservaCache: true });
		ollama.gestore = gestoreOllama({ tags: 'R-OT2' });

		await esegui('Explain Code');

		await verificaOllama({ modello: configurazione.modello, ragionamento: false });
	});

	test('TC_105 (CR-02) con parti uguali in funzioni diverse ogni parentesi ha la spiegazione della sua funzione', async () => {
		await preparaBaseOllama();
		ollama.gestore = gestoreOllama({ chat: () => 'R-OC5' });

		await esegui('Explain Code');

		await attendiNotifica('Task Completed!');
		assert.deepStrictEqual(await leggiDecorazioni(), [
			{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1.1' },
			{ riga: '}', spiegazione: 'Spiegazione di prova 1.2' },
			{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2.1' },
			{ riga: '}', spiegazione: 'Spiegazione di prova 2.2' },
		]);
		assert.ok(!(await leggiNotifiche()).some((n) => n.testo.includes('No match found')));
	});
});
