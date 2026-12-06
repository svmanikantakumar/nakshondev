import { requireThat } from '../runtime/contracts.mjs';

const absent = /^(?:none|n\s*\/?\s*a|not applicable)$/iu;
const delegated = /^(?:platform chooses|let (?:the platform|sprint foundry) choose)$/iu;
export const technologyLayers = ['frontend', 'backend', 'middleware', 'data'];

export function normalizeTechnology(value) {
  const name = value.trim().replace(/\s+/gu, ' ');
  if (absent.test(name)) return 'none';
  if (/^(?:windows forms|winforms|win forms)$/iu.test(name)) return 'windows forms';
  if (/^(?:c#|c sharp|csharp)$/iu.test(name)) return 'c#';
  return name.toLowerCase();
}

export function normalizeCapabilities(capabilities) {
  if (capabilities === undefined) return undefined;
  requireThat(capabilities && typeof capabilities === 'object' && !Array.isArray(capabilities)
    && Object.keys(capabilities).every(layer => technologyLayers.includes(layer)), 'Target technology capabilities must name supported stack layers.');
  const entries = [];
  for (const layer of technologyLayers) {
    const values = capabilities[layer];
    if (values === undefined) continue;
    requireThat(Array.isArray(values) && values.length > 0 && values.length <= 40
      && values.every(value => typeof value === 'string' && value.trim() && value.length <= 160),
    `Declare up to 40 technology names or a single wildcard for ${layer}.`);
    const names = [...new Set(values.map(normalizeTechnology))];
    requireThat(!names.includes('*') || names.length === 1, `Use the ${layer} wildcard on its own.`);
    entries.push([layer, names]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function incompatibleTechnology(intake, capabilities) {
  if (!capabilities) return undefined;
  for (const layer of technologyLayers) {
    const selected = intake[layer];
    const supported = capabilities[layer];
    if (!supported || supported.includes('*') || delegated.test(selected)) continue;
    if (!supported.includes(normalizeTechnology(selected))) return `This target does not list ${selected} for ${layer}.`;
  }
}

export function targetFit(intake, target) {
  if (intake.hosting === 'cloud' && (target?.deployment?.provider !== intake.provider
    || target?.deployment?.environment !== intake.environment)) {
    return 'Choose a delivery target that matches the confirmed cloud provider and environment.';
  }
  if (intake.hosting === 'standalone' && target?.deployment) {
    return 'Standalone hosting requires a delivery target without a cloud deployment.';
  }
  return incompatibleTechnology(intake, target?.capabilities);
}
