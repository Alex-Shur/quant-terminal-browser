// Qwen4-35B-A3B GSQ-RCO IQ2_S split GGUF. Chrome WebGPU, one sequence.
// Rows: card GiB, context in 1024 tokens, standard settings, optional MTP settings.
// Settings: KV bits, batch and microbatch, expert cache MiB (0 keeps all experts on GPU).
const profiles = [
  [8, 64, [8, 32, 3072], [8, 32, 2560]],
  [8, 128, [4, 32, 3072], [4, 32, 2560]],
  [8, 256, [4, 32, 2048], [4, 32, 1536]],
  [10, 64, [8, 512, 5120], [8, 512, 4608]],
  [10, 128, [8, 512, 4096], [8, 256, 4096]],
  [10, 256, [4, 256, 4096], [4, 128, 4096]],
  [12, 64, [8, 512, 7168], [8, 512, 6656]],
  [12, 128, [8, 512, 6144], [8, 256, 5376]],
  [12, 256, [4, 256, 6144], [4, 128, 5120]],
  [16, 64, [8, 1024, 0]],
  [16, 128, [8, 512, 0], [8, 256, 0]],
  [16, 256, [4, 256, 0], [4, 128, 0]],
  [20, 256, [8, 256, 0]],
  [24, 512, [8, 128, 0]],
  [24, 1024, [4, 64, 0]],
];

// From examples/basic, examples/tools or examples/multimodal
// import { qwen4Config } from '../qwen4-config.mjs';
// await wllama.loadModel([shard1, shard2], qwen4Config(12, 128, true));
export function qwen4Config(vramGiB, contextKi, useMtp = false) {
  if (typeof useMtp !== 'boolean')
    throw new TypeError('useMtp must be a boolean');
  const match = profiles
    .filter(
      ([vram, ctx]) =>
        Number.isFinite(vramGiB) && vramGiB >= vram && contextKi === ctx
    )
    .pop();
  if (!match)
    throw new RangeError('No Qwen4 profile for this VRAM and context');
  const [, , standard, mtp = standard] = match;
  const [bits, batch, experts] = useMtp ? mtp : standard;
  const kv = bits === 8 ? 'q8_0' : 'q4_0';
  return {
    n_gpu_layers: 999,
    n_threads: 6,
    n_parallel: 1,
    n_ctx: contextKi * 1024,
    n_ctx_checkpoints: 1,
    n_batch: batch,
    n_ubatch: batch,
    ple_in_ram: true,
    cache_type_k: kv,
    cache_type_v: kv,
    flash_attn: true,
    indexer_top_k: 4096,
    ...(useMtp ? { spec_type: 'draft-mtp', spec_draft_n_max: 2 } : {}),
    ...(experts ? { moe_experts_in_ram: true, moe_cache_mib: experts } : {}),
  };
}
