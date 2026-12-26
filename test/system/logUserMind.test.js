// Test di sistema del comando Log User Mind (TC_16…TC_18).
const assert = require('assert');
const { P1, P2, prepara, esegui, leggiNotifiche, attendiNotifica, riepilogoProfilo } = require('./helpers');

/** Passi e oracolo comuni: una sola notifica informativa, con il testo atteso per il profilo. */
async function verificaRiepilogo(profilo, testo) {
	await prepara({ profilo });

	await esegui('Log User Mind');

	await attendiNotifica(testo);
	assert.deepStrictEqual(await leggiNotifiche(), [{ tipo: 'info', testo }]);
}

suite('Log User Mind', () => {
	test('TC_16 senza profilo mostra l\'avviso', () => verificaRiepilogo(null, 'No user profile found.'));

	test('TC_17 mostra le sette voci del profilo completo', () => verificaRiepilogo(P1, riepilogoProfilo(P1)));

	test('TC_18 mostra N/A per le risposte mancanti', () => verificaRiepilogo(P2, riepilogoProfilo(P2)));
});
