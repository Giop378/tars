// Test di sistema del comando Show Tars Config (TC_07, TC_08, TC_70, TC_89, TC_103).
const assert = require('assert');
const { C1, C2, C3, prepara, esegui, leggiNotifiche, attendiNotifica } = require('./helpers');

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

	test('TC_70 (CR-03) per un servizio compatibile mostra anche l\'indirizzo, con la chiave mascherata', async () => {
		await prepara({ configurazione: C2 });

		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.strictEqual(testo,
			'- LLM: modello-prova - Type: openai-compatible - Base URL: http://localhost:8791/v1 - API Key: ******');
		assert.ok(!testo.includes(C2.chiave));
	});

	test('TC_89 (CR-02) per Ollama mostra modello, tipo, indirizzo e ragionamento spento, senza la riga della chiave', async () => {
		await prepara({ configurazione: C3 });

		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.strictEqual(testo, '- LLM: modello-locale - Type: ollama - Base URL: http://localhost:11434 - Reasoning: off');
	});

	test('TC_103 (CR-02) per Ollama indica il ragionamento acceso', async () => {
		await prepara({ configurazione: { ...C3, ragionamento: true } });

		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.strictEqual(testo, '- LLM: modello-locale - Type: ollama - Base URL: http://localhost:11434 - Reasoning: on');
	});
});
