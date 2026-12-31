// Funzioni di supporto condivise dai test di sistema.
// I test comandano VS Code dall'esterno con ExTester, come farebbe l'utente: palette dei comandi,
// pannelli Webview, notifiche ed editor. Stati e file di prova sono quelli della
// Pre-Modification Test Specification (sezione 2.1); C2 e C3 della Post-Modification Test Specification.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VSBrowser, Workbench, WebView, EditorView, TextEditor, ModalDialog, By } = require('vscode-extension-tester');
const { openai, compatibile, ollama, codiceDaSpiegare, PORTA_COMPATIBILE } = require('./stub/stubServizi');

const ATTESA = 15000;

// Stati di riferimento.
const C1 = { modello: 'gpt-4o', chiave: 'sk-test-tars' };
const C2 = {
	servizio: 'Other',
	indirizzo: `http://localhost:${PORTA_COMPATIBILE}/v1`,
	modello: 'modello-prova',
	chiave: 'sk-test-compatibile',
};
// CR-02: Ollama, con l'indirizzo già compilato dal pannello e senza chiave.
const C3 = { servizio: 'Ollama', modello: 'modello-locale' };
const INDIRIZZO_OLLAMA = 'http://localhost:11434';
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
// Voci del profilo nelle richieste a OpenAI.
const VOCI_PROFILO = {
	esperienza: 'experience',
	ruolo: 'role',
	motivo: 'purpose',
	stile: 'explanation style',
	linguaggio: 'languages',
	obiettivo: 'goal',
	tono: 'tone',
};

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

/** Contenuto di un file della cartella standard. */
const contenuto = (nome) => fs.readFileSync(path.join(__dirname, 'cartelle-di-lavoro', 'standard', nome), 'utf8');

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

// Errori mostrati in una finestra, dall'ultima cancellazione delle notifiche.
let finestreErrore = [];

/**
 * Registra e chiude la finestra con cui VS Code segnala un comando terminato con un errore non gestito:
 * finché è aperta blocca l'intera interfaccia. Con --hidden_window VS Code non la mostra.
 */
async function chiudiFinestraErrore() {
	const aperte = () => driver().findElements(By.css('.monaco-dialog-box'));
	if ((await aperte()).length === 0) {
		return;
	}
	const finestra = new ModalDialog();
	finestreErrore.push({ tipo: 'finestra', testo: await finestra.getMessage() });
	await finestra.pushButton('OK');
	await attendi(aperte, (elenco) => elenco.length === 0, 'Finestra di errore non chiusa');
}

/**
 * Notifiche presenti, dalla più vecchia: tipo (info, warning, error) e testo su una riga. In coda, con
 * tipo "finestra", gli errori mostrati in una finestra.
 */
async function leggiNotifiche() {
	await chiudiFinestraErrore();
	if (!(await centroAperto())) {
		// Il centro notifiche non si apre se è vuoto: VS Code vi lascerebbe disegnate le voci cancellate.
		// I test lo chiudono solo cancellando le notifiche, quindi senza segnale non ce ne sono.
		if (!(await campanellaAttiva())) {
			return [...finestreErrore];
		}
		try {
			await new Workbench().openNotificationsCenter();
		} catch (errore) {
			// La finestra di errore può aprirsi subito prima del clic sulla campanella.
			const registrate = finestreErrore.length;
			await chiudiFinestraErrore();
			if (finestreErrore.length === registrate) {
				throw errore;
			}
			return leggiNotifiche();
		}
	}
	// Lettura in un solo passo: l'elenco può cambiare mentre lo si scorre.
	const notifiche = await driver().executeScript(`
		return [...document.querySelectorAll('.notifications-center.visible .notification-list-item')].map((voce) => ({
			tipo: (voce.querySelector('.notification-list-item-icon').className.match(/codicon-(info|warning|error)/) || [])[1],
			testo: voce.querySelector('.notification-list-item-message').textContent.replace(/\\s+/g, ' ').trim(),
		}));`);
	return [...notifiche.reverse(), ...finestreErrore];
}

