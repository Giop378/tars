// Test di unità di src/commands/indexProjectDocumentsCommand.js (UT-67 – UT-69).
// La cartella di lavoro è una cartella temporanea di sistema con un PDF generato dal test; il
// calcolo degli embedding (Ollama) è sostituito da uno stub.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sinon = require('sinon');
const vscode = require('vscode');
const { indexProjectCommand } = require('../../../src/commands/indexProjectDocumentsCommand');
const { embeddings } = require('../../../src/vectorDB/embeddingsModel');
const { flushDB } = require('../../../src/vectorDB/vectorStore');

const TESTO_PDF = 'TARS spiega il codice usando la documentazione del progetto';

/** Genera un PDF minimo, di una pagina, che contiene il testo indicato. */
function creaPdf(testo) {
	const flusso = `BT /F1 12 Tf 20 100 Td (${testo}) Tj ET`;
	const oggetti = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
		`<< /Length ${flusso.length} >>\nstream\n${flusso}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	];
	let pdf = '%PDF-1.4\n';
	const posizioni = oggetti.map((oggetto, i) => {
		const posizione = pdf.length;
		pdf += `${i + 1} 0 obj\n${oggetto}\nendobj\n`;
		return posizione;
	});
	const inizioXref = pdf.length;
	pdf += `xref\n0 ${oggetti.length + 1}\n0000000000 65535 f \n`;
	pdf += posizioni.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
	pdf += `trailer\n<< /Size ${oggetti.length + 1} /Root 1 0 R >>\nstartxref\n${inizioXref}\n%%EOF\n`;
	return Buffer.from(pdf, 'latin1');
}

suite('commands/indexProjectDocumentsCommand.js', () => {
	let cartella;
	let informazione;
	let avviso;
	let errore;

	setup(() => {
		cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'tars-ut-pdf-'));
		sinon.stub(vscode.workspace, 'workspaceFolders').get(() => [{ uri: vscode.Uri.file(cartella), name: 'progetto', index: 0 }]);
		informazione = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
		avviso = sinon.stub(vscode.window, 'showWarningMessage').resolves(undefined);
		errore = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined);
	});

	teardown(() => {
		sinon.restore();
		flushDB();
		fs.rmSync(cartella, { recursive: true, force: true });
	});

	test('UT-67 senza PDF nella cartella di lavoro avvisa l\'utente e non indicizza nulla', async () => {
		fs.writeFileSync(path.join(cartella, 'note.txt'), 'non è un PDF', 'utf-8');
		const calcolo = sinon.stub(embeddings, 'embedDocuments').resolves([]);

		await indexProjectCommand({});

		assert.ok(avviso.calledOnceWithExactly('No PDF documents found.'));
		assert.strictEqual(calcolo.callCount, 0);
		assert.strictEqual(informazione.callCount, 0);
	});

	test('UT-68 indicizza i frammenti di testo dei PDF, anche nelle sottocartelle, e conferma all\'utente', async () => {
		fs.mkdirSync(path.join(cartella, 'docs'));
		fs.writeFileSync(path.join(cartella, 'docs', 'manuale.pdf'), creaPdf('TARS   spiega   il codice'));
		const calcolo = sinon.stub(embeddings, 'embedDocuments').callsFake(async (testi) => testi.map(() => [1, 0]));

		await indexProjectCommand({});

		assert.ok(calcolo.calledOnce);
		const frammenti = calcolo.firstCall.args[0];
		assert.deepStrictEqual(frammenti, ['TARS spiega il codice']);
		assert.ok(informazione.calledOnceWithExactly('Project Completely Indexed'));
		assert.strictEqual(errore.callCount, 0);
	});

	test('UT-69 se l\'archiviazione fallisce mostra una notifica di errore', async () => {
		fs.writeFileSync(path.join(cartella, 'manuale.pdf'), creaPdf(TESTO_PDF));
		const problema = new Error('Ollama non raggiungibile');
		sinon.stub(embeddings, 'embedDocuments').rejects(problema);

		await indexProjectCommand({});

		assert.ok(errore.calledOnce);
		// VS Code mostra solo un testo: con un oggetto Error la notifica non comparirebbe.
		const [messaggio] = errore.firstCall.args;
		assert.strictEqual(typeof messaggio, 'string');
		assert.ok(messaggio.includes('Ollama non raggiungibile'));
	});
});
