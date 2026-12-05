const jobId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;

export function createApiClient(base = 'http://127.0.0.1:4173', { token } = {}) {
  const origin = new URL(base);
  if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
    || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Use a local Sprint Foundry HTTP origin, such as http://127.0.0.1:4173.');
  }

  async function request(path, options) {
    const response = await fetch(new URL(path, origin), {
      ...options, headers: { ...options?.headers, ...(token && { Authorization: `Bearer ${token}` }) },
      redirect: 'error', signal: AbortSignal.timeout(10_000)
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? `Sprint Foundry returned HTTP ${response.status}.`);
    return body;
  }

  function describeDownloads(job) {
    return {
      ...job,
      artifacts: (job.artifacts ?? []).flatMap(artifact => {
        if (typeof job.id !== 'string' || !jobId.test(job.id)) return [];
        const prefix = `/api/jobs/${job.id}/artifacts/`;
        if (typeof artifact.url !== 'string' || !artifact.url.startsWith(prefix)
          || !/^\d+$/u.test(artifact.url.slice(prefix.length))) return [];
        return [{ name: artifact.name, url: new URL(artifact.url, origin).href }];
      })
    };
  }

  return {
    config: () => request('/api/config'),
    targets: () => request('/api/targets'),
    submit: (description, workers, targetId, intake) => request('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description, workers, targetId, intake })
    }),
    async list() { return (await request('/api/jobs')).map(describeDownloads); },
    async get(id) {
      if (typeof id !== 'string' || !jobId.test(id)) throw new Error('A valid job ID is required.');
      return describeDownloads(await request(`/api/jobs/${id}`));
    }
  };
}
