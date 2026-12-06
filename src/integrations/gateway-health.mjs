export async function checkGatewayHealth(target, request = fetch) {
  if (!target?.token) throw new Error('Save a target and configure its gateway credential first.');
  let response;
  try {
    response = await request(target.url + '/health', {
      headers: { Authorization: `Bearer ${target.token}` },
      redirect: 'error', signal: AbortSignal.timeout(5000)
    });
  } catch {
    throw new Error('The configured gateway could not be reached.');
  }
  await response.body?.cancel();
  if (!response.ok) throw new Error(`Gateway health check returned HTTP ${response.status}.`);
  return { connected: true };
}
