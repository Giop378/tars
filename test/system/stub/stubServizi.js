// Server stub dei servizi esterni usati da TARS nei test di sistema.
// - OpenAI: POST /v1/chat/completions e GET /v1/models (elenco dei modelli, CR-03), raggiunto
//   dall'estensione tramite OPENAI_BASE_URL.
// - Servizio compatibile con l'API di OpenAI (CR-03): stesse richieste, su un'altra porta; cambia l'elenco.
// - Ollama: POST /api/embed su localhost:11434 (indirizzo fisso nel codice) per gli embedding; dalla CR-02 anche
//   GET /api/tags (modelli installati) e POST /api/chat (spiegazioni), quando è il modello configurato.
const { ServerStub } = require('./serverStub');

const PORTA_OPENAI = 8790;
const PORTA_COMPATIBILE = 8791;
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

/**
 * Risposta di Ollama a una richiesta di spiegazione. La libreria chiede la risposta in streaming: arriva una
 * riga JSON per parte, qui una sola, già completa. Con un elenco di parti il contenuto è il JSON dello schema.
 */
function rispostaChatOllama(richiesta, parti) {
	const contenuto = typeof parti === 'string' ? parti : JSON.stringify({ results: parti });
	const riga = {
		model: richiesta.corpo?.model ?? 'stub',
		created_at: '2026-12-30T00:00:00Z',
		message: { role: 'assistant', content: contenuto },
		done: true,
		done_reason: 'stop',
		prompt_eval_count: 0,
		eval_count: 0,
	};
	return { status: 200, body: `${JSON.stringify(riga)}\n` };
}

/** Codice da spiegare contenuto in una richiesta a OpenAI o a Ollama (ultima sezione del prompt di agent.js). */
function codiceDaSpiegare(richiesta) {
	const testo = richiesta.corpo.messages.at(-1).content;
	return testo.split('## Source code That you will describe:')[1].split('## Documentation Context:')[0].trim();
}

/** Righe non vuote del codice da spiegare. */
const righe = (richiesta) => codiceDaSpiegare(richiesta).split('\n').filter((riga) => riga.trim());

/**
 * Risposta valida con le parti date, nel formato chiesto dalla richiesta: contenuto JSON del
 * messaggio oppure, per GPT-4 Turbo e GPT-3.5 Turbo, argomenti di una chiamata di funzione.
 * @param {object} richiesta richiesta registrata dallo stub
 * @param {{text: string, description: string}[]} parti
 */
function rispostaConParti(richiesta, parti) {
	const json = JSON.stringify({ results: parti });
	const funzione = richiesta.corpo.tools?.[0]?.function.name;
	const body = rispostaOpenAI(funzione ? null : json, richiesta.corpo.model);
	if (funzione) {
		body.choices[0].message.tool_calls = [
			{ id: 'call_stub', type: 'function', function: { name: funzione, arguments: json } },
		];
		body.choices[0].finish_reason = 'tool_calls';
	}
	return { status: 200, body };
}

// Risposte R-OA1…R-OA7 e R-OL1…R-OL3 della Pre-Modification Test Specification (sezione 2.1).
// N è il numero della richiesta ricevuta dallo stub nel test.
const RISPOSTE_OPENAI = {
	/** Una parte: la prima riga non vuota, con `Spiegazione di prova N`. */
	'R-OA1': (r) => rispostaConParti(r, [{ text: righe(r)[0], description: `Spiegazione di prova ${r.numero}` }]),
	/** Due parti: le prime due righe non vuote, con `Spiegazione di prova N.1` e `N.2`. */
	'R-OA2': (r) => rispostaConParti(r, righe(r).slice(0, 2)
		.map((text, i) => ({ text, description: `Spiegazione di prova ${r.numero}.${i + 1}` }))),
	/** Nessuna parte. */
	'R-OA3': (r) => rispostaConParti(r, []),
	/** Una parte con un testo assente dal documento. */
	'R-OA4': (r) => rispostaConParti(r, [
		{ text: 'const testoAssente = 42;', description: `Spiegazione di prova ${r.numero}` }]),
	/** Una parte giudicata banale. */
	'R-OA5': (r) => rispostaConParti(r, [{ text: righe(r)[0], description: 'No exp' }]),
	/** Non conforme: messaggio con contenuto vuoto (un JSON troncato sarebbe richiesto di nuovo dalla libreria). */
	'R-OA6': (r) => ({ status: 200, body: rispostaOpenAI('', r.corpo.model) }),
	/** Errore del servizio non ripetuto dalla libreria. */
	'R-OA7': () => ({
		status: 401,
		body: { error: { message: 'Invalid API key (stub)', type: 'invalid_request_error', param: null, code: 'invalid_api_key' } },
	}),
};
const RISPOSTE_OLLAMA = {
	/** Lo stesso vettore non nullo per ogni testo. */
	'R-OL1': (r) => ({ status: 200, body: rispostaOllama(r.corpo) }),
	/** Non conforme: corpo senza `embeddings`. */
	'R-OL2': () => ({ status: 200, body: {} }),
	/** Errore del servizio, ripetuto dal client prima di segnalarlo. */
	'R-OL3': () => ({ status: 500, body: { error: 'errore interno (stub)' } }),
	// Risposte della CR-02 (Post-Modification Test Specification, sezione 3.2). N è il numero della
	// richiesta di spiegazione (POST /api/chat) ricevuta dallo stub nel test.
	/** Modelli installati: uno utilizzabile, uno di embedding e uno remoto. */
	'R-OT1': () => ({ status: 200, body: { models: MODELLI_OLLAMA } }),
	/** Come R-OT1, con in più un modello che ragiona prima di rispondere. */
	'R-OT2': () => ({ status: 200, body: { models: [...MODELLI_OLLAMA, MODELLO_RAGIONANTE] } }),
	/** Una parte: la prima riga non vuota, con `Spiegazione di prova N`. */
	'R-OC1': (r, n) => rispostaChatOllama(r, [{ text: righe(r)[0], description: `Spiegazione di prova ${n}` }]),
	/** Non conforme: il contenuto non è JSON. */
	'R-OC2': (r) => rispostaChatOllama(r, 'risposta non valida'),
	/** Due parti: la prima riga non vuota e un testo che non compare nel documento. */
	'R-OC3': (r, n) => rispostaChatOllama(r, [
		{ text: righe(r)[0], description: `Spiegazione di prova ${n}.1` },
		{ text: 'testo assente', description: `Spiegazione di prova ${n}.2` },
	]),
	/** Una parte: tutto il codice ricevuto, con il rientro portato da due a quattro spazi. */
	'R-OC4': (r, n) => rispostaChatOllama(r, [
		{ text: codiceDaSpiegare(r).replace(/^ {2}/gm, '    '), description: `Spiegazione di prova ${n}` },
	]),
	/** Due parti: la prima riga non vuota e l'ultima, la parentesi di chiusura, uguale in ogni funzione. */
	'R-OC5': (r, n) => rispostaChatOllama(r, [
		{ text: righe(r)[0], description: `Spiegazione di prova ${n}.1` },
		{ text: righe(r).at(-1), description: `Spiegazione di prova ${n}.2` },
	]),
};