/** Attende una notifica con il testo dato (intero, oppure un'espressione regolare) e la restituisce. */
async function attendiNotifica(testo, scadenza) {
	const corrisponde = (n) => (testo instanceof RegExp ? testo.test(n.testo) : n.testo === testo);
	const notifiche = await attendi(leggiNotifiche, (elenco) => elenco.some(corrisponde),
		`Notifica attesa non comparsa: ${testo}`, scadenza);
	return notifiche.find(corrisponde);
}

async function cancellaNotifiche() {
	await chiudiFinestraErrore();
	finestreErrore = [];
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
	await chiudiFinestraErrore();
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

/** Sceglie un servizio nel pannello di Configure Tars. */
const scegliServizio = async (pannello, servizio) =>
	(await pannello.findWebElement(By.xpath(`//select[@id="service"]/option[.="${servizio}"]`))).click();

/**
 * Compila i campi dati nel pannello di Configure Tars. Senza `servizio` resta quello selezionato;
 * l'indirizzo sostituisce quello già compilato. `ragionamento` accende la casella di Ollama, spenta all'inizio (CR-02).
 */
async function compilaCampi(pannello, { servizio, indirizzo, modello, chiave, ragionamento }) {
	if (servizio) {
		await scegliServizio(pannello, servizio);
	}
	if (indirizzo !== undefined) {
		const campo = await pannello.findWebElement(By.id('baseUrl'));
		await campo.clear();
		await campo.sendKeys(indirizzo);
	}
	if (modello) {
		await (await pannello.findWebElement(By.id('modelName'))).sendKeys(modello);
	}
	if (chiave) {
		await (await pannello.findWebElement(By.id('apiKey'))).sendKeys(chiave);
	}
	if (ragionamento) {
		await (await pannello.findWebElement(By.id('reasoning'))).click();
	}
}

/** Compila il pannello di Configure Tars, già aperto, e preme Save configuration. */
const compilaConfigurazione = (dati) => nelPannello(async (pannello) => {
	await compilaCampi(pannello, dati);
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
 * @param {boolean} [precondizioni.datiUtenteNuovi] true: riavvia VS Code con dati utente nuovi, cioè con
 * configurazione e profilo mai salvati (N0)
 * @param {boolean} [precondizioni.conservaCache] true: mantiene le spiegazioni salvate in precedenza
 */
async function prepara({
	configurazione = null, profilo = null, documenti = false, cartella = 'standard', datiUtenteNuovi = false,
	conservaCache = false,
} = {}) {
	await driver().switchTo().defaultContent();
	await chiudiFinestraErrore();
	await chiudiEditor();
	if (!conservaCache) {
		fs.rmSync(fileCache(), { force: true });
	}
	if (datiUtenteNuovi) {
		// A ogni avvio ExTester ricrea la cartella dei dati utente; la ricarica invece la conserva.
		const vscode = VSBrowser.instance;
		await vscode.quit();
		await vscode.start(vscode.codePath, [path.join(radiceCopie, cartella)]);
		await vscode.waitForWorkbench();
		cartellaAperta = cartella;
	} else if (cartellaAperta === cartella) {
		// Azzera lo stato in memoria dell'estensione, non la cache su file.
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
	if (!datiUtenteNuovi) {
		await esegui('Flush Tars State');
	}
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
	compatibile.ripristina();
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
	// VS Code ripristina la selezione dell'apertura precedente dello stesso file: si toglie.
	await new TextEditor().setCursor(1, 1);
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

/** Colori del bordo sinistro delle righe decorate nell'editor attivo, dall'alto in basso. */
async function leggiColoriBordi() {
	return driver().executeScript(`
		return [...document.querySelectorAll('.editor-group-container.active .monaco-editor .view-overlays .cdr')]
			.map((parte) => ({ stile: getComputedStyle(parte), alto: parte.getBoundingClientRect().top }))
			.filter(({ stile }) => stile.borderLeftStyle === 'solid' && stile.borderLeftWidth !== '0px')
			.sort((a, b) => a.alto - b.alto)
			.map(({ stile }) => stile.borderLeftColor);`);
}

/** Seleziona nell'editor attivo il testo dato. */
const seleziona = (testo) => new TextEditor().selectText(testo);

// Codice delle funzioni dei file di prova.
const SOMMA = 'function somma(a, b) {\n  return a + b;\n}';
const PRODOTTO = 'function prodotto(a, b) {\n  return a * b;\n}';

/** Decorazioni attese: una spiegazione per ciascuna riga, numerate da `prima` in poi. */
const decorazioniAttese = (righe, prima = 1) =>
	righe.map((riga, i) => ({ riga, spiegazione: `Spiegazione di prova ${prima + i}` }));

const DECORAZIONI_ESEMPIO = decorazioniAttese(['function somma(a, b) {', 'function prodotto(a, b) {']);

/** Testo del messaggio con profilo, codice importato, codice da spiegare e documentazione. */
const testoRichiesta = ({ corpo }) => corpo.messages.at(-1).content;

/** Codice importato contenuto in una richiesta a OpenAI (vuoto se assente). */
const codiceImportato = (richiesta) =>
	testoRichiesta(richiesta).split('## Imported Code:')[1].split('## Source code That you will describe:')[0].trim();

/** Richieste registrate dallo stub di Ollama a un percorso (CR-02: non solo /api/embed). */
const richiesteOllama = (percorso) => ollama.richieste.filter((r) => r.percorso === percorso);

/** Testi inviati a Ollama per il recupero, uno per ogni testo di ogni richiesta /api/embed. */
const testiOllama = () => richiesteOllama('/api/embed').flatMap(({ corpo }) => corpo.input);

/**
 * Verifica le richieste a Ollama come modello (CR-02): ogni richiesta di spiegazione è preceduta dalla
 * verifica GET /api/tags; nessuna ha la chiave; le spiegazioni indicano temperatura, finestra, limite
 * della risposta e schema. `ragionamento` è il valore atteso di think; undefined: parametro assente.
 */
function verificaRichiesteOllama(ragionamento) {
	const chat = richiesteOllama('/api/chat');
	const percorsi = ollama.richieste.map((r) => r.percorso).filter((p) => p !== '/api/embed');
	assert.deepStrictEqual(percorsi, chat.flatMap(() => ['/api/tags', '/api/chat']));
	for (const { metodo, intestazioni } of richiesteOllama('/api/tags')) {
		assert.strictEqual(metodo, 'GET');
		assert.strictEqual(intestazioni.authorization, undefined);
	}
	for (const { corpo, intestazioni } of chat) {
		assert.strictEqual(intestazioni.authorization, undefined);
		assert.strictEqual(corpo.options.temperature, 0);
		assert.strictEqual(corpo.options.num_ctx, 32768);
		assert.strictEqual(corpo.options.num_predict, 24576);
		assert.strictEqual(corpo.think, ragionamento);
		assert.ok(corpo.format?.properties?.results, 'risposta chiesta con lo schema JSON');
	}
}

/**
 * Oracolo comune "spiegazione completata" (sezione 2.2 della specifica): notifiche, richieste ai due
 * servizi e decorazioni. I valori predefiniti sono quelli di esempio.js nello stato Base, con R-OA1 e R-OL1.
 * @param {object} atteso
 * @param {object} [atteso.servizio] stub che riceve le richieste; gli altri non devono riceverne. Con ollama
 * (CR-02) le richieste di spiegazione sono quelle a /api/chat
 * @param {string} [atteso.modello]
 * @param {object} [atteso.profilo] risposte presenti nelle richieste
 * @param {string[]} [atteso.notificheIniziali] notifiche che precedono Starting Agent...
 * @param {string[]} [atteso.codici] codice da spiegare di ogni richiesta al servizio
 * @param {string[]} [atteso.recuperi] testo di ogni richiesta di recupero a Ollama
 * @param {{riga: string, spiegazione: string}[]} [atteso.decorazioni]
 * @param {boolean} [atteso.ragionamento] think nelle richieste di spiegazione a Ollama; undefined: assente
 * @param {number} [atteso.scadenza] attesa massima di Task Completed!
 */
async function verificaSpiegazioneCompletata({
	servizio = openai, modello = 'gpt-4o', profilo = P1, notificheIniziali = [], codici = [SOMMA, PRODOTTO],
	recuperi = ['somma', 'prodotto'], decorazioni = DECORAZIONI_ESEMPIO, scadenza,
	ragionamento,
} = {}) {
	await attendiNotifica('Task Completed!', scadenza);
	const notifiche = await leggiNotifiche();
	assert.deepStrictEqual(notifiche.map((n) => n.testo), [...notificheIniziali, 'Starting Agent...', 'Task Completed!']);

	const spiegazioni = servizio === ollama ? richiesteOllama('/api/chat') : servizio.richieste;
	assert.deepStrictEqual(spiegazioni.map(codiceDaSpiegare), codici);
	const altri = servizio === ollama ? [openai, compatibile] : [servizio === openai ? compatibile : openai];
	for (const altro of altri) {
		assert.strictEqual(altro.richieste.length, 0, `Richieste inattese allo stub ${altro.nome}`);
	}
	if (servizio === ollama) {
		verificaRichiesteOllama(ragionamento);
	}
	for (const richiesta of spiegazioni) {
		assert.strictEqual(richiesta.corpo.model, modello);
		for (const [campo, risposta] of Object.entries(profilo)) {
			const voce = `- ${VOCI_PROFILO[campo]}: ${risposta}`;
			assert.ok(testoRichiesta(richiesta).includes(voce), `Profilo senza "${voce}" nella richiesta`);
		}
	}
	assert.deepStrictEqual(testiOllama(), recuperi);
	assert.strictEqual(richiesteOllama('/api/embed').length, recuperi.length, 'Una richiesta di recupero per ogni unità');

	assert.deepStrictEqual(await leggiDecorazioni(), decorazioni);
}

/** Esegue Explain Code su esempio.js, verifica la spiegazione completata e cancella le notifiche. */
async function spiegaEsempio() {
	await apriFile('esempio.js');
	await esegui('Explain Code');
	await verificaSpiegazioneCompletata();
	await cancellaNotifiche();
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
	verificaContestoDocumentale(conDocumenti);
}

/** Verifica che tutte le richieste a OpenAI abbiano, o non abbiano, il frammento di documentazione.pdf. */
function verificaContestoDocumentale(presente) {
	for (const testo of openai.richieste.map(testoRichiesta)) {
		assert.strictEqual(testo.includes('Documentation Context'), presente, 'Contesto documentale nella richiesta');
		assert.strictEqual(testo.includes(MARCATORE), presente, 'Marcatore del documento nella richiesta');
	}
}

module.exports = {
	C1, C2, C3, INDIRIZZO_OLLAMA, P1, P2, DOMANDE, MARCATORE, RICHIESTE_CON_ERRORE, ATTESA_TENTATIVI, DURATA_CON_TENTATIVI,
	SOMMA, PRODOTTO, DECORAZIONI_ESEMPIO,
	driver, pausa, attendi,
	creaCartelleDiLavoro, eliminaCartelleDiLavoro, contenuto,
	esegui, leggiNotifiche, attendiNotifica, cancellaNotifiche,
	titoliEditor, chiudiEditor, nelPannello, premi,
	premi, scegliServizio, compilaCampi, compilaConfigurazione, selezionaRisposte, compilaProfilo, riepilogoProfilo,
	prepara, apriFile, seleziona, leggiDecorazioni, leggiColoriBordi, decorazioniAttese,
	testoRichiesta, codiceImportato, richiesteOllama, testiOllama, verificaRichiesteOllama, verificaSpiegazioneCompletata, spiegaEsempio,
	attendiTentativi, verificaContestoDocumentale, verificaArchivioConExplainCode,
};
