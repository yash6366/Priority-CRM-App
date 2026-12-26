// One document, one thread. See readDocument in knowledge.mjs.
import { parentPort, workerData } from "node:worker_threads";
import { fileText, htmlText } from "./documents.mjs";

try {
  parentPort.postMessage({ result: workerData.html === undefined ? fileText(workerData.name, Buffer.from(workerData.bytes)) : htmlText(workerData.html) });
} catch (e) {
  parentPort.postMessage({ error: e.safe ? e.message : "This document could not be read. Paste the text instead." });
}
