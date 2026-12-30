// Test di unità di src/agent/llmFactory.js (UT-71 – UT-72, UT-84, UT-103, UT-118 – UT-119).
// Il client di OpenAI è creato davvero, ma senza inviare richieste: lo stub di withStructuredOutput
// restituisce il client stesso, così il test ne legge i parametri.
// La richiesta dell'elenco dei modelli è sostituita da uno stub di fetch.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOpenAI } = require('@langchain/openai');
const { ChatOllama } = require('@langchain/ollama');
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

	test('UT-103 (CR-03) chiede l\'elenco dei modelli al fornitore indicato e segnala un fornitore non disponibile', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ data: [{ id: 'modello-prova' }] }));

		const modelli = await LLMFactory.listModels({
			llmType: 'openai-compatible', baseUrl: 'https://servizio.example/v1', apiKey: 'sk-test-compatibile',
		});

		assert.deepStrictEqual(modelli, ['modello-prova']);
		assert.strictEqual(richiesta.firstCall.args[0], 'https://servizio.example/v1/models');
		await assert.rejects(LLMFactory.listModels({ llmType: 'fornitore-assente', apiKey: 'sk-test' }), /fornitore-assente/);
		assert.ok(richiesta.calledOnce);
	});

	test('UT-118 (CR-02) con il fornitore Ollama restituisce un modello con l\'indirizzo, il nome e lo schema richiesti', async () => {
		const conFormatoOllama = sinon.stub(ChatOllama.prototype, 'withStructuredOutput').returnsThis();
		sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ models: [{ name: 'modello-locale:latest', capabilities: ['completion'] }] }));

		const modello = await LLMFactory.createLLM({ llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' }, SCHEMA);

		assert.ok(modello instanceof ChatOllama);
		assert.strictEqual(modello.baseUrl, 'http://localhost:11434');
		assert.strictEqual(modello.model, 'modello-locale');
		assert.ok(conFormatoOllama.calledOnce);
		assert.strictEqual(conFormatoOllama.firstCall.args[0], SCHEMA);
		assert.ok(conFormato.notCalled, 'nessun client di OpenAI');
	});

	test('UT-119 (CR-02) chiede l\'elenco dei modelli a Ollama, senza chiave', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => Response.json({ models: [{ name: 'modello-locale:latest' }] }));

		const modelli = await LLMFactory.listModels({ llmType: 'ollama', baseUrl: 'http://localhost:11434' });

		assert.deepStrictEqual(modelli, ['modello-locale:latest']);
		assert.strictEqual(richiesta.firstCall.args[0], 'http://localhost:11434/api/tags');
		assert.ok(!richiesta.firstCall.args[1].headers?.Authorization);
	});
});
