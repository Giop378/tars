// Test di unità di src/agent/openaiCompatibleProvider.js (UT-82 – UT-83, CR-03).
// Nessuna richiesta reale: withStructuredOutput è sostituito da uno stub.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { z } = require('zod');
const { createModel } = require('../../../src/agent/openaiCompatibleProvider');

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
});
