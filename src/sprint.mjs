import { runSprint as orchestrate } from './orchestrator.mjs';
import { createLocalArtifacts } from './release.mjs';

export function runSprint({ directory, ...options }) {
  return orchestrate({ ...options, artifacts: createLocalArtifacts(directory, options.profile?.id) });
}
