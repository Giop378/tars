// Test di unità di src/agent/ollamaProvider.js (UT-109 – UT-117, UT-134 – UT-136, CR-02).
// Nessuna richiesta a un Ollama reale: fetch è sostituito da uno stub e, dove serve leggere i parametri
// del client, anche withStructuredOutput, che restituisce il client stesso.
const assert = require('assert');
const sinon = require('sinon');
const { ChatOllama } = require('@langchain/ollama');
const { z } = require('zod');
const { createModel, listModels } = require('../../../src/agent/ollamaProvider');

const SCHEMA = z.object({ results: z.array(z.object({ text: z.string(), description: z.string() })) });
const CONFIGURAZIONE = { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' };

/** Risposta di GET /api/tags con i modelli dati. */
const elenco = (...models) => Response.json({ models });
const LOCALE = { name: 'modello-locale:latest', model: 'modello-locale:latest', capabilities: ['completion', 'tools'] };
const RAGIONANTE = { name: 'modello-ragionante:latest', model: 'modello-ragionante:latest', capabilities: ['completion', 'thinking'] };
const EMBEDDING = { name: 'modello-embedding:latest', model: 'modello-embedding:latest', capabilities: ['embedding'] };
const REMOTO = { name: 'modello-remoto:latest', model: 'modello-remoto:latest', remote_host: 'https://ollama.com:443', capabilities: ['completion'] };

/** Risposta di POST /api/chat in streaming, con un solo messaggio finale. */
function rispostaChat(content, doneReason = 'stop', thinking = undefined) {
	const riga = { model: 'modello-locale', message: { role: 'assistant', content, thinking }, done: true, done_reason: doneReason };
	return new Response(`${JSON.stringify(riga)}\n`, { headers: { 'Content-Type': 'application/x-ndjson' } });
}

suite('agent/ollamaProvider.js', () => {
	let conFormato;

	setup(() => {
		conFormato = sinon.stub(ChatOllama.prototype, 'withStructuredOutput').returnsThis();
	});

	teardown(() => sinon.restore());

	test('UT-109 (CR-02) verifica Ollama e crea il client con indirizzo e modello ricevuti, temperatura 0, numCtx 32768 e numPredict 24576', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => elenco(LOCALE));

		const client = await createModel(CONFIGURAZIONE, SCHEMA);

		assert.ok(client instanceof ChatOllama);
		assert.strictEqual(client.baseUrl, 'http://localhost:11434');
		assert.strictEqual(client.model, 'modello-locale');
		assert.strictEqual(client.temperature, 0);
		assert.strictEqual(client.numCtx, 32768);
		assert.strictEqual(client.numPredict, 24576);
		assert.ok(richiesta.calledOnce);
		assert.strictEqual(richiesta.firstCall.args[0], 'http://localhost:11434/api/tags');
		const opzioni = richiesta.firstCall.args[1];
		assert.ok(opzioni.signal instanceof AbortSignal, 'la richiesta ha un tempo massimo');
		assert.ok(!opzioni.headers?.Authorization, 'nessuna chiave');
		assert.ok(richiesta.calledBefore(conFormato), 'la verifica precede il client');
	});

	test('UT-110 (CR-02) chiede la risposta con lo schema JSON, senza opzioni', async () => {
		sinon.stub(globalThis, 'fetch').callsFake(async () => elenco(LOCALE));
		const modello = { conSchema: true };
		conFormato.resetBehavior(); // altrimenti returnsThis avrebbe la precedenza
		conFormato.returns(modello);

		assert.strictEqual(await createModel(CONFIGURAZIONE, SCHEMA), modello);
		assert.ok(conFormato.calledOnce);
		assert.deepStrictEqual(conFormato.firstCall.args, [SCHEMA]);
	});

	test('UT-111 (CR-02) il nome corrisponde anche senza :latest, ma non a un\'altra versione', async () => {
		sinon.stub(globalThis, 'fetch').callsFake(async () => elenco(LOCALE, { name: 'altro:7b', capabilities: ['completion'] }));

		await createModel(CONFIGURAZIONE, SCHEMA);
		await createModel({ ...CONFIGURAZIONE, llmName: 'modello-locale:latest' }, SCHEMA);
		await createModel({ ...CONFIGURAZIONE, llmName: 'altro:7b' }, SCHEMA);
		assert.strictEqual(conFormato.callCount, 3);

		await assert.rejects(createModel({ ...CONFIGURAZIONE, llmName: 'altro' }, SCHEMA), /The model altro is not installed/);
		assert.strictEqual(conFormato.callCount, 3, 'nessun altro client creato');
	});

	test('UT-112 (CR-02) se Ollama non risponde, per rete, tempo scaduto o codice di errore, non crea il client e lo segnala', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch');
		richiesta.onCall(0).rejects(new TypeError('fetch failed'));
		richiesta.onCall(1).rejects(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
		richiesta.onCall(2).resolves(new Response('errore', { status: 500 }));
		richiesta.onCall(3).resolves(new Response('<html></html>'));

		for (let i = 0; i < 4; i++) {
			await assert.rejects(createModel(CONFIGURAZIONE, SCHEMA), (errore) => {
				assert.strictEqual(errore.message, 'Ollama is not reachable at http://localhost:11434. Start Ollama and try again');
				assert.strictEqual(errore.name, 'Error', 'non è un errore di sintassi');
				return true;
			});
		}
		assert.strictEqual(richiesta.callCount, 4, 'una sola richiesta per tentativo');
		assert.ok(conFormato.notCalled);
	});

	test('UT-113 (CR-02) se il modello non è installato non crea il client e dice come installarlo', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => elenco(LOCALE));

		await assert.rejects(createModel({ ...CONFIGURAZIONE, llmName: 'modello-assente' }, SCHEMA), (errore) => {
			assert.strictEqual(errore.message, 'The model modello-assente is not installed in Ollama. Run "ollama pull modello-assente" and try again');
			assert.strictEqual(errore.name, 'Error');
			return true;
		});
		assert.ok(richiesta.calledOnce, 'nessun\'altra richiesta, nessun modello scaricato');
		assert.ok(conFormato.notCalled);
	});

	test('UT-114 (CR-02) un modello di embedding o remoto non è utilizzabile e il client non è creato', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () => elenco(LOCALE, EMBEDDING, REMOTO));

		for (const nome of ['modello-embedding', 'modello-remoto']) {
			await assert.rejects(createModel({ ...CONFIGURAZIONE, llmName: nome }, SCHEMA), (errore) => {
				assert.strictEqual(errore.message, `The model ${nome} cannot be used for explanations. Choose another model`);
				assert.strictEqual(errore.name, 'Error');
				return true;
			});
		}
		assert.strictEqual(richiesta.callCount, 2);
		assert.ok(conFormato.notCalled);
	});

	test('UT-115 (CR-02) una risposta non conforme o interrotta dal limite produce l\'errore di una risposta non valida', async () => {
		conFormato.restore(); // serve la richiesta della risposta con lo schema
		const risposte = [rispostaChat('risposta non valida'), rispostaChat('{"results": [{"text": "a", "descr', 'length')];
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async (indirizzo) =>
			(String(indirizzo).endsWith('/api/tags') ? elenco(LOCALE) : risposte.shift()));

		for (let i = 0; i < 2; i++) {
			const modello = await createModel(CONFIGURAZIONE, SCHEMA);
			await assert.rejects(modello.invoke('Spiega il codice'), (errore) => {
				// è l'errore che l'agente ripete fino a tre volte, non uno già ripetuto dal client
				assert.strictEqual(errore.lc_error_code, 'OUTPUT_PARSING_FAILURE');
				assert.ok(!['ZodError', 'SyntaxError'].includes(errore.name));
				assert.ok(!String(errore.message).startsWith('Could not parse response content'));
				return true;
			});
		}
		const chat = richiesta.args.filter(([indirizzo]) => String(indirizzo).endsWith('/api/chat'));
		assert.strictEqual(chat.length, 2);
		const corpo = JSON.parse(chat[0][1].body);
		assert.strictEqual(corpo.model, 'modello-locale');
		assert.strictEqual(corpo.options.num_ctx, 32768);
		assert.strictEqual(corpo.options.num_predict, 24576);
		assert.strictEqual(corpo.options.temperature, 0);
		assert.ok(corpo.format?.properties?.results, 'risposta chiesta con lo schema JSON');
	});

	test('UT-116 (CR-02) l\'elenco usa la stessa richiesta, è ordinato e senza ripetizioni, senza modelli di embedding e remoti', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async () =>
			elenco(LOCALE, EMBEDDING, REMOTO, { name: 'senza-capacita:latest' }, LOCALE, { name: 'altro:7b', capabilities: ['completion'] }));

		assert.deepStrictEqual(await listModels({ ...CONFIGURAZIONE, baseUrl: 'http://localhost:11434/' }),
			['altro:7b', 'modello-locale:latest', 'senza-capacita:latest']);
		assert.strictEqual(richiesta.firstCall.args[0], 'http://localhost:11434/api/tags', 'la barra finale non cambia l\'indirizzo');
		assert.ok(!richiesta.firstCall.args[1].headers?.Authorization, 'nessuna chiave');
	});

	test('UT-117 (CR-02) se l\'elenco non arriva genera un errore che ne indica il motivo', async () => {
		const richiesta = sinon.stub(globalThis, 'fetch');
		richiesta.onCall(0).rejects(new TypeError('fetch failed'));
		richiesta.onCall(1).resolves(new Response('errore', { status: 500 }));
		richiesta.onCall(2).resolves(Response.json({ modelli: [] }));

		for (const motivo of [/did not answer/, /500/, /not a list/]) {
			await assert.rejects(listModels(CONFIGURAZIONE), motivo);
		}
	});

	/** Chiede una spiegazione con la configurazione data; restituisce la risposta e il corpo della richiesta. */
	async function spiega(configurazione, modello, risposta) {
		sinon.restore(); // serve la richiesta della risposta con lo schema
		const richiesta = sinon.stub(globalThis, 'fetch').callsFake(async (indirizzo) =>
			(String(indirizzo).endsWith('/api/tags') ? elenco(modello) : risposta));
		const client = await createModel({ ...CONFIGURAZIONE, ...configurazione }, SCHEMA);
		const esito = await client.invoke('Spiega il codice').catch((errore) => errore);
		const chat = richiesta.args.filter(([indirizzo]) => String(indirizzo).endsWith('/api/chat'));
		assert.strictEqual(chat.length, 1);
		return { esito, corpo: JSON.parse(chat[0][1].body) };
	}

	const PARTI = { results: [{ text: 'a', description: 'b' }] };

	test('UT-134 (CR-02) a un modello che ragiona è chiesto di farlo solo se la scelta è accesa, e il ragionamento non entra nella risposta', async () => {
		for (const [scelta, atteso] of [[{}, false], [{ reasoning: false }, false], [{ reasoning: true }, true]]) {
			const { esito, corpo } = await spiega({ llmName: 'modello-ragionante', ...scelta }, RAGIONANTE,
				rispostaChat(JSON.stringify(PARTI), 'stop', atteso ? 'ragionamento di prova' : undefined));

			assert.strictEqual(corpo.think, atteso, JSON.stringify(scelta));
			assert.strictEqual(corpo.options.num_ctx, 32768, 'gli altri parametri restano');
			assert.ok(corpo.format?.properties?.results);
			assert.deepStrictEqual(esito, PARTI);
		}
	});

	test('UT-135 (CR-02) a un modello che non ragiona, o che non dichiara capacità, la scelta non è inviata', async () => {
		for (const modello of [LOCALE, { name: LOCALE.name }]) {
			for (const scelta of [{}, { reasoning: true }]) {
				const { esito, corpo } = await spiega(scelta, modello, rispostaChat(JSON.stringify(PARTI)));

				assert.ok(!('think' in corpo), JSON.stringify({ modello, scelta }));
				assert.deepStrictEqual(esito, PARTI);
			}
		}
	});

	test('UT-136 (CR-02) se il ragionamento consuma tutta la risposta, la risposta vuota è una risposta non valida', async () => {
		const { esito } = await spiega({ llmName: 'modello-ragionante', reasoning: true }, RAGIONANTE,
			rispostaChat('', 'length', 'ragionamento di prova'));

		assert.strictEqual(esito.lc_error_code, 'OUTPUT_PARSING_FAILURE');
		assert.ok(!['ZodError', 'SyntaxError'].includes(esito.name));
	});
});
