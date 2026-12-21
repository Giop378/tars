// Test di unità di src/vectorDB/vectorRetriever.js (UT-41 – UT-42).
// retrieve importa retrieveDocuments per destrutturazione: non si può sostituire, quindi si
// sostituisce il calcolo degli embedding (oggetto condiviso) da cui dipende.
const assert = require('assert');
const sinon = require('sinon');
const { embeddings } = require('../../../src/vectorDB/embeddingsModel');
const { addDocuments, flushDB } = require('../../../src/vectorDB/vectorStore');
const { retrieve } = require('../../../src/vectorDB/vectorRetriever');

const vettore = (testo) => [testo.includes('cache') ? 1 : 0, testo.includes('agente') ? 1 : 0, 0.01];

suite('vectorDB/vectorRetriever.js', () => {
	teardown(() => {
		flushDB();
		sinon.restore();
	});

	test('UT-41 retrieve restituisce i frammenti di documentazione più simili alla richiesta', async () => {
		sinon.stub(embeddings, 'embedDocuments').callsFake(async (testi) => testi.map(vettore));
		sinon.stub(embeddings, 'embedQuery').callsFake(async (testo) => vettore(testo));
		await addDocuments([
			{ pageContent: 'Descrizione della cache', metadata: {} },
			{ pageContent: 'Descrizione dell\'agente', metadata: {} },
		]);

		const risultati = await retrieve('cache');

		assert.strictEqual(risultati.length, 2);
		assert.strictEqual(risultati[0][0].pageContent, 'Descrizione della cache');
	});

	test('UT-42 retrieve restituisce un array vuoto se il calcolo degli embedding fallisce', async () => {
		sinon.stub(embeddings, 'embedQuery').rejects(new Error('Ollama non raggiungibile'));

		assert.deepStrictEqual(await retrieve('cache'), []);
	});
});
