// Funzioni di supporto condivise dai test di integrazione.
// I test usano i moduli reali di TARS caricati dai sorgenti; sono sostituiti solo i servizi esterni
// (modello OpenAI e embedding di Ollama) e le API dell'editor che richiedono l'utente (pannelli
// Webview e notifiche).
const fs = require('fs');
const os = require('os');
const path = require('path');
const sinon = require('sinon');
const vscode = require('vscode');
const { RunnableLambda } = require('@langchain/core/runnables');
// Stesso specificatore usato da openaiProvider.js, perché lo stub agisca sulla stessa classe.
const { ChatOpenAI } = require('@langchain/openai');
const { OllamaEmbeddings, ChatOllama } = require('@langchain/ollama');
const { RADICE, creaContestoFinto, stubPannelli, catturaConsole } = require('../unit/helpers');

// Cartella di lavoro dei test di integrazione (workspaceFolder in .vscode-test.mjs).
const CARTELLA_DI_LAVORO = path.join(RADICE, 'test', 'integration', 'cartella-di-lavoro');

// File in cui cache.js salva le spiegazioni (accanto al modulo).
const FILE_CACHE = path.join(RADICE, 'src', 'utils', 'explanationCache.json');

// ---------------------------------------------------------------------------------------------
// Caricamento dei moduli e ripristino dello stato
// ---------------------------------------------------------------------------------------------

/**
 * Toglie dalla cache di require tutti i moduli di TARS (src/ ed extension.js). Al successivo
 * require i moduli ripartono dallo stato iniziale: cache delle spiegazioni in memoria, archivio
 * dei documenti, stato e indici delle decorazioni. Va fatto su tutti i moduli insieme, perché
 * si importano a vicenda per destrutturazione.
 */
function scaricaModuliTars() {
	const sorgenti = path.join(RADICE, 'src') + path.sep;
	const estensione = path.join(RADICE, 'extension.js');
	for (const chiave of Object.keys(require.cache)) {
		if (chiave.startsWith(sorgenti) || chiave === estensione) {
			delete require.cache[chiave];
		}
	}
}

/**
 * Carica un modulo di TARS dai sorgenti (es. 'src/commands/explainCodeCommand.js' o 'extension.js').
 * @param {string} relativo percorso relativo alla radice del repository
 */
function carica(relativo) {
	return require(path.join(RADICE, relativo));
}

/** Elimina la cache su file: in src/utils/ la creano solo i test (l'estensione usa quella in dist/). */
const eliminaCache = () => fs.rmSync(FILE_CACHE, { force: true });

/** Contenuto della cache su disco (oggetto vuoto se il file non esiste). */
function leggiCache() {
	return fs.existsSync(FILE_CACHE) ? JSON.parse(fs.readFileSync(FILE_CACHE, 'utf-8')) : {};
}

// Tipi di decorazione reali creati tramite osservaDecorazioni e non ancora rilasciati.
const tipiDaRilasciare = new Set();

/** Chiude tutti gli editor e rilascia i tipi di decorazione creati da TARS. */
async function chiudiEditor() {
	await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	tipiDaRilasciare.forEach((tipo) => tipo.dispose());
	tipiDaRilasciare.clear();
}

// ---------------------------------------------------------------------------------------------
// Servizi esterni sostituiti
// ---------------------------------------------------------------------------------------------

// Parole chiave che definiscono le dimensioni dei vettori finti degli embedding.
const PAROLE_EMBEDDING = ['sconto', 'carrello', 'ordini', 'spedizion', 'aggiungi'];

/** Vettore finto: una dimensione per parola chiave, più una componente minima per evitare vettori nulli. */
function vettore(testo) {
	const minuscolo = testo.toLowerCase();
	return [...PAROLE_EMBEDDING.map((parola) => (minuscolo.includes(parola) ? 1 : 0)), 0.01];
}

/**
 * Sostituisce il calcolo degli embedding di Ollama (sul prototipo, così vale anche per le istanze
 * create dopo il ricaricamento dei moduli). Con `errore` entrambe le chiamate falliscono, come con
 * Ollama non raggiungibile. Una query che non è un testo è rifiutata: al servizio arriverebbe null.
 * @param {{errore?: Error}} opzioni
 */
