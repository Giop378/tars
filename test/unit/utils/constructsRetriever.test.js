// Test di unità di src/utils/constructsRetriever.js (UT-22 – UT-36).
// Il provider dei simboli dell'editor è sostituito da uno stub che restituisce simboli costruiti a
// mano: il provider reale (server di TypeScript, estensioni dei linguaggi) è lento e non deterministico.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	findConstructs,
	extractImportedConstructs,
	extractAllFunctionsFromClass,
} = require('../../../src/utils/constructsRetriever');

const { SymbolKind, Range, DocumentSymbol } = vscode;

/** Crea un simbolo; r = [rigaInizio, colInizio, rigaFine, colFine]. */
function simbolo(nome, kind, r, figli = []) {
	const range = new Range(r[0], r[1], r[2], r[3]);
	const s = new DocumentSymbol(nome, '', kind, range, range);
	s.children = figli;
	return s;
}

const apriDocumento = (testo, language = 'javascript') => vscode.workspace.openTextDocument({ content: testo, language });

/** Stub del provider dei simboli: restituisce per ogni documento il valore calcolato da perDocumento. */
const stubProvider = (perDocumento) =>
	sinon.stub(vscode.commands, 'executeCommand').callsFake(async (comando, uri) => {
		assert.strictEqual(comando, 'vscode.executeDocumentSymbolProvider');
		return perDocumento(uri);
	});

