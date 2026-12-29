// Hook di Mocha per i test di sistema: prima di tutti i test avvia i server stub e copia le cartelle
// di lavoro, prima di ogni test ripristina gli stub, alla fine li arresta ed elimina le copie.
const { openai, compatibile, ollama } = require('./stub/stubServizi');
const { creaCartelleDiLavoro, eliminaCartelleDiLavoro } = require('./helpers');

exports.mochaHooks = {
	async beforeAll() {
		await openai.avvia();
		await compatibile.avvia();
		await ollama.avvia();
		creaCartelleDiLavoro();
	},
	beforeEach() {
		openai.ripristina();
		compatibile.ripristina();
		ollama.ripristina();
	},
	async afterAll() {
		await openai.arresta();
		await compatibile.arresta();
		await ollama.arresta();
		eliminaCartelleDiLavoro();
	},
};
