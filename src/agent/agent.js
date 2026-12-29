const { START, StateGraph } = require("@langchain/langgraph");
const { ChatPromptTemplate } = require("@langchain/core/prompts");
const { LLMFactory } = require("./llmFactory");
const { PLANNING_SYSTEM_PROMPT, doubleBraces, extractUsedConstructs } = require("./agentUtils.js")
const { agentState } = require("./agentState.js")
const { logger } = require("../utils/logger")
const vscode = require('vscode');
const { z } = require('zod')

async function planner(state) {
    const schema = z.object({
        results: z.array(
            z.object({
                text: z.string().describe("Code snippet exactly as has been sent from the user (no change in indentation or spaces)"),
                description: z.string().describe("A natural language description of what the code does written in a way that follows the user preferences.  Write the string \"No exp\" as description if the code is trivial and explanations are useless (e.g. simple assign statement, simple declarations, basic return statements)")
            })
        ).describe("A list of code snippets with their descriptions")
    }).describe("An object containing a list of results");

    // from all the imports, extract only the ones actually used in the code we are analyzing
    const importedConstructsCode = extractUsedConstructs(state["inputCode"], state["importedConstructs"])
    logger.warn("agent", state["inputCode"])
    let userInput = `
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

    const prompt = ChatPromptTemplate.fromMessages([
        [
            "system",
            PLANNING_SYSTEM_PROMPT
        ],
        [
            "user",
            userInput
        ],
    ]);

    state["currentAttemptNumber"] = 0;

    let response;

    try {
        const llm = await LLMFactory.createLLM(state["llmConfig"], schema);
        const chain = prompt.pipe(llm);
        response = await chain.invoke();
    } catch (error) {
        vscode.window.showErrorMessage(`Error during Agent execution: ${error} `);
        throw new Error(error.message);
    }

    let responseString = response
    const list = response.results ?? [];

    const jsonList = list.map(item => ({
        text: (item.text ?? "").trimStart(),
        description: item.description ?? ""
    }));

    // Convertila in una stringa JSON formattata
    const newResponseString = JSON.stringify(jsonList, null, 2);

    console.log(newResponseString);

    if (!responseString) {
        return { inputCode: state["inputCode"] };
    }
    return {
        inputCode: state["inputCode"],
        outputString: newResponseString,
        currentAttemptNumber: state["currentAttemptNumber"]
    };
}

// voglio vedere se ciò che LLM ha generato è un JSON
async function syntaxCheckNode(state) {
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

const agent = new StateGraph(agentState)
    .addNode("plannerNode", planner)
    .addNode("syntaxCheck", syntaxCheckNode)
    .addEdge(START, "plannerNode")
    .addEdge("plannerNode", "syntaxCheck");

module.exports = { agent };
