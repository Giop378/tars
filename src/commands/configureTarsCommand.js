const vscode = require('vscode');
const { LLMType } = require("../agent/agentState.js")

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

                // the panel sends an address only for the compatible services
                const baseUrl = answerTo("Base URL");
                const config = { llmName: answerTo("LLM"), llmType: LLMType.OPENAI };
                if (baseUrl) {
                    config.llmType = LLMType.OPENAI_COMPATIBLE;
                    config.baseUrl = baseUrl;
                }

                await saveApiKey(context, answerTo(baseUrl ? "API Key" : "OpenAI API Key"));
                await context.globalState.update("tarsConfiguration", config);

                vscode.window.showInformationMessage("Configuration saved!");
            }
        },
        undefined,
        context.subscriptions
    );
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
 * @returns {Promise<{llmName: string, llmType: string, apiKey?: string, baseUrl?: string} | undefined>}
 */
async function getConfiguration(context) {
    const saved = context.globalState.get("tarsConfiguration");
    if (!saved) {
        return undefined;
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
    const serviceOptions = COMPATIBLE_SERVICES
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
                Select OpenAI or a service compatible with its API.
            </div>

            <div id="openaiFields">
                <label for="llmName">OpenAI Model</label>
                <select id="llmName">
                    <option value="gpt-4o">GPT-4o</option>
                    <option value="gpt-4.1">GPT-4.1</option>
                    <option value="gpt-4.1-mini">GPT-4.1 Mini</option>
                    <option value="gpt-4-turbo">GPT-4 Turbo</option>
                    <option value="gpt-3.5-turbo">GPT-3.5 Turbo</option>
                </select>

                <div class="description">
                    Select the OpenAI model to use inside TARS.
                </div>
            </div>

            <div id="compatibleFields" hidden>
                <label for="baseUrl">Service address</label>
                <input type="text" id="baseUrl" placeholder="https://...">
                <div id="baseUrlError" class="error" role="alert"></div>

                <div class="description">
                    Your code and API key will be sent to this address.
                </div>

                <label for="modelName">Model</label>
                <input type="text" id="modelName">
                <div id="modelNameError" class="error" role="alert"></div>

                <div class="description">
                    Name of the model, as written in the documentation of the service.
                </div>
            </div>

            <label for="apiKey" id="apiKeyLabel">OpenAI API Key</label>
            <input type="password" id="apiKey" placeholder="sk-...">
            <div id="apiKeyError" class="error" role="alert"></div>

            <div class="description">
                Your API key will be stored in the protected storage of VS Code.
            </div>

            <button onclick="submitConfig()">Save configuration</button>
        </div>

        <script>
            const vscode = acquireVsCodeApi();

            const byId = (id) => document.getElementById(id);
            const isOpenAI = () => byId("service").value === "OpenAI";

            function clearErrors() {
                for (const id of ["baseUrlError", "modelNameError", "apiKeyError"]) {
                    byId(id).textContent = "";
                }
            }

            // Shows the fields of the selected service, with its address already filled in
            function showService() {
                clearErrors();
                byId("openaiFields").hidden = !isOpenAI();
                byId("compatibleFields").hidden = isOpenAI();
                byId("apiKeyLabel").textContent = isOpenAI() ? "OpenAI API Key" : "API Key";
                byId("apiKey").placeholder = isOpenAI() ? "sk-..." : "";
                byId("baseUrl").value = byId("service").selectedOptions[0].dataset.url || "";
            }

            // Code and API key travel with the requests: without https only this computer is allowed
            function isValidAddress(address) {
                try {
                    const { protocol, hostname } = new URL(address);
                    const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
                    return protocol === "https:" || (protocol === "http:" && isLocal);
                } catch {
                    return false;
                }
            }

            function submitConfig() {
                const baseUrl = byId("baseUrl").value.trim();
                const llmName = isOpenAI() ? byId("llmName").value : byId("modelName").value.trim();
                const apiKey = byId("apiKey").value;
                clearErrors();

                // alert() is blocked inside VS Code webviews
                if (!isOpenAI() && !isValidAddress(baseUrl)) {
                    byId("baseUrlError").textContent = "Please insert a valid service address.";
                }
                if (!llmName) {
                    byId("modelNameError").textContent = "Please insert the model name.";
                }
                if (apiKey.trim() === "") {
                    byId("apiKeyError").textContent = isOpenAI()
                        ? "Please insert your OpenAI API Key."
                        : "Please insert your API Key.";
                }
                if ([...document.querySelectorAll(".error")].some((error) => error.textContent)) {
                    return;
                }

                const answers = isOpenAI()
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
    const configString = [
        `- LLM: ${config.llmName ?? "not set"}`,
        `- Type: ${config.llmType ?? "not set"}`,
        ...(config.baseUrl
            ? [`- Base URL: ${config.baseUrl}`, `- API Key: ${maskedKey}`]
            : [`- OpenAI API: ${maskedKey}`])
    ].join("\n");

    vscode.window.showInformationMessage(configString);
}

module.exports = {
    configureTars,
    getConfiguration,
    flushConfiguration,
    showConfig
};