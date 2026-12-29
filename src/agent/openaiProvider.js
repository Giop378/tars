const { ChatOpenAI } = require("@langchain/openai");

/**
 * Creates the OpenAI chat model used by the agent.
 * Every provider module exports a createModel function with this signature.
 * @param {{llmName: string, llmType: string, apiKey: string}} llmConfig - The saved TARS configuration.
 * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
 * @returns {import("@langchain/core/runnables").Runnable} A model whose answers follow the schema.
 */
function createModel(llmConfig, schema) {
    return new ChatOpenAI({
        apiKey: llmConfig.apiKey,
        model: llmConfig.llmName,
        temperature: 0,
        maxTokens: 10000,
        maxRetries: 5
    }).withStructuredOutput(schema, {
        strict: true,
    });
}

module.exports = { createModel };
