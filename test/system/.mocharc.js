// Configurazione di Mocha per i test di sistema, eseguiti da ExTester.
// ExTester usa Mocha da programma: gli hook globali si passano con rootHooks, non con require.
module.exports = {
	ui: 'tdd',
	rootHooks: require('./setup.js').mochaHooks,
	timeout: 120000,
};
