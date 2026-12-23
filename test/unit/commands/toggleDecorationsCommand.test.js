// Test di unità di src/commands/toggleDecorationsCommand.js (UT-50 – UT-53, UT-70).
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
		extensionState.visibleEditors = new WeakSet();
	});

	test('UT-50 senza un editor attivo non fa nulla', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(undefined);
		extensionState.decorations = [...DECORAZIONI];
		extensionState.visibleEditors.add(editor);

		toggleDecorations({});

		assert.strictEqual(editor.setDecorations.callCount, 0);
		assert.ok(extensionState.visibleEditors.has(editor));
	});

	test('UT-51 senza decorazioni non fa nulla', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);

		toggleDecorations({});

		assert.strictEqual(editor.setDecorations.callCount, 0);
		assert.ok(!extensionState.visibleEditors.has(editor));
	});

	test('UT-52 con le decorazioni visibili le nasconde tutte', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);
		extensionState.decorations = [...DECORAZIONI];
		extensionState.visibleEditors.add(editor);

		toggleDecorations({});

		assert.deepStrictEqual(editor.setDecorations.args, [[DECORAZIONI[0].type, []], [DECORAZIONI[1].type, []]]);
		assert.ok(!extensionState.visibleEditors.has(editor));
	});

	test('UT-53 con le decorazioni nascoste le mostra di nuovo nelle loro posizioni', () => {
		const editor = { setDecorations: sinon.spy() };
		impostaEditor(editor);
		extensionState.decorations = [...DECORAZIONI];

		toggleDecorations({});

		assert.deepStrictEqual(editor.setDecorations.args, [
			[DECORAZIONI[0].type, [DECORAZIONI[0].range]],
			[DECORAZIONI[1].type, [DECORAZIONI[1].range]],
		]);
		assert.ok(extensionState.visibleEditors.has(editor));
	});

	test('UT-70 mostra e nasconde le decorazioni di ogni editor in modo indipendente', () => {
		const primo = { setDecorations: sinon.spy() };
		const secondo = { setDecorations: sinon.spy() };
		let attivo = secondo;
		sinon.stub(vscode.window, 'activeTextEditor').get(() => attivo);
		extensionState.decorations = [...DECORAZIONI];
		extensionState.visibleEditors.add(primo);

		// Un editor nuovo, affiancato al primo o ricreato tornando sul documento, non mostra ancora le decorazioni.
		toggleDecorations({});

		assert.deepStrictEqual(secondo.setDecorations.args, [
			[DECORAZIONI[0].type, [DECORAZIONI[0].range]],
			[DECORAZIONI[1].type, [DECORAZIONI[1].range]],
		]);

		attivo = primo;
		toggleDecorations({});

		assert.deepStrictEqual(primo.setDecorations.args, [[DECORAZIONI[0].type, []], [DECORAZIONI[1].type, []]]);
		assert.strictEqual(secondo.setDecorations.callCount, 2, 'il secondo editor non cambia');
	});
});
