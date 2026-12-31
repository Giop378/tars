const vscode = require('vscode');
const { agent } = require("../agent/agent");
const { findConstructs, extractImportedConstructs } = require("../utils/constructsRetriever")
const { getCachedExplanation, storeExplanation } = require("../utils/cache.js")
const {
	normalizeOutputStructure,
	decorateExplanation,
	extensionState,
	decoratedIndexes
} = require('../utils/extensionUtils');
const { runTomQuiz } = require("./tomCommand.js")
const { configureTars, getConfiguration } = require("./configureTarsCommand.js")
const { toggleDecorations } = require("./toggleDecorationsCommand.js")
const { retrieve } = require("../vectorDB/vectorRetriever")

/**
 * Analyzes the active code editor and generates contextual explanations for 
 * relevant code constructs using a language model agent, while adapting 
 * the explanations based on the user's mental state (Theory of Mind).
 * @param {vscode.ExtensionContext} context - The VSCode extension context used to access global state and user profile.
 * @returns {Promise<boolean>} True when all constructs have been processed, false if the command stopped earlier.
 */
async function explainCodeCommand(context) {
	const editor = vscode.window.activeTextEditor;
	if (!editor) return false;
	const document = editor.document;
	const agentInstance = agent.compile();
	// clean up the editor and the extensionState
	extensionState.decorations.forEach(({ type }) => type.dispose());
	extensionState.decorations = []
	extensionState.documentUri = document.uri.toString()
	extensionState.visibleEditors = new WeakSet()
	decoratedIndexes.length = 0
	toggleDecorations(context)

	// Retrieve tars configuration (LLM Name and APIs)
	let config = await getConfiguration(context);
	if (!config) {
		await configureTars(context);
		config = await getConfiguration(context);
	}

	// configureTars does not wait for the user to save: without a configuration the command stops here
	const { llmName, llmType, apiKey, baseUrl, reasoning } = config;
	const llmConfig = { llmName, llmType, apiKey, baseUrl, reasoning };

	// Retrieve user profile (Theory Of Mind stuff)
	let userMind = context.globalState.get('userMind');
	if (!userMind) {
		await runTomQuiz(context);
		userMind = context.globalState.get('userMind');
	}
	// builds the user mental state string
	const userMindString = `User profile:
		- experience: ${userMind["What is your programming experience level?"] || "N/A"}
		- role: ${userMind["What is your current role?"] || "N/A"}
		- purpose: ${userMind["Why are you using this extension?"] || "N/A"}
		- explanation style: ${userMind["How do you prefer to receive explanations?"] || "N/A"}
		- languages: ${userMind["Which languages do you mainly use?"] || "N/A"}
		- goal: ${userMind["What is your main goal with this extension?"] || "N/A"}
		- tone: ${userMind["What tone do you prefer from the assistant?"] || "N/A"}
		`.trim();

	const selection = editor.selection;
	const hasSelection = selection && !selection.isEmpty;
	const constructs = await findConstructs(document); // use vsCode parser
	let targets;

	// consider only the highlighted code if any
	// otherwise consider the entire file/constructs found
	if (hasSelection) {
		targets = [{
			name: document.getText(selection),
			sourceCode: document.getText(selection),
			range: selection,
		}];
	} else {
		const isConstructBased = constructs.some(c =>
			c.type === "Method" || c.type === "Function" || c.type === "Class"
		);

		targets = isConstructBased ? constructs : [{
			name: document.getText(),
			sourceCode: document.getText(),
			range: new vscode.Range(0, 0, document.lineCount, 0)
		}];
	}

	// find functions/classes/methods from other files that are imported in the current file
	const importedConstructs = await extractImportedConstructs(document)

	// invoke agent for each construct found
	vscode.window.showInformationMessage("Starting Agent...")
	let elementIndex = 0;
	for (const construct of targets) {
		// qui stampa il construct name
		const documentation = await retrieve(construct.name)
		const contentString = documentation.map(doc => doc[0].pageContent).join('\n\n\n');
		console.log(`\n\n documentation = ${contentString}`)
		const cached = getCachedExplanation(construct.sourceCode, userMindString, llmConfig);
		let outputList;
		if (cached) {
			outputList = normalizeOutputStructure(cached);
		}
		else {
			let agentResponse;
			try {
				agentResponse = await agentInstance.invoke({
					llmConfig: llmConfig,
					inputCode: construct.sourceCode,
					maxAttempts: 3,
					userProfile: userMindString,
					importedConstructs: importedConstructs,
					documentationContext: contentString
				});
			} catch (error) {
				// Service error, already notified by the agent: it would occur again for the next constructs
				console.error("Error during agent invocation:", error);
				return false;
			}
			if (!agentResponse["outputStructure"]) {
				// No valid answer after all the attempts: only this construct is skipped, and it is not cached
				const { start, end } = construct.range;
				vscode.window.showErrorMessage(
					`Error during Agent execution: the model did not return a valid answer for lines ${start.line + 1}-${end.line + 1}`
				);
				continue;
			}
			outputList = normalizeOutputStructure(agentResponse["outputStructure"]);
			// Saved only if every part is in the code, with the same comparison used below, done before "No exp"
			// is changed: otherwise the construct would never be requested again
			const constructText = withSingleSpaces(document.getText(construct.range));
			if (outputList.every((element) => constructText.includes(withSingleSpaces(element["text"])))) {
				storeExplanation(construct.sourceCode, userMindString, llmConfig, outputList);
			}
		}


		// show decorations in editor, only in the code of this construct
		const area = { range: construct.range };
		for (const element of outputList) {
			const matchText = element["text"];
			const rawText = document.getText(construct.range).replace(/\s+/g, ' ').trim();
			const matchClean = matchText.replace(/\s+/g, ' ').trim();

			if (rawText.includes(matchClean)) {
				// "No exp" is the response that the LLM gives if it has no a meaningful explanation for the input code.
				// in that case we must not show the explanation
				if (element["description"] === "No exp") {
					element["description"] = "   "
				}
				// The decorations returned by decorateExplanation are applied and stored in the shared extension state.
				// This enables toggling, clearing, or reapplying.
				const decorations = decorateExplanation(editor, document, element, elementIndex + 1, matchText, area);
				// count only the parts actually shown, so that the border colors alternate
				if (decorations.length > 0) elementIndex += 1;
				extensionState.decorations.push(...decorations);
				extensionState.visibleEditors.add(editor);
			}
			else {
				// Just for debug purpose
				vscode.window.showInformationMessage(
					`❌ No match found.\n` +
					`Element text: ${element["text"]}\n` +
					`Range: from line ${construct.range.start.line} to ${construct.range.end.line}\n` +
					`Text in document: ${document.getText(construct.range)}`
				);

				console.log(
					`--❌ No match found:
					• Element text    : ${element["text"]}
					• Range           : from line ${construct.range.start.line} to ${construct.range.end.line}
					• Text in document:
  					${document.getText(construct.range)}`
				);


			}
		}
	}
	return true;
}

/** Text with every sequence of spaces and line breaks replaced by one space, to compare code. */
function withSingleSpaces(text) {
	return String(text ?? "").replace(/\s+/g, ' ').trim();
}

module.exports = { explainCodeCommand };