// Funzioni di supporto condivise dai test di unità.
const path = require('path');

// Cartella principale del repository (test/unit/ → due livelli sopra).
const RADICE = path.resolve(__dirname, '..', '..');

/**
 * Percorso assoluto di un modulo di src/ (es. 'utils/cache.js').
 * @param {string} relativo
 */
function percorsoSorgente(relativo) {
	return path.join(RADICE, 'src', relativo);
}

/**
 * Ricarica da zero un modulo di src/: lo toglie dalla cache di require e lo importa di nuovo.
 * Serve a ripristinare lo stato in memoria che il modulo non esporta (es. la cache di cache.js).
 * @param {string} relativo
 */
function ricaricaModulo(relativo) {
	const percorso = require.resolve(percorsoSorgente(relativo));
	delete require.cache[percorso];
	return require(percorso);
}

/**
 * Esegue fn intercettando ciò che viene scritto in console e restituisce le righe scritte.
 * Nell'istanza di VS Code dei test i metodi di console sono reindirizzati dall'editor e non si
 * possono sostituire con uno stub: si sostituisce quindi l'intero oggetto console, solo per la
 * durata di fn, e lo si ripristina subito dopo (anche se fn lancia un errore).
 * @param {() => any} fn funzione da eseguire (anche asincrona)
 * @returns {Promise<Array<{metodo: string, testo: string}>>}
 */
async function catturaConsole(fn) {
	const righe = [];
	const finta = {};
	for (const metodo of ['log', 'info', 'warn', 'error', 'debug']) {
		finta[metodo] = (...argomenti) => righe.push({ metodo, testo: argomenti.map(String).join(' ') });
	}
	const descrittore = Object.getOwnPropertyDescriptor(globalThis, 'console');
	Object.defineProperty(globalThis, 'console', { value: finta, writable: true, configurable: true });
	try {
		await fn();
	} finally {
		Object.defineProperty(globalThis, 'console', descrittore);
	}
	return righe;
}

/**
 * Contesto finto dell'estensione: globalState è un archivio in memoria con le stesse operazioni
 * usate da TARS (get, update, keys) e secrets è l'archivio protetto delle chiavi (get, store,
 * delete). Si può partire da valori iniziali.
 * @param {Object<string, any>} iniziale
 * @param {Object<string, string>} segretiIniziali
 */
function creaContestoFinto(iniziale = {}, segretiIniziali = {}) {
	const dati = new Map(Object.entries(iniziale));
	const segreti = new Map(Object.entries(segretiIniziali));
	return {
		globalState: {
			get: (chiave, predefinito) => (dati.has(chiave) ? dati.get(chiave) : predefinito),
			update: async (chiave, valore) => {
				if (valore === undefined) {
					dati.delete(chiave);
				} else {
					dati.set(chiave, valore);
				}
			},
			keys: () => [...dati.keys()],
		},
		secrets: {
			get: async (chiave) => segreti.get(chiave),
			store: async (chiave, valore) => { segreti.set(chiave, valore); },
			delete: async (chiave) => { segreti.delete(chiave); },
		},
		subscriptions: [],
	};
}

/**
 * Sostituisce la creazione dei pannelli Webview: ogni pannello finto conserva gli argomenti di
 * creazione, l'HTML impostato, la funzione che riceve i messaggi (ricevi), così il test può simulare
 * i pulsanti inviando gli stessi messaggi del pannello reale, e i messaggi inviati al pannello (inviati).
 * @param {import('sinon')} sinon
 * @param {typeof import('vscode')} vscode
 * @returns {Array<object>} pannelli creati
 */
function stubPannelli(sinon, vscode) {
	const pannelli = [];
	sinon.stub(vscode.window, 'createWebviewPanel').callsFake((...argomenti) => {
		const pannello = {
			argomenti,
			ricevi: undefined,
			inviati: [],
			webview: {
				html: '',
				onDidReceiveMessage(funzione) {
					pannello.ricevi = funzione;
					return { dispose() {} };
				},
				async postMessage(messaggio) {
					pannello.inviati.push(messaggio);
					return true;
				},
			},
			dispose() {},
		};
		pannelli.push(pannello);
		return pannello;
	});
	return pannelli;
}

module.exports = {
	RADICE,
	percorsoSorgente,
	ricaricaModulo,
	catturaConsole,
	creaContestoFinto,
	stubPannelli,
};
