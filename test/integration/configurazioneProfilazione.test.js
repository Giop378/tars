// Test di integrazione del flusso di configurazione e profilazione (IT-07 – IT-12, IT-44 – IT-45, IT-48 – IT-49, IT-51 – IT-52, IT-57).
// Moduli reali: configureTarsCommand.js e tomCommand.js, con lo stato globale dell'estensione,
// fino all'uso di configurazione e profilo in explainCodeCommand.js e nell'agente. Sostituiti: la
// creazione dei pannelli Webview (il test invia i messaggi che il pannello reale invia al
// salvataggio o alla richiesta dell'elenco dei modelli), il modello OpenAI, la richiesta dell'elenco al
// servizio, gli embedding di Ollama e le notifiche. Per Ollama (CR-02) sono sostituiti anche il suo modello e
// la richiesta dei modelli installati.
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
		h.osservaDecorazioni(await h.apriFile('spiegato.js'));
		const esito = explainCodeCommand(contesto).then(() => null, (errore) => errore);
		return { chiamate, esito };
	}

	test('IT-07 la configurazione salvata dal pannello è mostrata da Show Tars Config con la chiave nascosta e rimossa da Flush Tars Config', async () => {
		configureTarsCommand.configureTars(contesto);
		assert.strictEqual(pannelli.length, 1);
		assert.strictEqual(pannelli[0].argomenti[1], 'TARS Configuration');

		await pannelli[0].ricevi(messaggioConfigurazione('gpt-4.1', 'sk-test-pannello'));

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'),
			{ llmName: 'gpt-4.1', llmType: 'openai' }, 'la chiave non è nello stato globale');
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['Configuration saved!']);
		notifiche.info.resetHistory();
		await configureTarsCommand.showConfig(contesto);
		assert.deepStrictEqual(h.testiNotifiche(notifiche.info), ['- LLM: gpt-4.1\n- Type: openai\n- OpenAI API: ******']);

		await configureTarsCommand.flushConfiguration(contesto);
		notifiche.info.resetHistory();
		await configureTarsCommand.showConfig(contesto);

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
			[DOMANDE[1]]: 'Senior Developer',
			[DOMANDE[6]]: 'Professional',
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
				'- role: Senior Developer',
				'- purpose: N/A',
				'- explanation style: N/A',
				'- languages: N/A',
				'- goal: N/A',
				'- tone: Professional',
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

	test('IT-44 (CR-03) Explain Code usa l\'indirizzo, il modello e la chiave di un servizio compatibile salvati dal pannello', async () => {
		await contesto.globalState.update('userMind', h.PROFILO);
		configureTarsCommand.configureTars(contesto);
		await pannelli[0].ricevi({
			type: 'modelConfig',
			value: {
				answers: [
					{ question: 'LLM', answer: 'modello-prova' },
					{ question: 'Base URL', answer: 'https://servizio.example/v1' },
					{ question: 'API Key', answer: 'sk-test-compatibile' },
				],
			},
		});
		const { chiamate, esito } = await avviaExplainCode();

		assert.strictEqual(await esito, null);
		assert.ok(chiamate.length > 0);
		for (const { modello } of chiamate) {
			assert.strictEqual(modello.clientConfig.baseURL, 'https://servizio.example/v1');
			assert.strictEqual(modello.model, 'modello-prova');
			assert.strictEqual(modello.apiKey, 'sk-test-compatibile');
		}
	});

	test('IT-45 (CR-03) con una chiave salvata in chiaro Explain Code funziona senza riaprire il pannello e sposta la chiave nell\'archivio protetto', async () => {
		const { llmName, llmType, apiKey } = h.CONFIGURAZIONE;
		await contesto.globalState.update('tarsConfiguration', { llmName, llmType, apiKey });
		await contesto.globalState.update('userMind', h.PROFILO);
		const { chiamate, esito } = await avviaExplainCode();

		assert.strictEqual(await esito, null);
		assert.strictEqual(pannelli.length, 0, 'nessun pannello aperto');
		assert.ok(chiamate.length > 0);
		assert.ok(chiamate.every((c) => c.modello.apiKey === apiKey));
		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), { llmName, llmType });
		assert.strictEqual(await contesto.secrets.get('tarsApiKey'), apiKey);
	});

	/** Chiede l'elenco dei modelli dal pannello; il servizio risponde con `modelli`. */
	async function chiediElenco(valore, modelli) {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ data: modelli }));
		configureTarsCommand.configureTars(contesto);
		await pannelli[0].ricevi({ type: 'listModels', value: { requestId: 1, ...valore } });
		assert.ok(richiesta.calledOnce);
		const [indirizzo, { headers }] = richiesta.firstCall.args;
		return { indirizzo, autorizzazione: headers.Authorization };
	}

	test('IT-48 (CR-03) l\'elenco dei modelli chiesto dal pannello con OpenAI arriva da OpenAI, con la chiave inserita', async () => {
		const richiesta = await chiediElenco({ baseUrl: null, apiKey: 'sk-test-pannello' }, [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }]);

		assert.deepStrictEqual(richiesta, { indirizzo: 'https://api.openai.com/v1/models', autorizzazione: 'Bearer sk-test-pannello' });
		assert.deepStrictEqual(pannelli[0].inviati, [{ type: 'models', requestId: 1, models: ['gpt-4o', 'gpt-6-luna'] }]);
	});

	test('IT-49 (CR-03) l\'elenco dei modelli chiesto con un servizio compatibile arriva dal suo indirizzo, senza i modelli non adatti', async () => {
		const richiesta = await chiediElenco({ baseUrl: 'https://servizio.example/v1', apiKey: 'sk-test-compatibile' },
			[{ id: 'modello-prova' }, { id: 'modello-audio', capabilities: { function_calling: false } }]);

		assert.deepStrictEqual(richiesta, { indirizzo: 'https://servizio.example/v1/models', autorizzazione: 'Bearer sk-test-compatibile' });
		assert.deepStrictEqual(pannelli[0].inviati, [{ type: 'models', requestId: 1, models: ['modello-prova'] }]);
	});

	/** Sostituisce la richiesta dei modelli installati in Ollama (GET /api/tags). */
	const stubModelliOllama = (...models) => sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ models }));

	test('IT-51 (CR-02) Explain Code usa indirizzo e modello di Ollama salvati dal pannello, senza chiave, e la chiave precedente è cancellata', async () => {
		await contesto.globalState.update('tarsConfiguration', { llmName: 'modello-prova', llmType: 'openai-compatible', baseUrl: 'https://servizio.example/v1' });
		await contesto.secrets.store('tarsApiKey', 'sk-test-compatibile');
		await contesto.globalState.update('userMind', h.PROFILO);
		configureTarsCommand.configureTars(contesto);
		await pannelli[0].ricevi({
			type: 'modelConfig',
			value: {
				answers: [
					{ question: 'LLM', answer: 'modello-locale' },
					{ question: 'Base URL', answer: 'http://localhost:11434' },
					{ question: 'Service', answer: 'Ollama' },
				],
			},
		});
		const richiesta = stubModelliOllama({ name: 'modello-locale:latest', capabilities: ['completion'] });
		h.stubEmbedding();
		const chiamate = h.stubModello(h.spiegaPrimaRiga, { ollama: true });
		h.osservaDecorazioni(await h.apriFile('spiegato.js'));

		assert.strictEqual(await explainCodeCommand(contesto).then(() => null, (errore) => errore), null);
		assert.ok(chiamate.length > 0);
		for (const { modello } of chiamate) {
			assert.strictEqual(modello.baseUrl, 'http://localhost:11434');
			assert.strictEqual(modello.model, 'modello-locale');
		}
		assert.strictEqual(richiesta.callCount, chiamate.length, 'una verifica prima di ogni richiesta');
		assert.ok(richiesta.args.every(([indirizzo, opzioni]) => indirizzo === 'http://localhost:11434/api/tags' && !opzioni.headers?.Authorization));
		assert.strictEqual(await contesto.secrets.get('tarsApiKey'), undefined);
	});

	test('IT-52 (CR-02) l\'elenco dei modelli chiesto con Ollama arriva da Ollama, senza chiave e senza modelli di embedding e remoti', async () => {
		const richiesta = stubModelliOllama(
			{ name: 'modello-locale:latest', capabilities: ['completion'] },
			{ name: 'modello-embedding:latest', capabilities: ['embedding'] },
			{ name: 'modello-remoto:latest', remote_host: 'https://ollama.com:443', capabilities: ['completion'] },
		);
		configureTarsCommand.configureTars(contesto);
		await pannelli[0].ricevi({ type: 'listModels', value: { requestId: 1, service: 'Ollama', baseUrl: 'http://localhost:11434' } });

		assert.ok(richiesta.calledOnce);
		assert.strictEqual(richiesta.firstCall.args[0], 'http://localhost:11434/api/tags');
		assert.ok(!richiesta.firstCall.args[1].headers?.Authorization);
		assert.deepStrictEqual(pannelli[0].inviati, [{ type: 'models', requestId: 1, models: ['modello-locale:latest'] }]);
	});

	test('IT-57 (CR-02) la scelta sul ragionamento fatta nel pannello arriva nelle richieste di spiegazione a Ollama', async () => {
		await contesto.globalState.update('userMind', h.PROFILO);
		configureTarsCommand.configureTars(contesto);
		h.stubEmbedding();
		h.osservaDecorazioni(await h.apriFile('spiegato.js'));
		const corpi = [];
		sinon.stub(globalThis, 'fetch').callsFake(async (indirizzo, opzioni) => {
			if (String(indirizzo).endsWith('/api/tags')) {
				return Response.json({ models: [{ name: 'modello-ragionante:latest', capabilities: ['completion', 'thinking'] }] });
			}
			assert.strictEqual(String(indirizzo), 'http://localhost:11434/api/chat');
			corpi.push(JSON.parse(opzioni.body));
			const content = JSON.stringify({ results: [] });
			return new Response(`${JSON.stringify({ message: { role: 'assistant', content }, done: true, done_reason: 'stop' })}\n`);
		});

		for (const ragionamento of [true, false]) {
			await pannelli[0].ricevi({
				type: 'modelConfig',
				value: {
					answers: [
						{ question: 'LLM', answer: 'modello-ragionante' },
						{ question: 'Base URL', answer: 'http://localhost:11434' },
						{ question: 'Service', answer: 'Ollama' },
						{ question: 'Reasoning', answer: ragionamento },
					],
				},
			});
			corpi.length = 0;

			assert.strictEqual(await explainCodeCommand(contesto).then(() => null, (errore) => errore), null);

			// anche la seconda volta il codice è inviato: la cache distingue la scelta
			assert.ok(corpi.length > 0);
			assert.ok(corpi.every(({ think }) => think === ragionamento), `think diverso da ${ragionamento}`);
		}
	});
});
