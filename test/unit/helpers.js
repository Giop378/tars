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

module.exports = {
	RADICE,
	percorsoSorgente,
	ricaricaModulo,
};
