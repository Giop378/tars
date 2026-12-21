// File della cartella di lavoro dei test di integrazione: spiegato da Explain Code.
const importato = require('./importato');

function totaleCarrello(prezzi) {
	let totale = 0;
	for (const prezzo of prezzi) {
		totale += prezzo;
	}
	return importato.calcolaSconto(totale);
}

class Carrello {
	aggiungi(prezzo) {
		this.prezzi.push(prezzo);
	}
}

module.exports = { totaleCarrello, Carrello };
