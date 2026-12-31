// Test di unità di src/utils/cache.js (UT-01 – UT-05, UT-76 – UT-81, UT-96 – UT-97, UT-132 – UT-133, UT-140).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sinon = require('sinon');
const { percorsoSorgente, ricaricaModulo, catturaConsole } = require('../helpers');

// Il modulo salva la cache accanto a sé, in src/utils/explanationCache.json.
const FILE_CACHE = path.join(path.dirname(percorsoSorgente('utils/cache.js')), 'explanationCache.json');
const FILE_COPIA = FILE_CACHE + '.copia-test';

const PROFILO = 'User profile: - experience: Beginner';
const GPT_4O = { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-test' };
const SPIEGAZIONE = [{ text: 'return 1;', description: 'Restituisce 1' }];

const leggiFileCache = () => JSON.parse(fs.readFileSync(FILE_CACHE, 'utf-8'));
const eliminaFileCache = () => fs.rmSync(FILE_CACHE, { force: true });

suite('utils/cache.js', () => {
	let cache;

	// Una cache già presente (uso reale dell'estensione) viene messa da parte e ripristinata alla fine.
	suiteSetup(() => {
		if (fs.existsSync(FILE_CACHE)) {
			fs.renameSync(FILE_CACHE, FILE_COPIA);
		}
	});

	suiteTeardown(() => {
		eliminaFileCache();
		if (fs.existsSync(FILE_COPIA)) {
			fs.renameSync(FILE_COPIA, FILE_CACHE);
		}
	});

	setup(() => {
		eliminaFileCache();
		cache = ricaricaModulo('utils/cache.js');
	});

	teardown(() => {
		sinon.restore();
		eliminaFileCache();
		// Azzera la cache in memoria per il test successivo.
		ricaricaModulo('utils/cache.js');
	});

	test('UT-01 getCachedExplanation restituisce undefined per un codice mai salvato', () => {
		assert.strictEqual(cache.getCachedExplanation('function f() {}', PROFILO, GPT_4O), undefined);
	});

	test('UT-02 storeExplanation rende la spiegazione leggibile e la salva su file con chiave SHA-256', () => {
		cache.storeExplanation('codice A', PROFILO, GPT_4O, SPIEGAZIONE);

		assert.deepStrictEqual(cache.getCachedExplanation('codice A', PROFILO, GPT_4O), SPIEGAZIONE);
		const suDisco = Object.entries(leggiFileCache());
		assert.strictEqual(suDisco.length, 1);
		assert.match(suDisco[0][0], /^[0-9a-f]{64}$/);
		assert.deepStrictEqual(suDisco[0][1], SPIEGAZIONE);
	});

	test('UT-03 testi diversi (stesso codice, profilo diverso) hanno chiavi diverse', () => {
		cache.storeExplanation('codice', 'profilo 1', GPT_4O, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice', 'profilo 2', GPT_4O), undefined);
	});

	test('UT-04 all\'importazione carica le spiegazioni già presenti nel file', () => {
		cache.storeExplanation('codice B', PROFILO, GPT_4O, SPIEGAZIONE);

		cache = ricaricaModulo('utils/cache.js');

		assert.deepStrictEqual(cache.getCachedExplanation('codice B', PROFILO, GPT_4O), SPIEGAZIONE);
	});

	test('UT-05 con un file di cache non valido avvisa e parte da una cache vuota senza errori', async () => {
		fs.writeFileSync(FILE_CACHE, '{ non è JSON', 'utf-8');

		const righe = await catturaConsole(() => { cache = ricaricaModulo('utils/cache.js'); });

		assert.ok(righe.some((r) => r.metodo === 'warn' && r.testo.includes('Failed to parse cache file')));
		assert.strictEqual(cache.getCachedExplanation('codice B', PROFILO, GPT_4O), undefined);
		// La cache resta utilizzabile: il primo salvataggio riscrive un file valido.
		cache.storeExplanation('codice B', PROFILO, GPT_4O, SPIEGAZIONE);
		assert.deepStrictEqual(Object.values(leggiFileCache()), [SPIEGAZIONE]);
	});

	test('UT-76 (CR-01) la spiegazione di un modello non è restituita per un altro modello', () => {
		cache.storeExplanation('codice', PROFILO, GPT_4O, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice', PROFILO, { ...GPT_4O, llmName: 'gpt-4.1-mini' }), undefined);
	});

	test('UT-77 (CR-01) la spiegazione di un modello non è restituita per un modello con lo stesso nome di un altro fornitore', () => {
		cache.storeExplanation('codice', PROFILO, GPT_4O, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice', PROFILO, { ...GPT_4O, llmType: 'altro-fornitore' }), undefined);
	});

	test('UT-78 (CR-01) le spiegazioni di due modelli per lo stesso codice e profilo sono conservate entrambe', () => {
		const altroModello = { ...GPT_4O, llmName: 'gpt-4.1-mini' };
		const altraSpiegazione = [{ text: 'return 1;', description: 'Termina restituendo 1' }];
		cache.storeExplanation('codice', PROFILO, GPT_4O, SPIEGAZIONE);
		cache.storeExplanation('codice', PROFILO, altroModello, altraSpiegazione);

		cache = ricaricaModulo('utils/cache.js');

		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, GPT_4O), SPIEGAZIONE);
		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, altroModello), altraSpiegazione);
	});

	test('UT-79 (CR-01) una voce salvata prima della CR-01, priva del modello, non è riusata e non produce errori', () => {
		// Nella baseline la chiave era l'hash di codice e profilo, senza il modello.
		const chiaveBaseline = crypto.createHash('sha256').update('codice' + PROFILO).digest('hex');
		fs.writeFileSync(FILE_CACHE, JSON.stringify({ [chiaveBaseline]: SPIEGAZIONE }), 'utf-8');

		cache = ricaricaModulo('utils/cache.js');

		assert.strictEqual(cache.getCachedExplanation('codice', PROFILO, GPT_4O), undefined);
		const nuova = [{ text: 'x', description: 'y' }];
		cache.storeExplanation('codice', PROFILO, GPT_4O, nuova);
		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, GPT_4O), nuova);
	});

	test('UT-80 (CR-01) con una chiave API diversa la spiegazione dello stesso modello è riusata', () => {
		cache.storeExplanation('codice', PROFILO, GPT_4O, SPIEGAZIONE);

		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, { ...GPT_4O, apiKey: 'sk-altra' }), SPIEGAZIONE);
	});

	test('UT-81 (CR-01) la spiegazione di un codice non è restituita per un altro codice, neppure se codice e profilo uniti danno lo stesso testo', () => {
		cache.storeExplanation('codice AB', 'C', GPT_4O, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice X', 'C', GPT_4O), undefined);
		assert.strictEqual(cache.getCachedExplanation('codice A', 'BC', GPT_4O), undefined);
	});

	test('UT-96 (CR-03) a parità di modello la spiegazione ottenuta da un indirizzo non è restituita per un altro', () => {
		const servizio = { llmName: 'modello-prova', llmType: 'openai-compatible', apiKey: 'sk-test', baseUrl: 'https://uno.example/v1' };
		cache.storeExplanation('codice', PROFILO, servizio, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice', PROFILO, { ...servizio, baseUrl: 'https://due.example/v1' }), undefined);
		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, servizio), SPIEGAZIONE);
	});

	test('UT-97 (CR-03) una spiegazione di OpenAI salvata prima della CR-03 è riusata', () => {
		// Dalla CR-01 la chiave è l'hash di codice, profilo, tipo e nome del modello.
		const chiaveCr01 = crypto.createHash('sha256').update(JSON.stringify(['codice', PROFILO, 'openai', 'gpt-4o'])).digest('hex');
		fs.writeFileSync(FILE_CACHE, JSON.stringify({ [chiaveCr01]: SPIEGAZIONE }), 'utf-8');

		cache = ricaricaModulo('utils/cache.js');

		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, { ...GPT_4O, baseUrl: undefined }), SPIEGAZIONE);
	});

	test('UT-132 (CR-02) a parità di nome del modello e di indirizzo, la spiegazione di Ollama non è restituita per un servizio compatibile, né il contrario', () => {
		const ollama = { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' };
		const compatibile = { ...ollama, llmType: 'openai-compatible', apiKey: 'sk-test' };
		cache.storeExplanation('codice-ollama', PROFILO, ollama, SPIEGAZIONE);
		cache.storeExplanation('codice-compatibile', PROFILO, compatibile, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice-ollama', PROFILO, compatibile), undefined);
		assert.strictEqual(cache.getCachedExplanation('codice-compatibile', PROFILO, ollama), undefined);
	});

	test('UT-133 (CR-02) con la stessa configurazione di Ollama la spiegazione è riusata, anche dopo il ricaricamento', () => {
		const ollama = { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' };
		cache.storeExplanation('codice', PROFILO, ollama, SPIEGAZIONE);

		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, { ...ollama }), SPIEGAZIONE);
		cache = ricaricaModulo('utils/cache.js');
		assert.deepStrictEqual(cache.getCachedExplanation('codice', PROFILO, { ...ollama }), SPIEGAZIONE);
	});

	test('UT-140 (CR-02) le spiegazioni di Ollama con e senza ragionamento restano distinte, e quelle già salvate restano valide', () => {
		const ollama = { llmName: 'modello-locale', llmType: 'ollama', baseUrl: 'http://localhost:11434' };
		cache.storeExplanation('codice', PROFILO, ollama, SPIEGAZIONE);
		cache.storeExplanation('codice-ragionato', PROFILO, { ...ollama, reasoning: true }, SPIEGAZIONE);

		assert.strictEqual(cache.getCachedExplanation('codice', PROFILO, { ...ollama, reasoning: true }), undefined);
		assert.strictEqual(cache.getCachedExplanation('codice-ragionato', PROFILO, ollama), undefined);
		assert.deepStrictEqual(cache.getCachedExplanation('codice-ragionato', PROFILO, { ...ollama, reasoning: true }), SPIEGAZIONE);
		// la chiave di una spiegazione senza ragionamento è quella usata prima della scelta
		const chiave = crypto.createHash('sha256')
			.update(JSON.stringify(['codice', PROFILO, 'ollama', 'modello-locale', 'http://localhost:11434'])).digest('hex');
		assert.ok(chiave in leggiFileCache());
	});
});
