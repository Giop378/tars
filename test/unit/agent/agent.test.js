// Test di unità di src/agent/agent.js (UT-50 – UT-57).
// agent.js esporta solo il grafo: i nodi si verificano eseguendo il grafo compilato. Il modello
// linguistico è sostituito da uno stub sul prototipo di ChatOpenAI, preso dallo stesso modulo
// ("@langchain/OpenAI") che importa agent.js; nessuna chiamata reale a OpenAI.
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const { ChatOpenAI } = require('@langchain/OpenAI');
const { RunnableLambda } = require('@langchain/core/runnables');
const { agent } = require('../../../src/agent/agent');
const { PLANNING_SYSTEM_PROMPT } = require('../../../src/agent/agentUtils');

/**
 * Sostituisce il modello: withStructuredOutput restituisce un passo della catena che registra il
 * modello configurato e i messaggi ricevuti, e risponde con `risposta` (o la lancia, se è un Error).
 * @returns {Array<{modello: object, schema: object, opzioni: object, messaggi: Array}>} chiamate registrate
 */
function stubModello(risposta) {
	const chiamate = [];
	sinon.stub(ChatOpenAI.prototype, 'withStructuredOutput').callsFake(function (schema, opzioni) {
		const modello = this;
		return RunnableLambda.from(async (valorePrompt) => {
			chiamate.push({ modello, schema, opzioni, messaggi: valorePrompt.toChatMessages() });
			if (risposta instanceof Error) {
				throw risposta;
			}
			return risposta;
		});
	});
	return chiamate;
}

/** Stato iniziale come lo costruisce explainCodeCommand. */
const statoIniziale = (modifiche = {}) => ({
	modelName: 'gpt-4.1-mini',
	llmAPI: 'sk-test',
	llmType: 'OpenAIModel',
	maxAttempts: 3,
	inputCode: 'function f(a) {\n  return somma(a, 1);\n}',
	userProfile: 'User profile:\n- experience: Beginner',
	importedConstructs: {
		somma: { code: 'function somma(a, b) { return a + b; }', filePath: 'mat.js' },
		stampa: { code: 'function stampa(x) {}', filePath: 'io.js' },
	},
	documentationContext: '',
	...modifiche,
});

const RISPOSTA_VALIDA = {
	results: [
		{ text: 'function f(a) {', description: 'No exp' },
		{ text: '  return somma(a, 1);\n}', description: 'Restituisce a + 1 usando somma' },
	],
};

suite('agent/agent.js', () => {
	let grafo;
	let notificaErrore;

	setup(() => {
		grafo = agent.compile();
		notificaErrore = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
	});

	teardown(() => sinon.restore());

	test('UT-50 alla prima esecuzione configura il modello e invia prompt di sistema, profilo, codice importato usato e codice da spiegare', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);

		await grafo.invoke(statoIniziale());

		assert.strictEqual(chiamate.length, 1);
		const { modello, opzioni, messaggi } = chiamate[0];
		assert.strictEqual(modello.model, 'gpt-4.1-mini');
		assert.strictEqual(modello.apiKey, 'sk-test');
		assert.strictEqual(modello.temperature, 0);
		assert.strictEqual(modello.maxTokens, 10000);
		assert.deepStrictEqual(opzioni, { strict: true });

		assert.strictEqual(messaggi.length, 2);
		assert.strictEqual(messaggi[0].content, PLANNING_SYSTEM_PROMPT);
		const utente = messaggi[1].content;
		assert.ok(utente.includes('## User mental state:') && utente.includes('- experience: Beginner'));
		assert.ok(utente.includes('## Imported Code:') && utente.includes('function somma(a, b) { return a + b; }'));
		assert.ok(!utente.includes('function stampa'), 'il codice importato non usato non va inviato');
		assert.ok(utente.includes('## Source code That you will describe:') && utente.includes('return somma(a, 1);'));
		assert.ok(!utente.includes('## Documentation Context:'));
	});

	test('UT-51 aggiunge il contesto della documentazione al prompt solo se presente', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);

		await grafo.invoke(statoIniziale({ documentationContext: 'La funzione f calcola il successivo.' }));

		const utente = chiamate[0].messaggi[1].content;
		assert.ok(utente.includes('## Documentation Context:') && utente.includes('La funzione f calcola il successivo.'));
	});

	test('UT-52 il codice con parentesi graffe arriva al modello invariato', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);
		const codice = 'function g() {\n  return { a: 1, b: { c: 2 } };\n}';

		await grafo.invoke(statoIniziale({ inputCode: codice, importedConstructs: {} }));

		assert.ok(chiamate[0].messaggi[1].content.includes(codice));
	});

	test('UT-53 con una risposta valida produce la lista dei frammenti, senza spazi iniziali nel codice, e il controllo sintattico dà OK', async () => {
		stubModello(RISPOSTA_VALIDA);

		const stato = await grafo.invoke(statoIniziale());

		const attesa = [
			{ text: 'function f(a) {', description: 'No exp' },
			{ text: 'return somma(a, 1);\n}', description: 'Restituisce a + 1 usando somma' },
		];
		assert.deepStrictEqual(stato.outputStructure, attesa);
		assert.strictEqual(stato.outputString, JSON.stringify(attesa, null, 2));
		assert.strictEqual(stato.syntaxCheckMessage, 'OK');
		assert.strictEqual(stato.currentAttemptNumber, 0);
	});

	test('UT-54 con una risposta senza risultati o con campi mancanti produce valori vuoti senza errori', async () => {
		stubModello({});
		assert.deepStrictEqual((await grafo.invoke(statoIniziale())).outputStructure, []);

		sinon.restore();
		sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
		stubModello({ results: [{}] });
		assert.deepStrictEqual((await grafo.invoke(statoIniziale())).outputStructure, [{ text: '', description: '' }]);
	});

	test('UT-55 se il modello genera un errore mostra una notifica e propaga l\'errore', async () => {
		stubModello(new Error('401 Incorrect API key provided'));

		await assert.rejects(grafo.invoke(statoIniziale()), /Incorrect API key provided/);
		assert.ok(notificaErrore.calledOnce);
		assert.ok(notificaErrore.firstCall.args[0].includes('Incorrect API key provided'));
	});

	test('UT-56 con uno stato che contiene una critica invia la risposta precedente e la critica, e incrementa il tentativo', async () => {
		// Ramo non raggiungibile nel flusso dell'estensione (nodo Critique disattivato): stato costruito apposta.
		const chiamate = stubModello(RISPOSTA_VALIDA);

		const stato = await grafo.invoke(statoIniziale({
			syntaxCheckMessage: 'OK',
			critique: 'NOT OK la descrizione è incompleta',
			outputString: '[{"text": "x", "description": "vecchia"}]',
			currentAttemptNumber: 1,
		}));

		const utente = chiamate[0].messaggi[1].content;
		assert.strictEqual(chiamate[0].messaggi[0].content, PLANNING_SYSTEM_PROMPT);
		assert.ok(utente.includes('This is your older answer: [{"text": "x", "description": "vecchia"}]'));
		assert.ok(utente.includes('this is my critique for you: NOT OK la descrizione è incompleta'));
		assert.strictEqual(stato.currentAttemptNumber, 2);
	});

	test('UT-57 se il modello non restituisce nulla l\'agente termina senza eccezioni e senza spiegazioni', async () => {
		stubModello(null);

		const stato = await grafo.invoke(statoIniziale());

		assert.strictEqual(stato.outputStructure, undefined);
	});
});
