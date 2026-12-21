// Test di unità di src/utils/cache.js (UT-01 – UT-05).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sinon = require('sinon');
const { percorsoSorgente, ricaricaModulo, catturaConsole } = require('../helpers');

// Il modulo salva la cache accanto a sé, in src/utils/explanationCache.json.
const FILE_CACHE = path.join(path.dirname(percorsoSorgente('utils/cache.js')), 'explanationCache.json');
const FILE_COPIA = FILE_CACHE + '.copia-test';

const hash = (testo) => crypto.createHash('sha256').update(testo).digest('hex');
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
		assert.strictEqual(cache.getCachedExplanation('function f() {}'), undefined);
	});

	test('UT-02 storeExplanation rende la spiegazione leggibile e la salva su file con chiave SHA-256', () => {
		const spiegazione = [{ text: 'return 1;', description: 'Restituisce 1' }];

		cache.storeExplanation('codice A', spiegazione);

		assert.deepStrictEqual(cache.getCachedExplanation('codice A'), spiegazione);
		const suDisco = JSON.parse(fs.readFileSync(FILE_CACHE, 'utf-8'));
		assert.deepStrictEqual(suDisco, { [hash('codice A')]: spiegazione });
	});

	test('UT-03 testi diversi (stesso codice, profilo diverso) hanno chiavi diverse', () => {
		cache.storeExplanation('codice' + 'profilo 1', [{ text: 'x', description: 'uno' }]);

		assert.strictEqual(cache.getCachedExplanation('codice' + 'profilo 2'), undefined);
	});

	test('UT-04 all\'importazione carica le spiegazioni già presenti nel file', () => {
		const spiegazione = [{ text: 'let a = 1;', description: 'No exp' }];
		fs.writeFileSync(FILE_CACHE, JSON.stringify({ [hash('codice B')]: spiegazione }), 'utf-8');

		cache = ricaricaModulo('utils/cache.js');

		assert.deepStrictEqual(cache.getCachedExplanation('codice B'), spiegazione);
	});

	test('UT-05 con un file di cache non valido avvisa e parte da una cache vuota senza errori', async () => {
		fs.writeFileSync(FILE_CACHE, '{ non è JSON', 'utf-8');

		const righe = await catturaConsole(() => { cache = ricaricaModulo('utils/cache.js'); });

		assert.ok(righe.some((r) => r.metodo === 'warn' && r.testo.includes('Failed to parse cache file')));
		assert.strictEqual(cache.getCachedExplanation('codice B'), undefined);
		// La cache resta utilizzabile: il primo salvataggio riscrive un file valido.
		cache.storeExplanation('codice B', [{ text: 'x', description: 'y' }]);
		assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(FILE_CACHE, 'utf-8'))), [hash('codice B')]);
	});
});
