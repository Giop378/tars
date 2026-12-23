// Test di sistema del comando Index Retrieve (TC_54…TC_56).
const assert = require('assert');
const { ollama, RISPOSTE_OLLAMA } = require('./stub/stubServizi');
const {
	C1, P1, RICHIESTE_CON_ERRORE, DURATA_CON_TENTATIVI, pausa, attendi, prepara, esegui, leggiNotifiche,
	testiOllama, attendiTentativi, verificaArchivioConExplainCode,
} = require('./helpers');

const QUERY = 'crea_area_assistenza';

/** Passi e oracolo comuni a TC_54 e TC_55. */
async function verificaRecupero() {
	await esegui('Index Retrieve');

	await attendi(() => ollama.richieste.length, (n) => n > 0, 'Nessuna richiesta a Ollama');
	await pausa(1500); // tempo per eventuali notifiche o altre richieste
	assert.deepStrictEqual(testiOllama(), [QUERY]);
	assert.deepStrictEqual(await leggiNotifiche(), []);
}

suite('Index Retrieve', () => {
	test('TC_54 con l\'archivio vuoto esegue il recupero senza errori', async () => {
		await prepara();

		await verificaRecupero();
	});

	test('TC_55 con documenti indicizzati esegue il recupero e non cambia l\'archivio', async () => {
		await prepara({ configurazione: C1, profilo: P1, documenti: true });

		await verificaRecupero();

		await verificaArchivioConExplainCode({ conDocumenti: true });
	});

	test('TC_56 gestisce un errore del servizio Ollama senza notifiche', async function () {
		this.timeout(DURATA_CON_TENTATIVI);
		await prepara();
		ollama.gestore = RISPOSTE_OLLAMA['R-OL3'];

		await esegui('Index Retrieve');
		await attendiTentativi();
		await pausa(1500); // tempo per un'eventuale notifica

		assert.deepStrictEqual(testiOllama(), Array(RICHIESTE_CON_ERRORE).fill(QUERY));
		assert.deepStrictEqual(await leggiNotifiche(), []);
	});
});
