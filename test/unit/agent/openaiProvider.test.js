// Test di unità di src/agent/openaiProvider.js (UT-73 – UT-74, CR-01; UT-101 – UT-102, CR-03).
// I parametri attesi sono quelli con cui la baseline creava il client di OpenAI. Nessuna richiesta
// reale: withStructuredOutput e fetch sono sostituiti da stub.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { z } = require('zod');
const { createModel, listModels } = require('../../../src/agent/openaiProvider');

const SCHEMA = z.object({ results: z.array(z.string()) });
const CONFIGURAZIONE = { llmName: 'gpt-4.1-mini', llmType: 'openai', apiKey: 'sk-test' };

suite('agent/openaiProvider.js', () => {
	let conFormato;

	setup(() => {
		conFormato = sinon.stub(ChatOpenAI.prototype, 'withStructuredOutput').returnsThis();
	});

	teardown(() => sinon.restore());

	test('UT-73 (CR-01) crea il client con il modello e la chiave ricevuti e i parametri della baseline', () => {
		const client = createModel(CONFIGURAZIONE, SCHEMA);

		assert.ok(client instanceof ChatOpenAI);
		assert.strictEqual(client.model, 'gpt-4.1-mini');
		assert.strictEqual(client.apiKey, 'sk-test');
		assert.strictEqual(client.temperature, 0);
		assert.strictEqual(client.maxTokens, 10000);
		assert.strictEqual(client.caller.maxRetries, 5);
	});

	test('UT-74 (CR-01) applica al client lo schema della risposta in modalità strict', () => {
		const modello = { conSchema: true };
		conFormato.resetBehavior(); // altrimenti returnsThis avrebbe la precedenza
		conFormato.returns(modello);

		assert.strictEqual(createModel(CONFIGURAZIONE, SCHEMA), modello, 'restituisce il modello con lo schema applicato');
		assert.ok(conFormato.calledOnce);
		assert.strictEqual(conFormato.firstCall.args[0], SCHEMA);
		assert.deepStrictEqual(conFormato.firstCall.args[1], { strict: true });
	});

	test('UT-101 (CR-03) per un modello recente non indica temperatura e limite di token e conserva gli altri parametri', () => {
		const client = createModel({ ...CONFIGURAZIONE, llmName: 'gpt-6-luna' }, SCHEMA);

		assert.strictEqual(client.model, 'gpt-6-luna');
		assert.strictEqual(client.apiKey, 'sk-test');
		assert.strictEqual(client.temperature, undefined);
		assert.strictEqual(client.maxTokens, undefined);
		assert.strictEqual(client.caller.maxRetries, 5);
		assert.deepStrictEqual(conFormato.firstCall.args, [SCHEMA, { strict: true }]);
	});

	test('UT-102 (CR-03) chiede l\'elenco dei modelli all\'indirizzo di OpenAI, o a quello di OPENAI_BASE_URL come il client', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ data: [{ id: 'gpt-6-luna' }] }));
		const precedente = process.env.OPENAI_BASE_URL;
		try {
			delete process.env.OPENAI_BASE_URL;
			assert.deepStrictEqual(await listModels(CONFIGURAZIONE), ['gpt-6-luna']);
			process.env.OPENAI_BASE_URL = 'http://localhost:1/v1';
			await listModels(CONFIGURAZIONE);
		} finally {
			delete process.env.OPENAI_BASE_URL;
			if (precedente !== undefined) {
				process.env.OPENAI_BASE_URL = precedente;
			}
		}

		assert.deepStrictEqual(richiesta.args.map(([indirizzo]) => indirizzo),
			['https://api.openai.com/v1/models', 'http://localhost:1/v1/models']);
		assert.strictEqual(richiesta.firstCall.args[1].headers.Authorization, 'Bearer sk-test');
	});
});
