// Test di unità di src/utils/logger.js (UT-15 – UT-16).
const assert = require('assert');
const sinon = require('sinon');
const { logger } = require('../../../src/utils/logger');
const { catturaConsole } = require('../helpers');

const RESET = '\x1b[0m';
const MAGENTA = '\x1b[35m';

suite('utils/logger.js', () => {
	teardown(() => sinon.restore());

	test('UT-15 ogni livello scrive data, livello e sottosistema in maiuscolo con il colore del sottosistema', async () => {
		const livelli = { info: 'INFO', warn: 'WARN', error: 'ERROR', success: 'SUCCESS', debug: 'DEBUG' };

		const righe = await catturaConsole(() => {
			for (const metodo of Object.keys(livelli)) {
				logger[metodo]('agent', `messaggio ${metodo}`);
			}
		});

		assert.strictEqual(righe.length, 5);
		Object.entries(livelli).forEach(([metodo, livello], i) => {
			assert.strictEqual(righe[i].metodo, 'log');
			const formato = new RegExp(
				`^\\x1b\\[35m\\[\\d{4}-\\d{2}-\\d{2}T[^\\]]+Z\\] \\[${livello}\\] \\[AGENT\\] messaggio ${metodo}\\x1b\\[0m$`
			);
			assert.match(righe[i].testo, formato);
		});
		assert.ok(righe[0].testo.startsWith(MAGENTA));
	});

	test('UT-16 un sottosistema senza colore associato usa il colore di reset', async () => {
		const righe = await catturaConsole(() => logger.info('sconosciuto', 'ciao'));

		assert.strictEqual(righe.length, 1);
		assert.ok(righe[0].testo.startsWith(RESET + '['));
		assert.ok(righe[0].testo.includes('[INFO] [SCONOSCIUTO] ciao'));
	});
});
