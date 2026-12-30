const { START, END, StateGraph } = require("@langchain/langgraph");
const { ChatPromptTemplate } = require("@langchain/core/prompts");
const { LLMFactory } = require("./llmFactory");
const { PLANNING_SYSTEM_PROMPT, doubleBraces, extractUsedConstructs } = require("./agentUtils.js")
const { agentState } = require("./agentState.js")
const { logger } = require("../utils/logger")
const vscode = require('vscode');
const { z } = require('zod')

// Longest part of an invalid answer sent back to the model when the request is repeated
const MAX_REASON_LENGTH = 1000;

/** True if the model answered, but the answer is missing or does not follow the schema. */
function isInvalidAnswer(error) {
    return error.lc_error_code === "OUTPUT_PARSING_FAILURE" || isAlreadyRepeated(error);
}

/**
 * True for the invalid answers that the OpenAI client has already requested again on its own: JSON that is
 * broken or does not follow the schema, answer cut off or blocked (the last two have no specific error name).
 */
function isAlreadyRepeated(error) {
    return error.name === "ZodError" || error.name === "SyntaxError"
        || String(error.message).startsWith("Could not parse response content");
}

/** Builds the request for the model from the code to explain, the user profile and the context. */
function createPrompt(state) {
    // from all the imports, extract only the ones actually used in the code we are analyzing
    const importedConstructsCode = extractUsedConstructs(state["inputCode"], state["importedConstructs"])
    logger.warn("agent", state["inputCode"])
    let userInput = "";
    if (state["syntaxCheckMessage"]) {
        // a previous answer was not valid: with temperature 0 the same request would get the same answer
        userInput += `
            ## Previous attempt: 
            Your previous answer was not valid. Answer again, following the required structure. Error:
            ${doubleBraces(state["syntaxCheckMessage"])}
`;
    }
    userInput += `
            ## User mental state: 
            ${state["userProfile"]}

            ## Imported Code: 
            ${doubleBraces(importedConstructsCode)}

            ## Source code That you will describe: 
            ${doubleBraces(state["inputCode"])}`;

    console.log(`DOCUMENTAZIONE = ${state["documentationContext"]}`)
    if (state["documentationContext"]) {
        userInput += `
            ## Documentation Context: 
            ${doubleBraces(state["documentationContext"])}`;
    }

    return ChatPromptTemplate.fromMessages([
        [
            "system",
            PLANNING_SYSTEM_PROMPT
        ],
        [
            "user",
            userInput
        ],
    ]);
}

/** Shows the error to the user and stops the agent. */
function stopWithError(error) {
    vscode.window.showErrorMessage(`Error during Agent execution: ${error} `);
    throw new Error(error.message);
}

async function planner(state) {
    const schema = z.object({
        results: z.array(
            z.object({
                text: z.string().describe("Code snippet exactly as has been sent from the user (no change in indentation or spaces)"),
                description: z.string().describe("A natural language description of what the code does written in a way that follows the user preferences.  Write the string \"No exp\" as description if the code is trivial and explanations are useless (e.g. simple assign statement, simple declarations, basic return statements)")
            })
        ).describe("A list of code snippets with their descriptions")
    }).describe("An object containing a list of results");

    const currentAttemptNumber = (state["currentAttemptNumber"] ?? 0) + 1;

    let prompt;
    try {
        prompt = createPrompt(state);
    } catch (error) {
        // kept apart from the errors below: here a SyntaxError is not an invalid answer of the model
        stopWithError(error);
    }

    let response;

    try {
        const llm = await LLMFactory.createLLM(state["llmConfig"], schema);
        const chain = prompt.pipe(llm);
        response = await chain.invoke();
    } catch (error) {
        if (isInvalidAnswer(error)) {
            logger.warn("agent", `Invalid answer - error: ${error}`);
            return {
                syntaxCheckMessage: String(error.message).slice(0, MAX_REASON_LENGTH),
                // no attempts left if the client has already used its own
                currentAttemptNumber: isAlreadyRepeated(error) ? state["maxAttempts"] : currentAttemptNumber
            };
        }
        stopWithError(error);
    }

    // without a function call in the answer, the model returns undefined; an empty list explains nothing
    if (!Array.isArray(response?.results) || response.results.length === 0) {
        return { syntaxCheckMessage: "The list of results is missing or empty.", currentAttemptNumber };
    }

    const jsonList = response.results.map(item => ({
        text: (item.text ?? "").trimStart(),
        description: item.description ?? ""
    }));

    // Convertila in una stringa JSON formattata
    const newResponseString = JSON.stringify(jsonList, null, 2);

    console.log(newResponseString);

    return {
        inputCode: state["inputCode"],
        outputString: newResponseString,
        currentAttemptNumber
    };
}

// voglio vedere se ciò che LLM ha generato è un JSON
async function syntaxCheckNode(state) {
    if (!state["outputString"]) {
        // no valid answer: the planner has already written the reason
        return { syntaxCheckMessage: state["syntaxCheckMessage"] };
    }

    let parsed;

    try {
        parsed = JSON.parse(state["outputString"]);

        if (Array.isArray(parsed)) {
            parsed.forEach((item, index) => {
                if (typeof item["text"] === "string") {
                    parsed[index]["text"] = item["text"].trimStart();
                }
            });
        } else {
            logger.warn("agent", "Expected a list of JSON objects, got a single object.");
            if (typeof parsed["text"] === "string") {
                parsed["text"] = parsed["text"].trimStart();
            }
        }
    } catch (err) {
        logger.error("agent", `JSON was not correct - error: ${err}`);
        return {
            syntaxCheckMessage: `The following string does not represent a correct JSON, please correct it. ${state["outputString"]}`
        };
    }

    return {
        syntaxCheckMessage: "OK",
        outputStructure: parsed
    };
}

/** After the syntax check: ends with a valid answer or when there are no attempts left, otherwise asks again. */
function nextStep(state) {
    const isValid = state["syntaxCheckMessage"] === "OK";
    return isValid || state["currentAttemptNumber"] >= state["maxAttempts"] ? END : "plannerNode";
}

const agent = new StateGraph(agentState)
    .addNode("plannerNode", planner)
    .addNode("syntaxCheck", syntaxCheckNode)
    .addEdge(START, "plannerNode")
    .addEdge("plannerNode", "syntaxCheck")
    .addConditionalEdges("syntaxCheck", nextStep, ["plannerNode", END]);

module.exports = { agent };
