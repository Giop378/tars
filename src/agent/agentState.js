const { Annotation } = require("@langchain/langgraph");

const agentState = Annotation.Root({
    document: Annotation(),
    inputCode: Annotation(),
    userProfile: Annotation(),
    importedConstructs: Annotation(),
    documentationContext: Annotation(),
    outputString: Annotation(),
    outputStructure: Annotation(),
    syntaxCheckMessage: Annotation(),
    llmConfig: Annotation(),
    maxAttempts: Annotation(),
    currentAttemptNumber: Annotation()
});

// Model providers: the same values are saved in the TARS configuration.
class LLMType {
    static OPENAI = "openai";
    static OPENAI_COMPATIBLE = "openai-compatible";
    static OLLAMA = "ollama";
}


module.exports = { agentState, LLMType }