export function workspacePath(path, project = new URLSearchParams(location.search).get('project')) {
  if (!project) return path;
  const url = new URL(path, location.origin);
  url.searchParams.set('project', project);
  return `${url.pathname}${url.search}${url.hash}`;
}
