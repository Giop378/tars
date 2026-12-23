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

    // Visibility is tracked per editor: a document can be shown side by side in several editors, and when it
    // is no longer shown VS Code drops its decorations and creates a new editor on return
    if (extensionState.visibleEditors.has(editor)) {
        extensionState.decorations.forEach(({ type }) => {
            editor.setDecorations(type, []);
        });
        extensionState.visibleEditors.delete(editor);
    } else {
        extensionState.decorations.forEach(({ type, range }) => {
            editor.setDecorations(type, [range]);
        });
        extensionState.visibleEditors.add(editor);
    }
}


module.exports = {
    toggleDecorations
};