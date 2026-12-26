// Test di sistema del comando Theory Of Mind Profiler (TC_11…TC_15).
const assert = require('assert');
const { By } = require('vscode-extension-tester');
const {
	P1, P2, DOMANDE, pausa, prepara, esegui, leggiNotifiche, attendiNotifica, titoliEditor, nelPannello, premi,
	selezionaRisposte, compilaProfilo, riepilogoProfilo,
} = require('./helpers');

suite('Theory Of Mind Profiler', () => {
	test('TC_11 salva il profilo completo', async () => {
		await prepara({ profilo: null });

		await esegui('Theory Of Mind Profiler');
		const domande = await nelPannello(async (pannello) =>
			Promise.all((await pannello.findWebElements(By.css('h2'))).map((titolo) => titolo.getText())));
		assert.deepStrictEqual(domande, Object.values(DOMANDE));
		assert.deepStrictEqual(await titoliEditor(), ['Theory Of Mind Profiler']);
		await compilaProfilo(P1);
		await attendiNotifica('Configuration saved successfully!');
		await esegui('Log User Mind');

		await attendiNotifica(riepilogoProfilo(P1));
	});

	test('TC_12 salva un profilo parziale', async () => {
		await prepara({ profilo: null });

		await esegui('Theory Of Mind Profiler');
		await compilaProfilo(P2);
		await attendiNotifica('Configuration saved successfully!');
		await esegui('Log User Mind');

		await attendiNotifica(riepilogoProfilo(P2));
	});

	test('TC_13 senza risposte selezionate non salva alcuna risposta', async () => {
		await prepara({ profilo: null });

		await esegui('Theory Of Mind Profiler');
		await compilaProfilo({});
		await attendiNotifica('Configuration saved successfully!');
		await esegui('Log User Mind');

		await attendiNotifica('No user profile found.');
	});

	test('TC_14 salva l\'ultima risposta scelta per una domanda', async () => {
		await prepara({ profilo: null });

		await esegui('Theory Of Mind Profiler');
		await nelPannello(async (pannello) => {
			await selezionaRisposte(pannello, P1);
			await selezionaRisposte(pannello, { esperienza: 'Expert' });
			const evidenziate = await pannello.findWebElements(
				By.xpath(`//h2[.="${DOMANDE.esperienza}"]/following-sibling::div[1]/button[contains(@class, "selected")]`));
			assert.deepStrictEqual(await Promise.all(evidenziate.map((b) => b.getText())), ['Expert']);
			await premi(pannello, 'Save configuration');
		});
		await attendiNotifica('Configuration saved successfully!');
		await esegui('Log User Mind');

		await attendiNotifica(riepilogoProfilo({ ...P1, esperienza: 'Expert' }));
	});

	test('TC_15 con un profilo già salvato avvisa e non apre il questionario', async () => {
		await prepara({ profilo: P1 });

		await esegui('Theory Of Mind Profiler');
		await pausa(1500); // tempo per l'eventuale apertura del pannello

		assert.deepStrictEqual(await titoliEditor(), []);
		assert.deepStrictEqual(await leggiNotifiche(), [
			{ tipo: 'info', testo: 'User profile already configured.' },
		]);
		await esegui('Log User Mind');
		await attendiNotifica(riepilogoProfilo(P1));
	});
});
