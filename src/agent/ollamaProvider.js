const { ChatOllama } = require("@langchain/ollama");

const CHECK_TIMEOUT_MS = 15000;
// Context window: with the Ollama default (4096 tokens) the answer for a long file does not fit.
const NUM_CTX = 32768;
// Answer limit: without it an answer that does not fit can last for a very long time. It is larger than the
// space left for the request, because the answer repeats the code and adds the explanations.
const NUM_PREDICT = 24576;

/**
 * Creates the chat model of Ollama, after checking that Ollama answers and that the model can be used.
 * The structured answer is requested with the JSON schema; no API key is used.
 * A model that can reason is told whether to do it: the reasoning counts in the answer limit and can use it all.
 * @param {{llmName: string, llmType: string, baseUrl: string, reasoning?: boolean}} llmConfig - The saved TARS configuration.
 * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
 * @returns {Promise<import("@langchain/core/runnables").Runnable>} A model whose answers follow the schema.
 */
async function createModel(llmConfig, schema) {
    const { llmName, baseUrl, reasoning } = llmConfig;
    let models;
    try {
        models = await installedModels(baseUrl);
    } catch {
        throw new Error(`Ollama is not reachable at ${baseUrl}. Start Ollama and try again`);
    }

    const model = models.find((installed) => sameModel(installed?.name, llmName));
    if (!model) {
        throw new Error(`The model ${llmName} is not installed in Ollama. Run "ollama pull ${llmName}" and try again`);
    }
    if (!isSuitable(model)) {
        throw new Error(`The model ${llmName} cannot be used for explanations. Choose another model`);
    }

    const canReason = Array.isArray(model.capabilities) && model.capabilities.includes("thinking");
    return new ReasoningChatOllama(canReason ? Boolean(reasoning) : undefined, {
        baseUrl,
        model: llmName,
        temperature: 0,
        numCtx: NUM_CTX,
        numPredict: NUM_PREDICT
    }).withStructuredOutput(schema);
}

/** Adds to the requests the "think" parameter of Ollama, which the installed version of the library does not offer. */
class ReasoningChatOllama extends ChatOllama {
    /** @param {boolean | undefined} think - undefined: the parameter is not sent. */
    constructor(think, fields) {
        super(fields);
        this.think = think;
    }

    invocationParams(options) {
        const params = super.invocationParams(options);
        return this.think === undefined ? params : { ...params, think: this.think };
    }
}

/**
 * Asks Ollama for the installed models (GET /api/tags), leaving out those that cannot explain code.
 * @param {{baseUrl: string}} llmConfig - Address of Ollama.
 * @returns {Promise<string[]>} The model names, sorted.
 */
async function listModels({ baseUrl }) {
    const models = await installedModels(baseUrl);
    return [...new Set(models.filter(isSuitable).map((model) => model.name))].sort();
}

/** Installed models, with the reason of the failure in the error message. */
async function installedModels(baseUrl) {
    let response;
    try {
        response = await fetch(`${String(baseUrl).replace(/\/+$/, "")}/api/tags`, {
            signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
        });
    } catch {
        throw new Error("Ollama did not answer");
    }
    if (!response.ok) {
        throw new Error(`Ollama answered with error ${response.status}`);
    }

    const body = await response.json().catch(() => null);
    if (!Array.isArray(body?.models)) {
        throw new Error("the answer of Ollama is not a list of models");
    }
    return body.models;
}

/** True if the installed name is the requested one; without a version, Ollama uses "latest". */
function sameModel(installedName, requestedName) {
    if (typeof installedName !== "string") {
        return false;
    }
    const lastPart = String(requestedName).split("/").pop();
    return installedName === requestedName || (!lastPart.includes(":") && installedName === `${requestedName}:latest`);
}

/** Embedding models do not generate text; remote models would send the code to another computer. */
function isSuitable(model) {
    const { name, capabilities, remote_host: remoteHost } = model ?? {};
    return typeof name === "string"
        && (!Array.isArray(capabilities) || capabilities.includes("completion"))
        && !remoteHost;
}

module.exports = { createModel, listModels };
