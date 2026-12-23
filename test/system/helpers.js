// Funzioni di supporto condivise dai test di sistema.
// I test comandano VS Code dall'esterno con ExTester, come farebbe l'utente: palette dei comandi,
// pannelli Webview, notifiche ed editor. Stati e file di prova sono quelli della
// Pre-Modification Test Specification (sezione 2.1).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VSBrowser, Workbench, WebView, EditorView, By } = require('vscode-extension-tester');
const { openai, ollama, codiceDaSpiegare } = require('./stub/stubServizi');

const ATTESA = 15000;

// Stati di riferimento.
const C1 = { modello: 'GPT-4o', chiave: 'sk-test-tars' };
const DOMANDE = {
	esperienza: 'What is your programming experience level?',
	ruolo: 'What is your current role?',
	motivo: 'Why are you using this extension?',
	stile: 'How do you prefer to receive explanations?',
	linguaggio: 'Which languages do you mainly use?',
	obiettivo: 'What is your main goal with this extension?',
	tono: 'What tone do you prefer from the assistant?',
};
const P1 = {
	esperienza: 'Beginner',
	ruolo: 'Student',
	motivo: 'To learn a language',
	stile: 'Detailed and technical',
	linguaggio: 'JavaScript',
	obiettivo: 'Learning new things',
	tono: 'Friendly',
};
const P2 = { esperienza: 'Expert', tono: 'Professional' };

// Il driver cambia quando ExTester riavvia VS Code: si legge sempre dall'istanza corrente.
const driver = () => VSBrowser.instance.driver;
const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ripete la lettura finché la condizione è vera; alla scadenza fallisce con l'ultimo valore letto. */
async function attendi(leggi, condizione, messaggio, scadenza = ATTESA) {
	const fine = Date.now() + scadenza;
	let valore;
	do {
		valore = await leggi();
		if (condizione(valore)) {
			return valore;
		}
		await pausa(150);
	} while (Date.now() < fine);
	assert.fail(`${messaggio}. Ultimo valore osservato: ${JSON.stringify(valore)}`);
}

// ---------------------------------------------------------------------------------------------
// Cartelle di lavoro
// ---------------------------------------------------------------------------------------------

// I test aprono una copia delle cartelle fuori dal repository: così VS Code non legge la
// configurazione Git e JavaScript del progetto e i file di prova non possono essere modificati.
let radiceCopie = null;
let cartellaAperta = null;

function creaCartelleDiLavoro() {
	radiceCopie = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'tars-sistema-'));
	fs.cpSync(path.join(__dirname, 'cartelle-di-lavoro'), radiceCopie, { recursive: true });
}

function eliminaCartelleDiLavoro() {
	if (radiceCopie) {
		fs.rmSync(radiceCopie, { recursive: true, force: true });
	}
}

/** File in cui l'estensione installata salva la cache delle spiegazioni (accanto al bundle). */
function fileCache() {
	const estensioni = path.resolve(__dirname, '..', '..', 'test-resources', 'extensions');
	const tars = fs.readdirSync(estensioni).find((nome) => nome.startsWith('leopoldo.tars-'));
	assert.ok(tars, `Estensione TARS non installata in ${estensioni}`);
	return path.join(estensioni, tars, 'dist', 'explanationCache.json');
}

// ---------------------------------------------------------------------------------------------
// Comandi e notifiche
// ---------------------------------------------------------------------------------------------

/** Esegue dalla palette il comando con il titolo dato, che deve essere presente nell'elenco. */
async function esegui(titolo) {
	const palette = await new Workbench().openCommandPrompt();
	await palette.setText(`>${titolo}`);
	const voce = await attendi(async () => {
		for (const elemento of await palette.getQuickPicks()) {
			if ((await elemento.getLabel()) === titolo) {
				return elemento;
			}
		}
		return null;
	}, Boolean, `Il comando "${titolo}" non è nella palette`);
	await voce.select();
}

const centroAperto = async () =>
	(await driver().findElements(By.css('.notifications-center.visible'))).length > 0;

/** true se la campanella della barra di stato segnala notifiche non ancora viste. */
const campanellaAttiva = async () =>
	(await driver().findElements(By.css('[id="status.notifications"] .codicon-bell-dot'))).length > 0;

