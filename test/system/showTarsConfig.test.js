// Test di sistema del comando Show Tars Config (TC_07, TC_08).
const assert = require('assert');
const { C1, prepara, esegui, leggiNotifiche, attendiNotifica } = require('./helpers');

suite('Show Tars Config', () => {
	test('TC_07 senza configurazione mostra l\'avviso', async () => {
		await prepara({ configurazione: null });

		await esegui('Show Tars Config');

		await attendiNotifica('No TARS configuration found');
		assert.strictEqual((await leggiNotifiche()).length, 1);
	});

	test('TC_08 mostra il riepilogo della configurazione con la chiave mascherata', async () => {
		await prepara({ configurazione: C1 });

		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.strictEqual(testo, '- LLM: gpt-4o - Type: openai - OpenAI API: ******');
		assert.ok(!testo.includes(C1.chiave));
	});
});
