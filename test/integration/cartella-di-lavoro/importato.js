// File della cartella di lavoro dei test di integrazione: importato da spiegato.js.

function calcolaSconto(totale) {
	const scontato = totale > 100 ? totale * 0.9 : totale;
	return arrotonda(scontato);
}

function arrotonda(valore) {
	return Math.round(valore * 100) / 100;
}

module.exports = { calcolaSconto, arrotonda };
