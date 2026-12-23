// Test di sistema del comando Tars Help (TC_59).
const assert = require('assert');
const { prepara, esegui, attendiNotifica } = require('./helpers');

suite('Tars Help', () => {
	test('TC_59 mostra la descrizione dei comandi principali', async () => {
		await prepara();

		await esegui('Tars Help');

		const notifica = await attendiNotifica(/Tars Help/);
		assert.strictEqual(notifica.tipo, 'info');
		for (const comando of ['Configure Tars', 'Explain Code', 'Flush Tars State', 'Theory Of Mind Profiler']) {
			// Ogni comando compare tra virgolette, seguito dalla sua descrizione.
			assert.match(notifica.testo, new RegExp(`"${comando}": \\w+`));
		}
	});
});
