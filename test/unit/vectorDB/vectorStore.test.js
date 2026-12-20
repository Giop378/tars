// Test di unità di src/vectorDB/vectorStore.js (UT-44 – UT-47).
// Il calcolo degli embedding (Ollama) è sostituito da uno stub che produce vettori fissi.
const assert = require('assert');
const sinon = require('sinon');
const { embeddings } = require('../../../src/vectorDB/embeddingsModel');
const { addDocuments, retrieveDocuments, flushDB } = require('../../../src/vectorDB/vectorStore');

/** Vettore finto: una dimensione per parola chiave, più una componente minima per evitare vettori nulli. */
const vettore = (testo) => [
	testo.includes('cache') ? 1 : 0,
	testo.includes('agente') ? 1 : 0,
	testo.includes('pannello') ? 1 : 0,
	0.01,
];

const stubEmbedding = () => ({
	documenti: sinon.stub(embeddings, 'embedDocuments').callsFake(async (testi) => testi.map(vettore)),
	query: sinon.stub(embeddings, 'embedQuery').callsFake(async (testo) => vettore(testo)),
});

const documento = (testo) => ({ pageContent: testo, metadata: { source: 'doc.pdf' } });

const DOCUMENTI = [
	documento('La cache salva le spiegazioni'),
	documento('L\'agente genera le spiegazioni'),
	documento('Il pannello di configurazione'),
	documento('La cache e l\'agente collaborano'),
];

suite('vectorDB/vectorStore.js', () => {
	teardown(() => {
		// L'archivio in memoria è condiviso: si svuota dopo ogni test.
		flushDB();
		sinon.restore();
	});

	test('UT-44 addDocuments calcola gli embedding del testo di tutti i documenti', async () => {
		const { documenti } = stubEmbedding();

		await addDocuments(DOCUMENTI);

		assert.ok(documenti.calledOnceWithExactly(DOCUMENTI.map((d) => d.pageContent)));
	});

	test('UT-45 retrieveDocuments restituisce i 3 documenti più simili come coppie [documento, punteggio] in ordine decrescente', async () => {
		const { query } = stubEmbedding();
		await addDocuments(DOCUMENTI);

		const risultati = await retrieveDocuments('cache');

		assert.ok(query.calledOnceWithExactly('cache'));
		assert.strictEqual(risultati.length, 3);
		assert.strictEqual(risultati[0][0].pageContent, 'La cache salva le spiegazioni');
		assert.strictEqual(risultati[1][0].pageContent, 'La cache e l\'agente collaborano');
		assert.deepStrictEqual(risultati[0][0].metadata, { source: 'doc.pdf' });
		const punteggi = risultati.map(([, punteggio]) => punteggio);
		assert.ok(punteggi.every((p) => typeof p === 'number'));
		assert.deepStrictEqual(punteggi, [...punteggi].sort((a, b) => b - a));
	});

	test('UT-46 retrieveDocuments su un archivio vuoto restituisce un array vuoto', async () => {
		stubEmbedding();

		assert.deepStrictEqual(await retrieveDocuments('cache'), []);
	});

	test('UT-47 flushDB svuota l\'archivio', async () => {
		stubEmbedding();
		await addDocuments(DOCUMENTI);

		flushDB();

		assert.deepStrictEqual(await retrieveDocuments('cache'), []);
	});
});
