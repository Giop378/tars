// Test di sistema del comando Index Project (TC_48…TC_53).
const assert = require('assert');
const { VSBrowser } = require('vscode-extension-tester');
const { ollama, RISPOSTE_OLLAMA } = require('./stub/stubServizi');
const {
	C1, P1, MARCATORE, DURATA_CON_TENTATIVI, pausa, attendi, prepara, esegui, leggiNotifiche, attendiNotifica,
	testiOllama, attendiTentativi, verificaArchivioConExplainCode,
} = require('./helpers');

const COMPLETATO = 'Project Completely Indexed';
const SENZA_PDF = 'No PDF documents found.';

/** Passi e oracolo comuni a TC_48 e TC_52. */
async function verificaIndicizzazione() {
	await esegui('Index Project');

	await attendiNotifica(COMPLETATO);
	assert.deepStrictEqual((await leggiNotifiche()).map((n) => n.testo), [COMPLETATO]);
	const testi = testiOllama();
	assert.strictEqual(testi.length, 1);
	assert.ok(testi[0].includes(MARCATORE), `Testo inviato a Ollama senza il marcatore: ${testi[0]}`);

	await verificaArchivioConExplainCode({ conDocumenti: true });
}

/** Attende una notifica di errore e verifica che non ne compaiano altre. */
async function verificaSoloErrore() {
	await attendi(leggiNotifiche, (elenco) => elenco.some((n) => n.tipo === 'error'), 'Nessuna notifica di errore');
	await pausa(1500); // tempo per eventuali altre notifiche
	assert.deepStrictEqual((await leggiNotifiche()).map((n) => n.tipo), ['error']);
}

suite('Index Project', () => {
	test('TC_48 indicizza i documenti, usati poi da Explain Code', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await verificaIndicizzazione();
	});

	test('TC_49 senza PDF mostra l\'avviso e non contatta Ollama', async () => {
		await prepara({ cartella: 'senza-pdf' });

		await esegui('Index Project');

		assert.strictEqual((await attendiNotifica(SENZA_PDF)).tipo, 'warning');
		await pausa(1500); // tempo per eventuali altre notifiche o richieste
		assert.deepStrictEqual((await leggiNotifiche()).map((n) => n.testo), [SENZA_PDF]);
		assert.strictEqual(ollama.richieste.length, 0);
	});

	test('TC_50 notifica una risposta non conforme di Ollama e non popola l\'archivio', async () => {
		await prepara({ configurazione: C1, profilo: P1 });
		ollama.gestore = RISPOSTE_OLLAMA['R-OL2'];

		await esegui('Index Project');

		await verificaSoloErrore();
		assert.strictEqual(ollama.richieste.length, 1);
		await verificaArchivioConExplainCode({ conDocumenti: false });
	});

	test('TC_51 notifica un errore del servizio Ollama e non popola l\'archivio', async function () {
		this.timeout(DURATA_CON_TENTATIVI);
		await prepara({ configurazione: C1, profilo: P1 });
		ollama.gestore = RISPOSTE_OLLAMA['R-OL3'];

		await esegui('Index Project');
		await attendiTentativi();

		await verificaSoloErrore();
		await verificaArchivioConExplainCode({ conDocumenti: false });
	});

	test('TC_52 con l\'archivio già popolato completa una nuova indicizzazione', async () => {
		await prepara({ configurazione: C1, profilo: P1, documenti: true });

		await verificaIndicizzazione();
	});

	test('TC_53 con un PDF non leggibile il comando fallisce e non contatta Ollama', async () => {
		await prepara({ cartella: 'pdf-non-leggibile' });
		// È VS Code a segnalare il fallimento, in una finestra che con --hidden_window non mostra.
		const attese = VSBrowser.instance.isHiddenWindow
			? []
			: [{ tipo: 'finestra', testo: 'Command \'Index Project\' resulted in an error' }];

		await esegui('Index Project');

		await attendi(leggiNotifiche, (elenco) => elenco.length >= attese.length, 'Fallimento non segnalato');
		await pausa(1500); // tempo per eventuali altre notifiche o richieste
		assert.deepStrictEqual(await leggiNotifiche(), attese);
		assert.strictEqual(ollama.richieste.length, 0);
	});
});
