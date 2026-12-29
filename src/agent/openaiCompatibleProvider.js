const { ChatOpenAI } = require("@langchain/openai");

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

module.exports = { createModel };
