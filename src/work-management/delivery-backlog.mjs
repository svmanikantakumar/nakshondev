import { requireThat } from '../runtime/contracts.mjs';

const trim = (value, size) => value.length <= size ? value : `${value.slice(0, size - 1)}…`;
const stage = (snapshot, role) => snapshot?.stages.find(entry => entry.role === role && entry.status === 'completed');

function epic(title, description, status) {
  return { key: 'epic', type: 'epic', title: trim(title, 240), description, status };
}

export function localBacklog(description, projects, snapshots, status) {
  return [epic(projects.length === 1 ? projects[0].brief.name : description, description, status),
    ...projects.flatMap(({ brief, profile }, index) => {
      const feature = `feature-${index + 1}`;
      const story = `${feature}/story`;
      const snapshot = snapshots[index];
      const design = stage(snapshot, 'architect')?.artifact;
      const latest = snapshot?.iterations.at(-1);
      const featureStatus = snapshot?.status === 'released' ? 'done' : design ? 'in-progress' : 'ready';
      const suites = [
        ['Acceptance', brief.acceptance],
        ['Regression', stage(snapshot, 'testDeveloper')?.artifact.cases ?? []]
      ];
      const known = new Set(suites.flatMap(([, cases]) => cases.map(test => profile.key(brief, test))));
      const addedCases = (latest?.checks ?? []).filter(check => check.suite === 'regression' && !known.has(profile.key(brief, check)));
      suites.push(['Review', addedCases]);
      return [
        { key: feature, parentKey: 'epic', type: 'feature', title: trim(brief.name, 240), description: trim(brief.goal, 12_000), status: featureStatus },
        { key: story, parentKey: feature, type: 'story', title: trim(design?.story ?? brief.name, 240),
          description: trim(design?.design ?? brief.goal, 12_000), status: featureStatus },
        ...(design?.tasks ?? []).map((task, taskIndex) => ({ key: `${story}/task-${taskIndex + 1}`,
          parentKey: story, type: 'task', title: trim(task, 240), description: trim(task, 12_000), status: featureStatus })),
        ...suites.flatMap(([label, cases]) => cases.map((test, caseIndex) => {
          const key = profile.key(brief, test);
          const passed = latest?.packageChecks?.some(check => check.passed && profile.key(brief, check) === key);
          const action = JSON.stringify(test.input);
          const expected = JSON.stringify(test.expected);
          return { key: `${story}/${label.toLowerCase()}-${caseIndex + 1}`, parentKey: story, type: 'test-case',
            title: `${label} case ${caseIndex + 1}`, status: passed ? 'done' : 'ready',
            description: trim(`Input\n${action}\n\nExpected\n${expected}`, 12_000), steps: [
              { action: trim(`Run with input ${action}`, 1000), expected: trim(expected, 1000) }
            ] };
        }))
      ];
    })];
}

export function repositoryBacklog(plan, status) {
  const list = (value, maximum, name) => {
    requireThat(Array.isArray(value) && value.length > 0 && value.length <= maximum,
      `Planning must return one to ${maximum} ${name}.`);
    return value;
  };
  function children(entries, parentKey, type) {
    return entries.map(({ title, description, steps }, index) => ({ key: `${parentKey}/${type}-${index + 1}`,
      parentKey, type, title, description, steps, status }));
  }
  requireThat(plan && typeof plan === 'object', 'Planning must return a backlog.');
  const features = list(plan.features, 8, 'features');
  const featureItems = children(features, 'epic', 'feature');
  return [{ key: 'epic', type: 'epic', title: plan.title, description: plan.description, status },
    ...features.flatMap((feature, featureIndex) => {
      const item = featureItems[featureIndex];
      const stories = list(feature.stories, 8, 'stories per feature');
      const storyItems = children(stories, item.key, 'story');
      return [item, ...stories.flatMap((story, storyIndex) => {
        const parent = storyItems[storyIndex];
        return [parent, ...children(list(story.tasks, 12, 'tasks per story'), parent.key, 'task'),
          ...children(list(story.cases, 12, 'test cases per story'), parent.key, 'test-case')];
      })];
    })];
}

export function createDeliveryBacklog(portfolio, { autoPublish = false } = {}) {
  return async function record(jobId, drafts, { publish = false } = {}) {
    let records = await portfolio.recordDelivery(jobId, drafts);
    if (!publish || !autoPublish) return { count: records.length };
    const failures = [];
    const failedParents = new Set();
    for (const item of records) {
      if (failedParents.has(item.parentId)) {
        failedParents.add(item.id);
        continue;
      }
      try { await portfolio.publish(item.id); }
      catch (error) {
        failedParents.add(item.id);
        failures.push({ itemId: item.id, message: error.code ? 'Azure DevOps update failed.' : error.message });
      }
    }
    records = await portfolio.recordDelivery(jobId, drafts);
    return { count: records.length, published: records.filter(item => item.syncStatus === 'published').length, failures };
  };
}
