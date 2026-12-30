# 🧠 TARS — Intelligent Code Explanations for VS Code

**TARS** is a Visual Studio Code extension that provides real-time, developer-personalized explanations of your code, powered by **LLM Agents** built with [LangGraph](https://www.langgraph.dev/).

It integrates cutting-edge concepts like **Self-Refinement**, **Theory of Mind**, and **Perspective Taking**, allowing you to receive **accurate, personalized, and visually contextualized explanations** — via API-powered cloud models.

---

## ✨ Features

- ⚙️ **Real-Time Code Explanation**  
  Automatically analyzes and explains functions, classes, and logical blocks in natural language.

- 🧠 **Theory of Mind + Perspective Taking**  
  TARS adapts its explanations to your **experience level, goals, and preferences**. This includes a form of **Perspective Taking**, where the agent reasons based on your mental profile to communicate effectively.

- 🔁 **Self-Refinement Mechanism**  
  Before giving you an answer, the agent refines its own output using LangGraph’s stateful multi-step reasoning.

- 🖼️ **Visual Inline Explanations**  
  Explanations appear next to the code as editor decorations, making them intuitive and non-intrusive.

---


## 🚀 Getting Started

### 0. Preliminary Requirements

Please ensure you are using a version of Visual Studio Code that is compatible with the extension.

- **Minimum supported VS Code version:** `1.97.0`
- Using an older version may cause compatibility issues or prevent the extension from working correctly.

It is recommended to keep VS Code updated to the latest stable release for the best experience and full feature support.


### 1. Install the Extension

Open the VS Code command palette (`F1` or `Ctrl+Shift+P` on Windows/Linux, `Cmd+Shift+P` on macOS) and search for:

> **`Extensions: Install from VSIX`**

Then select the `.vsix` file provided in the **Releases** section of the repository.

> ℹ️ The `.vsix` file is precompiled, so you don't need to run `npm install` or `npm run compile`.

---

### 2. Configure Tars

Open the **Command Palette** (`F1`, `Ctrl+Shift+P`, or `Cmd+Shift+P`) and run the command:

> ⚙️ **`Configure Tars`**

You will be prompted to provide the following information:

1. **Service**: Choose **OpenAI** or a service compatible with its API (Google Gemini, Groq, Mistral, OpenRouter, or *Other*).
2. **Service address**: Only for the services other than OpenAI. It is already filled in for the listed ones.
3. **API Key**: Provide the **API key** of the chosen service. It is stored in the protected storage of VS Code.
4. **Model**: Press **Load models** to choose among the models currently offered by the service, or type the **model name**. The list may include models that are not suitable for TARS (e.g. audio models).

> 💡 You can rerun `Configure Tars` at any time to change these settings.

---

#### ✅ Main Commands

To actually use TARS, run the following commands:

- `TARS: Theory Of Mind Profiler`  
  → Starts a short quiz to personalize explanations based on your mental model.

- `TARS: Explain Code`  
  → Analyzes and explains the selected code based on your profile.

#### 🔧 Utility Commands

- `TARS: Flush Tars State`  
  → Clears all stored user profiling (useful to re-run the quiz or reset state).

- `TARS: Log User Mind`  
  → Logs the current profiling data to the console (for debugging).

---

## 🧠 What is Theory of Mind + Perspective Taking?

TARS uses a **Theory of Mind (ToM)** mechanism to model you as a user:  
Your experience level, learning goals, preferred tone, and more are captured through an initial quiz.  
Then, using **Perspective Taking**, the LLM adjusts its explanations as if it were reasoning from your point of view — just like a good teacher would.

---

## 🏗️ Architecture Overview

- 🔍 **Code Construct Parser** — Extracts functions, classes, and logical blocks using VS Code Symbol API. Also supports multi-file links in your codebase!
- 🔄 **LangGraph Agent** — Powers the self-refining loop and perspective-aware reasoning.  
- 🧠 **ToM Profiler** — Captures your mental state and injects it into agent prompts.  
- 🎯 **Decorator Engine** — Renders inline visual explanations as you code.

---

### Additional Resources

The repository also includes a `/misc` folder containing additional material related to the project:

- `survey/`  
  Contains the survey questions and the collected answers used during the evaluation phase.

- `.vsix` file  
  The executable package of the VS Code extension, which can be installed directly in Visual Studio Code.

---

## 📄 License

MIT © 2025 — Created by [Leopoldo Todisco](https://github.com/leotodisco)

---

## 🧪 Sviluppo e test

**Preparazione** (una volta per computer)

1. Installare Node.js 24 (versione indicata in `.nvmrc`; con nvm: `nvm use`).
2. Installare le dipendenze: `npm install`.
3. Al primo avvio i comandi di test scaricano da soli la copia di VS Code (in `.vscode-test/` e
   `test-resources/`, ignorate da git).

Il bundle `dist/extension.js` non è versionato: si genera con `npm run compile`, da eseguire prima
di avviare l'estensione con F5 (`npm test` e `npm run test:system` compilano da soli).

F5 usa la configurazione **Run Extension**, senza debugger. Per usare i breakpoint scegliere **Debug Extension**:
con il debugger, però, VS Code può bloccare le richieste ai servizi reali (https).

**Comandi**

| Azione | Comando |
|---|---|
| Build (genera `dist/extension.js`) | `npm run compile` |
| Lint | `npm run lint` |
| Test di unità e integrazione (con lint e build) | `npm test` |
| Solo unità / solo integrazione | `npm run test:unit` / `npm run test:integration` |
| Copertura (report in `coverage/`) | `npx vscode-test --coverage` |
| Test di sistema (ExTester) | `npm run test:system` |

I test di sistema avviano tre server stub al posto dei servizi esterni: OpenAI (indirizzo passato
all'estensione con `OPENAI_BASE_URL`), un servizio compatibile con la sua API (porta 8791) e Ollama
(porta 11434). **Ollama deve essere chiuso** durante i test di sistema: se la porta è occupata il
comando si ferma. Non servono chiavi API reali.

I test di sistema durano circa 17 minuti e comandano VS Code dall'esterno. La sua finestra deve restare in
primo piano: nel frattempo non usare il computer. In alternativa, per non mostrarla e continuare a lavorare:
`npm run test:system -- --hidden_window`.

## 🤝 Contributing

Pull requests, suggestions, and contributions are welcome.  
Feel free to open issues to propose ideas or report bugs!

Le regole di lavoro del gruppo (flusso issue → branch → pull request, convenzione dei commit, test e difetti) sono in [CONTRIBUTING.md](CONTRIBUTING.md).
