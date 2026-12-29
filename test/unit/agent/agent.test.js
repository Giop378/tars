// Test di unità di src/agent/agent.js (UT-43 – UT-48, UT-75, UT-85 – UT-88, UT-106 – UT-107).
// agent.js esporta solo il grafo: i nodi si verificano eseguendo il grafo compilato. Il modello
// linguistico è sostituito da uno stub sul prototipo di ChatOpenAI, preso dallo stesso modulo
// ("@langchain/openai") che importa openaiProvider.js; nessuna chiamata reale a OpenAI.
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const { ChatOpenAI } = require('@langchain/openai');
const { RunnableLambda } = require('@langchain/core/runnables');
const { OutputParserException } = require('@langchain/core/output_parsers');
const { LengthFinishReasonError } = require('openai/error');
const { z } = require('zod');
const { agent } = require('../../../src/agent/agent');
const { PLANNING_SYSTEM_PROMPT } = require('../../../src/agent/agentUtils');

/**
 * Sostituisce il modello: withStructuredOutput restituisce un passo della catena che registra il
 * modello configurato e i messaggi ricevuti, e risponde con `risposta` (o la lancia, se è un Error).
 * Con più risposte, ogni richiesta riceve la successiva; l'ultima vale anche per quelle seguenti.
 * @returns {Array<{modello: object, schema: object, opzioni: object, messaggi: Array}>} chiamate registrate
 */
