// Test di unità di src/utils/extensionUtils.js (UT-11 – UT-21, UT-127 – UT-131, UT-141 – UT-144).
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	normalizeOutputStructure,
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
		extensionState.visibleEditors = new WeakSet();
		decoratedIndexes.length = 0;
	});

	test('UT-11 normalizeOutputStructure restituisce sempre un array', () => {
		const lista = [{ text: 'a', description: 'b' }];
		const singolo = { text: 'a', description: 'b' };

		assert.strictEqual(normalizeOutputStructure(lista), lista);
		assert.deepStrictEqual(normalizeOutputStructure(singolo), [singolo]);
		assert.deepStrictEqual(normalizeOutputStructure(null), []);
		assert.deepStrictEqual(normalizeOutputStructure(undefined), []);
	});

	test('UT-12 createDecorationType con tema scuro o ad alto contrasto usa il testo grigio', () => {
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

	test('UT-13 createDecorationType con tema chiaro usa il testo nero', () => {
		intercettaDecorazioni();
		impostaTema(vscode.ColorThemeKind.Light);

		assert.strictEqual(createDecorationType('spiegazione', 'red').opzioni.after.color, 'black');
	});

	test('UT-14 decorateExplanation non decora nulla se il codice non è nel documento', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('let a = 1;');
		const editor = creaEditorFinto();
		const elemento = { text: 'let b = 2;', description: 'Assegna 2 a b' };

		assert.deepStrictEqual(decorateExplanation(editor, documento, elemento, 1, elemento.text), []);
		assert.strictEqual(editor.setDecorations.callCount, 0);
	});

	test('UT-15 decorateExplanation divide la spiegazione sulle righe del blocco, allineata a destra del codice', async () => {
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

	test('UT-16 decorateExplanation usa il giallo per gli elementi con indice pari', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('return x;');
		const elemento = { text: 'return x;', description: 'Restituisce x' };

		const [decorazione] = decorateExplanation(creaEditorFinto(), documento, elemento, 2, elemento.text);

		assert.strictEqual(decorazione.type.opzioni.borderColor, GIALLO);
	});

	test('UT-17 decorateExplanation decora tutte le righe del blocco anche con una spiegazione più corta', async () => {
		intercettaDecorazioni();
		const codice = 'a();\nb();\nc();';
		const documento = await apriDocumento(codice);

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: codice, description: 'Chiamate' }, 1, codice);

		assert.strictEqual(decorazioni.length, 3);
		assert.ok(decorazioni[0].type.opzioni.after.contentText.endsWith('Chiamate'));
		assert.strictEqual(decorazioni[1].type.opzioni.after.contentText.trim(), '');
		assert.strictEqual(decorazioni[2].type.opzioni.after.contentText.trim(), '');
	});

	test('UT-18 decorateExplanation trova il codice anche se spazi e a capo sono diversi da quelli del documento', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('const  a =\n    1;');
		const testoModello = 'const a = 1;';

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: testoModello, description: 'Definisce a' }, 1, testoModello);

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [0, 1]);
	});

	test('UT-19 decorateExplanation decora solo la prima occorrenza del codice che si ripete', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('x++;\ny();\nx++;');

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: 'x++;', description: 'Incrementa x' }, 1, 'x++;');

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [0]);
	});

	test('UT-20 decorateExplanation non decora di nuovo una posizione già decorata', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('return x;');
		const elemento = { text: 'return x;', description: 'Restituisce x' };

		assert.strictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text).length, 1);
		assert.deepStrictEqual(decoratedIndexes, [0]);
		assert.deepStrictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text), []);
	});

	test('UT-21 decorateExplanation decora la riga giusta in un documento che inizia con righe vuote', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('\n\nfoo();\nbar();');

		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: 'bar();', description: 'Chiama bar' }, 1, 'bar();');

		assert.deepStrictEqual(decorazioni.map((d) => d.range.start.line), [3]);
	});

	/** Righe su cui decorateExplanation mostra la spiegazione del testo dato. */
	async function righeDecorate(documentoTesto, testoModello) {
		intercettaDecorazioni();
		const documento = await apriDocumento(documentoTesto);
		const decorazioni = decorateExplanation(creaEditorFinto(), documento, { text: testoModello, description: 'Spiega il blocco' }, 1, testoModello);
		return decorazioni.map((d) => d.range.start.line);
	}

	test('UT-127 (CR-02, TI-35) con rientri più lunghi di quelli del documento decora tutte e sole le righe del blocco', async () => {
		const righe = await righeDecorate('function f() {\n  a();\n}\n\nfunction g() {\n  b();\n}', 'function f() {\n          a();\n}');

		assert.deepStrictEqual(righe, [0, 1, 2]);
	});

	test('UT-128 (CR-02, TI-35) con rientri più corti di quelli del documento decora tutte le righe del blocco', async () => {
		const righe = await righeDecorate('if (ok) {\n          fai();\n}\nx();', 'if (ok) {\nfai();\n}');

		assert.deepStrictEqual(righe, [0, 1, 2]);
	});

	test('UT-129 (CR-02, TI-35) in un documento con fine riga CRLF decora tutte e sole le righe del blocco', async () => {
		const righe = await righeDecorate('if (ok) {\r\n  a();\r\n  b();\r\n}\r\nx();', 'if (ok) {\n  a();\n  b();\n}');

		assert.deepStrictEqual(righe, [0, 1, 2, 3]);
	});

	test('UT-130 (CR-02, TI-35) con un a capo finale in più nel testo del modello non decora la riga successiva', async () => {
		const righe = await righeDecorate('a();\nb();\n\nc();', 'a();\nb();\n');

		assert.deepStrictEqual(righe, [0, 1]);
	});

	test('UT-131 (CR-02, TI-35) con rientri diversi registra la posizione iniziale del blocco e non lo decora di nuovo', async () => {
		intercettaDecorazioni();
		const documento = await apriDocumento('\nfunction f() {\n  a();\n}');
		const elemento = { text: 'function f() {\n      a();\n}', description: 'Definisce f' };

		assert.strictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text).length, 3);
		assert.deepStrictEqual(decoratedIndexes, [1]);
		assert.deepStrictEqual(decorateExplanation(creaEditorFinto(), documento, elemento, 1, elemento.text), []);
	});

	/** Righe decorate per ogni parte, nell'ordine, cercando solo nelle righe `da`-`a` (comprese) del documento. */
	async function righeNellaPorzione(documentoTesto, [da, a], parti) {
		intercettaDecorazioni();
		const documento = await apriDocumento(documentoTesto);
		const area = { range: new vscode.Range(new vscode.Position(da, 0), documento.lineAt(a).range.end) };
		return parti.map((testo) => decorateExplanation(creaEditorFinto(), documento, { text: testo, description: 'Spiega' }, 1, testo, area)
			.map((d) => d.range.start.line));
	}

	test('UT-141 (CR-02, TI-37) il codice è cercato solo nella porzione indicata, anche con fine riga CRLF', async () => {
		const righe = ['function f() {', '  a();', '}', '', 'function g() {', '  a();', '}'];

		for (const aCapo of ['\n', '\r\n']) {
			assert.deepStrictEqual(await righeNellaPorzione(righe.join(aCapo), [4, 6], ['a();', '}']), [[5], [6]]);
			sinon.restore();
			decoratedIndexes.length = 0;
		}
	});

	test('UT-142 (CR-02, TI-37) una parte che segue un blocco è cercata dopo il blocco e non al suo interno', async () => {
		const codice = 'function f() {\n  if (ok) {\n    a();\n  }\n}';

		const righe = await righeNellaPorzione(codice, [0, 4], ['function f() {', 'if (ok) {\n    a();\n  }', '}']);

		assert.deepStrictEqual(righe, [[0], [1, 2, 3], [4]]);
	});

	test('UT-143 (CR-02, TI-37) righe uguali spiegate più volte sono decorate una per volta, senza decorazioni in eccesso', async () => {
		const righe = await righeNellaPorzione('x++;\ny();\nx++;', [0, 2], ['x++;', 'x++;', 'x++;']);

		assert.deepStrictEqual(righe, [[0], [2], []]);
	});

	test('UT-144 (CR-02, TI-37) una parte fuori ordine è cercata dall\'inizio della porzione', async () => {
		const righe = await righeNellaPorzione('a();\nb();\nc();', [0, 2], ['c();', 'a();', 'b();']);

		assert.deepStrictEqual(righe, [[2], [0], [1]]);
	});
});
