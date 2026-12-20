// Test di unità di src/utils/extensionUtils.js (UT-17 – UT-28).
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	normalizeOutputStructure,
	getMaxLineLength,
	createDecorationType,
	decorateExplanation,
	extensionState,
	decoratedIndexes,
} = require('../../../src/utils/extensionUtils');

const NBSP = '\u00A0';
const VIOLA = 'rgba(128, 0, 255, 1)';
const GIALLO = 'rgb(255, 255, 112)';

/** Apre un documento non salvato con il testo indicato (non serve una cartella di lavoro). */
const apriDocumento = (testo) => vscode.workspace.openTextDocument({ content: testo, language: 'javascript' });

/** Editor finto: decorateExplanation ne usa solo setDecorations. */
const creaEditorFinto = () => ({ setDecorations: sinon.spy() });

/**
 * Sostituisce la creazione dei tipi di decorazione con uno stub che restituisce le opzioni ricevute,
 * così i test possono leggere testo, colore e bordo di ogni decorazione.
 */
const intercettaDecorazioni = () =>
	sinon.stub(vscode.window, 'createTextEditorDecorationType').callsFake((opzioni) => ({ opzioni, dispose() {} }));

const impostaTema = (kind) => sinon.stub(vscode.window, 'activeColorTheme').get(() => ({ kind }));

suite('utils/extensionUtils.js', () => {
	teardown(() => {
		sinon.restore();
		// Stato condiviso del modulo: decorazioni e indici già decorati.
		extensionState.decorations = [];
		extensionState.decorationsVisible = true;
		decoratedIndexes.length = 0;
	});

	test('UT-17 normalizeOutputStructure restituisce sempre un array', () => {
		const lista = [{ text: 'a', description: 'b' }];
		const singolo = { text: 'a', description: 'b' };

		assert.strictEqual(normalizeOutputStructure(lista), lista);
		assert.deepStrictEqual(normalizeOutputStructure(singolo), [singolo]);
		assert.deepStrictEqual(normalizeOutputStructure(null), []);
		assert.deepStrictEqual(normalizeOutputStructure(undefined), []);
	});

	test('UT-18 getMaxLineLength restituisce la lunghezza della riga più lunga nell\'intervallo', async () => {
		const documento = await apriDocumento('a\nabcd\nab');

		assert.strictEqual(getMaxLineLength(documento, 0, 2), 4);
		assert.strictEqual(getMaxLineLength(documento, 0, 0), 1);
	});

	test('UT-19 createDecorationType con tema scuro o ad alto contrasto usa il testo grigio', () => {
		intercettaDecorazioni();

		for (const kind of [vscode.ColorThemeKind.Dark, vscode.ColorThemeKind.HighContrast]) {
			const tema = impostaTema(kind);
			const tipo = createDecorationType('spiegazione', 'red');
			tema.restore();

			assert.deepStrictEqual(tipo.opzioni, {
				isWholeLine: true,
				after: { contentText: '  spiegazione', color: 'gray', fontWeight: '100' },
				borderColor: 'red',
				borderStyle: 'solid',
				borderWidth: '0 0 0 1px',
			});
		}
	});

	test('UT-20 createDecorationType con tema chiaro usa il testo nero', () => {
		intercettaDecorazioni();
		impostaTema(vscode.ColorThemeKind.Light);

		assert.strictEqual(createDecorationType('spiegazione', 'red').opzioni.after.color, 'black');
	});

	test('UT-21 decorateExplanation non decora nulla se il codice non è nel documento', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('let a = 1;');
		const editor = creaEditorFinto();
		const elemento = { text: 'let b = 2;', description: 'Assegna 2 a b' };

		assert.deepStrictEqual(decorateExplanation(editor, documento, elemento, 1, elemento.text), []);
		assert.strictEqual(editor.setDecorations.callCount, 0);
	});

	test('UT-22 decorateExplanation divide la spiegazione sulle righe del blocco, allineata a destra del codice', async () => {
		intercettaDecorazioni();
		const codice = 'if (ok) {\n  fai();\n}';
		const documento = await apriDocumento(codice);
		const editor = creaEditorFinto();
		const elemento = { text: codice, description: 'Controlla la condizione e chiama fai' };

		const decorazioni = decorateExplanation(editor, documento, elemento, 1, codice);

		assert.strictEqual(decorazioni.length, 3);
		assert.strictEqual(editor.setDecorations.callCount, 3);
		// Riga più lunga: 9 caratteri; ogni spiegazione parte dalla colonna 10.
		const attesi = [
			{ riga: 0, fine: 9, testo: NBSP.repeat(1) + 'Controlla la' },
			{ riga: 1, fine: 8, testo: NBSP.repeat(2) + 'condizione e' },
			{ riga: 2, fine: 1, testo: NBSP.repeat(9) + 'chiama fai' },
		];
		attesi.forEach(({ riga, fine, testo }, i) => {
			const { type, range } = decorazioni[i];
			assert.strictEqual(type.opzioni.after.contentText, '  ' + testo);
			assert.strictEqual(type.opzioni.borderColor, VIOLA);
			assert.ok(range.start.isEqual(new vscode.Position(riga, fine)) && range.isEmpty);
		});
	});

	test('UT-23 decorateExplanation usa il giallo per gli elementi con indice pari', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('return x;');
		const elemento = { text: 'return x;', description: 'Restituisce x' };

		const [decorazione] = decorateExplanation(creaEditorFinto(), documento, elemento, 2, elemento.text);

		assert.strictEqual(decorazione.type.opzioni.borderColor, GIALLO);
	});

	test('UT-24 decorateExplanation decora tutte le righe del blocco anche con una spiegazione più corta', async () => {
		intercettaDecorazioni();
		const codice = 'a();\nb();\nc();';
		const documento = await apriDocumento(codice);

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: codice, description: 'Chiamate' }, 1, codice);

		assert.strictEqual(decorazioni.length, 3);
		assert.ok(decorazioni[0].type.opzioni.after.contentText.endsWith('Chiamate'));
		assert.strictEqual(decorazioni[1].type.opzioni.after.contentText.trim(), '');
		assert.strictEqual(decorazioni[2].type.opzioni.after.contentText.trim(), '');
	});

	test('UT-25 decorateExplanation trova il codice anche se spazi e a capo sono diversi da quelli del documento', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('const  a =\n    1;');
		const testoModello = 'const a = 1;';

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: testoModello, description: 'Definisce a' }, 1, testoModello);

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [0, 1]);
	});

	test('UT-26 decorateExplanation decora ogni occorrenza del codice nel documento', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('x++;\ny();\nx++;');

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: 'x++;', description: 'Incrementa x' }, 1, 'x++;');

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [0, 2]);
	});

	test('UT-27 decorateExplanation non decora di nuovo una posizione già decorata', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('return x;');
		const elemento = { text: 'return x;', description: 'Restituisce x' };

		assert.strictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text).length, 1);
		assert.deepStrictEqual(decoratedIndexes, [0]);
		assert.deepStrictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text), []);
	});

	test('UT-28 decorateExplanation decora la riga giusta in un documento che inizia con righe vuote', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('\n\nfoo();\nbar();');

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: 'bar();', description: 'Chiama bar' }, 1, 'bar();');

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [3]);
	});
});
