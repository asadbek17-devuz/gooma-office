import { createEngineInternal, type Engine, type EngineOptions } from './engine.js';

export type { Engine, EngineOptions } from './engine.js';
export { createEngineInternal } from './engine.js';

export async function createEngine(opts: EngineOptions): Promise<Engine> {
  return createEngineInternal(opts);
}
