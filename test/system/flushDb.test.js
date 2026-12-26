// Test di sistema del comando Flush DB (TC_57, TC_58).
const assert = require('assert');
const { C1, P1, pausa, prepara, esegui, leggiNotifiche, verificaArchivioConExplainCode } = require('./helpers');

/** Passi e oracolo comuni ai due test. */
async function verificaSvuotamento() {
	await esegui('Flush DB');
	await pausa(1500); // il comando non dà un segnale di fine: tempo per eventuali notifiche
	assert.deepStrictEqual(await leggiNotifiche(), []);

	await verificaArchivioConExplainCode({ conDocumenti: false });
}

suite('Flush DB', () => {
	test('TC_57 svuota l\'archivio dei documenti', async () => {
		await prepara({ configurazione: C1, profilo: P1, documenti: true });

		await verificaSvuotamento();
	});

	test('TC_58 con l\'archivio vuoto non produce errori', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await verificaSvuotamento();
	});
});