/** Notifiche presenti, dalla più vecchia: tipo (info, warning, error) e testo su una riga. */
async function leggiNotifiche() {
	if (!(await centroAperto())) {
		// Il centro notifiche non si apre se è vuoto: VS Code vi lascerebbe disegnate le voci cancellate.
		// I test lo chiudono solo cancellando le notifiche, quindi senza segnale non ce ne sono.
		if (!(await campanellaAttiva())) {
			return [];
		}
		await new Workbench().openNotificationsCenter();
	}
	// Lettura in un solo passo: l'elenco può cambiare mentre lo si scorre.
	const notifiche = await driver().executeScript(`
		return [...document.querySelectorAll('.notifications-center.visible .notification-list-item')].map((voce) => ({
			tipo: (voce.querySelector('.notification-list-item-icon').className.match(/codicon-(info|warning|error)/) || [])[1],
			testo: voce.querySelector('.notification-list-item-message').textContent.replace(/\\s+/g, ' ').trim(),
		}));`);
	return notifiche.reverse();
}

/** Attende una notifica con il testo dato (intero, oppure un'espressione regolare) e la restituisce. */
async function attendiNotifica(testo, scadenza) {
	const corrisponde = (n) => (testo instanceof RegExp ? testo.test(n.testo) : n.testo === testo);
	const notifiche = await attendi(leggiNotifiche, (elenco) => elenco.some(corrisponde),
		`Notifica attesa non comparsa: ${testo}`, scadenza);
	return notifiche.find(corrisponde);
}

async function cancellaNotifiche() {
	await esegui('Notifications: Clear All Notifications');
	await attendi(leggiNotifiche, (elenco) => elenco.length === 0, 'Notifiche non cancellate');
}

// ---------------------------------------------------------------------------------------------
// Pannelli Webview
// ---------------------------------------------------------------------------------------------

const titoliEditor = () => new EditorView().getOpenEditorTitles();
const chiudiEditor = () => new EditorView().closeAllEditors();

/** Esegue un'azione dentro il pannello Webview attivo e torna alla finestra principale. */
async function nelPannello(azione) {
	// WebView memorizza l'area dell'editor quando viene creato: se il pannello si apre subito dopo, il
	// riferimento non è più valido e il pannello non viene trovato. Per questo si attende che sia pronto.
	await attendi(() => driver().findElements(By.css('iframe.webview.ready')), (trovati) => trovati.length > 0,
		'Nessun pannello Webview aperto');
	const pannello = new WebView();
	await pannello.switchToFrame(ATTESA);
	try {
		return await azione(pannello);
	} finally {
		await pannello.switchBack();
	}
}

const premi = async (pannello, testo) =>
	(await pannello.findWebElement(By.xpath(`//button[normalize-space()="${testo}"]`))).click();

/** Compila il pannello di Configure Tars, già aperto, e preme Save configuration. */
const compilaConfigurazione = ({ modello, chiave }) => nelPannello(async (pannello) => {
	if (modello) {
		await (await pannello.findWebElement(By.xpath(`//select[@id="llmName"]/option[.="${modello}"]`))).click();
	}
	if (chiave) {
		await (await pannello.findWebElement(By.id('apiKey'))).sendKeys(chiave);
	}
	await premi(pannello, 'Save configuration');
});

/** Seleziona nel questionario una risposta per ciascuna delle domande date. */
async function selezionaRisposte(pannello, risposte) {
	for (const [campo, risposta] of Object.entries(risposte)) {
		await (await pannello.findWebElement(By.xpath(
			`//h2[.="${DOMANDE[campo]}"]/following-sibling::div[1]/button[.="${risposta}"]`))).click();
	}
}

/** Compila il questionario, già aperto, con le risposte date e preme Save configuration. */
const compilaProfilo = (risposte) => nelPannello(async (pannello) => {
	await selezionaRisposte(pannello, risposte);
	await premi(pannello, 'Save configuration');
});

