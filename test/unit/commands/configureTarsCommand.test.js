// Test di unità di src/commands/configureTarsCommand.js (UT-63 – UT-69).
// Il pannello Webview è sostituito da un pannello finto: il salvataggio si simula inviando lo
// stesso messaggio che invia il pulsante "Save configuration" del pannello reale.
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	configureTars,
	flushConfiguration,
	showConfig,
	getSavedConfig,
} = require('../../../src/commands/configureTarsCommand');
const { creaContestoFinto, stubPannelli, catturaConsole } = require('../helpers');

const messaggioSalvataggio = (risposte) => ({ type: 'modelConfig', value: { answers: risposte } });

suite('commands/configureTarsCommand.js', () => {
	let informazione;

	setup(() => {
		informazione = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
	});

	teardown(() => sinon.restore());

	test('UT-63 configureTars apre il pannello di configurazione con i cinque modelli OpenAI', () => {
		const pannelli = stubPannelli(sinon, vscode);

		configureTars(creaContestoFinto());

		assert.strictEqual(pannelli.length, 1);
		const [tipo, titolo, colonna, opzioni] = pannelli[0].argomenti;
		assert.deepStrictEqual([tipo, titolo, colonna, opzioni], ['configuration', 'TARS Configuration', vscode.ViewColumn.One, { enableScripts: true }]);
		const html = pannelli[0].webview.html;
		for (const modello of ['gpt-4o', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4-turbo', 'gpt-3.5-turbo']) {
			assert.ok(html.includes(`<option value="${modello}">`), `manca ${modello}`);
		}
		assert.ok(html.includes('id="apiKey"'));
	});

	test('UT-64 al salvataggio memorizza modello, tipo e chiave e conferma all\'utente', async () => {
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
			apiKey: 'sk-test',
		});
		assert.ok(informazione.calledOnceWithExactly('Configuration saved!'));
	});

	test('UT-65 una risposta mancante è salvata come null e un messaggio di altro tipo è ignorato', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		configureTars(contesto);

		await pannelli[0].ricevi({ type: 'altro', value: {} });
		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);
		assert.strictEqual(informazione.callCount, 0);

		await pannelli[0].ricevi(messaggioSalvataggio([]));
		assert.deepStrictEqual(contesto.globalState.get('tarsConfiguration'), { llmName: null, llmType: 'openai', apiKey: null });
	});

	test('UT-66 flushConfiguration cancella la configurazione e lo comunica', async () => {
		const contesto = creaContestoFinto({ tarsConfiguration: { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' } });

		await flushConfiguration(contesto);

		assert.strictEqual(contesto.globalState.get('tarsConfiguration'), undefined);
		assert.ok(informazione.calledOnceWithExactly('TARS configuration cleared'));
	});

	test('UT-67 showConfig senza configurazione lo comunica all\'utente', () => {
		showConfig(creaContestoFinto());

		assert.ok(informazione.calledOnceWithExactly('No TARS configuration found'));
	});

	test('UT-68 showConfig scrive la configurazione in console con la chiave mascherata', async () => {
		const completa = creaContestoFinto({ tarsConfiguration: { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-segreta' } });
		const parziale = creaContestoFinto({ tarsConfiguration: { llmName: null, llmType: null, apiKey: null } });

		const righe = await catturaConsole(() => {
			showConfig(completa);
			showConfig(parziale);
		});

		assert.deepStrictEqual(righe.map((r) => r.testo), [
			'- LLM: gpt-4o\n- Type: openai\n- OpenAI API: ******',
			'- LLM: not set\n- Type: not set\n- OpenAI API: not set',
		]);
		assert.ok(righe.every((r) => !r.testo.includes('sk-segreta')));
		assert.strictEqual(informazione.callCount, 0);
	});

	test('UT-69 getSavedConfig restituisce la configurazione salvata oppure null', () => {
		const configurazione = { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' };

		assert.deepStrictEqual(getSavedConfig(creaContestoFinto({ tarsConfiguration: configurazione })), configurazione);
		assert.strictEqual(getSavedConfig(creaContestoFinto()), null);
	});
});
