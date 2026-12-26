// Test di sistema del comando Toggle Decorations (TC_42…TC_47).
const assert = require('assert');
const {
	C1, P1, DECORAZIONI_ESEMPIO, pausa, attendi, prepara, esegui, leggiNotifiche, chiudiEditor, apriFile,
	leggiDecorazioni, spiegaEsempio,
} = require('./helpers');

const preparaBase = () => prepara({ configurazione: C1, profilo: P1 });

const attendiDecorazioniNascoste = () =>
	attendi(leggiDecorazioni, (elenco) => elenco.length === 0, 'Decorazioni ancora visibili');

async function verificaDecorazioniVisibili() {
	await attendi(leggiDecorazioni, (elenco) => elenco.length === DECORAZIONI_ESEMPIO.length, 'Decorazioni non visibili');
	assert.deepStrictEqual(await leggiDecorazioni(), DECORAZIONI_ESEMPIO);
}

/** Per i casi senza effetto: il comando non dà un segnale di fine. */
async function verificaNessunEffetto() {
	await pausa(1500);
	assert.deepStrictEqual(await leggiNotifiche(), []);
}

suite('Toggle Decorations', () => {
	test('TC_42 nasconde le decorazioni visibili', async () => {
		await preparaBase();
		await spiegaEsempio();

		await esegui('Toggle Decorations');

		await attendiDecorazioniNascoste();
		assert.deepStrictEqual(await leggiNotifiche(), []);
	});

	test('TC_43 mostra di nuovo le decorazioni nascoste', async () => {
		await preparaBase();
		await spiegaEsempio();
		await esegui('Toggle Decorations');
		await attendiDecorazioniNascoste();

		await esegui('Toggle Decorations');

		await verificaDecorazioniVisibili();
	});

	test('TC_44 senza spiegazioni non ha effetto', async () => {
		await preparaBase();
		await apriFile('esempio.js');

		await esegui('Toggle Decorations');

		await verificaNessunEffetto();
		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	test('TC_45 non mostra le decorazioni su un documento non spiegato', async () => {
		await preparaBase();
		await spiegaEsempio();
		await esegui('Toggle Decorations');
		await attendiDecorazioniNascoste();
		await apriFile('esempio2.js');

		await esegui('Toggle Decorations');
		await pausa(1500); // tempo per un'eventuale comparsa

		assert.deepStrictEqual(await leggiDecorazioni(), []);
	});

	test('TC_46 senza un editor attivo non ha effetto', async () => {
		await preparaBase();
		await spiegaEsempio();
		await chiudiEditor();

		await esegui('Toggle Decorations');

		await verificaNessunEffetto();
	});

	test('TC_47 tornando sul documento spiegato mostra di nuovo le decorazioni', async () => {
		await preparaBase();
		await spiegaEsempio();
		await apriFile('esempio2.js');
		await apriFile('esempio.js');

		await esegui('Toggle Decorations');

		await verificaDecorazioniVisibili();
		assert.deepStrictEqual(await leggiNotifiche(), []);
	});
});
