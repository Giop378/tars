// Server stub HTTP generico per i test di sistema.
// Registra ogni richiesta ricevuta (numero, da 1, metodo, percorso, intestazioni, corpo JSON) e risponde
// con il gestore impostato dal test; senza gestore usa quello predefinito del servizio.
const http = require('http');

class ServerStub {
	/**
	 * @param {string} nome nome del servizio, usato nei messaggi
	 * @param {number} porta porta su cui ascolta lo stub
	 * @param {(richiesta: object) => {status: number, body: any}} gestorePredefinito
	 */
	constructor(nome, porta, gestorePredefinito) {
		this.nome = nome;
		this.porta = porta;
		this.gestorePredefinito = gestorePredefinito;
		this.gestore = gestorePredefinito;
		this.richieste = [];
		this.server = null;
	}

	/** Avvia lo stub; fallisce se la porta è già occupata (per esempio da un servizio reale). */
	avvia() {
		return new Promise((resolve, reject) => {
			this.server = http.createServer((req, res) => this._gestisci(req, res));
			this.server.once('error', (err) => {
				if (err.code === 'EADDRINUSE') {
					reject(new Error(`Porta ${this.porta} occupata: lo stub di ${this.nome} non può partire. ` +
						'Chiudere il servizio reale prima dei test di sistema.'));
				} else {
					reject(err);
				}
			});
			this.server.listen(this.porta, '127.0.0.1', resolve);
		});
	}

	/** Arresta lo stub. */
	arresta() {
		return new Promise((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
	}

	/** Imposta il gestore delle risposte: riceve la richiesta registrata e restituisce {status, body}. */
	rispondiCon(gestore) {
		this.gestore = gestore;
	}

	/** Svuota le richieste registrate e ripristina la risposta predefinita. */
	ripristina() {
		this.richieste = [];
		this.gestore = this.gestorePredefinito;
	}

	_gestisci(req, res) {
		let dati = '';
		req.on('data', (parte) => (dati += parte));
		req.on('end', () => {
			let corpo = null;
			try {
				corpo = dati ? JSON.parse(dati) : null;
			} catch {
				corpo = dati;
			}
			const numero = this.richieste.length + 1;
			const richiesta = { numero, metodo: req.method, percorso: req.url, intestazioni: req.headers, corpo };
			this.richieste.push(richiesta);
			const { status, body } = this.gestore(richiesta);
			res.writeHead(status, { 'Content-Type': 'application/json' });
			res.end(typeof body === 'string' ? body : JSON.stringify(body));
		});
	}
}

module.exports = { ServerStub };
