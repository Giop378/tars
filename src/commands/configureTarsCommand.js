const vscode = require('vscode');
const { LLMType } = require("../agent/agentState.js")
const { LLMFactory } = require("../agent/llmFactory.js")

// Name of the API key in the protected storage of VS Code
const API_KEY_SECRET = "tarsApiKey";

// Services compatible with the OpenAI API suggested in the panel, with the address from their documentation
const COMPATIBLE_SERVICES = [
    { name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/" },
    { name: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
    { name: "Mistral", baseUrl: "https://api.mistral.ai/v1" },
    { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
    { name: "Other", baseUrl: "" },
];

// Ollama runs on this computer and needs no API key; the panel suggests its default address
const OLLAMA_SERVICE = { name: "Ollama", baseUrl: "http://localhost:11434" };

/**
 * Tars configuration command
 * @param {vscode.ExtensionContext} context
 */
function configureTars(context) {
    const panel = vscode.window.createWebviewPanel(
        "configuration",
        "TARS Configuration",
        vscode.ViewColumn.One,
        { enableScripts: true }
    );

    panel.webview.html = viewPanel();

    panel.webview.onDidReceiveMessage(
        async (message) => {
            if (message.type === "modelConfig") {
                const answers = message.value.answers;
                const answerTo = (question) => answers.find(x => x.question === question)?.answer || null;

                const baseUrl = answerTo("Base URL");
                const isOllama = answerTo("Service") === OLLAMA_SERVICE.name;
                const config = isOllama
                    ? { llmName: answerTo("LLM"), llmType: LLMType.OLLAMA, baseUrl, ...(answerTo("Reasoning") && { reasoning: true }) }
                    : { llmName: answerTo("LLM"), ...serviceFor(baseUrl) };

                // Ollama has no key: the one of the previous service must not stay on the computer
                await saveApiKey(context, isOllama ? null : answerTo(baseUrl ? "API Key" : "OpenAI API Key"));
                await context.globalState.update("tarsConfiguration", config);

                vscode.window.showInformationMessage("Configuration saved!");
            } else if (message.type === "listModels") {
                const { requestId, service, baseUrl, apiKey } = message.value;
                const answer = { type: "models", requestId };
                const llmConfig = service === OLLAMA_SERVICE.name
                    ? { llmType: LLMType.OLLAMA, baseUrl }
                    : { ...serviceFor(baseUrl), apiKey };
                try {
                    answer.models = await LLMFactory.listModels(llmConfig);
                } catch (error) {
                    answer.error = error.message;
                }
                await panel.webview.postMessage(answer);
            }
        },
        undefined,
        context.subscriptions
    );
}

/** Provider and address to use: apart from Ollama, the panel sends an address only for the compatible services. */
function serviceFor(baseUrl) {
    return baseUrl ? { llmType: LLMType.OPENAI_COMPATIBLE, baseUrl } : { llmType: LLMType.OPENAI };
}

/** Saves the API key in the protected storage; without a key it removes the previous one. */
async function saveApiKey(context, apiKey) {
    if (apiKey) {
        await context.secrets.store(API_KEY_SECRET, apiKey);
    } else {
        await context.secrets.delete(API_KEY_SECRET);
    }
}

/**
 * Reads the saved configuration together with the API key.
 * The previous versions saved the key in plain text with the configuration: the first time, it is moved to
 * the protected storage. It is removed from the configuration only after it has been stored, so a failure
 * does not lose it.
 * @param {vscode.ExtensionContext} context
 * @returns {Promise<{llmName: string, llmType: string, apiKey?: string, baseUrl?: string, reasoning?: boolean} | undefined>}
 */
async function getConfiguration(context) {
    const saved = context.globalState.get("tarsConfiguration");
    if (!saved) {
        return undefined;
    }
    if (saved.llmType === LLMType.OLLAMA) {
        // no key is read, so none can be sent
        return saved;
    }
    if (!("apiKey" in saved)) {
        return { ...saved, apiKey: await context.secrets.get(API_KEY_SECRET) };
    }

    const { apiKey, ...config } = saved;
    try {
        await saveApiKey(context, apiKey);
        await context.globalState.update("tarsConfiguration", config);
    } catch (error) {
        console.warn(`The API key was not moved to the protected storage: ${error}`);
    }
    return saved;
}

function viewPanel() {
    const serviceOptions = [...COMPATIBLE_SERVICES.slice(0, -1), OLLAMA_SERVICE, COMPATIBLE_SERVICES.at(-1)]
        .map(({ name, baseUrl }) => `<option value="${name}" data-url="${baseUrl}">${name}</option>`)
        .join("\n                ");
    return `
    <!DOCTYPE html>
    <html lang="it">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Configurazione TARS</title>

        <style>
            body {
                font-family: sans-serif;
                padding: 20px;
                background-color: #1e1e1e;
                color: #ffffff;
            }

            h2 { color: #4fc3f7; }

            label {
                display: block;
                margin-top: 15px;
                font-weight: bold;
            }

            input, select {
                width: 100%;
                padding: 10px;
                margin-top: 5px;
                box-sizing: border-box;
                border-radius: 6px;
                border: 1px solid #555;
                background-color: #2d2d2d;
                color: white;
            }

            input[type="checkbox"] {
                width: auto;
                margin: 0 8px 0 0;
            }

            button {
                margin-top: 25px;
                padding: 12px;
                background-color: #007acc;
                color: white;
                border: none;
                border-radius: 6px;
                cursor: pointer;
                width: 100%;
            }

            button:hover {
                background-color: #005fa3;
            }

            button.secondary {
                margin-top: 10px;
                padding: 8px;
                background-color: #3a3d41;
            }

            button.secondary:hover {
                background-color: #45494e;
            }

            .container {
                max-width: 500px;
                margin: auto;
            }

            .description {
                font-size: 12px;
                color: #bbbbbb;
                margin-top: 5px;
            }

            .error {
                font-size: 12px;
                color: #f48771;
                margin-top: 5px;
            }
        </style>
    </head>

    <body>
        <div class="container">
            <h2>TARS LLM Configuration</h2>

            <label for="service">Service</label>
            <select id="service" onchange="showService()">
                <option value="OpenAI" selected>OpenAI</option>
                ${serviceOptions}
            </select>

            <div class="description">
                Select OpenAI, a service compatible with its API, or Ollama.
            </div>

            <div id="compatibleFields" hidden>
                <label for="baseUrl">Service address</label>
                <input type="text" id="baseUrl" placeholder="https://..." oninput="clearModels()">
                <div id="baseUrlError" class="error" role="alert"></div>

                <div id="addressNote" class="description">
                    Your code and API key will be sent to this address.
                </div>
            </div>

            <div id="apiKeyFields">
                <label for="apiKey" id="apiKeyLabel">OpenAI API Key</label>
                <input type="password" id="apiKey" placeholder="sk-...">
                <div id="apiKeyError" class="error" role="alert"></div>

                <div class="description">
                    Your API key will be stored in the protected storage of VS Code.
                </div>
            </div>

            <label for="modelName">Model</label>
            <input type="text" id="modelName" oninput="showModels()">
            <div id="modelNameError" class="error" role="alert"></div>

            <div class="description">
                Type the name of the model, or load the models of the service and choose one.
            </div>

            <button id="loadModels" class="secondary" onclick="loadModels()">Load models</button>
            <div id="modelsError" class="error" role="alert"></div>
            <div id="modelsStatus" class="description" role="status"></div>
            <select id="models" size="8" aria-label="Available models" onchange="chooseModel()" hidden></select>

            <div id="reasoningFields" hidden>
                <label for="reasoning"><input type="checkbox" id="reasoning">Let the model reason before answering</label>
                <div class="description">
                    Slower: it can take many minutes, and some models may not give an answer.
                </div>
            </div>

            <button onclick="submitConfig()">Save configuration</button>
        </div>

        <script>
            const vscode = acquireVsCodeApi();

            const byId = (id) => document.getElementById(id);
            const isOpenAI = () => byId("service").value === "OpenAI";
            const isOllama = () => byId("service").value === "${OLLAMA_SERVICE.name}";

            let models = [];
            let requestId = 0;

            function clearErrors() {
                for (const error of document.querySelectorAll(".error")) {
                    error.textContent = "";
                }
            }

            const hasErrors = () => [...document.querySelectorAll(".error")].some((error) => error.textContent);

            // Forgets the loaded models; the answer to a request still in progress will be ignored
            function clearModels() {
                requestId++;
                models = [];
                byId("loadModels").disabled = false;
                byId("modelsError").textContent = "";
                showModels();
            }

            // Lists the loaded models whose name contains the text of the model field
            function showModels() {
                const text = byId("modelName").value.trim().toLowerCase();
                const matching = models.filter((name) => name.toLowerCase().includes(text));
                byId("models").replaceChildren(...matching.map((name) => new Option(name, name)));
                byId("models").hidden = matching.length === 0;
                byId("modelsStatus").textContent = models.length ? matching.length + " of " + models.length + " models" : "";
            }

            function chooseModel() {
                byId("modelName").value = byId("models").value;
                byId("modelNameError").textContent = "";
            }

            // The request is sent by the extension: the panel cannot reach the services
            function loadModels() {
                clearErrors();
                clearModels();
                checkService();
                if (hasErrors()) {
                    return;
                }
                byId("loadModels").disabled = true;
                byId("modelsStatus").textContent = "Loading models...";
                const baseUrl = isOpenAI() ? null : byId("baseUrl").value.trim();
                const value = isOllama()
                    ? { requestId, service: "${OLLAMA_SERVICE.name}", baseUrl }
                    : { requestId, baseUrl, apiKey: byId("apiKey").value.trim() };
                vscode.postMessage({ type: "listModels", value });
            }

            window.addEventListener("message", ({ data }) => {
                if (data.type !== "models" || data.requestId !== requestId) {
                    return;
                }
                clearModels();
                models = data.models || [];
                showModels();
                if (models.length === 0) {
                    byId("modelsError").textContent = "Model list not available: "
                        + (data.error || "the service did not list any suitable model") + ". You can type the name of the model.";
                }
            });

            // Shows the fields of the selected service, with its address already filled in
            function showService() {
                clearErrors();
                byId("modelName").value = "";
                clearModels();
                byId("compatibleFields").hidden = isOpenAI();
                byId("apiKeyFields").hidden = isOllama();
                byId("reasoningFields").hidden = !isOllama();
                byId("reasoning").checked = false;
                byId("addressNote").textContent = isOllama()
                    ? "Your code will be sent to this address."
                    : "Your code and API key will be sent to this address.";
                byId("apiKeyLabel").textContent = isOpenAI() ? "OpenAI API Key" : "API Key";
                byId("apiKey").placeholder = isOpenAI() ? "sk-..." : "";
                byId("baseUrl").value = byId("service").selectedOptions[0].dataset.url || "";
            }

            // Code and API key travel with the requests: without https only this computer is allowed.
            // Ollama must always be on this computer, so that the code does not leave it.
            function isValidAddress(address, onlyLocal) {
                try {
                    const { protocol, hostname } = new URL(address);
                    const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
                    if (onlyLocal) {
                        return isLocal && (protocol === "https:" || protocol === "http:");
                    }
                    return protocol === "https:" || (protocol === "http:" && isLocal);
                } catch {
                    return false;
                }
            }

            // Checks address and API key; alert() is blocked inside VS Code webviews
            function checkService() {
                if (!isOpenAI() && !isValidAddress(byId("baseUrl").value.trim(), isOllama())) {
                    byId("baseUrlError").textContent = "Please insert a valid service address.";
                }
                if (!isOllama() && byId("apiKey").value.trim() === "") {
                    byId("apiKeyError").textContent = isOpenAI()
                        ? "Please insert your OpenAI API Key."
                        : "Please insert your API Key.";
                }
            }

            function submitConfig() {
                const baseUrl = byId("baseUrl").value.trim();
                const llmName = byId("modelName").value.trim();
                const apiKey = byId("apiKey").value.trim();
                clearErrors();

                checkService();
                if (!llmName) {
                    byId("modelNameError").textContent = "Please insert the model name.";
                }
                if (hasErrors()) {
                    return;
                }

                const answers = isOllama()
                    ? [
                        { question: "LLM", answer: llmName },
                        { question: "Base URL", answer: baseUrl },
                        { question: "Service", answer: "${OLLAMA_SERVICE.name}" },
                        { question: "Reasoning", answer: byId("reasoning").checked }
                    ]
                    : isOpenAI()
                    ? [{ question: "LLM", answer: llmName }, { question: "OpenAI API Key", answer: apiKey }]
                    : [
                        { question: "LLM", answer: llmName },
                        { question: "Base URL", answer: baseUrl },
                        { question: "API Key", answer: apiKey }
                    ];
                vscode.postMessage({ type: "modelConfig", value: { answers } });
            }
        </script>
    </body>
    </html>
    `;
}

/**
 * Flush config
 */
async function flushConfiguration(context) {
    await context.globalState.update("tarsConfiguration", undefined);
    await saveApiKey(context, null);
    vscode.window.showInformationMessage("TARS configuration cleared");
}

/**
 * Show config safely
 */
async function showConfig(context) {
    const config = await getConfiguration(context);

    if (!config) {
        vscode.window.showInformationMessage("No TARS configuration found");
        return;
    }

    const maskedKey = config.apiKey ? "******" : "not set";
    const keyLines = config.baseUrl ? [`- Base URL: ${config.baseUrl}`, `- API Key: ${maskedKey}`] : [`- OpenAI API: ${maskedKey}`];
    const configString = [
        `- LLM: ${config.llmName ?? "not set"}`,
        `- Type: ${config.llmType ?? "not set"}`,
        // Ollama uses no key
        ...(config.llmType === LLMType.OLLAMA
            ? [`- Base URL: ${config.baseUrl}`, `- Reasoning: ${config.reasoning ? "on" : "off"}`]
            : keyLines)
    ].join("\n");

    vscode.window.showInformationMessage(configString);
}

module.exports = {
    configureTars,
    getConfiguration,
    flushConfiguration,
    showConfig
};