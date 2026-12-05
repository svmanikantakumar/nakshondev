const apiVersion = '7.1';
const azureOrigin = 'https://dev.azure.com';
const maxId = 2_147_483_647;
const rejectedStatuses = new Set([400, 401, 403, 404, 405, 412, 413, 415, 422]);
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function failure(message, definitelyNotApplied = false) {
  const error = new Error(message);
  if (definitelyNotApplied) error.definitelyNotApplied = true;
  return error;
}

function valid(condition, message) {
  if (!condition) throw failure(message, true);
}

function identifier(value, label) {
  const id = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
  valid(Number.isSafeInteger(id) && id > 0 && id <= maxId, `A positive Azure DevOps ${label} ID is required.`);
  return id;
}

function segment(value, label) {
  const name = typeof value === 'string' ? value.trim() : '';
  valid(name && name !== '.' && name !== '..' && !/[/\\\u0000-\u001f\u007f]/u.test(name),
    `A valid Azure DevOps ${label} is required.`);
  return encodeURIComponent(name);
}

function markup(text) {
  return text.replace(/[&<>"']/gu, character => entities[character]);
}

function paragraphs(text) {
  return `<p>${markup(text).replace(/\r\n?|\n/gu, '<br>')}</p>`;
}

function testSteps(steps) {
  valid(Array.isArray(steps) && steps.length > 0, 'Supply at least one test case step.');
  const format = text =>
    `<parameterizedString isformatted="true">${markup(paragraphs(text))}</parameterizedString>`;
  const xml = steps.map((step, index) => {
    valid(typeof step?.action === 'string' && typeof step.expected === 'string'
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(step.action + step.expected),
    'Test case actions and expected results must be valid XML text.');
    return `<step id="${index + 2}" type="ValidateStep">${format(step.action)}${format(step.expected)}<description/></step>`;
  }).join('');
  return `<steps id="0" last="${steps.length + 1}">${xml}</steps>`;
}

const field = (reference, value) => ({ op: 'add', path: `/fields/${reference}`, value });

export function createAzureDevOps({
  organization, project, token, planId, suiteId, storyType = 'User Story'
}, request = fetch) {
  valid(typeof organization === 'string' && /^[a-z\d][a-z\d-]{0,49}$/iu.test(organization),
    'A valid Azure DevOps organization name is required.');
  valid(typeof token === 'string' && token.trim(), 'An Azure DevOps access token is required.');
  const organizationUrl = `${azureOrigin}/${organization}`;
  const projectUrl = `${organizationUrl}/${segment(project, 'project')}`;
  const authorization = `Basic ${Buffer.from(':' + token.trim(), 'utf8').toString('base64')}`;
  const typeNames = new Map([
    ['epic', 'Epic'], ['feature', 'Feature'], ['story', storyType],
    ['task', 'Task'], ['test-case', 'Test Case']
  ]);
  segment(storyType, 'story type');
  const plan = planId === undefined ? undefined : identifier(planId, 'test plan');
  const suite = suiteId === undefined ? undefined : identifier(suiteId, 'test suite');
  valid(Boolean(plan) === Boolean(suite), 'Configure both the Azure DevOps test plan and test suite IDs.');

  async function send(path, method, body, contentType) {
    let response;
    try {
      response = await request(`${projectUrl}/_apis/${path}?api-version=${apiVersion}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { Authorization: authorization, 'Content-Type': contentType, Accept: 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw failure('The Azure DevOps request did not complete. Its outcome is unknown.');
    }
    if (!response?.ok) {
      const status = Number.isInteger(response?.status) ? response.status : undefined;
      const detail = status === undefined ? '' : ` (HTTP ${status})`;
      throw failure(`Azure DevOps returned a failed response${detail}.`, rejectedStatuses.has(status));
    }
    return response;
  }

  return {
    async publish(item, parentRemoteId) {
      const name = typeNames.get(item?.type);
      valid(name && typeof item.title === 'string' && item.title.trim()
        && typeof item.description === 'string', 'Supply a supported work item with a title and description.');
      const current = item.remoteId === undefined ? undefined : identifier(item.remoteId, 'work item');
      const patch = [field('System.Title', item.title), field('System.Description', paragraphs(item.description))];
      if (item.type === 'test-case') patch.push(field('Microsoft.VSTS.TCM.Steps', testSteps(item.steps)));
      if (!current && parentRemoteId !== undefined) {
        const parent = identifier(parentRemoteId, 'parent work item');
        patch.push({ op: 'add', path: '/relations/-', value: {
          rel: item.type === 'test-case' ? 'Microsoft.VSTS.Common.TestedBy-Reverse' : 'System.LinkTypes.Hierarchy-Reverse',
          url: `${organizationUrl}/_apis/wit/workitems/${parent}`
        } });
      }
      const path = current ? `wit/workitems/${current}` : `wit/workitems/$${segment(name, 'work item type')}`;
      const response = await send(path, current ? 'PATCH' : 'POST', patch, 'application/json-patch+json');
      let result;
      try {
        result = await response.json();
      } catch {
        throw failure('Azure DevOps did not return a readable work item receipt.');
      }
      if (!Number.isSafeInteger(result?.id) || result.id <= 0 || result.id > maxId
        || (current !== undefined && result.id !== current)) {
        throw failure('Azure DevOps did not return the expected work item ID.');
      }
      return result.id;
    },
    async attachTestCase(remoteId) {
      if (!plan || !suite) return;
      const id = identifier(remoteId, 'test case');
      const response = await send(`testplan/Plans/${plan}/Suites/${suite}/TestCase`, 'POST',
        [{ workItem: { id } }], 'application/json');
      await response.body?.cancel();
    }
  };
}
