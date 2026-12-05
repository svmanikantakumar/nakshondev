const container = document.querySelector('#stage-catalog');
const title = value => value.replaceAll('-', ' ').replace(/^./u, letter => letter.toUpperCase());

function list(label, entries) {
  const section = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = label;
  const items = document.createElement('ul');
  for (const entry of entries) {
    const item = document.createElement('li');
    item.textContent = title(entry);
    items.append(item);
  }
  section.append(heading, items);
  return section;
}

try {
  const response = await fetch('/api/delivery-stages');
  if (!response.ok) throw new Error('Delivery stages could not be loaded.');
  const stages = await response.json();
  for (const stage of stages) {
    const item = document.createElement('li');
    item.className = 'lifecycle-stage card';
    const heading = document.createElement('h2');
    heading.textContent = stage.title;
    const gates = document.createElement('div');
    gates.className = 'lifecycle-gates';
    gates.append(list('Required checks', stage.steps), list('Approvals', stage.reviewers));
    item.append(heading);
    if (stage.needsDeployment) {
      const note = document.createElement('p');
      note.textContent = 'Applies when the target has a deployment environment.';
      item.append(note);
    }
    item.append(gates);
    container.append(item);
  }
} catch (error) {
  document.querySelector('#stage-catalog-status').textContent = error.message;
}