/** Testo della notifica di Log User Mind per un profilo: N/A per le risposte mancanti. */
const riepilogoProfilo = (p) => [
	`- Programming experience: ${p.esperienza ?? 'N/A'}`,
	`- Role: ${p.ruolo ?? 'N/A'}`,
	`- Using extension for: ${p.motivo ?? 'N/A'}`,
	`- Preferred explanation style: ${p.stile ?? 'N/A'}`,
	`- Main language: ${p.linguaggio ?? 'N/A'}`,
	`- Main goal: ${p.obiettivo ?? 'N/A'}`,
	`- Preferred tone: ${p.tono ?? 'N/A'}`,
].join(' ');

// ---------------------------------------------------------------------------------------------
// Ripristino dello stato
// ---------------------------------------------------------------------------------------------

/**
 * Porta VS Code e TARS alle precondizioni del test: cache delle spiegazioni eliminata, stato in
 * memoria azzerato, configurazione e profilo richiesti, nessun editor aperto, nessuna notifica e
 * nessuna richiesta registrata dagli stub.
 * @param {object} precondizioni
 * @param {object|null} [precondizioni.configurazione] null: assente
 * @param {object|null} [precondizioni.profilo] null: azzerato con Flush Tars State (P0)
 * @param {boolean} [precondizioni.documenti] true: archivio con documentazione.pdf indicizzato (D1)
 * @param {string} [precondizioni.cartella] cartella di lavoro
 */
async function prepara({ configurazione = null, profilo = null, documenti = false, cartella = 'standard' } = {}) {
	await driver().switchTo().defaultContent();
	await chiudiEditor();
	fs.rmSync(fileCache(), { force: true });
	if (cartellaAperta === cartella) {
		// Azzera lo stato in memoria dell'estensione, non quello globale.
		await VSBrowser.instance.reloadWindow();
	} else {
		await VSBrowser.instance.openResources(path.join(radiceCopie, cartella));
		cartellaAperta = cartella;
	}
	await cancellaNotifiche();

	await esegui('Flush Tars Config');
	await attendiNotifica('TARS configuration cleared');
	if (configurazione) {
		await esegui('Configure Tars');
		await compilaConfigurazione(configurazione);
		await attendiNotifica('Configuration saved!');
		await chiudiEditor();
	}
	await esegui('Flush Tars State');
	if (profilo) {
		await esegui('Theory Of Mind Profiler');
		await compilaProfilo(profilo);
		await attendiNotifica('Configuration saved successfully!');
	}
	if (documenti) {
		await esegui('Index Project');
		await attendiNotifica('Project Completely Indexed');
	}
	await chiudiEditor();
	await cancellaNotifiche();
	openai.ripristina();
	ollama.ripristina();
}

// ---------------------------------------------------------------------------------------------
// Explain Code
// ---------------------------------------------------------------------------------------------

/**
 * Apre un file della cartella di lavoro e, se contiene simboli, attende che VS Code li abbia
 * riconosciuti: Explain Code li usa per individuare le unità.
 */
async function apriFile(nome, { conSimboli = true } = {}) {
	await VSBrowser.instance.openResources(path.join(radiceCopie, cartellaAperta, nome));
	await new EditorView().openEditor(nome);
	if (conSimboli) {
		await attendi(() => driver().executeScript(`
			return [...document.querySelectorAll('.editor-group-container.active .monaco-breadcrumb-item')]
				.map((voce) => voce.textContent.trim()).filter(Boolean);`),
		(voci) => voci.length > 1, `Simboli di ${nome} non riconosciuti da VS Code`, 30000);
	}
}

/** Decorazioni visibili nell'editor attivo: testo della riga e spiegazione accanto. */
async function leggiDecorazioni() {
	return driver().executeScript(`
		const trovate = [];
		for (const riga of document.querySelectorAll('.editor-group-container.active .monaco-editor .view-line')) {
			for (const parte of riga.querySelectorAll('*')) {
				const testo = getComputedStyle(parte, '::after').content;
				if (testo && testo !== 'none' && testo !== 'normal') {
					trovate.push({
						riga: riga.textContent.replace(/\\u00a0/g, ' '),
						spiegazione: testo.replace(/^"|"$/g, '').trim(),
						alto: riga.getBoundingClientRect().top,
					});
				}
			}
		}
		return trovate.sort((a, b) => a.alto - b.alto).map(({ riga, spiegazione }) => ({ riga, spiegazione }));`);
}

