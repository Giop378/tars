const { ChatOpenAI } = require("@langchain/openai");
const openaiCompatibleProvider = require("./openaiCompatibleProvider");

const OPENAI_URL = "https://api.openai.com/v1";

// The models after GPT-4 can reject a request that sets the temperature, and their token limit includes the reasoning
const SAMPLING_MODELS = /^gpt-(3\.5|4)/;

/**
 * Creates the OpenAI chat model used by the agent.
 * Every provider module exports the functions createModel and listModels with these signatures.
 * @param {{llmName: string, llmType: string, apiKey: string}} llmConfig - The saved TARS configuration.
 * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
 * @returns {import("@langchain/core/runnables").Runnable} A model whose answers follow the schema.
 */
function createModel(llmConfig, schema) {
    return new ChatOpenAI({
        apiKey: llmConfig.apiKey,
        model: llmConfig.llmName,
        maxRetries: 5,
        ...(SAMPLING_MODELS.test(llmConfig.llmName) && { temperature: 0, maxTokens: 10000 })
    }).withStructuredOutput(schema, {
        strict: true,
    });
}

/**
 * Asks OpenAI for its models, at the same address used by the client.
 * @param {{apiKey: string}} llmConfig
 * @returns {Promise<string[]>} The model names, sorted.
 */
function listModels({ apiKey }) {
    const baseUrl = process.env.OPENAI_BASE_URL?.trim() || OPENAI_URL;
    return openaiCompatibleProvider.listModels({ apiKey, baseUrl });
}

module.exports = { createModel, listModels };
