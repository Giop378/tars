// Test di unità di src/agent/llmFactory.js (UT-71 – UT-72, UT-84).
// Il client di OpenAI è creato davvero, ma senza inviare richieste: lo stub di withStructuredOutput
// restituisce il client stesso, così il test ne legge i parametri.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { z } = require('zod');
const { LLMFactory } = require('../../../src/agent/llmFactory');

const SCHEMA = z.object({ results: z.array(z.string()) });

suite('agent/llmFactory.js', () => {
	let conFormato;

	setup(() => {
		conFormato = sinon.stub(ChatOpenAI.prototype, 'withStructuredOutput').returnsThis();
	});

	teardown(() => sinon.restore());

	test('UT-71 (CR-01) con il fornitore OpenAI restituisce un modello con il nome, la chiave e lo schema richiesti', async () => {
		const modello = await LLMFactory.createLLM({ llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' }, SCHEMA);

		assert.ok(modello instanceof ChatOpenAI);
		assert.strictEqual(modello.model, 'gpt-4o');
		assert.strictEqual(modello.apiKey, 'sk-test');
		assert.ok(conFormato.calledOnce);
		assert.strictEqual(conFormato.firstCall.args[0], SCHEMA);
	});

	test('UT-72 (CR-01) con un fornitore non disponibile genera un errore che lo nomina e non crea alcun modello', async () => {
		const llmConfig = { llmName: 'gpt-4o', llmType: 'fornitore-assente', apiKey: 'sk-test' };

		await assert.rejects(LLMFactory.createLLM(llmConfig, SCHEMA), /fornitore-assente/);
		assert.ok(conFormato.notCalled);
	});

	test('UT-84 (CR-03) con un servizio compatibile restituisce un modello con l\'indirizzo, il nome, la chiave e lo schema richiesti', async () => {
		const llmConfig = {
			llmName: 'modello-prova',
			llmType: 'openai-compatible',
			apiKey: 'sk-test-compatibile',
			baseUrl: 'https://servizio.example/v1',
		};

		const modello = await LLMFactory.createLLM(llmConfig, SCHEMA);

		assert.ok(modello instanceof ChatOpenAI);
		assert.strictEqual(modello.clientConfig.baseURL, 'https://servizio.example/v1');
		assert.strictEqual(modello.model, 'modello-prova');
		assert.strictEqual(modello.apiKey, 'sk-test-compatibile');
		assert.ok(conFormato.calledOnce);
		assert.strictEqual(conFormato.firstCall.args[0], SCHEMA);
	});
});
