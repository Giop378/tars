// Test di unità di src/commands/configureTarsCommand.js (UT-54 – UT-59, UT-89 – UT-95, UT-104 – UT-105, UT-120 – UT-126, UT-137 – UT-139).
// Il pannello Webview è sostituito da un pannello finto: il salvataggio si simula inviando lo
// stesso messaggio che invia il pulsante "Save configuration" del pannello reale. Lo stesso vale per
// "Load models"; la richiesta dell'elenco al servizio è sostituita da uno stub.
// I controlli del pannello (CR-02) si verificano eseguendo il suo script con un documento finto.
const assert = require('assert');
const vm = require('vm');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	configureTars,
	getConfiguration,
	flushConfiguration,
	showConfig,
} = require('../../../src/commands/configureTarsCommand');
const { LLMFactory } = require('../../../src/agent/llmFactory');
const { creaContestoFinto, stubPannelli } = require('../helpers');

// Nome della chiave API nell'archivio protetto.
const SEGRETO = 'tarsApiKey';
const COMPATIBILE = { llmName: 'modello-prova', llmType: 'openai-compatible', baseUrl: 'https://servizio.example/v1' };

const messaggioSalvataggio = (risposte) => ({ type: 'modelConfig', value: { answers: risposte } });
const OLLAMA = { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' };
const salvataggioOllama = (ragionamento) => messaggioSalvataggio([
	{ question: 'LLM', answer: 'modello-locale' },
	{ question: 'Base URL', answer: 'http://localhost:11434' },
	{ question: 'Service', answer: 'Ollama' },
	{ question: 'Reasoning', answer: ragionamento },
]);
const SALVATAGGIO_OLLAMA = salvataggioOllama(false);
const AVVISO_INDIRIZZO = 'Please insert a valid service address.';

/**
 * Esegue lo script del pannello con un documento finto che contiene solo gli elementi usati dallo script.
 * Restituisce gli elementi, i messaggi inviati all'estensione e le funzioni per agire sul pannello.
 */
function eseguiPannello(html) {
	const script = html.split('<script>')[1].split('</script>')[0];
	const elementi = {};
	for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
		elementi[id] = {
			id, value: '', textContent: '', hidden: false, disabled: false, checked: false, placeholder: '', dataset: {}, figli: [],
			replaceChildren(...figli) { this.figli = figli; },
		};
	}
	const opzioni = [...html.matchAll(/<option value="([^"]*)"(?: data-url="([^"]*)")?/g)]
		.map(([, value, url]) => ({ value, dataset: { url: url ?? '' } }));
	elementi.service.value = 'OpenAI';
	Object.defineProperty(elementi.service, 'selectedOptions', {
		get: () => [opzioni.find((opzione) => opzione.value === elementi.service.value)],
	});
	const errori = Object.values(elementi).filter((elemento) => elemento.id.endsWith('Error'));
	const inviati = [];
	const contesto = vm.createContext({
		document: { getElementById: (id) => elementi[id], querySelectorAll: (selettore) => (selettore === '.error' ? errori : []) },
		window: { addEventListener() {} },
		// come postMessage, copia il messaggio: così è confrontabile con gli oggetti dei test
		acquireVsCodeApi: () => ({ postMessage: (messaggio) => inviati.push(JSON.parse(JSON.stringify(messaggio))) }),
		Option: function Option(testo, valore) { this.text = testo; this.value = valore; },
		URL,
	});
	vm.runInContext(script, contesto);
	const esegui = (funzione) => vm.runInContext(`${funzione}()`, contesto);
	return {
		elementi,
		inviati,
		esegui,
		scegli(servizio) {
			elementi.service.value = servizio;
			esegui('showService');
		},
	};
}

