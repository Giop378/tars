// Test di integrazione del flusso di attivazione dell'estensione (IT-29 – IT-33, IT-46 – IT-47).
// Modulo reale: extension.js caricato dai sorgenti, con tutti i moduli che importa. La registrazione
// dei comandi in VS Code è sostituita da uno stub che conserva i gestori: nell'istanza dei test
// l'estensione installata da dist/ registra già gli stessi comandi, e i test devono misurare la
// copertura sui sorgenti. I gestori sono quindi invocati direttamente, come farebbe VS Code.
// Sostituiti anche il modello OpenAI, gli embedding di Ollama, i pannelli Webview e le notifiche.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sinon = require('sinon');
const vscode = require('vscode');
const h = require('./helpers');

const MANIFESTO = JSON.parse(fs.readFileSync(path.join(h.RADICE, 'package.json'), 'utf-8'));
const COMANDI_MANIFESTO = MANIFESTO.contributes.commands.map((c) => c.command);

suite('Integrazione: attivazione dell\'estensione', () => {
	let contesto;
	let notifiche;
	let pannelli;
	let gestori;
	let registrazioni;
	let estensione;

	setup(() => {
		h.eliminaCache();
		h.scaricaModuliTars();
		estensione = h.carica('extension.js');
		contesto = h.creaContestoFinto();
		notifiche = h.stubNotifiche();
		pannelli = h.stubPannelli(sinon, vscode);
		gestori = new Map();
		registrazioni = sinon.stub(vscode.commands, 'registerCommand').callsFake((nome, gestore) => {
			gestori.set(nome, gestore);
			return { nome, dispose() {} };
		});
	});

	teardown(async () => {
		sinon.restore();
		await h.chiudiEditor();
		h.eliminaCache();
		h.scaricaModuliTars();
	});

	/** Invoca il gestore registrato per un comando, come farebbe VS Code. */
	const esegui = (nome) => gestori.get(nome)();

	test('IT-29 activate registra i dodici comandi del manifesto e li aggiunge alle sottoscrizioni; deactivate non ha effetti', () => {
		estensione.activate(contesto);

		assert.strictEqual(registrazioni.callCount, 12);
		assert.deepStrictEqual([...gestori.keys()].sort(), [...COMANDI_MANIFESTO].sort());
		assert.deepStrictEqual(contesto.subscriptions.map((s) => s.nome), [...gestori.keys()]);
		assert.strictEqual(estensione.deactivate(), undefined);
	});

	test('IT-30 i comandi di configurazione, profilazione e aiuto salvano, mostrano e azzerano i dati nello stato globale', async () => {
		estensione.activate(contesto);

		esegui('tars.configure-tars');
		await pannelli[0].ricevi({
			type: 'modelConfig',
			value: { answers: [{ question: 'LLM', answer: 'gpt-4o' }, { question: 'OpenAI API Key', answer: 'sk-test-comando' }] },
		});
		notifiche.info.resetHistory();
		await esegui('tars.show-tars-config');
		assert.ok(h.testiNotifiche(notifiche.info)[0].includes('- LLM: gpt-4o'));
		await esegui('tars.flush-tars-config');
		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);

		esegui('tars.tom');
		await pannelli[1].ricevi({ type: 'saveConfig', value: h.PROFILO });
		assert.deepStrictEqual(contesto.globalState.get('userMind'), h.PROFILO);
		notifiche.info.resetHistory();
		esegui('tars.logUserMind');
		assert.ok(h.testiNotifiche(notifiche.info)[0].includes('Beginner'));
		esegui('tars.flush');
		assert.deepStrictEqual(contesto.globalState.get('userMind'), {});

		notifiche.info.resetHistory();
		esegui('tars.help-command');
		assert.ok(h.testiNotifiche(notifiche.info)[0].includes('Tars Help'));
		assert.deepStrictEqual(pannelli.map((p) => p.argomenti[1]), ['TARS Configuration', 'Theory Of Mind Profiler']);
	});

	test('IT-31 Explain Code spiega il documento attivo e al termine mostra Task Completed!; Toggle Decorations nasconde le spiegazioni', async () => {
		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		await contesto.globalState.update('userMind', h.PROFILO);
		h.stubEmbedding();
		const chiamate = h.stubModello();
		const decorazioni = h.osservaDecorazioni(await h.apriFile('spiegato.js'));
		estensione.activate(contesto);

		await esegui('tars.explain-code');

		assert.strictEqual(chiamate.length, 5);
		const informazioni = h.testiNotifiche(notifiche.info);
		assert.strictEqual(informazioni[0], 'Starting Agent...');
		assert.strictEqual(informazioni[informazioni.length - 1], 'Task Completed!');
		assert.strictEqual(decorazioni.visibili().length, 5);

		esegui('tars.toggle-decorations');

		assert.deepStrictEqual(decorazioni.visibili(), []);
	});

	test('IT-32 Index Project, Index Retrieve e Flush DB operano sullo stesso archivio dei documenti', async () => {
		const cartella = h.cartellaTemporanea();
		try {
			h.scriviPdf(path.join(cartella, 'manuale.pdf'));
			h.impostaCartellaDiLavoro(cartella);
			const { documenti, query } = h.stubEmbedding();
			const { retrieve } = h.carica('src/vectorDB/vectorRetriever.js');
			estensione.activate(contesto);

			await esegui('tars.index-project');
			assert.ok(documenti.calledOnce);
			assert.ok(h.testiNotifiche(notifiche.info).includes('Project Completely Indexed'));

			const recuperati = await esegui('tars.retrieve');
			assert.ok(query.calledOnceWithExactly('crea_area_assistenza'));
			assert.strictEqual(recuperati.length, 3, 'Index Retrieve interroga l\'archivio popolato da Index Project');

			esegui('tars.flushDB');
			assert.deepStrictEqual(await retrieve('calcolaSconto'), [], 'Flush DB svuota l\'archivio');
			await esegui('tars.index-project');
			assert.strictEqual((await retrieve('calcolaSconto')).length, 3, 'dopo Flush DB l\'archivio è ancora utilizzabile');
		} finally {
			fs.rmSync(cartella, { recursive: true, force: true });
		}
	});

	test('IT-33 senza un editor attivo il comando Explain Code non mostra Task Completed!', async () => {
		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		await contesto.globalState.update('userMind', h.PROFILO);
		const { query } = h.stubEmbedding();
		const chiamate = h.stubModello();
		sinon.replaceGetter(vscode.window, 'activeTextEditor', () => undefined);
		estensione.activate(contesto);

		await esegui('tars.explain-code');

		assert.strictEqual(chiamate.length, 0);
		assert.strictEqual(query.callCount, 0);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), []);
	});

	/** Attiva l'estensione ed esegue il comando Explain Code su spiegato.js con il modello indicato. */
	async function spiegaCon(risponditore) {
		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		await contesto.globalState.update('userMind', h.PROFILO);
		h.stubEmbedding();
		h.stubModello(risponditore);
		h.osservaDecorazioni(await h.apriFile('spiegato.js'));
		estensione.activate(contesto);
		await esegui('tars.explain-code');
	}

	test('IT-46 (CR-03) dopo un errore del servizio il comando Explain Code non mostra Task Completed!', async () => {
		await spiegaCon(() => new Error('Invalid API key (stub)'));

		assert.strictEqual(notifiche.errore.callCount, 1);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Starting Agent...']);
	});

	test('IT-47 (CR-03) se è stata saltata solo un\'unità il comando Explain Code mostra Task Completed!', async () => {
		await spiegaCon((codice, n) => (n < 3 ? undefined : h.spiegaPrimaRiga(codice)));

		assert.strictEqual(notifiche.errore.callCount, 1);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Starting Agent...', 'Task Completed!']);
	});
});
