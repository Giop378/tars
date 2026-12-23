const vscode = require('vscode');
const {
    extensionState
} = require('../utils/extensionUtils');


function toggleDecorations(context) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || extensionState.decorations.length === 0) {
        return;
    }
    // the decorations belong only to the explained document
    if (editor.document?.uri.toString() !== extensionState.documentUri) {
        return;
    }

    // VS Code drops the decorations when the document is no longer shown, and creates a new editor on return
    if (extensionState.editor && extensionState.editor !== editor) {
        extensionState.editor = editor;
        extensionState.decorationsVisible = false;
    }

    if (extensionState.decorationsVisible) {
        extensionState.decorations.forEach(({ type }) => {
            editor.setDecorations(type, []);
        });
        extensionState.decorationsVisible = false;
    } else {
        extensionState.decorations.forEach(({ type, range }) => {
            editor.setDecorations(type, [range]);
        });
        extensionState.decorationsVisible = true;
    }
}


module.exports = {
    toggleDecorations
};