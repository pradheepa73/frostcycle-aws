// Loads Cedar (AWS open source policy engine, WebAssembly) in the browser and exposes window.FrostCedar.
import init, { isAuthorized } from './vendor/cedar/cedar_wasm.js';
import { makeGate } from './cedar-gate.mjs';

window.FrostCedar = {
  ready: (async () => {
    await init({ module_or_path: new URL('./vendor/cedar/cedar_wasm_bg.wasm', import.meta.url) });
    const policy = await (await fetch(new URL('./policy/frostcycle.cedar', import.meta.url))).text();
    window.FrostCedar.check = makeGate(isAuthorized, policy);
  })(),
};
