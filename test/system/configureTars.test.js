// Test di sistema del comando Configure Tars (TC_01…TC_06, TC_61…TC_69).
const assert = require('assert');
const { By } = require('vscode-extension-tester');
const { openai, compatibile } = require('./stub/stubServizi');
const {
	C1, C2, P1, driver, pausa, prepara, esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche, titoliEditor,
	chiudiEditor, nelPannello, scegliServizio, compilaConfigurazione, apriFile, verificaSpiegazioneCompletata,
} = require('./helpers');

const AVVISO_CHIAVE_OPENAI = 'Please insert your OpenAI API Key.';
const AVVISO_INDIRIZZO = 'Please insert a valid service address.';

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

function verificaChiave(chiave, servizio = openai) {
	assert.ok(servizio.richieste.length > 0, `Nessuna richiesta allo stub ${servizio.nome}`);
	for (const { intestazioni } of servizio.richieste) {
		assert.strictEqual(intestazioni.authorization, `Bearer ${chiave}`);
	}
}

/** true se l'utente vede l'avviso: finestra di avviso oppure testo nel pannello. */
async function avvisoVisibile(avviso) {
	try {
		const finestra = await driver().switchTo().alert();
		const testo = await finestra.getText();
		await finestra.accept();
		return testo.includes(avviso);
	} catch (errore) {
		if (errore.name !== 'NoSuchAlertError') {
			throw errore;
		}
	}
	return nelPannello(async (pannello) =>
		(await (await pannello.findWebElement(By.css('body'))).getText()).includes(avviso));
}

/** Passi e oracolo comuni ai test con dati mancanti o non validi (TC_05, TC_06, TC_65…TC_69). */
async function verificaDatiNonValidi(dati, avvisoAtteso) {
	await prepara({ configurazione: null });

	await esegui('Configure Tars');
	await compilaConfigurazione(dati);
	await pausa(1500); // tempo per l'avviso e per un eventuale salvataggio

	const avviso = await avvisoVisibile(avvisoAtteso);
	await esegui('Show Tars Config');
	await attendiNotifica('No TARS configuration found');
	const notifiche = await leggiNotifiche();
	assert.ok(!notifiche.some((n) => n.testo === 'Configuration saved!'), 'La configurazione è stata salvata');
	assert.ok(avviso, `Il pannello non mostra l'avviso "${avvisoAtteso}"`);
}

/** Oracolo comune a TC_61 e TC_62: Explain Code usa il servizio compatibile configurato con C2. */
async function verificaServizioCompatibile() {
	await verificaSpiegazioneCompletata({ servizio: compatibile, modello: C2.modello });
	verificaChiave(C2.chiave, compatibile);
	for (const { corpo } of compatibile.richieste) {
		assert.strictEqual(corpo.tools.length, 1);
		assert.strictEqual(corpo.tools[0].type, 'function');
		assert.strictEqual(corpo.response_format, undefined);
	}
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

	test('TC_05 con la chiave vuota avvisa e non salva', () => verificaDatiNonValidi({ chiave: '' }, AVVISO_CHIAVE_OPENAI));

	test('TC_06 con una chiave di soli spazi avvisa e non salva', () => verificaDatiNonValidi({ chiave: '   ' }, AVVISO_CHIAVE_OPENAI));

	test('TC_61 (CR-03) salva un servizio compatibile, usato poi da Explain Code', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega(C2);

		await verificaServizioCompatibile();
	});

	test('TC_62 (CR-03) il servizio compatibile sostituisce OpenAI', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await configuraESpiega(C2);

		await verificaServizioCompatibile();
	});

	test('TC_63 (CR-03) per un servizio dell\'elenco l\'indirizzo è già compilato', async () => {
		await prepara({ configurazione: null });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await scegliServizio(pannello, 'Groq');
			assert.strictEqual(await (await pannello.findWebElement(By.id('baseUrl'))).getAttribute('value'),
				'https://api.groq.com/openai/v1');
		});
		await compilaConfigurazione({ servizio: 'Groq', modello: 'modello-prova', chiave: 'sk-test-tars' });
		await attendiNotifica('Configuration saved!');
		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.ok(testo.includes('- Base URL: https://api.groq.com/openai/v1'), testo);
	});

	test('TC_64 (CR-03) OpenAI sostituisce il servizio compatibile', async () => {
		await prepara({ configurazione: C2, profilo: P1 });

		await configuraESpiega({ chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-tars');
	});

	test('TC_65 (CR-03) con l\'indirizzo vuoto avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C2, indirizzo: '' }, AVVISO_INDIRIZZO));

	test('TC_66 (CR-03) con un indirizzo http verso un altro computer avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C2, indirizzo: 'http://servizio.example/v1' }, AVVISO_INDIRIZZO));

	test('TC_67 (CR-03) con un testo che non è un indirizzo avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C2, indirizzo: 'indirizzo-non-valido' }, AVVISO_INDIRIZZO));

	test('TC_68 (CR-03) con il modello vuoto avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C2, modello: '' }, 'Please insert the model name.'));

	test('TC_69 (CR-03) con un servizio compatibile e la chiave vuota avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C2, chiave: '' }, 'Please insert your API Key.'));
});