suite('utils/constructsRetriever.js', () => {
	teardown(() => sinon.restore());

	suite('findConstructs', () => {
		const CODICE_JS = [
			'class A {',          // 0
			'  x = 1;',           // 1
			'  m() {',            // 2
			'    return 1;',      // 3
			'  }',                // 4
			'}',                  // 5
			'function f() {',     // 6
			'  return 2;',        // 7
			'}',                  // 8
			'const k = 3;',       // 9
		].join('\n');

		test('UT-22 con un documento nullo restituisce null', async () => {
			const provider = stubProvider(() => []);

			assert.strictEqual(await findConstructs(null), null);
			assert.strictEqual(provider.callCount, 0);
		});

		test('UT-23 se il provider non trova simboli restituisce un array vuoto', async () => {
			const documento = await apriDocumento('// vuoto');

			stubProvider(() => undefined);
			assert.deepStrictEqual(await findConstructs(documento), []);
			sinon.restore();
			stubProvider(() => []);
			assert.deepStrictEqual(await findConstructs(documento), []);
		});

		test('UT-24 se il provider lancia un errore non propaga l\'eccezione', async () => {
			const documento = await apriDocumento('let a = 1;');
			stubProvider(() => { throw new Error('provider non disponibile'); });

			assert.strictEqual(await findConstructs(documento), undefined);
		});

		test('UT-25 di una classe con metodi prende solo la parte dei campi e aggiunge i metodi in coda; una riga singola è presa intera', async () => {
			const documento = await apriDocumento(CODICE_JS);
			stubProvider(() => [
				simbolo('A', SymbolKind.Class, [0, 0, 5, 1], [
					simbolo('x', SymbolKind.Property, [1, 2, 1, 8]),
					simbolo('m', SymbolKind.Method, [2, 2, 4, 3]),
				]),
				simbolo('f', SymbolKind.Function, [6, 0, 8, 1]),
				simbolo('k', SymbolKind.Constant, [9, 6, 9, 11]),
			]);

			const costrutti = await findConstructs(documento);

			assert.deepStrictEqual(
				costrutti.map(({ name, type, sourceCode }) => ({ name, type, sourceCode })),
				[
					{ name: 'A', type: 'Class', sourceCode: 'class A {\n  x = 1;\n' },
					{ name: 'f', type: 'Function', sourceCode: 'function f() {\n  return 2;\n}' },
					{ name: 'k', type: 'Constant', sourceCode: 'const k = 3;' },
					{ name: 'm', type: 'Method', sourceCode: 'm() {\n    return 1;\n  }' },
				]
			);
			// La classe arriva fino all'inizio del primo metodo; la costante occupa tutta la riga.
			assert.ok(costrutti[0].range.isEqual(new Range(0, 0, 2, 0)));
			assert.ok(costrutti[2].range.isEqual(new Range(9, 0, 9, 12)));
		});

		test('UT-26 una classe senza metodi è presa intera', async () => {
			const documento = await apriDocumento('class C {\n  y = 2;\n}');
			stubProvider(() => [
				simbolo('C', SymbolKind.Class, [0, 0, 2, 1], [simbolo('y', SymbolKind.Property, [1, 2, 1, 8])]),
			]);

			const [classe] = await findConstructs(documento);

			assert.deepStrictEqual([classe.type, classe.sourceCode], ['Class', 'class C {\n  y = 2;\n}']);
		});

		test('UT-27 un tipo di simbolo non previsto è indicato come Unknown', async () => {
			const documento = await apriDocumento('"testo";\n"altro";');
			stubProvider(() => [simbolo('s', SymbolKind.String, [0, 0, 1, 8])]);

			const [costrutto] = await findConstructs(documento);

			assert.strictEqual(costrutto.type, 'Unknown');
		});

		test('UT-28 in Python aggiunge in coda il blocco __main__ solo se presente', async () => {
			const conMain = 'def f():\n    return 1\n\nif __name__ == "__main__":\n    f()\n    print("ok")';
			const blocco = 'if __name__ == "__main__":\n    f()\n    print("ok")';
			stubProvider(() => [simbolo('f', SymbolKind.Function, [0, 0, 1, 12])]);

			const costrutti = await findConstructs(await apriDocumento(conMain, 'python'));
			const ultimo = costrutti[costrutti.length - 1];
			assert.deepStrictEqual([ultimo.name, ultimo.type, ultimo.sourceCode], ['__main__', 'Main Block', blocco]);
			assert.ok(ultimo.range.isEqual(new Range(3, 0, 5, 15)));

			const senzaMain = await findConstructs(await apriDocumento('def f():\n    return 1', 'python'));
			assert.deepStrictEqual(senzaMain.map((c) => c.name), ['f']);
		});
	});

	suite('extractImportedConstructs', () => {
		let cartella;

		// File reali in una cartella temporanea di sistema, aperti dal modulo con openTextDocument.
		const FILE = {
			'mat.js': [
				'function somma(a, b) {', //   0
				'  return a + b;',        //   1
				'}',                      //   2
				'class Calc {',           //   3
				'  per(a, b) {',          //   4
				'    return a * b;',      //   5
				'  }',                    //   6
				'}',                      //   7
				'const K = 1;',           //   8
				'interface Forma {',      //   9
				'  area() {}',            //  10
				'}',                      //  11
			].join('\n'),
			'io.js': 'function stampa(x) {}',
		};
		const SIMBOLI = {
			'mat.js': () => [
				simbolo('somma(a, b)', SymbolKind.Function, [0, 0, 2, 1]),
				simbolo('Calc', SymbolKind.Class, [3, 0, 7, 1], [simbolo('per', SymbolKind.Method, [4, 2, 6, 3])]),
				simbolo('K', SymbolKind.Constant, [8, 0, 8, 12]),
				simbolo('Forma', SymbolKind.Interface, [9, 0, 11, 1], [simbolo('area', SymbolKind.Method, [10, 2, 10, 11])]),
			],
			'io.js': () => undefined,
		};

		suiteSetup(() => {
			cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'tars-ut-'));
			for (const [nome, testo] of Object.entries(FILE)) {
				fs.writeFileSync(path.join(cartella, nome), testo, 'utf-8');
			}
		});

		suiteTeardown(() => fs.rmSync(cartella, { recursive: true, force: true }));

		/**
		 * Stub della ricerca dei file nel workspace: per ogni nome cercato restituisce il file
		 * temporaneo corrispondente, se esiste in `trovati`; registra i nomi cercati.
		 */
		const stubRicerca = (trovati = {}) =>
			sinon.stub(vscode.workspace, 'findFiles').callsFake(async (pattern) => {
				const nome = pattern.replace('**/', '');
				return nome in trovati ? [vscode.Uri.file(trovati[nome])] : [];
			});
		const cercati = (ricerca) => ricerca.getCalls().map((c) => c.args[0]);

		test('UT-29 in JavaScript cerca solo gli import relativi di require e import, aggiungendo .js se manca', async () => {
			stubProvider(() => []);
			const ricerca = stubRicerca();
			const documento = await apriDocumento(
				"const a = require('./mat');\nconst fs = require('fs');\nimport { b } from '../lib/util.js';\nimport x from 'lodash';"
			);

			assert.deepStrictEqual(await extractImportedConstructs(documento), {});
			assert.deepStrictEqual(cercati(ricerca), ['**/mat', '**/mat.js', '**/util.js']);
		});

		test('UT-30 in Python cerca il file del modulo di import e from', async () => {
			stubProvider(() => []);
			const ricerca = stubRicerca();

			await extractImportedConstructs(await apriDocumento('import os.path\nimport pkg.helper', 'python'));

			assert.deepStrictEqual(cercati(ricerca), ['**/path.py', '**/helper.py']);
		});

		test('UT-31 in Python, da "from modulo import nome" cerca solo il file del modulo', async () => {
			stubProvider(() => []);
			const ricerca = stubRicerca();

			await extractImportedConstructs(await apriDocumento('from pkg.mod import f', 'python'));

			assert.deepStrictEqual(cercati(ricerca), ['**/mod.py']);
		});

		test('UT-32 in C/C++ considera solo #include tra virgolette; in Java esclude java. e javax.', async () => {
			stubProvider(() => []);
			const ricerca = stubRicerca();

			await extractImportedConstructs(await apriDocumento('#include "util.h"\n#include <stdio.h>', 'c'));
			await extractImportedConstructs(await apriDocumento('#include "vettore.hpp"', 'cpp'));
			await extractImportedConstructs(await apriDocumento(
				'import com.acme.Modello;\nimport java.util.List;\nimport javax.swing.JFrame;', 'java'
			));

			assert.deepStrictEqual(cercati(ricerca), ['**/util.h', '**/vettore.hpp', '**/Modello.java']);
		});

		test('UT-33 per un linguaggio non gestito non cerca nulla', async () => {
			stubProvider(() => []);
			const ricerca = stubRicerca();

			assert.deepStrictEqual(await extractImportedConstructs(await apriDocumento('import x', 'plaintext')), {});
			assert.strictEqual(ricerca.callCount, 0);
		});

		test('UT-34 estrae funzioni (nome senza parametri) e metodi di classi e interfacce, ignorando gli altri simboli', async () => {
			stubProvider((uri) => (SIMBOLI[path.basename(uri.fsPath)] || (() => []))());
			stubRicerca({ 'mat.js': path.join(cartella, 'mat.js') });

			const importati = await extractImportedConstructs(await apriDocumento("const m = require('./mat.js');"));

			assert.deepStrictEqual(importati, {
				somma: { code: 'function somma(a, b) {\n  return a + b;\n}', filePath: 'mat.js' },
				per: { code: 'per(a, b) {\n    return a * b;\n  }', filePath: 'mat.js' },
				area: { code: 'area() {}', filePath: 'mat.js' },
			});
		});

		test('UT-35 file non trovati, non apribili o senza simboli sono saltati e la ricerca prosegue', async () => {
			stubProvider((uri) => (SIMBOLI[path.basename(uri.fsPath)] || (() => []))());
			stubRicerca({
				'rotto.js': path.join(cartella, 'inesistente.js'),
				'io.js': path.join(cartella, 'io.js'),
				'mat.js': path.join(cartella, 'mat.js'),
			});
			const documento = await apriDocumento(
				"require('./mancante.js');\nrequire('./rotto.js');\nrequire('./io.js');\nrequire('./mat.js');"
			);

			const importati = await extractImportedConstructs(documento);

			assert.deepStrictEqual(Object.keys(importati).sort(), ['area', 'per', 'somma']);
		});
	});

	suite('extractAllFunctionsFromClass', () => {
		test('UT-36 restituisce funzioni e metodi a ogni livello di annidamento; [] per un simbolo non valido', () => {
			const interna = simbolo('interna', SymbolKind.Function, [3, 4, 3, 20]);
			const metodo = simbolo('m', SymbolKind.Method, [2, 2, 4, 3], [interna]);
			const campo = simbolo('c', SymbolKind.Field, [1, 2, 1, 8]);
			const classe = simbolo('A', SymbolKind.Class, [0, 0, 5, 1], [campo, metodo]);

			assert.deepStrictEqual(extractAllFunctionsFromClass(classe), [metodo, interna]);
			assert.deepStrictEqual(extractAllFunctionsFromClass(null), []);
			assert.deepStrictEqual(extractAllFunctionsFromClass('A'), []);
			assert.deepStrictEqual(extractAllFunctionsFromClass({ name: 'senzaFigli' }), []);
		});
	});
});
