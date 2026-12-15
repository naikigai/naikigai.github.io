// content.js — every piece of text below the hero lives here.
// To change the site's words, edit these arrays; render() turns them into HTML.
// ph('...') draws a dashed orange placeholder pill: replace each one with the
// real thing (a link, a date, a sentence) before you publish.

const ph = t => `<a href="#" class="ph">${t}</a>`;

export const jobs = [
  {
    org: 'Juspay', role: 'Hyperswitch', when: ph('Add dates'),
    text: "Worked on Hyperswitch, Juspay's open-source payments switch written in Rust, which decides which processor each payment goes to.",
    more: ph('Add one or two things you shipped, with a number if you have one'),
  },
  {
    org: 'ServiceNow', role: 'Software engineer (IC2)', when: ph('Add dates'),
    text: 'Worked on AI-powered search, and on an MCP (Model Context Protocol) integration for change management.',
    more: ph('Add what you built and what it changed'),
  },
  {
    org: ph('Add your college'), role: 'B.E., Computer Science', when: ph('Add years'),
    text: 'Bachelor of Engineering in Computer Science.', more: '',
  },
];

export const projects = [
  {
    name: 'GPU cost router', status: 'In progress · repo private for now',
    text: 'Sends each job to the cheapest GPU provider that fits it. The whole thing will be open source and built in public.',
    tags: ['routing', 'scheduling', 'open source'], link: ph('Add the repo link once it is public'),
  },
  {
    name: 'Uprails', status: 'Personal infrastructure',
    text: 'My own platform on OVH, defined as code: Kubernetes with Karpenter for autoscaling, Kafka through Strimzi, ClickHouse, Redis, Istio, and ArgoCD for GitOps.',
    tags: ['Kubernetes', 'Kafka', 'ClickHouse', 'Terraform'], link: ph('Add a link or an architecture diagram'),
  },
  {
    name: 'Proving Hyperswitch code correct', status: 'Experiment',
    text: "Wrote Kani model-checking proofs and proptest property tests for an email validation function in Hyperswitch's shared utilities.",
    tags: ['Rust', 'Kani', 'proptest', 'formal verification'], link: ph('Link the write-up or PR'),
  },
];

export const notes = [
  ['Tokio internals', 'The M:N scheduler, and why one blocking call can stall a whole async runtime.'],
  ['Rust ownership', 'Pin, Drop, lifetimes, and the double-free and use-after-free bugs the borrow checker rules out.'],
  ['Traits at runtime', 'How dyn Trait dispatches through a vtable, and where generic associated types help.'],
  ['PACELC', 'What a distributed system gives up during a partition, and what it trades the rest of the time.'],
  ['Connection pools', 'How a database pool behaves when traffic spikes, and how to size it.'],
  ['Reading', 'Designing Data-Intensive Applications, and ByteByteGo.'],
];

export const links = [
  ['Email', ph('Add your email')],
  ['GitHub', ph('Add your GitHub link')],
  ['LinkedIn', ph('Add your LinkedIn link')],
  ['X', ph('Add your X link')],
  ['Résumé', ph('Add a link to your résumé PDF')],
];

export function render() {
  const $ = id => document.getElementById(id);

  $('jobs').innerHTML = jobs.map(j => `
    <div class="job reveal">
      <div><h3>${j.org}</h3><p class="meta">${j.role}<br>${j.when}</p></div>
      <div class="body"><p>${j.text}</p>${j.more ? `<p>${j.more}</p>` : ''}</div>
    </div>`).join('');

  $('cards').innerHTML = projects.map(p => `
    <article class="card reveal">
      <p class="st">${p.status}</p>
      <h3>${p.name}</h3>
      <p>${p.text}</p>
      <div class="tags">${p.tags.map(t => `<span>${t}</span>`).join('')}</div>
      <p>${p.link}</p>
    </article>`).join('');

  $('notes').innerHTML = notes.map(([t, d]) =>
    `<div class="note reveal"><b>${t}</b><span>${d}</span></div>`).join('');

  $('links').innerHTML = links.map(([k, v]) =>
    `<div><span>${k}</span>${v}</div>`).join('');

  // Placeholders link to "#"; stop them jumping to the top of the page.
  document.addEventListener('click', e => { if (e.target.closest('.ph')) e.preventDefault(); });
}
