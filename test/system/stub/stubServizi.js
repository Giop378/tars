// Server stub dei servizi esterni usati da TARS nei test di sistema.
// - OpenAI: POST /v1/chat/completions, raggiunto dall'estensione tramite OPENAI_BASE_URL.
// - Ollama: POST /api/embed su localhost:11434 (indirizzo fisso nel codice), usato solo per gli embedding.
const { ServerStub } = require('./serverStub');

const PORTA_OPENAI = 8790;
const PORTA_OLLAMA = 11434;
const OPENAI_BASE_URL = `http://localhost:${PORTA_OPENAI}/v1`;

/** Corpo di una risposta chat completions con il testo dato come contenuto del messaggio. */
function rispostaOpenAI(contenuto, modello = 'gpt-4o') {
	return {
		id: 'chatcmpl-stub',
		object: 'chat.completion',
		created: 0,
		model: modello,
		choices: [{
			index: 0,
			message: { role: 'assistant', content: contenuto, refusal: null },
			finish_reason: 'stop',
		}],
		usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
	};
}

/** Corpo di una risposta di embedding con lo stesso vettore per ogni testo ricevuto. */
function rispostaOllama(corpo) {
	const testi = Array.isArray(corpo?.input) ? corpo.input : [corpo?.input];
	return {
		model: corpo?.model ?? 'stub',
		embeddings: testi.map(() => [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]),
	};
}

const nonTrovato = { status: 404, body: { error: 'percorso non gestito dallo stub' } };

const openai = new ServerStub('OpenAI', PORTA_OPENAI, (r) =>
	r.percorso === '/v1/chat/completions'
		? { status: 200, body: rispostaOpenAI(JSON.stringify({ results: [] }), r.corpo?.model) }
		: nonTrovato);

const ollama = new ServerStub('Ollama', PORTA_OLLAMA, (r) =>
	r.percorso === '/api/embed'
		? { status: 200, body: rispostaOllama(r.corpo) }
		: nonTrovato);

module.exports = { openai, ollama, rispostaOpenAI, rispostaOllama, PORTA_OPENAI, PORTA_OLLAMA, OPENAI_BASE_URL };
