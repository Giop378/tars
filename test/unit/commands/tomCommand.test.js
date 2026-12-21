// Test di unità di src/commands/tomCommand.js (UT-60 – UT-66).
const assert = require('assert');
const sinon = require('sinon');
const vscode = require('vscode');
const {
	runTomQuiz,
	getSavedAnswers,
	flushUserMind,
	showUserMentalState,
} = require('../../../src/commands/tomCommand');
const { creaContestoFinto, stubPannelli } = require('../helpers');

const D = {
	esperienza: 'What is your programming experience level?',
	ruolo: 'What is your current role?',
	motivo: 'Why are you using this extension?',
	stile: 'How do you prefer to receive explanations?',
	linguaggi: 'Which languages do you mainly use?',
	obiettivo: 'What is your main goal with this extension?',
	tono: 'What tone do you prefer from the assistant?',
};

suite('commands/tomCommand.js', () => {
	let informazione;

	setup(() => {
		informazione = sinon.stub(vscode.window, 'showInformationMessage').resolves(undefined);
	});

	teardown(() => sinon.restore());

	test('UT-60 senza profilo apre il questionario con le sette domande', () => {
		const pannelli = stubPannelli(sinon, vscode);

		runTomQuiz(creaContestoFinto());

		assert.strictEqual(pannelli.length, 1);
		const [tipo, titolo, colonna, opzioni] = pannelli[0].argomenti;
		assert.deepStrictEqual([tipo, titolo, colonna, opzioni], ['quizWebview', 'Theory Of Mind Profiler', vscode.ViewColumn.Beside, { enableScripts: true }]);
		for (const domanda of Object.values(D)) {
			assert.ok(pannelli[0].webview.html.includes(`<h2>${domanda}</h2>`), `manca "${domanda}"`);
		}
	});

	test('UT-61 al salvataggio memorizza le risposte nel profilo e conferma all\'utente', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		runTomQuiz(contesto);

		await pannelli[0].ricevi({ type: 'saveConfig', value: { [D.esperienza]: 'Beginner', [D.tono]: 'Friendly' } });

		assert.deepStrictEqual(contesto.globalState.get('userMind'), { [D.esperienza]: 'Beginner', [D.tono]: 'Friendly' });
		assert.ok(informazione.calledOnceWithExactly('Configuration saved successfully!'));
	});

	test('UT-62 un messaggio di altro tipo dal questionario è ignorato', async () => {
		const pannelli = stubPannelli(sinon, vscode);
		const contesto = creaContestoFinto();
		runTomQuiz(contesto);

		await pannelli[0].ricevi({ type: 'altro', value: { [D.esperienza]: 'Expert' } });

		assert.strictEqual(contesto.globalState.get('userMind'), undefined);
		assert.strictEqual(informazione.callCount, 0);
	});

	test('UT-63 con un profilo già configurato non riapre il questionario e lo comunica', () => {
		const pannelli = stubPannelli(sinon, vscode);

		runTomQuiz(creaContestoFinto({ userMind: { [D.esperienza]: 'Expert' } }));

		assert.strictEqual(pannelli.length, 0);
		assert.ok(informazione.calledOnceWithExactly('User profile already configured.'));
	});

	test('UT-64 getSavedAnswers restituisce il profilo salvato oppure un oggetto vuoto; flushUserMind lo svuota', () => {
		const contesto = creaContestoFinto({ userMind: { [D.ruolo]: 'Student' } });
		assert.deepStrictEqual(getSavedAnswers(contesto), { [D.ruolo]: 'Student' });
		assert.deepStrictEqual(getSavedAnswers(creaContestoFinto()), {});

		flushUserMind(contesto);

		assert.deepStrictEqual(getSavedAnswers(contesto), {});
	});

	test('UT-65 showUserMentalState senza profilo, o con profilo vuoto, lo comunica all\'utente', () => {
		showUserMentalState(creaContestoFinto());
		showUserMentalState(creaContestoFinto({ userMind: {} }));

		assert.deepStrictEqual(informazione.args, [['No user profile found.'], ['No user profile found.']]);
	});

	test('UT-66 showUserMentalState mostra il profilo con N/A per le risposte mancanti', () => {
		showUserMentalState(creaContestoFinto({ userMind: { [D.esperienza]: 'Intermediate', [D.linguaggi]: 'Python' } }));

		assert.ok(informazione.calledOnceWithExactly([
			'- Programming experience: Intermediate',
			'- Role: N/A',
			'- Using extension for: N/A',
			'- Preferred explanation style: N/A',
			'- Main language: Python',
			'- Main goal: N/A',
			'- Preferred tone: N/A',
		].join('\n')));
	});
});
