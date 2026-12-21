// Test di integrazione del flusso di configurazione e profilazione (IT-07 – IT-12).
// Moduli reali: configureTarsCommand.js e tomCommand.js, con lo stato globale dell'estensione,
// fino all'uso di configurazione e profilo in explainCodeCommand.js e nell'agente. Sostituiti: la
// creazione dei pannelli Webview (il test invia i messaggi che il pannello reale invia al
// salvataggio), il modello OpenAI, gli embedding di Ollama e le notifiche.
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const h = require('./helpers');

const DOMANDE = Object.keys(h.PROFILO);

/** Messaggio inviato dal pannello di configurazione alla pressione di Save configuration. */
const messaggioConfigurazione = (modello, chiave) => ({
	type: 'modelConfig',
	value: { answers: [{ question: 'LLM', answer: modello }, { question: 'OpenAI API Key', answer: chiave }] },
});

/** Messaggio inviato dal questionario: solo le risposte selezionate, con la domanda come chiave. */
const messaggioProfilo = (risposte) => ({ type: 'saveConfig', value: risposte });

suite('Integrazione: configurazione e profilazione', () => {
	let contesto;
	let notifiche;
	let pannelli;
	let configureTarsCommand;
	let tomCommand;
	let explainCodeCommand;

	suiteSetup(() => h.salvaCacheEsistente());
	suiteTeardown(() => h.ripristinaCacheEsistente());

	setup(() => {
		h.eliminaCache();
		h.scaricaModuliTars();
		configureTarsCommand = h.carica('src/commands/configureTarsCommand.js');
		tomCommand = h.carica('src/commands/tomCommand.js');
		({ explainCodeCommand } = h.carica('src/commands/explainCodeCommand.js'));
		contesto = h.creaContestoFinto();
		notifiche = h.stubNotifiche();
		pannelli = h.stubPannelli(sinon, vscode);
	});

	teardown(async () => {
		sinon.restore();
		await h.chiudiEditor();
		h.eliminaCache();
		h.scaricaModuliTars();
	});

	/** Esegue Explain Code su spiegato.js senza attenderne la fine; l'esito è un errore o null. */
	async function avviaExplainCode() {
		h.stubEmbedding();
		const chiamate = h.stubModello();
		await h.apriFile('spiegato.js');
		const esito = explainCodeCommand(contesto).then(() => null, (errore) => errore);
		return { chiamate, esito };
	}

	test('IT-07 la configurazione salvata dal pannello è mostrata da Show Tars Config con la chiave nascosta e rimossa da Flush Tars Config', async () => {
		configureTarsCommand.configureTars(contesto);
		assert.strictEqual(pannelli.length, 1);
		assert.strictEqual(pannelli[0].argomenti[1], 'TARS Configuration');

		await pannelli[0].ricevi(messaggioConfigurazione('gpt-4.1', 'sk-test-pannello'));

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'),
			{ llmName: 'gpt-4.1', llmType: 'openai', apiKey: 'sk-test-pannello' });
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Configuration saved!']);
		const righe = await h.catturaConsole(() => configureTarsCommand.showConfig(contesto));
		assert.deepStrictEqual(righe.map((r) => r.testo), ['- LLM: gpt-4.1\n- Type: openai\n- OpenAI API: ******']);

		await configureTarsCommand.flushConfiguration(contesto);
		notifiche.info.resetHistory();
		configureTarsCommand.showConfig(contesto);

		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['No TARS configuration found']);
	});

	test('IT-08 il profilo salvato dal questionario è mostrato da Log User Mind e azzerato da Flush Tars State', async () => {
		tomCommand.runTomQuiz(contesto);
		assert.strictEqual(pannelli.length, 1);
		assert.strictEqual(pannelli[0].argomenti[1], 'Theory Of Mind Profiler');

		await pannelli[0].ricevi(messaggioProfilo(h.PROFILO));

		assert.deepStrictEqual(contesto.globalState.get('userMind'), h.PROFILO);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Configuration saved successfully!']);
		notifiche.info.resetHistory();
		tomCommand.showUserMentalState(contesto);
		const [riepilogo] = h.testiNotifiche(notifiche.info);
		for (const risposta of Object.values(h.PROFILO)) {
			assert.ok(riepilogo.includes(risposta), `il riepilogo contiene ${risposta}`);
		}

		tomCommand.flushUserMind(contesto);
		notifiche.info.resetHistory();
		tomCommand.showUserMentalState(contesto);

		assert.deepStrictEqual(contesto.globalState.get('userMind'), {});
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['No user profile found.']);
	});

	test('IT-09 Explain Code usa il modello e la chiave salvati dal pannello e il profilo del questionario, con N/A per le domande senza risposta', async () => {
		configureTarsCommand.configureTars(contesto);
		await pannelli[0].ricevi(messaggioConfigurazione('gpt-4o', 'sk-test-pannello'));
		tomCommand.runTomQuiz(contesto);
		// Risposte incomplete: il questionario salva solo le domande a cui si è risposto.
		await pannelli[1].ricevi(messaggioProfilo({
			[DOMANDE[0]]: 'Intermediate',
			[DOMANDE[1]]: 'Professional developer',
			[DOMANDE[6]]: 'Concise',
		}));
		const { chiamate, esito } = await avviaExplainCode();

		assert.strictEqual(await esito, null);
		assert.ok(chiamate.length > 0);
		for (const chiamata of chiamate) {
			assert.strictEqual(chiamata.modello.model, 'gpt-4o');
			assert.strictEqual(chiamata.modello.apiKey, 'sk-test-pannello');
			const campi = chiamata.profilo.split('\n').map((r) => r.trim());
			assert.deepStrictEqual(campi, [
				'User profile:',
				'- experience: Intermediate',
				'- role: Professional developer',
				'- purpose: N/A',
				'- explanation style: N/A',
				'- languages: N/A',
				'- goal: N/A',
				'- tone: Concise',
			]);
		}
	});

	test('IT-10 dopo Flush Tars State Explain Code non ripropone il questionario e usa il profilo con N/A in tutti i campi', async () => {
		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		await contesto.globalState.update('userMind', h.PROFILO);
		tomCommand.flushUserMind(contesto);
		const { chiamate, esito } = await avviaExplainCode();

		assert.strictEqual(await esito, null);
		assert.strictEqual(pannelli.length, 0, 'nessun questionario aperto');
		assert.ok(chiamate.length > 0);
		for (const chiamata of chiamate) {
			const campi = chiamata.profilo.split('\n').slice(1);
			assert.strictEqual(campi.length, 7);
			assert.ok(campi.every((c) => c.trim().endsWith(': N/A')));
		}
	});

	test('IT-11 senza configurazione Explain Code apre il pannello di configurazione e, dopo il salvataggio, prosegue con la configurazione salvata', async () => {
		await contesto.globalState.update('userMind', h.PROFILO);
		const { chiamate, esito } = await avviaExplainCode();

		await h.attendi(() => pannelli.length === 1);
		assert.strictEqual(pannelli[0].argomenti[1], 'TARS Configuration');
		await pannelli[0].ricevi(messaggioConfigurazione('gpt-4.1-mini', 'sk-test-tars'));

		const errore = await esito;
		assert.ifError(errore);
		assert.ok(chiamate.length > 0);
		assert.ok(chiamate.every((c) => c.modello.apiKey === 'sk-test-tars'));
	});

	test('IT-12 senza profilo Explain Code apre il questionario e, dopo il salvataggio, prosegue con il profilo salvato', async () => {
		await contesto.globalState.update('tarsConfiguration', h.CONFIGURAZIONE);
		const { chiamate, esito } = await avviaExplainCode();

		await h.attendi(() => pannelli.length === 1);
		assert.strictEqual(pannelli[0].argomenti[1], 'Theory Of Mind Profiler');
		await pannelli[0].ricevi(messaggioProfilo(h.PROFILO));

		const errore = await esito;
		assert.ifError(errore);
		assert.ok(chiamate.length > 0);
		assert.ok(chiamate.every((c) => c.profilo.includes('- experience: Beginner')));
	});
});