suite('commands/configureTarsCommand.js', () => {
	let informazione;

	setup(() => {
		informazione = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
	});

	teardown(() => sinon.restore());

	test('UT-54 configureTars apre il pannello di configurazione con il campo del modello e il pulsante dell\'elenco', () => {
		const pannelli = stubPannelli(sinon, vscode);

		configureTars(creaContestoFinto());

		assert.strictEqual(pannelli.length, 1);
		const [tipo, titolo, colonna, opzioni] = pannelli[0].argomenti;
		assert.deepStrictEqual([tipo, titolo, colonna, opzioni], ['configuration', 'TARS Configuration', vscode.ViewColumn.One, { enableScripts: true }]);
		const html = pannelli[0].webview.html;
		for (const elemento of ['id="modelName"', '>Load models</button>', 'id="apiKey"']) {
			assert.ok(html.includes(elemento), `manca ${elemento}`);
		}
	});

	test('UT-55 al salvataggio memorizza modello e tipo, mette la chiave nell\'archivio protetto e conferma all\'utente', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi(messaggioSalvataggio([
			{ question: 'LLM', answer: 'gpt-4.1-mini' },
			{ question: 'OpenAI API Key', answer: 'sk-test' },
		]));

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), {
			llmName: 'gpt-4.1-mini',
			llmType: 'openai',
		});
		assert.strictEqual(await contesto.secrets.get(SEGRETO), 'sk-test');
		assert.ok(informazione.calledOnceWithExactly('Configuration saved!'));
	});

	test('UT-56 una risposta mancante è salvata come null e un messaggio di altro tipo è ignorato', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi({ type: 'altro', value: {} });
		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);
		assert.strictEqual(informazione.callCount, 0);

		await pannelli[0].ricevi(messaggioSalvataggio([]));
		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), { llmName: null, llmType: 'openai' });
		assert.strictEqual(await contesto.secrets.get(SEGRETO), undefined);
	});

	test('UT-57 flushConfiguration cancella la configurazione e la chiave e lo comunica', async () => {
		const contesto = creaContestoFinto({ tarsConfiguration: { llmName: 'gpt-4o', llmType: 'openai' } }, { [SEGRETO]: 'sk-test' });

		await flushConfiguration(contesto);

		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);
		assert.strictEqual(await contesto.secrets.get(SEGRETO), undefined);
		assert.ok(informazione.calledOnceWithExactly('TARS configuration cleared'));
	});

	test('UT-58 showConfig senza configurazione lo comunica all\'utente', async () => {
		await showConfig(creaContestoFinto());

		assert.ok(informazione.calledOnceWithExactly('No TARS configuration found'));
	});

	test('UT-59 showConfig mostra la configurazione in una notifica con la chiave mascherata', async () => {
		const completa = creaContestoFinto({ tarsConfiguration: { llmName: 'gpt-4o', llmType: 'openai' } }, { [SEGRETO]: 'sk-segreta' });
		const parziale = creaContestoFinto({ tarsConfiguration: { llmName: null, llmType: null } });

		await showConfig(completa);
		await showConfig(parziale);

		assert.deepStrictEqual(informazione.args.map(([testo]) => testo), [
			'- LLM: gpt-4o\n- Type: openai\n- OpenAI API: ******',
			'- LLM: not set\n- Type: not set\n- OpenAI API: not set',
		]);
	});

	test('UT-89 (CR-03, CR-02) il pannello offre OpenAI, i servizi dell\'elenco e Ollama con i rispettivi indirizzi e Other', () => {
		const pannelli = stubPannelli(sinon, vscode);

		configureTars(creaContestoFinto());

		const html = pannelli[0].webview.html;
		assert.ok(html.includes('<option value="OpenAI" selected>'));
		const servizi = [...html.matchAll(/<option value="([^"]*)" data-url="([^"]*)">/g)].map(([, nome, indirizzo]) => [nome, indirizzo]);
		assert.deepStrictEqual(servizi, [
			['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/'],
			['Groq', 'https://api.groq.com/openai/v1'],
			['Mistral', 'https://api.mistral.ai/v1'],
			['OpenRouter', 'https://openrouter.ai/api/v1'],
			['Ollama', 'http://localhost:11434'],
			['Other', ''],
		]);
	});

	test('UT-90 (CR-03) per un servizio compatibile salva anche l\'indirizzo, con la chiave solo nell\'archivio protetto', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi(messaggioSalvataggio([
			{ question: 'LLM', answer: 'modello-prova' },
			{ question: 'Base URL', answer: 'https://servizio.example/v1' },
			{ question: 'API Key', answer: 'sk-test-compatibile' },
		]));

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), COMPATIBILE);
		assert.deepStrictEqual(await getConfiguration(contesto), { ...COMPATIBILE, apiKey: 'sk-test-compatibile' });
		assert.ok(informazione.calledOnceWithExactly('Configuration saved!'));
	});

	test('UT-91 (CR-03) showConfig per un servizio compatibile mostra anche l\'indirizzo, con la chiave mascherata', async () => {
		await showConfig(creaContestoFinto({ tarsConfiguration: COMPATIBILE }, { [SEGRETO]: 'sk-segreta' }));

		assert.ok(informazione.calledOnceWithExactly(
			'- LLM: modello-prova\n- Type: openai-compatible\n- Base URL: https://servizio.example/v1\n- API Key: ******'
		));
	});

	test('UT-92 (CR-03) tornando a OpenAI l\'indirizzo non resta nella configurazione e la chiave è sostituita', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto({ tarsConfiguration: COMPATIBILE }, { [SEGRETO]: 'sk-test-compatibile' });
		configureTars(contesto);

		await pannelli[0].ricevi(messaggioSalvataggio([
			{ question: 'LLM', answer: 'gpt-4o' },
			{ question: 'OpenAI API Key', answer: 'sk-test' },
		]));

		assert.deepStrictEqual(await getConfiguration(contesto), { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' });
	});

	test('UT-93 (CR-03) una chiave salvata in chiaro è spostata nell\'archivio protetto e tolta dalla configurazione', async () => {
		const inChiaro = { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' };
		const contesto = creaContestoFinto({ tarsConfiguration: inChiaro });

		assert.deepStrictEqual(await getConfiguration(contesto), inChiaro);

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), { llmName: 'gpt-4o', llmType: 'openai' });
		assert.strictEqual(await contesto.secrets.get(SEGRETO), 'sk-test');
		assert.deepStrictEqual(await getConfiguration(contesto), inChiaro, 'le letture successive usano l\'archivio');
	});

	test('UT-94 (CR-03) se lo spostamento della chiave fallisce, la chiave resta utilizzabile e non va persa', async () => {
		const inChiaro = { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' };
		const contesto = creaContestoFinto({ tarsConfiguration: inChiaro });
		sinon.stub(contesto.secrets, 'store').rejects(new Error('archivio non disponibile'));

		assert.deepStrictEqual(await getConfiguration(contesto), inChiaro);
		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), inChiaro);
	});

	test('UT-95 (CR-03) senza configurazione getConfiguration restituisce undefined', async () => {
		assert.strictEqual(await getConfiguration(creaContestoFinto()), undefined);
	});

	test('UT-104 (CR-03) alla richiesta dell\'elenco il pannello riceve i modelli del servizio indicato e nulla è salvato', async () => {
		const elenco = sinon.stub(LLMFactory, 'listModels').resolves(['modello-a', 'modello-b']);
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi({ type: 'listModels', value: { requestId: 1, baseUrl: null, apiKey: 'sk-test' } });
		await pannelli[0].ricevi({ type: 'listModels', value: { requestId: 2, baseUrl: COMPATIBILE.baseUrl, apiKey: 'sk-test-compatibile' } });

		assert.deepStrictEqual(elenco.args, [
			[{ llmType: 'openai', apiKey: 'sk-test' }],
			[{ llmType: 'openai-compatible', baseUrl: COMPATIBILE.baseUrl, apiKey: 'sk-test-compatibile' }],
		]);
		assert.deepStrictEqual(pannelli[0].inviati, [
			{ type: 'models', requestId: 1, models: ['modello-a', 'modello-b'] },
			{ type: 'models', requestId: 2, models: ['modello-a', 'modello-b'] },
		]);
		assert.deepStrictEqual(contesto.globalState.keys(), []);
		assert.strictEqual(await contesto.secrets.get(SEGRETO), undefined);
		assert.ok(informazione.notCalled);
	});

	test('UT-105 (CR-03) se l\'elenco non è disponibile il pannello riceve il motivo e nulla è salvato', async () => {
		sinon.stub(LLMFactory, 'listModels').rejects(new Error('the service did not answer'));
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi({ type: 'listModels', value: { requestId: 1, baseUrl: null, apiKey: 'sk-test' } });

		assert.deepStrictEqual(pannelli[0].inviati, [{ type: 'models', requestId: 1, error: 'the service did not answer' }]);
		assert.deepStrictEqual(contesto.globalState.keys(), []);
		assert.strictEqual(await contesto.secrets.get(SEGRETO), undefined);
	});

	test('UT-120 (CR-02) con Ollama salva modello, tipo e indirizzo senza chiave e cancella quella salvata in precedenza', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto({ tarsConfiguration: COMPATIBILE }, { [SEGRETO]: 'sk-test-compatibile' });
		configureTars(contesto);

		await pannelli[0].ricevi(SALVATAGGIO_OLLAMA);

		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), OLLAMA);
		assert.strictEqual(await contesto.secrets.get(SEGRETO), undefined);
		assert.ok(informazione.calledOnceWithExactly('Configuration saved!'));
	});

	test('UT-121 (CR-02) nel pannello, con Ollama l\'indirizzo è già compilato e la chiave è nascosta e non controllata', () => {
		const pannelli = stubPannelli(sinon, vscode);
		configureTars(creaContestoFinto());
		const pannello = eseguiPannello(pannelli[0].webview.html);

		pannello.scegli('Ollama');
		pannello.elementi.modelName.value = 'modello-locale';
		pannello.esegui('submitConfig');

		assert.strictEqual(pannello.elementi.baseUrl.value, 'http://localhost:11434');
		assert.strictEqual(pannello.elementi.compatibleFields.hidden, false);
		assert.strictEqual(pannello.elementi.apiKeyFields.hidden, true);
		assert.strictEqual(pannello.elementi.apiKeyError.textContent, '');
		assert.deepStrictEqual(pannello.inviati, [SALVATAGGIO_OLLAMA]);

		pannello.scegli('OpenAI');
		assert.strictEqual(pannello.elementi.apiKeyFields.hidden, false, 'per gli altri servizi la chiave torna visibile');
	});

	test('UT-122 (CR-02) nel pannello, con Ollama sono rifiutati indirizzi vuoti, non validi o di un altro computer e il nome vuoto', () => {
		const pannelli = stubPannelli(sinon, vscode);
		configureTars(creaContestoFinto());
		const pannello = eseguiPannello(pannelli[0].webview.html);
		const salva = (servizio, indirizzo, modello = 'modello-locale', chiave = '') => {
			pannello.scegli(servizio);
			Object.assign(pannello.elementi.baseUrl, { value: indirizzo });
			Object.assign(pannello.elementi.modelName, { value: modello });
			Object.assign(pannello.elementi.apiKey, { value: chiave });
			pannello.inviati.length = 0;
			pannello.esegui('submitConfig');
			return pannello.inviati.length === 1;
		};

		for (const indirizzo of ['', 'indirizzo-non-valido', 'http://ollama.example:11434', 'https://ollama.example', 'ftp://localhost:11434']) {
			assert.strictEqual(salva('Ollama', indirizzo), false, `${indirizzo} non deve essere salvato`);
			assert.strictEqual(pannello.elementi.baseUrlError.textContent, AVVISO_INDIRIZZO);
		}
		assert.strictEqual(salva('Ollama', 'http://localhost:11434', ''), false);
		assert.strictEqual(pannello.elementi.modelNameError.textContent, 'Please insert the model name.');

		for (const indirizzo of ['http://localhost:11434', 'https://localhost:11434', 'http://127.0.0.1:11434', 'http://[::1]:11434']) {
			assert.strictEqual(salva('Ollama', indirizzo), true, `${indirizzo} deve essere salvato`);
		}

		// per un servizio compatibile il controllo non cambia
		assert.strictEqual(salva('Other', 'https://servizio.example/v1', 'modello-prova', 'sk-test-compatibile'), true);
		assert.deepStrictEqual(pannello.inviati, [messaggioSalvataggio([
			{ question: 'LLM', answer: 'modello-prova' },
			{ question: 'Base URL', answer: 'https://servizio.example/v1' },
			{ question: 'API Key', answer: 'sk-test-compatibile' },
		])]);
		assert.strictEqual(salva('Other', 'https://servizio.example/v1', 'modello-prova'), false);
		assert.strictEqual(pannello.elementi.apiKeyError.textContent, 'Please insert your API Key.');
	});

	test('UT-123 (CR-02) showConfig per Ollama mostra modello, tipo, indirizzo e ragionamento, senza la riga della chiave', async () => {
		await showConfig(creaContestoFinto({ tarsConfiguration: OLLAMA }, { [SEGRETO]: 'sk-rimasta' }));

		assert.ok(informazione.calledOnceWithExactly('- LLM: modello-locale\n- Type: ollama\n- Base URL: http://localhost:11434\n- Reasoning: off'));
	});

	test('UT-124 (CR-02) la configurazione di Ollama è letta senza chiave e senza errori', async () => {
		const contesto = creaContestoFinto({ tarsConfiguration: OLLAMA });
		const lettura = sinon.spy(contesto.secrets, 'get');

		assert.deepStrictEqual(await getConfiguration(contesto), OLLAMA);
		assert.ok(lettura.notCalled, 'l\'archivio protetto non è letto');
	});

	test('UT-125 (CR-02) con Ollama l\'elenco è chiesto senza chiave al nuovo fornitore e nulla è salvato', async () => {
		const elenco = sinon.stub(LLMFactory, 'listModels').resolves(['modello-locale:latest']);
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);
		const pannello = eseguiPannello(pannelli[0].webview.html);

		pannello.scegli('Ollama');
		pannello.esegui('loadModels');
		assert.strictEqual(pannello.elementi.apiKeyError.textContent, '', 'la chiave non è controllata');
		assert.deepStrictEqual(pannello.inviati, [{ type: 'listModels', value: { requestId: 2, service: 'Ollama', baseUrl: 'http://localhost:11434' } }]);

		await pannelli[0].ricevi(pannello.inviati[0]);

		assert.deepStrictEqual(elenco.args, [[{ llmType: 'ollama', baseUrl: 'http://localhost:11434' }]]);
		assert.deepStrictEqual(pannelli[0].inviati, [{ type: 'models', requestId: 2, models: ['modello-locale:latest'] }]);
		assert.deepStrictEqual(contesto.globalState.keys(), []);
		assert.ok(informazione.notCalled);
	});

	test('UT-126 (CR-02) tornando da Ollama a OpenAI l\'indirizzo non resta nella configurazione', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto({ tarsConfiguration: OLLAMA });
		configureTars(contesto);

		await pannelli[0].ricevi(messaggioSalvataggio([
			{ question: 'LLM', answer: 'gpt-4o' },
			{ question: 'OpenAI API Key', answer: 'sk-test' },
		]));

		assert.deepStrictEqual(await getConfiguration(contesto), { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' });
	});

	test('UT-137 (CR-02) nel pannello la casella del ragionamento è visibile solo con Ollama ed è spenta a ogni cambio di servizio', () => {
		const pannelli = stubPannelli(sinon, vscode);
		configureTars(creaContestoFinto());
		const html = pannelli[0].webview.html;
		assert.match(html, /<div id="reasoningFields" hidden>/, 'nascosta all\'apertura, con OpenAI');
		assert.match(html, /<input type="checkbox" id="reasoning">/, 'spenta all\'apertura');
		assert.ok(html.includes('Select OpenAI, a service compatible with its API, or Ollama.'));
		const pannello = eseguiPannello(html);
		const { reasoningFields, reasoning, addressNote } = pannello.elementi;

		pannello.scegli('Ollama');
		assert.strictEqual(reasoningFields.hidden, false);
		assert.strictEqual(reasoning.checked, false);
		assert.strictEqual(addressNote.textContent, 'Your code will be sent to this address.');

		reasoning.checked = true;
		pannello.scegli('Other');
		assert.strictEqual(reasoningFields.hidden, true);
		assert.strictEqual(addressNote.textContent, 'Your code and API key will be sent to this address.');
		pannello.scegli('Ollama');
		assert.strictEqual(reasoning.checked, false, 'la scelta precedente non resta');
	});

	test('UT-138 (CR-02) la casella accesa è salvata con la configurazione di Ollama', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);
		const pannello = eseguiPannello(pannelli[0].webview.html);
		pannello.scegli('Ollama');
		pannello.elementi.modelName.value = 'modello-locale';
		pannello.elementi.reasoning.checked = true;
		pannello.esegui('submitConfig');
		assert.deepStrictEqual(pannello.inviati, [salvataggioOllama(true)]);

		await pannelli[0].ricevi(pannello.inviati[0]);
		assert.deepStrictEqual(await getConfiguration(contesto), { ...OLLAMA, reasoning: true });

		await pannelli[0].ricevi(SALVATAGGIO_OLLAMA);
		assert.deepStrictEqual(await getConfiguration(contesto), OLLAMA, 'spenta, la scelta precedente non resta');
	});

	test('UT-139 (CR-02) showConfig per Ollama indica il ragionamento acceso', async () => {
		await showConfig(creaContestoFinto({ tarsConfiguration: { ...OLLAMA, reasoning: true } }));

		assert.ok(informazione.calledOnceWithExactly(
			'- LLM: modello-locale\n- Type: ollama\n- Base URL: http://localhost:11434\n- Reasoning: on'));
	});
});
