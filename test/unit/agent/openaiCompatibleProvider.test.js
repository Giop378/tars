// Test di unità di src/agent/openaiCompatibleProvider.js (UT-82 – UT-83, UT-98 – UT-100, UT-108, CR-03).
// Nessuna richiesta reale: withStructuredOutput e fetch sono sostituiti da stub.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { z } = require('zod');
const { createModel, listModels } = require('../../../src/agent/openaiCompatibleProvider');

const SCHEMA = z.object({ results: z.array(z.string()) });
const CONFIGURAZIONE = {
	llmName: 'modello-prova',
	llmType: 'openai-compatible',
	apiKey: 'sk-test-compatibile',
	baseUrl: 'https://servizio.example/v1',
};

suite('agent/openaiCompatibleProvider.js', () => {
	let conFormato;

	setup(() => {
		conFormato = sinon.stub(ChatOpenAI.prototype, 'withStructuredOutput').returnsThis();
	});

	teardown(() => sinon.restore());

	test('UT-82 (CR-03) crea il client con l\'indirizzo, il modello e la chiave ricevuti, due nuovi tentativi e nessun limite di token', () => {
		const client = createModel(CONFIGURAZIONE, SCHEMA);

		assert.ok(client instanceof ChatOpenAI);
		assert.strictEqual(client.clientConfig.baseURL, 'https://servizio.example/v1');
		assert.strictEqual(client.model, 'modello-prova');
		assert.strictEqual(client.apiKey, 'sk-test-compatibile');
		assert.strictEqual(client.temperature, 0);
		assert.strictEqual(client.caller.maxRetries, 2);
		assert.strictEqual(client.maxTokens, undefined);
	});

	test('UT-83 (CR-03) chiede la risposta come chiamata di funzione con lo schema ricevuto', () => {
		const modello = { conSchema: true };
		conFormato.resetBehavior(); // altrimenti returnsThis avrebbe la precedenza
		conFormato.returns(modello);

		assert.strictEqual(createModel(CONFIGURAZIONE, SCHEMA), modello, 'restituisce il modello con lo schema applicato');
		assert.ok(conFormato.calledOnce);
		assert.strictEqual(conFormato.firstCall.args[0], SCHEMA);
		assert.deepStrictEqual(conFormato.firstCall.args[1], { method: 'functionCalling' });
	});

	test('UT-98 (CR-03) chiede l\'elenco dei modelli all\'indirizzo ricevuto, con la chiave, e lo restituisce ordinato e senza ripetizioni', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () =>
			Response.json({ data: [{ id: 'modello-b' }, { id: 'modello-a' }, { id: 'modello-b' }] }));

		assert.deepStrictEqual(await listModels(CONFIGURAZIONE), ['modello-a', 'modello-b']);
		await listModels({ ...CONFIGURAZIONE, baseUrl: 'https://servizio.example/v1/' });

		assert.deepStrictEqual(richiesta.args.map(([indirizzo]) => indirizzo),
			['https://servizio.example/v1/models', 'https://servizio.example/v1/models'], 'la barra finale non cambia l\'indirizzo');
		assert.strictEqual(richiesta.firstCall.args[1].headers.Authorization, 'Bearer sk-test-compatibile');
	});

	test('UT-99 (CR-03) esclude i modelli dichiarati senza chiamata di funzione o non utilizzabili in una chat', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch');
		// Campi con cui OpenRouter descrive i modelli.
		richiesta.onFirstCall().resolves(Response.json({
			data: [
				{ id: 'adatto', supported_parameters: ['tools'], endpoints: ['/api/v1/chat/completions'] },
				{ id: 'senza-funzioni', supported_parameters: ['temperature'], endpoints: ['/api/v1/chat/completions'] },
				{ id: 'solo-blocchi', supported_parameters: ['tools'], endpoints: ['/api/v1/batches'] },
			],
		}));
		// Campi di Mistral, con l'elenco non racchiuso in data.
		richiesta.onSecondCall().resolves(Response.json([
			{ id: 'adatto', capabilities: { completion_chat: true, function_calling: true } },
			{ id: 'senza-funzioni', capabilities: { completion_chat: true, function_calling: false } },
			{ id: 'non-chat', capabilities: { completion_chat: false, function_calling: true } },
		]));

		assert.deepStrictEqual(await listModels(CONFIGURAZIONE), ['adatto']);
		assert.deepStrictEqual(await listModels(CONFIGURAZIONE), ['adatto']);
	});

	test('UT-100 (CR-03) se l\'elenco non arriva genera un errore che ne indica il motivo, senza la chiave', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch');
		richiesta.onCall(0).resolves(Response.json({ error: { message: 'no' } }, { status: 401 }));
		richiesta.onCall(1).resolves(new Response('errore', { status: 500 }));
		richiesta.onCall(2).rejects(new TypeError('fetch failed'));
		richiesta.onCall(3).resolves(new Response('<html></html>'));
		richiesta.onCall(4).resolves(Response.json({ modelli: [] }));

		for (const motivo of [/API key.*401/, /500/, /did not answer/, /not a list/, /not a list/]) {
			await assert.rejects(listModels(CONFIGURAZIONE), (errore) => {
				assert.match(errore.message, motivo);
				assert.ok(!errore.message.includes(CONFIGURAZIONE.apiKey));
				return true;
			});
		}
	});

	test('UT-108 (CR-03) senza la chiave salvata genera un errore e non usa quella di OpenAI del computer', () => {
		sinon.stub(process, 'env').value({ ...process.env, OPENAI_API_KEY: 'sk-test-ambiente' });

		assert.throws(() => createModel({ ...CONFIGURAZIONE, apiKey: undefined }, SCHEMA), /API key/);
		assert.strictEqual(conFormato.callCount, 0, 'nessun client creato');
	});
});