function stubEmbedding({ errore } = {}) {
	const documenti = sinon.stub(OllamaEmbeddings.prototype, 'embedDocuments');
	const query = sinon.stub(OllamaEmbeddings.prototype, 'embedQuery');
	if (errore) {
		documenti.rejects(errore);
		query.rejects(errore);
	} else {
		documenti.callsFake(async (testi) => testi.map(vettore));
		query.callsFake(async (testo) => {
			if (typeof testo !== 'string') {
				throw new TypeError(`Query non valida: ${testo}`);
			}
			return vettore(testo);
		});
	}
	return { documenti, query };
}

// Titoli delle sezioni del prompt composto dal Planner.
const TITOLI_PROMPT = {
	profilo: 'User mental state',
	codiceImportato: 'Imported Code',
	codice: 'Source code That you will describe',
	contesto: 'Documentation Context',
};

/**
 * Estrae dal messaggio utente del Planner le sezioni del prompt (profilo, codice importato,
 * codice da spiegare, contesto documentale); una sezione assente vale undefined. Una sezione
 * termina al titolo noto successivo, qualunque sia l'indentazione: i test non dipendono così dagli
 * spazi del prompt e un titolo Markdown nel codice o nei documenti non interrompe la sezione.
 * @param {string} testo
 */
function sezioniPrompt(testo) {
	const titolo = new RegExp(`^[ \\t]*## (${Object.values(TITOLI_PROMPT).join('|')}):`, 'gm');
	const trovati = [...testo.matchAll(titolo)];
	const sezione = (nome) => {
		const n = trovati.findIndex((t) => t[1] === nome);
		if (n === -1) {
			return undefined;
		}
		return testo.slice(trovati[n].index + trovati[n][0].length, trovati[n + 1]?.index).trim();
	};
	return Object.fromEntries(Object.entries(TITOLI_PROMPT).map(([chiave, nome]) => [chiave, sezione(nome)]));
}

/** Risposta predefinita del modello: spiega la prima riga del codice ricevuto. */
const spiegaPrimaRiga = (codice) => ({
	results: [{ text: codice.split('\n')[0], description: `Spiegazione di ${codice.split('\n')[0].trim()}` }],
});

/**
 * Sostituisce il modello OpenAI, o quello di Ollama con `{ ollama: true }` (CR-02): withStructuredOutput
 * restituisce un passo della catena che registra il modello configurato e il prompt ricevuto e risponde
 * con `risponditore(codice, n)`, dove n è il numero della chiamata (da 0). Se il risponditore
 * restituisce un Error, lo lancia.
 * @param {(codice: string, n: number) => any} risponditore
 * @param {{ollama?: boolean}} opzioni
 * @returns {Array<object>} chiamate registrate
 */
function stubModello(risponditore = spiegaPrimaRiga, { ollama = false } = {}) {
	const chiamate = [];
	sinon.stub((ollama ? ChatOllama : ChatOpenAI).prototype, 'withStructuredOutput').callsFake(function () {
		const modello = this;
		return RunnableLambda.from(async (valorePrompt) => {
			const messaggi = valorePrompt.toChatMessages();
			const sezioni = sezioniPrompt(messaggi[1].content);
			chiamate.push({ modello, messaggi, ...sezioni });
			const risposta = risponditore(sezioni.codice, chiamate.length - 1);
			if (risposta instanceof Error) {
				throw risposta;
			}
			return risposta;
		});
	});
	return chiamate;
}

/** Sostituisce le notifiche dell'editor, che altrimenti resterebbero aperte tra un test e l'altro. */
function stubNotifiche() {
	return {
		info: sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined),
		avviso: sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined),
		errore: sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined),
	};
}

/** Testi (primo argomento) delle notifiche registrate da uno stub. */
const testiNotifiche = (stub) => stub.getCalls().map((chiamata) => String(chiamata.args[0]));

// ---------------------------------------------------------------------------------------------
// Documenti e cartelle
// ---------------------------------------------------------------------------------------------

/**
 * Attende che il provider dei simboli dell'editor (server di TypeScript) risponda per il documento.
 * @param {vscode.TextDocument} documento
 */
async function attendiSimboli(documento) {
	for (let tentativo = 0; tentativo < 60; tentativo++) {
		const simboli = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', documento.uri);
		if (Array.isArray(simboli) && simboli.length > 0) {
			return;
		}
		await new Promise((risolvi) => setTimeout(risolvi, 250));
	}
	throw new Error(`Simboli non disponibili per ${documento.uri.toString()}`);
}

