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

module.exports = {
	RADICE,
	percorsoSorgente,
	ricaricaModulo,
	catturaConsole,
};
