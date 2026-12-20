// Test di unità di src/commands/toggleDecorationsCommand.js (UT-59 – UT-62).
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const { toggleDecorations } = require('../../../src/commands/toggleDecorationsCommand');
const { extensionState } = require('../../../src/utils/extensionUtils');

const impostaEditor = (editor) => sinon.stub(vscode.window, 'activeTextEditor').get(() => editor);

const DECORAZIONI = [
	{ type: { nome: 'tipo1' }, range: new vscode.Range(0, 5, 0, 5) },
	{ type: { nome: 'tipo2' }, range: new vscode.Range(1, 3, 1, 3) },
];

suite('commands/toggleDecorationsCommand.js', () => {
	teardown(() => {
		sinon.restore();
		extensionState.decorations = [];
		extensionState.decorationsVisible = true;
	});

	test('UT-59 senza un editor attivo non fa nulla', () => {
		impostaEditor(undefined);
		extensionState.decorations = [...DECORAZIONI];

		toggleDecorations({});

		assert.strictEqual(extensionState.decorationsVisible, true);
	});

	test('UT-60 senza decorazioni non fa nulla', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);

		toggleDecorations({});

		assert.strictEqual(editor.setDecorations.callCount, 0);
		assert.strictEqual(extensionState.decorationsVisible, true);
	});

	test('UT-61 con le decorazioni visibili le nasconde tutte', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);
		extensionState.decorations = [...DECORAZIONI];
		extensionState.decorationsVisible = true;

		toggleDecorations({});

		assert.deepStrictEqual(editor.setDecorations.args, [[DECORAZIONI[0].type, []], [DECORAZIONI[1].type, []]]);
		assert.strictEqual(extensionState.decorationsVisible, false);
	});

	test('UT-62 con le decorazioni nascoste le mostra di nuovo nelle loro posizioni', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);
		extensionState.decorations = [...DECORAZIONI];
		extensionState.decorationsVisible = false;

		toggleDecorations({});

		assert.deepStrictEqual(editor.setDecorations.args, [
			[DECORAZIONI[0].type, [DECORAZIONI[0].range]],
			[DECORAZIONI[1].type, [DECORAZIONI[1].range]],
		]);
		assert.strictEqual(extensionState.decorationsVisible, true);
	});
});
