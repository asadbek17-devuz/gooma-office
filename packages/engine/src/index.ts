import { createEngineInternal, type Engine, type EngineOptions } from './engine.js';

export type { Engine, EngineOptions } from './engine.js';
export { createEngineInternal } from './engine.js';

export async function createEngine(opts: EngineOptions): Promise<Engine> {
  return createEngineInternal(opts);
}
export { TeamSync } from './sync.js';
export { readTeam, writeTeam, readProgresses, writeProgress, localIdentity, verifyRemote, cloneRepo } from './team.js';
