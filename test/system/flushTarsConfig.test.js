// Test di sistema del comando Flush Tars Config (TC_09, TC_10).
const assert = require('assert');
const { C1, prepara, esegui, leggiNotifiche, attendiNotifica } = require('./helpers');

/** Passi e oracolo comuni ai due test: cambia solo la configurazione di partenza. */
async function verificaCancellazione(configurazione) {
	await prepara({ configurazione });

	await esegui('Flush Tars Config');
	await attendiNotifica('TARS configuration cleared');
	await esegui('Show Tars Config');
	await attendiNotifica('No TARS configuration found');

	assert.deepStrictEqual(await leggiNotifiche(), [
		{ tipo: 'info', testo: 'TARS configuration cleared' },
		{ tipo: 'info', testo: 'No TARS configuration found' },
	]);
}

suite('Flush Tars Config', () => {
	test('TC_09 cancella la configurazione salvata', () => verificaCancellazione(C1));

	test('TC_10 senza configurazione non produce errori', () => verificaCancellazione(null));
});
