// Test di unità di src/commands/configureTarsCommand.js (UT-54 – UT-59, UT-89 – UT-95, UT-104 – UT-105).
// Il pannello Webview è sostituito da un pannello finto: il salvataggio si simula inviando lo
// stesso messaggio che invia il pulsante "Save configuration" del pannello reale. Lo stesso vale per
// "Load models"; la richiesta dell'elenco al servizio è sostituita da uno stub.
const assert = require('assert');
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

	test('UT-89 (CR-03) il pannello offre OpenAI, i servizi dell\'elenco con i rispettivi indirizzi e Other', () => {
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
});
