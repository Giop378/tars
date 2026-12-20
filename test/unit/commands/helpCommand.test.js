// Test di unità di src/commands/helpCommand.js (UT-58).
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const { helpCommand } = require('../../../src/commands/helpCommand');

suite('commands/helpCommand.js', () => {
	teardown(() => sinon.restore());

	test('UT-58 mostra un messaggio con i comandi principali di TARS', () => {
		const messaggio = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);

		helpCommand({});

		assert.ok(messaggio.calledOnce);
		const testo = messaggio.firstCall.args[0];
		for (const comando of ['Configure Tars', 'Explain Code', 'Flush Tars State', 'Theory Of Mind Profiler']) {
			assert.ok(testo.includes(comando), `manca "${comando}"`);
		}
	});
});
