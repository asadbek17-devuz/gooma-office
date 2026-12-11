import { createEngineInternal, type Engine, type EngineOptions } from './engine.js';

export type { Engine, EngineOptions } from './engine.js';
export { createEngineInternal } from './engine.js';

export async function createEngine(opts: EngineOptions): Promise<Engine> {
  return createEngineInternal(opts);
}
export { TeamSync } from './sync.js';
export { readTeam, writeTeam, readProgresses, writeProgress, localIdentity, verifyRemote, cloneRepo } from './team.js';
export { createKeyStore, type KeyStore, type SafeStorageLike } from './keystore.js';
export { Cloud, buildWorkflow, writeWorkflow, workflowPath, slugFromRemote } from './cloud.js';
export { connectClaude, stripAnsi, parseToken, parseUrl, allowedAuthUrl, type ConnectState, type ConnectResult, type ConnectHandle } from './claudeconnect.js';
export { readReja, writeReja, importReja, mergeTable, distribute, slugKey } from './reja.js';
export { GhTeam, setGhRunner } from './gh-team.js';
export { checkDeployCommand, proposeDeploy, setDeployExec } from './deploy.js';
export { saveAttachment, MAX_ATTACHMENT_BYTES, ATTACH_DIR, type SaveResult } from './attachments.js';
