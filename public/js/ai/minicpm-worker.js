import { runtimeOptions } from "./runtime-settings.js";
import { generate } from "./generation.js";
import { loadWllama } from "../../gemma/wllama.js";
import { probeGPU } from "../../gemma/models.js";
import { browserKVCache, browserModels, browserWeights, miniRequest, miniGPUProblem } from "./minicpm-model.js";

let runtime;
let model;
let vision;
let current;
let queue = Promise.resolve();

async function execute(job, controller) {
  const { id, type, file, context, body } = job;
  const { signal } = controller;
  try {
    signal.throwIfAborted();
    if (type === "load") {
      if (!Object.hasOwn(browserModels, job.model)) throw Error("Unknown WebGPU model");
      model = job.model;
      const weights = browserWeights(model, job.vision, job.variant);
      const kv = browserKVCache(model, job.kvCache, context / 1024, job.miniRuntime);
      vision = !!(job.vision && browserModels[model].projector);
      // The worker running wllama may have different access than the page.
      const gpu = await probeGPU();
      signal.throwIfAborted();
      if (miniGPUProblem(gpu)) {
        const { issue, f16, fallback } = gpu;
        postMessage({ id, gpuFailure: { issue, f16, fallback } });
        return;
      }
      let backend;
      runtime = await loadWllama(
        { file: file ? [file, ...(weights[0].ple ? [job.ple] : []), ...(vision ? [job.projector] : [])] : null, weights, vision, context, cache: !file, connections: job.connections,
          runtimeOptions: runtimeOptions(job.miniRuntime, weights[0], kv, context / 1024),
          kvCache: kv },
        signal,
        (event, data) => {
          if (event === "ready") backend = data.backend;
          else postMessage({ id, event, data });
        },
      );
      postMessage({ id, result: backend });
    } else {
      const result = await generate(
        runtime, miniRequest(body, model, vision, job.thinking, job.effort, job.preserve),
        job.interval, data => postMessage({ id, event: "delta", data }), signal, job.timeout,
      );
      postMessage({ id, result });
    }
  } catch (error) {
    postMessage({ id, error: error.message || String(error), errorName: error.name });
  }
}

// A stopped request may still be unwinding inside WASM when the next one arrives.
self.onmessage = ({ data }) => {
  if (data.type === "abort") {
    if (current?.id === data.id) current.controller.abort();
    return;
  }
  const controller = new AbortController();
  current = { id: data.id, controller };
  queue = queue.then(() => execute(data, controller));
};
