export const scopeId = /^[a-z][a-z0-9-]{0,62}$/u;
export const workspaceRoles = new Set(['owner', 'member', 'viewer']);

export function projectKey(tenantId, projectId) {
  return projectId === undefined ? tenantId : `${tenantId}/${projectId}`;
}

export function defineProjects(tenant) {
  if (tenant.projects === undefined) return undefined;
  if (!Array.isArray(tenant.projects) || !tenant.projects.length
    || tenant.targets !== undefined || tenant.azureDevOps !== undefined) {
    throw new Error(`Configure projects and their provider settings explicitly for ${tenant.id}.`);
  }
  const projects = new Map();
  for (const project of tenant.projects) {
    if (!project || typeof project.id !== 'string' || !scopeId.test(project.id) || projects.has(project.id)
      || typeof project.name !== 'string' || !project.name.trim() || project.name.length > 100) {
      throw new Error(`Configure unique project IDs and names for ${tenant.id}.`);
    }
    projects.set(project.id, project);
  }
  return projects;
}

export function memberProjects(member, projects) {
  if (!projects) {
    if (member.projects !== undefined) throw new Error(`Project assignments for ${member.id} need configured projects.`);
    return undefined;
  }
  const assignments = member.role === 'owner' && member.projects === undefined ? [...projects.keys()] : member.projects;
  const grants = Array.isArray(assignments) ? assignments.map(entry =>
    typeof entry === 'string' ? { id: entry, role: member.role } : entry) : [];
  if (!grants.length || !grants.every(grant => projects.has(grant?.id) && workspaceRoles.has(grant?.role))
    || new Set(grants.map(grant => grant.id)).size !== grants.length) {
    throw new Error(`Configure valid and unique project assignments for ${member.id}.`);
  }
  return grants.map(({ id, role }) => ({ id, name: projects.get(id).name, role }));
}

export function resolveProject(member, params) {
  const selected = params.getAll('project');
  if (!selected.length) return { defaultProject: member.projects?.[0] };
  const project = member.projects?.find(entry => entry.id === selected[0]);
  return selected.length === 1 && project ? { project } : { unavailable: true };
}
