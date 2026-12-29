const { LLMType } = require("./agentState");
const openaiProvider = require("./openaiProvider");
const openaiCompatibleProvider = require("./openaiCompatibleProvider");

// Available providers: to add one, write its module and register it here.
const providers = new Map([
    [LLMType.OPENAI, openaiProvider],
    [LLMType.OPENAI_COMPATIBLE, openaiCompatibleProvider],
]);

const LLMFactory = {
    /**
     * Single access point to the language models: creates the model of the configured provider.
     * @param {{llmName: string, llmType: string, apiKey: string, baseUrl?: string}} llmConfig - The saved TARS configuration.
     * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
     * @returns {Promise<import("@langchain/core/runnables").Runnable>}
     */
    createLLM: async function (llmConfig, schema) {
        const provider = providers.get(llmConfig.llmType);
        if (!provider) {
            throw new Error(`LLM provider not available: ${llmConfig.llmType}`);
        }
        return provider.createModel(llmConfig, schema);
    }
};

module.exports = { LLMFactory };
