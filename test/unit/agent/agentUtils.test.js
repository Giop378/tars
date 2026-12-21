// Test di unità di src/agent/agentUtils.js (UT-06 – UT-08).
const assert = require('assert');
const sinon = require('sinon');
const {
	doubleBraces,
	extractUsedConstructs,
} = require('../../../src/agent/agentUtils');

suite('agent/agentUtils.js', () => {
	teardown(() => sinon.restore());

	test('UT-06 doubleBraces raddoppia ogni graffa e lascia invariato il resto', () => {
		assert.strictEqual(doubleBraces('if (a) { b({x: 1}); }'), 'if (a) {{ b({{x: 1}}); }}');
		assert.strictEqual(doubleBraces('return a + b;'), 'return a + b;');
	});

	test('UT-07 extractUsedConstructs restituisce solo i costrutti usati, come parola intera, separati da una riga vuota', () => {
		const importati = {
			somma: { code: 'function somma(a, b) { return a + b; }', filePath: 'mat.js' },
			sommaTutti: { code: 'function sommaTutti(v) {}', filePath: 'mat.js' },
			stampa: { code: 'function stampa(x) {}', filePath: 'io.js' },
		};

		const risultato = extractUsedConstructs('const r = somma(1, 2);\nstampa(r);', importati);

		assert.strictEqual(risultato, 'function somma(a, b) { return a + b; }\n\nfunction stampa(x) {}');
	});

	test('UT-08 extractUsedConstructs restituisce una stringa vuota se nessun costrutto è usato', () => {
		assert.strictEqual(extractUsedConstructs('let a = 1;', {}), '');
		assert.strictEqual(extractUsedConstructs('let a = 1;', { somma: { code: 'x', filePath: 'm.js' } }), '');
	});
});