/**
 * Apre un file della cartella di lavoro nell'editor e attende i suoi simboli.
 * @param {string} nome
 */
async function apriFile(nome) {
	const documento = await vscode.workspace.openTextDocument(path.join(CARTELLA_DI_LAVORO, nome));
	const editor = await vscode.window.showTextDocument(documento);
	// VS Code ripristina la selezione dell'ultima apertura del file: si parte senza selezione.
	editor.selection = new vscode.Selection(0, 0, 0, 0);
	await attendiSimboli(documento);
	return editor;
}

/**
 * Osserva le decorazioni mostrate da TARS. L'editor reale non permette di leggere le decorazioni
 * applicate, quindi l'editor attivo è sostituito da un involucro che inoltra all'editor reale le
 * chiamate di TARS (documento, selezione, setDecorations) e ricorda, per ogni tipo di decorazione e
 * per ogni documento, gli ultimi intervalli applicati; le opzioni dei tipi creati danno testo e
 * colore del bordo.
 * @param {vscode.TextEditor} editorReale editor iniziale
 */
function osservaDecorazioni(editorReale) {
	const creaTipo = vscode.window.createTextEditorDecorationType.bind(vscode.window);
	const opzioni = new Map();
	const reali = new Map();
	const intervalli = new Map();
	// Ogni tipo creato da TARS è un involucro del tipo reale: così il test vede anche la
	// rimozione delle decorazioni con dispose(), oltre a quella con setDecorations(tipo, []).
	sinon.stub(vscode.window, 'createTextEditorDecorationType').callsFake((o) => {
		const tipoReale = creaTipo(o);
		tipiDaRilasciare.add(tipoReale);
		const tipo = {
			key: tipoReale.key,
			dispose() {
				intervalli.delete(tipo);
				tipiDaRilasciare.delete(tipoReale);
				tipoReale.dispose();
			},
		};
		opzioni.set(tipo, o);
		reali.set(tipo, tipoReale);
		return tipo;
	});
	let reale = editorReale;
	const editor = {
		get document() {
			return reale.document;
		},
		get selection() {
			return reale.selection;
		},
		setDecorations(tipo, valori) {
			if (!intervalli.has(tipo)) {
				intervalli.set(tipo, new Map());
			}
			intervalli.get(tipo).set(reale.document, valori);
			reale.setDecorations(reali.get(tipo), valori);
		},
	};
	let attivo = editor;
	sinon.replaceGetter(vscode.window, 'activeTextEditor', () => attivo);
	return {
		editor,
		/** Rende attivo un altro editor reale. */
		usa(nuovo) {
			reale = nuovo;
		},
		/** Simula l'assenza di un editor attivo. */
		nessunEditor() {
			attivo = undefined;
		},
		/** Decorazioni visibili, ordinate per riga: documento, riga, testo mostrato e colore del bordo. */
		visibili(documento) {
			return [...intervalli]
				.flatMap(([tipo, perDocumento]) => [...perDocumento].map(([doc, valori]) => ({ tipo, doc, valori })))
				.filter(({ doc, valori }) => valori.length > 0 && (!documento || doc === documento))
				.map(({ tipo, doc, valori }) => ({
					documento: doc,
					riga: valori[0].start.line,
					testo: opzioni.get(tipo).after.contentText.replace(/\u00A0/g, ' ').trim(),
					colore: opzioni.get(tipo).borderColor,
				}))
				.sort((a, b) => a.riga - b.riga);
		},
	};
}

/**
 * Attende che `condizione()` sia vera (per esempio l'apertura di un pannello).
 * @param {() => boolean} condizione
 */
async function attendi(condizione, millisecondi = 5000) {
	const fine = Date.now() + millisecondi;
	while (!condizione()) {
		if (Date.now() > fine) {
			throw new Error('Condizione non verificata entro il tempo previsto');
		}
		await new Promise((risolvi) => setTimeout(risolvi, 20));
	}
}

/** Crea una cartella temporanea vuota. */
const cartellaTemporanea = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tars-integrazione-'));

/**
 * Fa vedere a TARS `cartella` come prima cartella di lavoro (usata da Index Project).
 * @param {string} cartella
 */
