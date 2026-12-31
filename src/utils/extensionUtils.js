const vscode = require('vscode');

/**
 * Normalizes the output structure to always return an array.
 * If the input is already an array, it is returned as is.
 * If it's a single value, it is wrapped in an array.
 * If it's null or undefined, an empty array is returned.
 *
 * @param {*} outputStructure - The response output from the agent.
 * @returns {Array} - A normalized array of outputs.
 */
function normalizeOutputStructure(outputStructure) {
    if (Array.isArray(outputStructure))
        return outputStructure;
    if (outputStructure !== null && outputStructure !== undefined)
        return [outputStructure];
    return [];
}


/**
 * Creates a VSCode decoration type to visually display explanations alongside code.
 *
 * @param {string} contentText - The text to display after the line.
 * @param {string} borderColor - The color of the left border of the decoration.
 * @returns {vscode.TextEditorDecorationType} - The configured decoration type.
 */
function createDecorationType(contentText, borderColor) {
    const isDarkTheme =
        vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Dark ||
        vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrast;

    const textColor = isDarkTheme ? 'gray' : 'black'; // solo colore del testo

    return vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        after: {
            contentText: `  ${contentText}`,
            color: textColor,
            fontWeight: "100",
        },
        borderColor: borderColor,
        borderStyle: 'solid',
        borderWidth: '0 0 0 1px',
    });
}

function distributeExplanationAcrossLines(explanation, numberOfLines) {
    const words = explanation.trim().split(/\s+/);
    const lines = Array.from({ length: numberOfLines }, () => []);

    const wordsPerLine = Math.ceil(words.length / numberOfLines);
    let wordIndex = 0;

    for (let i = 0; i < numberOfLines && wordIndex < words.length; i++) {
        while (lines[i].length < wordsPerLine && wordIndex < words.length) {
            lines[i].push(words[wordIndex]);
            wordIndex++;
        }
    }

    return lines.map(words => words.join(" "));
}

/**
 * Adds visual decorations (explanations) to the lines of code that match a given element.
 * The code is searched only in the given area and only one occurrence is decorated: the first free one after
 * the previous part of the same area or, if there is none, the first free one of the area.
 * The explanation is aligned to the right of the code and styled using alternating colors.
 *
 * @param {vscode.TextEditor} editor - The active text editor.
 * @param {vscode.TextDocument} document - The current document.
 * @param {*} element - The element containing `text` and `description`.
 * @param {number} elementIndex - Index of the element, used to alternate decoration color.
 * @param {string} matchText - The code snippet text to locate in the document.
 * @param {{range?: vscode.Range, lastEnd?: number}} area - Code explained by the answer (the whole document without
 * a range). The same object must be passed for all the parts of an answer: lastEnd is updated here with the position
 * where the last decorated part ends.
 */