function stubModello(...risposte) {
	const chiamate = [];
	sinon.stub(ChatOpenAI.prototype, 'withStructuredOutput').callsFake(function (schema, opzioni) {
		const modello = this;
		return RunnableLambda.from(async (valorePrompt) => {
			const risposta = risposte[Math.min(chiamate.length, risposte.length - 1)];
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
	llmConfig: { llmName: 'gpt-4.1-mini', llmType: 'openai', apiKey: 'sk-test' },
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

/** Errore con cui il parser di LangChain segnala una risposta non conforme allo schema. */
function rispostaNonConforme() {
	const testo = 'Ecco la spiegazione: {"results": [';
	return new OutputParserException(`Failed to parse. Text: "${testo}". Error: SyntaxError`, testo);
}

suite('agent/agent.js', () => {
	let grafo;
	let notificaErrore;

	setup(() => {
		grafo = agent.compile();
		notificaErrore = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
	});

	teardown(() => sinon.restore());

	test('UT-43 alla prima esecuzione configura il modello e invia prompt di sistema, profilo, codice importato usato e codice da spiegare', async () => {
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

	test('UT-44 aggiunge il contesto della documentazione al prompt solo se presente', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);

		await grafo.invoke(statoIniziale({ documentationContext: 'La funzione f calcola il successivo.' }));

		const utente = chiamate[0].messaggi[1].content;
		assert.ok(utente.includes('## Documentation Context:') && utente.includes('La funzione f calcola il successivo.'));
	});

	test('UT-45 il codice con parentesi graffe arriva al modello invariato', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);
		const codice = 'function g() {\n  return { a: 1, b: { c: 2 } };\n}';

		await grafo.invoke(statoIniziale({ inputCode: codice, importedConstructs: {} }));

		assert.ok(chiamate[0].messaggi[1].content.includes(codice));
	});

	test('UT-46 con una risposta valida produce la lista dei frammenti, senza spazi iniziali nel codice, e il controllo sintattico dà OK', async () => {
		stubModello(RISPOSTA_VALIDA);

		const stato = await grafo.invoke(statoIniziale());

		const attesa = [
			{ text: 'function f(a) {', description: 'No exp' },
			{ text: 'return somma(a, 1);\n}', description: 'Restituisce a + 1 usando somma' },
		];
		assert.deepStrictEqual(stato.outputStructure, attesa);
		assert.strictEqual(stato.outputString, JSON.stringify(attesa, null, 2));
		assert.strictEqual(stato.syntaxCheckMessage, 'OK');
		assert.strictEqual(stato.currentAttemptNumber, 1);
	});

	test('UT-47 se il modello genera un errore mostra una notifica e propaga l\'errore', async () => {
		stubModello(new Error('401 Incorrect API key provided'));

		await assert.rejects(grafo.invoke(statoIniziale()), /Incorrect API key provided/);
		assert.ok(notificaErrore.calledOnce);
		assert.ok(notificaErrore.firstCall.args[0].includes('Incorrect API key provided'));
	});

	test('UT-48 con una risposta sempre non conforme allo schema fa tre richieste e termina senza spiegazione e senza eccezioni', async () => {
		const chiamate = stubModello(rispostaNonConforme());

		const stato = await grafo.invoke(statoIniziale());

		assert.strictEqual(chiamate.length, 3);
		assert.strictEqual(stato.outputStructure, undefined);
		// La notifica spetta a explainCodeCommand, che conosce le righe dell'unità.
		assert.strictEqual(notificaErrore.callCount, 0);
	});

	test('UT-75 (CR-01) con un fornitore non disponibile mostra una notifica che lo nomina e propaga l\'errore', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);
		const llmConfig = { llmName: 'modello-x', llmType: 'fornitore-assente', apiKey: 'sk-test' };

		await assert.rejects(grafo.invoke(statoIniziale({ llmConfig })), /fornitore-assente/);
		assert.strictEqual(chiamate.length, 0, 'nessuna richiesta al modello');
		assert.ok(notificaErrore.calledOnce);
		assert.ok(notificaErrore.firstCall.args[0].startsWith('Error during Agent execution:'));
		assert.ok(notificaErrore.firstCall.args[0].includes('fornitore-assente'));
	});

	test('UT-85 (CR-03) se la seconda risposta è valida fa due richieste, la seconda con l\'errore commesso, e restituisce la spiegazione', async () => {
		const chiamate = stubModello(rispostaNonConforme(), RISPOSTA_VALIDA);

		const stato = await grafo.invoke(statoIniziale());

		assert.strictEqual(chiamate.length, 2);
		const [prima, seconda] = chiamate.map((c) => c.messaggi[1].content);
		assert.ok(!prima.includes('Failed to parse'));
		// Il motivo contiene una parentesi graffa: arriva al modello invariato.
		assert.ok(seconda.includes('Failed to parse. Text: "Ecco la spiegazione: {"results": ["'));
		assert.ok(seconda.includes('return somma(a, 1);'), 'il codice da spiegare è inviato di nuovo');
		assert.strictEqual(stato.syntaxCheckMessage, 'OK');
		assert.strictEqual(stato.outputStructure.length, 2);
		assert.strictEqual(stato.currentAttemptNumber, 2);
		assert.strictEqual(notificaErrore.callCount, 0);
	});

	test('UT-86 (CR-03) una risposta di solo testo, senza la chiamata di funzione, è trattata come non conforme', async () => {
		// In questo caso il parser di LangChain restituisce undefined, senza errori.
		const chiamate = stubModello(undefined);

		const stato = await grafo.invoke(statoIniziale());

		assert.strictEqual(chiamate.length, 3);
		assert.strictEqual(stato.outputStructure, undefined);
		assert.strictEqual(notificaErrore.callCount, 0);
	});

	test('UT-87 (CR-03) una risposta non conforme già richiesta di nuovo dal client di OpenAI non è ripetuta dall\'agente', async () => {
		const zodError = z.object({ results: z.array(z.string()) }).safeParse({}).error;
		const errori = [zodError, new SyntaxError('Unexpected end of JSON input'), new LengthFinishReasonError()];

		for (const errore of errori) {
			const chiamate = stubModello(errore);

			const stato = await grafo.invoke(statoIniziale());

			assert.strictEqual(chiamate.length, 1, `una sola richiesta con ${errore.constructor.name}`);
			assert.strictEqual(stato.outputStructure, undefined);
			ChatOpenAI.prototype.withStructuredOutput.restore();
		}
		assert.strictEqual(notificaErrore.callCount, 0);
	});

	test('UT-88 (CR-03) un errore del servizio dopo una risposta non conforme è notificato e propagato senza altre richieste', async () => {
		const chiamate = stubModello(rispostaNonConforme(), new Error('503 Service unavailable'));

		await assert.rejects(grafo.invoke(statoIniziale()), /Service unavailable/);
		assert.strictEqual(chiamate.length, 2);
		assert.ok(notificaErrore.calledOnce);
		assert.ok(notificaErrore.firstCall.args[0].includes('Service unavailable'));
	});

	test('UT-106 (CR-03) un elenco di spiegazioni vuoto è trattato come non conforme', async () => {
		const chiamate = stubModello({ results: [] });

		const stato = await grafo.invoke(statoIniziale());

		assert.strictEqual(chiamate.length, 3);
		assert.strictEqual(stato.outputStructure, undefined);
		assert.strictEqual(notificaErrore.callCount, 0);
	});

	test('UT-107 (CR-03) un errore nella preparazione della richiesta è notificato e propagato senza inviarla', async () => {
		const chiamate = stubModello(RISPOSTA_VALIDA);
		const importedConstructs = {
			get somma() { throw new Error('simbolo non leggibile'); },
		};

		await assert.rejects(grafo.invoke(statoIniziale({ importedConstructs })), /simbolo non leggibile/);
		assert.strictEqual(chiamate.length, 0, 'nessuna richiesta al modello');
		assert.ok(notificaErrore.calledOnce);
		assert.ok(notificaErrore.firstCall.args[0].startsWith('Error during Agent execution:'));
	});
});
