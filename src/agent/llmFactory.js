const { LLMType } = require("./agentState");
const openaiProvider = require("./openaiProvider");
const openaiCompatibleProvider = require("./openaiCompatibleProvider");
const ollamaProvider = require("./ollamaProvider");

// Available providers: to add one, write its module and register it here.
const providers = new Map([
    [LLMType.OPENAI, openaiProvider],
    [LLMType.OPENAI_COMPATIBLE, openaiCompatibleProvider],
    [LLMType.OLLAMA, ollamaProvider],
]);

function getProvider(llmType) {
    const provider = providers.get(llmType);
    if (!provider) {
        throw new Error(`LLM provider not available: ${llmType}`);
    }
    return provider;
}

const LLMFactory = {
    /**
     * Single access point to the language models: creates the model of the configured provider.
     * @param {{llmName: string, llmType: string, apiKey?: string, baseUrl?: string}} llmConfig - The saved TARS configuration.
     * @param {import("zod").ZodTypeAny} schema - The structure that the model answers must follow.
     * @returns {Promise<import("@langchain/core/runnables").Runnable>}
     */
    createLLM: async function (llmConfig, schema) {
        return getProvider(llmConfig.llmType).createModel(llmConfig, schema);
    },

    /**
     * Asks the configured provider for the names of its models.
     * @param {{llmType: string, apiKey?: string, baseUrl?: string}} llmConfig - Provider, API key and address.
     * @returns {Promise<string[]>}
     */
    listModels: async function (llmConfig) {
        return getProvider(llmConfig.llmType).listModels(llmConfig);
    }
};

module.exports = { LLMFactory };