const nonTrovato = { status: 404, body: { error: 'percorso non gestito dallo stub' } };

// Elenchi dei modelli della Post-Modification Test Specification (sezione 3.2).
const MODELLI_OPENAI = [{ id: 'gpt-6-luna' }, { id: 'gpt-4o' }];
const MODELLI_COMPATIBILE = [
	{ id: 'modello-prova' },
	{ id: 'modello-audio', capabilities: { function_calling: false } },
];

const MODELLI_OLLAMA = [
	{ name: 'modello-locale:latest', model: 'modello-locale:latest', capabilities: ['completion', 'tools'] },
	{ name: 'modello-embedding:latest', model: 'modello-embedding:latest', capabilities: ['embedding'] },
	{ name: 'modello-remoto:latest', model: 'modello-remoto:latest', remote_host: 'https://ollama.com:443', capabilities: ['completion'] },
];

const MODELLO_RAGIONANTE = { name: 'modello-ragionante:latest', model: 'modello-ragionante:latest', capabilities: ['completion', 'thinking'] };

const rispostaPredefinita = (modelli) => (r) => {
	switch (r.percorso) {
		case '/v1/chat/completions': return RISPOSTE_OPENAI['R-OA1'](r);
		case '/v1/models': return { status: 200, body: { object: 'list', data: modelli } };
		default: return nonTrovato;
	}
};

const openai = new ServerStub('OpenAI', PORTA_OPENAI, rispostaPredefinita(MODELLI_OPENAI));

const compatibile = new ServerStub('servizio compatibile', PORTA_COMPATIBILE, rispostaPredefinita(MODELLI_COMPATIBILE));

/** Numero della richiesta di spiegazione a Ollama, contando solo quelle a /api/chat. */
const numeroChat = (r) => ollama.richieste.filter((x) => x.percorso === '/api/chat' && x.numero <= r.numero).length;

/**
 * Gestore dello stub di Ollama: `embed` è la risposta del recupero, `chat(n)` quella della richiesta di
 * spiegazione numero n, `tags` quella dei modelli installati.
 * @param {{embed?: string, tags?: string, chat?: (n: number) => string}} risposte
 */
function gestoreOllama({ embed = 'R-OL1', tags = 'R-OT1', chat = () => 'R-OC1' } = {}) {
	return (r) => {
		switch (r.percorso) {
			case '/api/embed': return RISPOSTE_OLLAMA[embed](r);
			case '/api/tags': return RISPOSTE_OLLAMA[tags](r);
			case '/api/chat': {
				const n = numeroChat(r);
				return RISPOSTE_OLLAMA[chat(n)](r, n);
			}
			default: return nonTrovato;
		}
	};
}

const ollama = new ServerStub('Ollama', PORTA_OLLAMA, gestoreOllama());

module.exports = {
	openai, compatibile, ollama, RISPOSTE_OPENAI, RISPOSTE_OLLAMA, codiceDaSpiegare, gestoreOllama,
	PORTA_OPENAI, PORTA_COMPATIBILE, PORTA_OLLAMA, OPENAI_BASE_URL,
};
