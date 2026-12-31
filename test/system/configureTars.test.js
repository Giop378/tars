// Test di sistema del comando Configure Tars (TC_01…TC_06, TC_61…TC_69, TC_74…TC_79, TC_80…TC_88, TC_99…TC_102).
const assert = require('assert');
const { By } = require('vscode-extension-tester');
const { openai, compatibile, ollama, RISPOSTE_OPENAI, gestoreOllama } = require('./stub/stubServizi');
const {
	C1, C2, C3, INDIRIZZO_OLLAMA, P1, driver, pausa, prepara, esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche, titoliEditor,
	chiudiEditor, nelPannello, premi, scegliServizio, compilaCampi,
	compilaConfigurazione, apriFile, verificaSpiegazioneCompletata, richiesteOllama,
} = require('./helpers');

const AVVISO_CHIAVE_OPENAI = 'Please insert your OpenAI API Key.';
const AVVISO_INDIRIZZO = 'Please insert a valid service address.';

/** Salva la configurazione dal pannello, poi esegue Explain Code su esempio.js. */
async function configuraESpiega(configurazione) {
	await esegui('Configure Tars');
	await compilaConfigurazione(configurazione);
	await spiegaDopoSalvataggio();
}

/** Attende il salvataggio della configurazione ed esegue Explain Code su esempio.js. */
async function spiegaDopoSalvataggio() {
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

/** Testo di un elemento del pannello di Configure Tars, atteso finché non è vuoto. */
async function testoPannello(pannello, id) {
	const elemento = await pannello.findWebElement(By.id(id));
	await driver().wait(async () => (await elemento.getText()) !== '', 10000, `#${id} è vuoto`);
	return elemento.getText();
}

/** Nomi dei modelli visibili nell'elenco del pannello. */
async function modelliVisibili(pannello) {
	const elenco = await pannello.findWebElement(By.id('models'));
	if (!(await elenco.isDisplayed())) {
		return [];
	}
	return Promise.all((await elenco.findElements(By.css('option'))).map((voce) => voce.getText()));
}

/** Preme Load models e attende i modelli attesi. */
async function caricaModelli(pannello, attesi) {
	await premi(pannello, 'Load models');
	await driver().wait(async () => (await modelliVisibili(pannello)).length > 0, 10000, 'Elenco dei modelli assente');
	assert.deepStrictEqual(await modelliVisibili(pannello), attesi);
}

const scegliModello = async (pannello, nome) =>
	(await pannello.findWebElement(By.xpath(`//select[@id="models"]/option[.="${nome}"]`))).click();

/** Toglie dallo stub la richiesta dell'elenco, dopo averla verificata: restano quelle di spiegazione. */
function verificaRichiestaElenco(servizio, chiave) {
	assert.deepStrictEqual(servizio.richieste.map(({ metodo, percorso }) => [metodo, percorso]), [['GET', '/v1/models']]);
	assert.strictEqual(servizio.richieste[0].intestazioni.authorization, `Bearer ${chiave}`);
	servizio.ripristina();
}

/** Oracolo "spiegazione completata con Ollama" (CR-02), con il modello dato. */
const verificaOllama = (modello = C3.modello) => verificaSpiegazioneCompletata({ servizio: ollama, modello });

/** Oracolo comune a TC_61, TC_62 e TC_76: Explain Code usa il servizio compatibile configurato con C2. */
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
				await (await pannello.findWebElement(By.css('#service option:checked'))).getText(), 'OpenAI');
			assert.strictEqual(await (await pannello.findWebElement(By.id('modelName'))).getAttribute('value'), '');
		});
		assert.deepStrictEqual(await titoliEditor(), ['TARS Configuration']);
		await compilaConfigurazione(C1);
		await attendiNotifica('Configuration saved!');
		await cancellaNotifiche();
		await apriFile('esempio.js');
		await esegui('Explain Code');

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-tars');
	});

	test('TC_02 la nuova configurazione sostituisce la precedente', async () => {
		await prepara({ configurazione: C1, profilo: P1 });

		await configuraESpiega({ modello: 'gpt-4o', chiave: 'sk-test-nuova' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-nuova');
	});

	test('TC_03 salva il modello scritto (gpt-4.1-mini)', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ modello: 'gpt-4.1-mini', chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-4.1-mini' });
		for (const { corpo } of openai.richieste) {
			assert.strictEqual(corpo.response_format.type, 'json_schema');
			assert.strictEqual(corpo.tools, undefined);
		}
	});

	test('TC_04 con gpt-3.5-turbo la risposta è chiesta come chiamata di funzione', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ modello: 'gpt-3.5-turbo', chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-3.5-turbo' });
		for (const { corpo } of openai.richieste) {
			assert.strictEqual(corpo.tools.length, 1);
			assert.strictEqual(corpo.tools[0].type, 'function');
			assert.strictEqual(corpo.response_format, undefined);
		}
	});

	test('TC_05 con la chiave vuota avvisa e non salva', () => 
		verificaDatiNonValidi({ ...C1, chiave: '' }, AVVISO_CHIAVE_OPENAI));

	test('TC_06 con una chiave di soli spazi avvisa e non salva', () => 
		verificaDatiNonValidi({ ...C1, chiave: '   ' }, AVVISO_CHIAVE_OPENAI));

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

		await configuraESpiega(C1);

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

	test('TC_74 (CR-03) con un modello recente di OpenAI le richieste non indicano temperatura e limite di token', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ modello: 'gpt-6-luna', chiave: 'sk-test-tars' });

		await verificaSpiegazioneCompletata({ modello: 'gpt-6-luna' });
		for (const { corpo } of openai.richieste) {
			for (const parametro of ['temperature', 'max_tokens', 'max_completion_tokens']) {
				assert.ok(!(parametro in corpo), `La richiesta contiene ${parametro}`);
			}
			assert.strictEqual(corpo.response_format.type, 'json_schema');
		}
	});

	test('TC_75 (CR-03) il modello di OpenAI si sceglie dall\'elenco, filtrato con il testo scritto', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await compilaCampi(pannello, { chiave: 'sk-test-tars' });
			await caricaModelli(pannello, ['gpt-4o', 'gpt-6-luna']);
			await compilaCampi(pannello, { modello: '4o' });
			assert.deepStrictEqual(await modelliVisibili(pannello), ['gpt-4o']);
			await scegliModello(pannello, 'gpt-4o');
			verificaRichiestaElenco(openai, 'sk-test-tars');
			await premi(pannello, 'Save configuration');
		});
		await spiegaDopoSalvataggio();

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-tars');
	});

	test('TC_76 (CR-03) il modello di un servizio compatibile si sceglie dall\'elenco, senza quelli non adatti', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await compilaCampi(pannello, { ...C2, modello: undefined });
			await caricaModelli(pannello, ['modello-prova']);
			await scegliModello(pannello, 'modello-prova');
			assert.strictEqual(openai.richieste.length, 0);
			verificaRichiestaElenco(compatibile, C2.chiave);
			await premi(pannello, 'Save configuration');
		});
		await spiegaDopoSalvataggio();

		await verificaServizioCompatibile();
	});

	test('TC_77 (CR-03) se il servizio rifiuta la richiesta dell\'elenco, il nome del modello si può scrivere', async () => {
		await prepara({ configurazione: null });
		compatibile.rispondiCon(RISPOSTE_OPENAI['R-OA7']);

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await compilaCampi(pannello, { ...C2, modello: undefined });
			await premi(pannello, 'Load models');
			const motivo = await testoPannello(pannello, 'modelsError');
			assert.ok(motivo.includes('Model list not available') && motivo.includes('401'), motivo);
			assert.deepStrictEqual(await modelliVisibili(pannello), []);
			await compilaCampi(pannello, { modello: C2.modello });
			await premi(pannello, 'Save configuration');
		});
		await attendiNotifica('Configuration saved!');
		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.ok(testo.includes('- LLM: modello-prova'), testo);
	});

	test('TC_78 (CR-03) senza la chiave l\'elenco non è richiesto; inserita la chiave, la configurazione si salva', async () => {
		await prepara({ configurazione: null });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await premi(pannello, 'Load models');
			assert.strictEqual(await testoPannello(pannello, 'apiKeyError'), AVVISO_CHIAVE_OPENAI);
			await pausa(1500); // tempo per un'eventuale richiesta
			assert.strictEqual(openai.richieste.length, 0);
			await compilaCampi(pannello, C1);
			await premi(pannello, 'Save configuration');
		});

		await attendiNotifica('Configuration saved!');
	});

	test('TC_79 (CR-03) una chiave incollata con spazi all\'inizio e alla fine è usata senza spazi', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await configuraESpiega({ ...C2, chiave: ` ${C2.chiave} ` });

		await verificaServizioCompatibile();
	});

	test('TC_80 (CR-02) salva Ollama, con l\'indirizzo già compilato e senza chiave, usato poi da Explain Code', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await scegliServizio(pannello, 'Ollama');
			assert.strictEqual(await (await pannello.findWebElement(By.id('baseUrl'))).getAttribute('value'), INDIRIZZO_OLLAMA);
			assert.strictEqual(await (await pannello.findWebElement(By.id('apiKey'))).isDisplayed(), false, 'campo della chiave visibile');
			const casella = await pannello.findWebElement(By.id('reasoning'));
			assert.strictEqual(await casella.isDisplayed(), true, 'casella del ragionamento non visibile');
			assert.strictEqual(await casella.isSelected(), false, 'casella del ragionamento accesa');
		});
		await compilaConfigurazione(C3);
		await spiegaDopoSalvataggio();

		await verificaOllama();
	});

	test('TC_81 (CR-02) Ollama sostituisce il servizio compatibile e la chiave non è più mostrata', async () => {
		await prepara({ configurazione: C2, profilo: P1 });

		await configuraESpiega(C3);

		await verificaOllama();
		await cancellaNotifiche();
		await esegui('Show Tars Config');
		const { testo } = await attendiNotifica(/LLM/);
		assert.ok(!testo.includes('API Key'), testo);
	});

	test('TC_82 (CR-02) OpenAI sostituisce Ollama', async () => {
		await prepara({ configurazione: C3, profilo: P1 });

		await configuraESpiega(C1);

		await verificaSpiegazioneCompletata({ modello: 'gpt-4o' });
		verificaChiave('sk-test-tars');
		assert.deepStrictEqual([...richiesteOllama('/api/tags'), ...richiesteOllama('/api/chat')], []);
	});

	test('TC_83 (CR-02) con Ollama e l\'indirizzo vuoto avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C3, indirizzo: '' }, AVVISO_INDIRIZZO));

	test('TC_84 (CR-02) con Ollama e un indirizzo http verso un altro computer avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C3, indirizzo: 'http://ollama.example:11434' }, AVVISO_INDIRIZZO));

	test('TC_85 (CR-02) con Ollama e un testo che non è un indirizzo avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C3, indirizzo: 'indirizzo-non-valido' }, AVVISO_INDIRIZZO));

	test('TC_86 (CR-02) con Ollama e il modello vuoto avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C3, modello: '' }, 'Please insert the model name.'));

	test('TC_87 (CR-02) il modello di Ollama si sceglie dall\'elenco, senza quelli di embedding e remoti', async () => {
		await prepara({ configurazione: null, profilo: P1 });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await scegliServizio(pannello, 'Ollama');
			await caricaModelli(pannello, ['modello-locale:latest']);
			await scegliModello(pannello, 'modello-locale:latest');
			assert.deepStrictEqual(ollama.richieste.map(({ metodo, percorso }) => [metodo, percorso]), [['GET', '/api/tags']]);
			assert.strictEqual(ollama.richieste[0].intestazioni.authorization, undefined);
			assert.strictEqual(openai.richieste.length, 0);
			ollama.ripristina();
			await premi(pannello, 'Save configuration');
		});
		await spiegaDopoSalvataggio();

		await verificaOllama('modello-locale:latest');
	});

	test('TC_88 (CR-02) se Ollama non risponde alla richiesta dell\'elenco, il nome del modello si può scrivere', async () => {
		await prepara({ configurazione: null });

		await esegui('Configure Tars');
		await nelPannello(async (pannello) => {
			await compilaCampi(pannello, { servizio: 'Ollama', indirizzo: 'http://localhost:11435' });
			await premi(pannello, 'Load models');
			const motivo = await testoPannello(pannello, 'modelsError');
			assert.ok(motivo.includes('Model list not available'), motivo);
			assert.deepStrictEqual(await modelliVisibili(pannello), []);
			await compilaCampi(pannello, { modello: C3.modello });
			await premi(pannello, 'Save configuration');
		});
		await attendiNotifica('Configuration saved!');
		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.ok(testo.includes('- LLM: modello-locale') && testo.includes('- Base URL: http://localhost:11435'), testo);
		assert.strictEqual(richiesteOllama('/api/tags').length, 0);
	});

	test('TC_99 (CR-02) con Ollama e un indirizzo https verso un altro computer avvisa e non salva', () =>
		verificaDatiNonValidi({ ...C3, indirizzo: 'https://ollama.example' }, AVVISO_INDIRIZZO));

	/**
	 * TC_100…TC_102: salva Ollama con il modello e la scelta sul ragionamento dati, poi esegue Explain Code.
	 * `atteso` è il valore di think nelle richieste; undefined: parametro assente.
	 */
	async function verificaRagionamento(modello, ragionamento, atteso) {
		await prepara({ configurazione: null, profilo: P1 });
		ollama.gestore = gestoreOllama({ tags: modello === C3.modello ? 'R-OT1' : 'R-OT2' });

		await configuraESpiega({ ...C3, modello, ragionamento });

		await verificaSpiegazioneCompletata({ servizio: ollama, modello, ragionamento: atteso });
	}

	test('TC_100 (CR-02) con la casella spenta chiede di non ragionare a un modello che ragiona', () =>
		verificaRagionamento('modello-ragionante', false, false));

	test('TC_101 (CR-02) con la casella accesa chiede di ragionare a un modello che ragiona', () =>
		verificaRagionamento('modello-ragionante', true, true));

	test('TC_102 (CR-02) con la casella accesa e un modello che non ragiona la scelta è salvata ma non inviata', async () => {
		await verificaRagionamento(C3.modello, true, undefined);
		await cancellaNotifiche();

		await esegui('Show Tars Config');

		const { testo } = await attendiNotifica(/LLM/);
		assert.ok(testo.endsWith('- Reasoning: on'), testo);
	});
});