/**
 * Oracolo comune "spiegazione completata" su esempio.js con R-OA1 e R-OL1 (sezione 2.2 della
 * specifica): notifiche, richieste ai due servizi e decorazioni.
 */
async function verificaSpiegazioneCompletata({ modello = 'gpt-4o', profilo = P1 } = {}) {
	await attendiNotifica('Task Completed!');
	const notifiche = await leggiNotifiche();
	assert.deepStrictEqual(notifiche.map((n) => n.testo), ['Starting Agent...', 'Task Completed!']);

	assert.deepStrictEqual(openai.richieste.map(codiceDaSpiegare), [
		'function somma(a, b) {\n  return a + b;\n}',
		'function prodotto(a, b) {\n  return a * b;\n}',
	]);
	for (const { corpo } of openai.richieste) {
		assert.strictEqual(corpo.model, modello);
		for (const risposta of Object.values(profilo)) {
			assert.ok(corpo.messages.at(-1).content.includes(risposta), `Profilo senza "${risposta}" nella richiesta`);
		}
	}
	assert.deepStrictEqual(ollama.richieste.map((r) => [r.corpo.input].flat()), [['somma'], ['prodotto']]);

	assert.deepStrictEqual(await leggiDecorazioni(), [
		{ riga: 'function somma(a, b) {', spiegazione: 'Spiegazione di prova 1' },
		{ riga: 'function prodotto(a, b) {', spiegazione: 'Spiegazione di prova 2' },
	]);
}

// ---------------------------------------------------------------------------------------------
// Archivio dei documenti
// ---------------------------------------------------------------------------------------------

const MARCATORE = 'TARS-DOC-MARKER';

// Richieste inviate dal client degli embedding quando Ollama risponde 500: la prima e sei tentativi, con
// attese crescenti e in parte casuali (fino a circa due minuti). Il test deve durare più dell'attesa.
const RICHIESTE_CON_ERRORE = 7;
const ATTESA_TENTATIVI = 150000;
const DURATA_CON_TENTATIVI = 240000;

/** Testi inviati a Ollama, uno per ogni testo di ogni richiesta. */
const testiOllama = () => ollama.richieste.flatMap(({ corpo }) => corpo.input);

/** Attende che il client degli embedding abbia esaurito i tentativi. */
const attendiTentativi = () => attendi(() => ollama.richieste.length, (n) => n >= RICHIESTE_CON_ERRORE,
	`Tentativi verso Ollama non esauriti (attese ${RICHIESTE_CON_ERRORE} richieste)`, ATTESA_TENTATIVI);

/**
 * Esegue Explain Code su esempio.js nello stato Base, senza ricaricare la finestra, e verifica la
 * spiegazione completata e la presenza (o l'assenza) del contesto documentale nelle richieste.
 */
async function verificaArchivioConExplainCode({ conDocumenti }) {
	await cancellaNotifiche();
	openai.ripristina();
	ollama.ripristina();
	await apriFile('esempio.js');
	await esegui('Explain Code');
	await verificaSpiegazioneCompletata();
	for (const { corpo } of openai.richieste) {
		const testo = corpo.messages.at(-1).content;
		assert.strictEqual(testo.includes('Documentation Context'), conDocumenti, 'Contesto documentale nella richiesta');
		assert.strictEqual(testo.includes(MARCATORE), conDocumenti, 'Marcatore del documento nella richiesta');
	}
}

module.exports = {
	C1, P1, P2, DOMANDE, MARCATORE, RICHIESTE_CON_ERRORE, DURATA_CON_TENTATIVI,
	driver, pausa, attendi,
	creaCartelleDiLavoro, eliminaCartelleDiLavoro,
	esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche,
	titoliEditor, chiudiEditor, nelPannello, premi,
	compilaConfigurazione, selezionaRisposte, compilaProfilo, riepilogoProfilo,
	prepara, apriFile, leggiDecorazioni, verificaSpiegazioneCompletata,
	testiOllama, attendiTentativi, verificaArchivioConExplainCode,
};
