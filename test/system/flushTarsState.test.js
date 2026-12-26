// Test di sistema del comando Flush Tars State (TC_19, TC_20).
const assert = require('assert');
const { P1, pausa, prepara, esegui, leggiNotifiche, attendiNotifica } = require('./helpers');

/** Passi e oracolo comuni ai due test: cambia solo il profilo di partenza. */
async function verificaAzzeramento(profilo) {
	await prepara({ profilo });

	await esegui('Flush Tars State');
	await pausa(1000); // tempo per un'eventuale notifica
	assert.deepStrictEqual(await leggiNotifiche(), []);
	await esegui('Log User Mind');

	await attendiNotifica('No user profile found.');
	assert.strictEqual((await leggiNotifiche()).length, 1);
}

suite('Flush Tars State', () => {
	test('TC_19 azzera il profilo salvato', () => verificaAzzeramento(P1));

	test('TC_20 senza profilo non produce errori', () => verificaAzzeramento(null));
});
