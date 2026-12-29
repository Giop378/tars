const { retrieveDocuments } = require("./vectorStore.js")

async function retrieve(query) {
    try {
        const documents = await retrieveDocuments(query);

        return documents;
    } catch (error) {
        console.error("Failed to retrieve documents:", error);
        return [];
    }
}

module.exports = {
    retrieve
}
