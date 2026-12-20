// Test di unità di src/agent/agentUtils.js (UT-06 – UT-14).
const assert = require('assert');
const sinon = require('sinon');
const {
	doubleBraces,
	cleanLLMAnswer,
	formatTemplate,
	extractUsedConstructs,
} = require('../../../src/agent/agentUtils');

suite('agent/agentUtils.js', () => {
	teardown(() => sinon.restore());

	test('UT-06 doubleBraces raddoppia ogni graffa e lascia invariato il resto', () => {
		assert.strictEqual(doubleBraces('if (a) { b({x: 1}); }'), 'if (a) {{ b({{x: 1}}); }}');
		assert.strictEqual(doubleBraces('return a + b;'), 'return a + b;');
	});

	test('UT-07 cleanLLMAnswer elimina il ragionamento che termina con </think>', () => {
		assert.strictEqual(cleanLLMAnswer('<think>ragiono...</think>\nOK'), 'OK');
	});

	test('UT-08 cleanLLMAnswer estrae il contenuto di un blocco ```json, anche preceduto da spazio o a capo', () => {
		const atteso = '\n[{"text": "a", "description": "b"}]\n';
		for (const inizio of ['```json', ' ```json', '\n```json']) {
			assert.strictEqual(cleanLLMAnswer(inizio + atteso + '```'), atteso, `inizio ${JSON.stringify(inizio)}`);
		}
	});

	test('UT-09 cleanLLMAnswer estrae il contenuto di un blocco del linguaggio indicato', () => {
		assert.strictEqual(cleanLLMAnswer('```python\nx = 1\n```', 'python'), '\nx = 1\n');
	});

	test('UT-10 cleanLLMAnswer lascia invariata una risposta senza delimitatori', () => {
		assert.strictEqual(cleanLLMAnswer('NOT OK\nLa descrizione è incompleta.'), 'NOT OK\nLa descrizione è incompleta.');
	});

	test('UT-11 cleanLLMAnswer estrae il contenuto di un blocco ``` senza linguaggio', () => {
		assert.strictEqual(cleanLLMAnswer('```\nOK\n```'), '\nOK\n');
	});

	test('UT-12 formatTemplate sostituisce i segnaposto noti e lascia quelli sconosciuti', () => {
		assert.strictEqual(
			formatTemplate('Ciao {nome}, livello {livello}, {altro}', { nome: 'Ada', livello: 'Expert' }),
			'Ciao Ada, livello Expert, {altro}'
		);
	});

	test('UT-13 extractUsedConstructs restituisce solo i costrutti usati, come parola intera, separati da una riga vuota', () => {
		const importati = {
			somma: { code: 'function somma(a, b) { return a + b; }', filePath: 'mat.js' },
			sommaTutti: { code: 'function sommaTutti(v) {}', filePath: 'mat.js' },
			stampa: { code: 'function stampa(x) {}', filePath: 'io.js' },
		};

		const risultato = extractUsedConstructs('const r = somma(1, 2);\nstampa(r);', importati);

		assert.strictEqual(risultato, 'function somma(a, b) { return a + b; }\n\nfunction stampa(x) {}');
	});

	test('UT-14 extractUsedConstructs restituisce una stringa vuota se nessun costrutto è usato', () => {
		assert.strictEqual(extractUsedConstructs('let a = 1;', {}), '');
		assert.strictEqual(extractUsedConstructs('let a = 1;', { somma: { code: 'x', filePath: 'm.js' } }), '');
	});
});
