// Hook di Mocha per i test di sistema: avvia i server stub prima di tutti i test,
// ne ripristina lo stato prima di ogni test e li arresta alla fine.
const { openai, ollama } = require('./stub/stubServizi');

exports.mochaHooks = {
	async beforeAll() {
		await openai.avvia();
		await ollama.avvia();
	},
	beforeEach() {
		openai.ripristina();
		ollama.ripristina();
	},
	async afterAll() {
		await openai.arresta();
		await ollama.arresta();
	},
};
