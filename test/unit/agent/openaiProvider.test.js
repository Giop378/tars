// Test di unità di src/agent/openaiProvider.js (UT-73 – UT-74, CR-01).
// I parametri attesi sono quelli con cui la baseline creava il client di OpenAI. Nessuna richiesta
// reale: withStructuredOutput è sostituito da uno stub.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { z } = require('zod');
const { createModel } = require('../../../src/agent/openaiProvider');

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
});
