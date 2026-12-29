const { MemoryVectorStore } = require("langchain/vectorstores/memory");
const { embeddings } = require("./embeddingsModel.js");

let vectorStore = new MemoryVectorStore(embeddings);

async function addDocuments(documents) {
  await vectorStore.addDocuments(documents);
  console.log("Documents added to DB")
}

async function retrieveDocuments(query) {
  const similaritySearchResults = await vectorStore.similaritySearchVectorWithScore(await embeddings.embedQuery(query), 3)
  return similaritySearchResults;
}

function flushDB() {
  if (vectorStore && Array.isArray(vectorStore.memoryVectors)) {
    vectorStore.memoryVectors.length = 0;
    console.log("MemoryVectorStore cleared.");
  } else {
    console.warn("No valid MemoryVectorStore found.");
  }
}

module.exports = {
  addDocuments,
  retrieveDocuments,
  flushDB
}
