const { ChatOpenAI } = require("@langchain/openai");

const LIST_TIMEOUT_MS = 15000;

/**
 * Creates the chat model of a service compatible with the OpenAI API (e.g. Gemini, Groq, Mistral, OpenRouter).
 * The structured answer is requested as a function call, because few services support OpenAI's strict schema.
 * There is no token limit, since it depends on the model, and fewer retries than with OpenAI, so that a
 * wrong address is reported in a few seconds.
 * @param {{llmName: string, llmType: string, apiKey: string, baseUrl: string}} llmConfig - The saved TARS configuration.
 * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
 * @returns {import("@langchain/core/runnables").Runnable} A model whose answers follow the schema.
 */
function createModel(llmConfig, schema) {
    if (!llmConfig.apiKey) {
        // the client would use the OPENAI_API_KEY of the computer, sending it to another service
        throw new Error("API key not found, please run Configure Tars again");
    }
    return new ChatOpenAI({
        apiKey: llmConfig.apiKey,
        model: llmConfig.llmName,
        temperature: 0,
        maxRetries: 2,
        configuration: { baseURL: llmConfig.baseUrl }
    }).withStructuredOutput(schema, {
        method: "functionCalling",
    });
}

/**
 * Asks the service for its models (GET /models), leaving out those it declares unsuitable for TARS.
 * @param {{apiKey: string, baseUrl: string}} llmConfig - Address and API key of the service.
 * @returns {Promise<string[]>} The model names, sorted.
 */
async function listModels({ apiKey, baseUrl }) {
    let response;
    try {
        response = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(LIST_TIMEOUT_MS)
        });
    } catch {
        throw new Error("the service did not answer");
    }
    if (response.status === 401 || response.status === 403) {
        throw new Error(`the service rejected the API key (error ${response.status})`);
    }
    if (!response.ok) {
        throw new Error(`the service answered with error ${response.status}`);
    }

    const body = await response.json().catch(() => null);
    // some services return the list itself, without the "data" field of OpenAI
    const models = Array.isArray(body) ? body : body?.data;
    if (!Array.isArray(models)) {
        throw new Error("the answer of the service is not a list of models");
    }
    return [...new Set(models.filter(isSuitable).map((model) => model.id))].sort();
}

/** TARS needs chat models with function calling: OpenRouter and Mistral declare it, the others only list the names. */
function isSuitable(model) {
    const { id, supported_parameters: parameters, endpoints, capabilities } = model ?? {};
    return typeof id === "string"
        && (!Array.isArray(parameters) || parameters.includes("tools"))
        && (!Array.isArray(endpoints) || endpoints.some((endpoint) => String(endpoint).endsWith("/chat/completions")))
        && capabilities?.function_calling !== false
        && capabilities?.completion_chat !== false;
}

module.exports = { createModel, listModels };
