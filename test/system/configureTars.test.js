// Test di sistema del comando Configure Tars (TC_01…TC_06).
const assert = require('assert');
const { By } = require('vscode-extension-tester');
const { openai } = require('./stub/stubServizi');
const {
	C1, P1, driver, pausa, prepara, esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche, titoliEditor,
	chiudiEditor, nelPannello, compilaConfigurazione, apriFile, verificaSpiegazioneCompletata,
} = require('./helpers');

const AVVISO_CHIAVE = 'Please insert your OpenAI API Key.';

/** Salva la configurazione dal pannello, poi esegue Explain Code su esempio.js. */
async function configuraESpiega(configurazione) {
	await esegui('Configure Tars');
	await compilaConfigurazione(configurazione);
	await attendiNotifica('Configuration saved!');
	await chiudiEditor();
	await cancellaNotifiche();
	await apriFile('esempio.js');
	await esegui('Explain Code');
}

function verificaChiave(chiave) {
	assert.ok(openai.richieste.length > 0, 'Nessuna richiesta a OpenAI');
	for (const { intestazioni } of openai.richieste) {
		assert.strictEqual(intestazioni.authorization, `Bearer ${chiave}`);
	}
}

/** true se l'utente vede l'avviso: finestra di avviso oppure testo nel pannello. */
async function avvisoVisibile() {
	try {
		const finestra = await driver().switchTo().alert();
		const testo = await finestra.getText();
		await finestra.accept();
		return testo.includes(AVVISO_CHIAVE);
	} catch (errore) {
		if (errore.name !== 'NoSuchAlertError') {
			throw errore;
		}
	}
	return nelPannello(async (pannello) =>
		(await (await pannello.findWebElement(By.css('body'))).getText()).includes(AVVISO_CHIAVE));
}

/** Passi e oracolo comuni a TC_05 e TC_06. */
async function verificaChiaveNonValida(chiave) {
	await prepara({ configurazione: null });

	await esegui('Configure Tars');
	await compilaConfigurazione({ chiave });
	await pausa(1500); // tempo per l'avviso e per un eventuale salvataggio

	const avviso = await avvisoVisibile();
	await esegui('Show Tars Config');
	await attendiNotifica('No TARS configuration found');
	const notifiche = await leggiNotifiche();
	assert.ok(!notifiche.some((n) => n.testo === 'Configuration saved!'), 'La configurazione è stata salvata');
	assert.ok(avviso, `Il pannello non mostra l'avviso "${AVVISO_CHIAVE}"`);
}

suite('Configure Tars', () => {
	test('TC_01 salva la configurazione, usata poi da Explain Code', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			assert.strictEqual(await (await pannello.findWebElement(By.css('h2'))).getText(), 'TARS LLM Configuration');
			assert.strictEqual(
				await (await pannello.findWebElement(By.css('#llmName option:checked'))).getText(), 'GPT-4o');
		});
		assert.deepStrictEqual(await titoliEditor(), ['TARS Configuration']);
		await compilaConfigurazione({ chiave: 'sk-test-tars' });
		await attendiNotifica('Configuration saved!');
		await cancellaNotifiche();
		await apriFile('esempio.js');
		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-tars');
	});

	test('TC_02 la nuova configurazione sostituisce la precedente', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await configuraESpiega({ chiave: 'sk-test-nuova' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-nuova');
	});

	test('TC_03 salva il modello scelto (GPT-4.1 Mini)', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ modello: 'GPT-4.1 Mini', chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-4.1-mini' });
		for (const { corpo } of openai.richieste) {
			assert.strictEqual(corpo.response_format.type, 'json_schema');
			assert.strictEqual(corpo.tools, undefined);
		}
	});

	test('TC_04 con GPT-3.5 Turbo la risposta è chiesta come chiamata di funzione', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ modello: 'GPT-3.5 Turbo', chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-3.5-turbo' });
		for (const { corpo } of openai.richieste) {
			assert.strictEqual(corpo.tools.length, 1);
			assert.strictEqual(corpo.tools[0].type, 'function');
			assert.strictEqual(corpo.response_format, undefined);
		}
	});

	test('TC_05 con la chiave vuota avvisa e non salva', () => verificaChiaveNonValida(''));

	test('TC_06 con una chiave di soli spazi avvisa e non salva', () => verificaChiaveNonValida('   '));
});
