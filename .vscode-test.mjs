import { defineConfig } from '@vscode/test-cli';

// Versione di VS Code fissata per tutti i livelli di test (supportata anche da ExTester 8.32).
const VSCODE_VERSION = '1.150.0';

// Opzioni comuni ai test di unità e di integrazione. I test di sistema
// (test/system/) hanno un esecutore proprio (ExTester) e non stanno qui.
const comune = {
	version: VSCODE_VERSION,
	srcDir: '.',
	launchArgs: ['--disable-extensions'],
	mocha: { ui: 'tdd', timeout: 20000 },
};

export default defineConfig({
	tests: [
		{ label: 'unit', files: 'test/unit/**/*.test.js', ...comune },
		{
			label: 'integration',
			files: 'test/integration/**/*.test.js',
			// Cartella aperta in VS Code durante i test: serve alla ricerca dei file importati.
			workspaceFolder: 'test/integration/cartella-di-lavoro',
			...comune,
		},
	],
	coverage: {
		// Tutti i moduli attivi entrano nel calcolo, anche quelli non importati dai test.
		includeAll: true,
		// I percorsi sono confrontati in forma assoluta, quindi iniziano con **/.
		include: ['**/src/**/*.js', '**/extension.js'],
		exclude: [
			'**/dist/**',
			'**/node_modules/**',
			'**/test/**',
			'**/.vscode-test/**',
			// Copia di VS Code ed estensione impacchettata create da ExTester per i test di sistema.
			'**/test-resources/**',
			// Elementi non attivi (Report iniziale): esclusi dal calcolo.
			'**/src/agent/llmFactory.js',
			'**/src/agent/myCustomChatModel.js',
			'**/src/config/**',
			'**/src/utils/stringUtils.js',
		],
		reporter: ['text', 'html'],
	},
});