function decorateExplanation(editor, document, element, elementIndex, matchText, area = {}) {
    const areaStart = area.range ? document.offsetAt(area.range.start) : 0;
    const matches = findLooseMatches(document.getText(area.range), matchText)
        .map(({ start, end }) => ({ start: areaStart + start, end: areaStart + end }));

    if (matches.length === 0) {
        console.warn("⚠️ Match not found for matchText:");
        console.warn(matchText);
        return [];
    }

    // skip the occurrences that have already been decorated
    const freeMatches = matches.filter(({ start }) => !decoratedIndexes.includes(start));
    const match = freeMatches.find(({ start }) => start >= (area.lastEnd ?? areaStart)) ?? freeMatches[0];
    if (!match) return [];

    const explanation = element["description"];
    const { start: startIndex, end: endIndex } = match;
    const startPosition = document.positionAt(startIndex);
    const endPosition = document.positionAt(endIndex);
    const range = new vscode.Range(startPosition, endPosition);
    const startLine = range.start.line;
    const endLine = range.end.line;

    let explanationLines = distributeExplanationAcrossLines(explanation, endLine - startLine + 1);

    // Pad with empty lines if the explanation is shorter than the code block
    while (explanationLines.length < endLine - startLine + 1) {
        explanationLines.push(" ");
    }

    // Calculate the max line length in the code block
    const maxLineLength = Math.max(
        ...Array.from({ length: endLine - startLine + 1 }, (_, i) =>
            document.lineAt(startLine + i).text.length
        )
    );

    const borderColor = elementIndex % 2 === 0
        ? "rgb(255, 255, 112)"     // Yellow
        : "rgba(128, 0, 255, 1)";  // Purple

    const decorations = explanationLines
        .slice(0, endLine - startLine + 1)
        .map((text, i) => {
            const line = startLine + i;
            const actualLineLength = document.lineAt(line).text.length;

            // Add padding so all explanations start at the same column
            const paddingSize = maxLineLength - actualLineLength + 1;
            const padding = '\u00A0'.repeat(paddingSize);
            const paddedText = padding + text;

            const type = createDecorationType(paddedText, borderColor);

            const lineRange = new vscode.Range(
                new vscode.Position(line, actualLineLength),
                new vscode.Position(line, actualLineLength)
            );

            editor.setDecorations(type, [lineRange]);
            return { type, range: lineRange };
        });

    decoratedIndexes.push(startIndex);
    area.lastEnd = endIndex;

    return decorations;
}

function normalizeChar(c) {
    // Rende uniformi spazi, tab e newline
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
        return ' ';
    }
    return c;
}

function compressWhitespace(str) {
    // Converte ogni sequenza di spazi/tab/newline in un singolo spazio
    return str
        .split('')
        .map(normalizeChar)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Finds the code given by the model in the document, ignoring differences in spaces, tabs and line breaks.
 * Start and end of each occurrence are positions in the document: the text of the model can have different
 * indentation or line breaks, so its length does not tell where the code ends.
 * @returns {{start: number, end: number}[]}
 */
function findLooseMatches(documentText, matchText) {
    const target = compressWhitespace(matchText);
    const normalizedDoc = compressWhitespace(documentText);
    const matches = [];
    // an empty text would match at every position without ever advancing
    if (!target) return matches;

    let searchStart = 0;

    while (searchStart < normalizedDoc.length) {
        const semanticIndex = normalizedDoc.indexOf(target, searchStart);
        if (semanticIndex === -1) break;

        // the last character of the target is not a space (compressWhitespace trims it): the end follows it
        matches.push({
            start: originalIndex(documentText, semanticIndex),
            end: originalIndex(documentText, semanticIndex + target.length - 1) + 1
        });

        // Sposta la ricerca più avanti per trovare il prossimo match
        searchStart = semanticIndex + target.length;
    }

    return matches;
}

/** Position in documentText of the character at normalizedIndex in compressWhitespace(documentText). */
function originalIndex(documentText, normalizedIndex) {
    let docIndex = 0;
    // Salta gli spazi iniziali, che compressWhitespace elimina con trim()
    while (docIndex < documentText.length && normalizeChar(documentText[docIndex]) === ' ') {
        docIndex++;
    }
    let normIndex = 0;

    while (docIndex < documentText.length && normIndex < normalizedIndex) {
        const normChar = normalizeChar(documentText[docIndex]);
        if (normChar === ' ') {
            while (docIndex < documentText.length && normalizeChar(documentText[docIndex]) === ' ') {
                docIndex++;
            }
            normIndex++;
        } else {
            docIndex++;
            normIndex++;
        }
    }
    return docIndex;
}

let extensionState = {
    decorations: [],
    documentUri: undefined, // document the decorations belong to
    visibleEditors: new WeakSet() // editors that currently show the decorations
};

let decoratedIndexes = []

module.exports = {
    normalizeOutputStructure,
    createDecorationType,
    decorateExplanation,
    extensionState,
    decoratedIndexes
};