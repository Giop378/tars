// Avvio dei test di sistema con ExTester (npm run test:system).
// Prepara una copia separata di VS Code nella versione fissata, con una cartella delle estensioni
// propria (mai quella dello sviluppatore), e passa all'estensione l'indirizzo dello stub di OpenAI.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';

const require = createRequire(import.meta.url);
const { OPENAI_BASE_URL, PORTA_OLLAMA } = require('./stub/stubServizi.js');

// Stessa versione di VS Code usata per i test di unità e integrazione (.vscode-test.mjs).
const VSCODE_VERSION = '1.150.0';
const RISORSE = 'test-resources';

// Ollama reale deve essere spento: la sua porta serve allo stub.
const portaLibera = (porta) => new Promise((resolve) => {
	const server = createServer()
		.once('error', () => resolve(false))
		.once('listening', () => server.close(() => resolve(true)))
		.listen(porta, '127.0.0.1');
});
if (!(await portaLibera(PORTA_OLLAMA))) {
	console.error(`La porta ${PORTA_OLLAMA} è occupata: chiudere Ollama prima dei test di sistema.`);
	process.exit(1);
}

// Le estensioni dell'esecuzione precedente si tolgono: con TARS già installato VS Code può rifiutare
// di reinstallarlo. La cartella contiene solo ciò che vi installa ExTester.
rmSync(`${RISORSE}/extensions`, { recursive: true, force: true });

const risultato = spawnSync('npx', [
	'extest', 'setup-and-run', 'test/system/**/*.test.js',
	'-s', RISORSE,
	'-e', `${RISORSE}/extensions`,
	'-c', VSCODE_VERSION,
	'-m', 'test/system/.mocharc.js',
	...process.argv.slice(2),
], {
	stdio: 'inherit',
	shell: process.platform === 'win32',
	env: { ...process.env, OPENAI_BASE_URL },
});
process.exit(risultato.status ?? 1);