function impostaCartellaDiLavoro(cartella) {
	sinon.replaceGetter(vscode.workspace, 'workspaceFolders', () => [
		{ uri: vscode.Uri.file(cartella), name: path.basename(cartella), index: 0 },
	]);
}

// Testo del manuale di prova: tre paragrafi su argomenti distinti (sconti, carrello, ordini).
const RIGHE_MANUALE = [
	'Manuale del modulo sconti del progetto di prova.',
	'',
	'La funzione calcolaSconto applica uno sconto del dieci per cento ai totali',
	'superiori a cento euro e lascia invariati gli altri importi.',
	'Il valore restituito viene sempre arrotondato a due cifre decimali.',
	'',
	'La funzione totaleCarrello somma i prezzi dei prodotti presenti nel carrello',
	'e passa il risultato a calcolaSconto prima di restituirlo al chiamante.',
	'',
	'La classe Carrello conserva la lista dei prezzi e offre il metodo aggiungi,',
	'che inserisce un nuovo prezzo in coda alla lista senza alcun controllo.',
	'',
	'Il registro degli ordini archivia ogni acquisto con data, cliente e importo;',
	'gli ordini annullati restano nel registro con lo stato annullato.',
	'Le spedizioni sono gratuite per gli ordini con importo pari o superiore a cinquanta euro.',
];

/**
 * Scrive un PDF minimo (una pagina, font Helvetica) con una riga di testo per ogni elemento di `righe`.
 * @param {string} file percorso del PDF
 * @param {string[]} righe
 */
function scriviPdf(file, righe = RIGHE_MANUALE) {
	const proteggi = (s) => s.replace(/[\\()]/g, (c) => '\\' + c);
	let contenuto = 'BT /F1 11 Tf 14 TL 50 780 Td\n';
	for (const riga of righe) {
		contenuto += `(${proteggi(riga)}) Tj T*\n`;
	}
	contenuto += 'ET';
	const oggetti = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
		`<< /Length ${Buffer.byteLength(contenuto)} >>\nstream\n${contenuto}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	];
	let pdf = '%PDF-1.4\n';
	const posizioni = [];
	oggetti.forEach((oggetto, i) => {
		posizioni.push(Buffer.byteLength(pdf));
		pdf += `${i + 1} 0 obj\n${oggetto}\nendobj\n`;
	});
	const inizioXref = Buffer.byteLength(pdf);
	pdf += `xref\n0 ${oggetti.length + 1}\n0000000000 65535 f \n`;
	for (const posizione of posizioni) {
		pdf += `${String(posizione).padStart(10, '0')} 00000 n \n`;
	}
	pdf += `trailer\n<< /Size ${oggetti.length + 1} /Root 1 0 R >>\nstartxref\n${inizioXref}\n%%EOF\n`;
	fs.writeFileSync(file, pdf);
}

// ---------------------------------------------------------------------------------------------
// Dati utente
// ---------------------------------------------------------------------------------------------

const CONFIGURAZIONE = { llmName: 'gpt-4.1-mini', llmType: 'openai', apiKey: 'sk-test-integrazione' };

// Profilo completo, con domande e risposte del questionario (come lo salva tomCommand.js).
const PROFILO = {
	'What is your programming experience level?': 'Beginner',
	'What is your current role?': 'Student',
	'Why are you using this extension?': 'To learn a language',
	'How do you prefer to receive explanations?': 'Detailed and technical',
	'Which languages do you mainly use?': 'JavaScript',
	'What is your main goal with this extension?': 'Learning new things',
	'What tone do you prefer from the assistant?': 'Friendly',
};

module.exports = {
	RADICE,
	CARTELLA_DI_LAVORO,
	FILE_CACHE,
	CONFIGURAZIONE,
	PROFILO,
	RIGHE_MANUALE,
	scaricaModuliTars,
	carica,
	eliminaCache,
	leggiCache,
	chiudiEditor,
	vettore,
	stubEmbedding,
	stubModello,
	spiegaPrimaRiga,
	stubNotifiche,
	testiNotifiche,
	stubPannelli,
	creaContestoFinto,
	catturaConsole,
	attendiSimboli,
	apriFile,
	osservaDecorazioni,
	attendi,
	cartellaTemporanea,
	impostaCartellaDiLavoro,
	scriviPdf,
};
