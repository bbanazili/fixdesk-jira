'use strict';
/**
 * Jira glue: reads a ticket, runs the pure triage engine, enriches it with inventory
 * data and ticket history, and applies the result (labels, priority, checklist comment).
 */
const api = require('@forge/api');
const { adfToText } = require('./adf');
const { triage, describeTriage, slaState, PRIORITY_INFO } = require('./triage');
const { warrantyStatus, assetMatchesCategory, assetHistoryJql } = require('./inventory');
const store = require('./store');

const { route } = api;
const PROPERTY_KEY = 'fixdesk-triage';
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

function client(asUser) {
  return asUser ? api.asUser() : api.asApp();
}

async function getJson(res, what) {
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${what} failed: HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? {} : res.json();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

async function readIssue(issueKey, asUser) {
  const issue = await getJson(
    await client(asUser).requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,created,labels,priority,project`,
      { headers: { Accept: 'application/json' } }
    ),
    'Read issue'
  );
  return {
    key: issue.key,
    summary: issue.fields.summary || '',
    description: adfToText(issue.fields.description),
    created: issue.fields.created,
    labels: issue.fields.labels || [],
    priority: issue.fields.priority ? issue.fields.priority.name : null,
    projectKey: issue.fields.project ? issue.fields.project.key : null,
  };
}

async function readAppliedTriage(issueKey, asUser) {
  const res = await client(asUser).requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  const body = await getJson(res, 'Read triage property');
  return body.value || null;
}

/** Tickets that mention an asset tag, newest first (excluding the current ticket). */
async function assetHistory(tag, { excludeKey, projectKey, asUser = true, max = 5 } = {}) {
  const jql = assetHistoryJql(tag, projectKey);
  const res = await client(asUser).requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ jql, fields: ['summary', 'status', 'created'], maxResults: max + 1 }),
  });
  const body = await getJson(res, 'Search asset history');
  return (body.issues || [])
    .filter((i) => i.key !== excludeKey)
    .slice(0, max)
    .map((i) => ({
      key: i.key,
      summary: i.fields.summary,
      status: i.fields.status ? i.fields.status.name : '',
      created: i.fields.created,
    }));
}

/** Inventory records for tags found in the ticket, with warranty and history. */
async function enrichAssets(tags, category, { issueKey, asUser }) {
  const records = await store.getAssets(tags.slice(0, 5));
  const day = today();
  return Promise.all(
    records.map(async (a) => {
      let history = [];
      try {
        history = await assetHistory(a.tag, { excludeKey: issueKey, asUser });
      } catch (err) {
        console.warn(`History lookup for ${a.tag} failed: ${err.message}`);
      }
      return {
        ...a,
        warranty: warrantyStatus(a, day),
        matchesCategory: assetMatchesCategory(a, category),
        history,
        repeatIssue: history.length >= 1, // the device has failed before
      };
    })
  );
}

/** Full report shown in the issue panel and returned to the Rovo agent. */
async function triageIssue(issueKey, { asUser = true } = {}) {
  const [issue, settings, applied] = await Promise.all([
    readIssue(issueKey, asUser),
    store.getSettings(),
    readAppliedTriage(issueKey, asUser).catch(() => null),
  ]);
  const result = triage({ summary: issue.summary, description: issue.description, createdAt: issue.created, settings });
  const assets = await enrichAssets(result.assetTags, result.category, { issueKey, asUser });
  const unknownTags = result.assetTags.filter((t) => !assets.some((a) => a.tag === t));
  const info = PRIORITY_INFO[result.priority];
  return {
    issueKey,
    ...result,
    summaryLine: describeTriage(result),
    slaStatus: {
      response: slaState(result.sla.respondBy, new Date(), info.responseHours),
      resolution: slaState(result.sla.resolveBy, new Date(), info.resolveHours),
    },
    assets,
    unknownTags,
    applied,
    currentPriority: issue.priority,
    language: settings.language,
  };
}

function text(t, marks) {
  return marks ? { type: 'text', text: t, marks } : { type: 'text', text: t };
}

function para(...content) {
  return { type: 'paragraph', content };
}

function fmtDate(iso, offsetMinutes) {
  const d = new Date(new Date(iso).getTime() + offsetMinutes * 60000);
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} (UTC${offsetMinutes >= 0 ? '+' : '-'}${Math.abs(offsetMinutes / 60)})`;
}

/** ADF comment: triage result, SLA, checklist and asset warnings. */
function buildTriageComment(report, settings) {
  const off = settings ? settings.utcOffsetMinutes : 0;
  const steps = report.checklist.map((s) => ({ type: 'listItem', content: [para(text(s))] }));
  const content = [
    para(
      text('FixDesk triage: ', [{ type: 'strong' }]),
      text(`${report.categoryLabel} · ${report.priority} ${report.priorityName}`),
      text(` (${report.priorityReason})`)
    ),
    para(
      text('Respond by ', [{ type: 'strong' }]),
      text(fmtDate(report.sla.respondBy, off)),
      text(' · Resolve by ', [{ type: 'strong' }]),
      text(fmtDate(report.sla.resolveBy, off))
    ),
    para(text('First-line checklist', [{ type: 'strong' }])),
    { type: 'orderedList', content: steps },
  ];
  for (const a of report.assets || []) {
    const notes = [];
    if (a.warranty.state === 'expired') notes.push(`warranty expired ${-a.warranty.days} days ago`);
    if (a.warranty.state === 'expiring') notes.push(`warranty ends in ${a.warranty.days} days`);
    if (a.repeatIssue) notes.push(`${a.history.length} earlier tickets for this device`);
    if (!a.matchesCategory) notes.push('device type does not match the ticket category, check the tag');
    content.push(
      para(
        text(`${a.tag}`, [{ type: 'code' }]),
        text(` ${a.name}${a.location ? `, ${a.location}` : ''}${a.assignedTo ? `, ${a.assignedTo}` : ''}`),
        text(notes.length ? ` — ${notes.join('; ')}` : '')
      )
    );
  }
  return { body: { type: 'doc', version: 1, content: [{ type: 'panel', attrs: { panelType: 'info' }, content }] } };
}

/**
 * Apply triage to the ticket: labels, Jira priority (best effort: priority schemes vary),
 * one checklist comment, and an issue property that makes the trigger idempotent.
 */
async function applyTriage(issueKey, report, { asUser = false, settings } = {}) {
  const c = client(asUser);
  const s = settings || (await store.getSettings());
  const labelRes = await c.requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ update: { labels: report.labels.map((l) => ({ add: l })) } }),
  });
  if (!labelRes.ok) throw new Error(`Add labels failed: HTTP ${labelRes.status}`);

  let prioritySet = false;
  const prioRes = await c.requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ fields: { priority: { name: report.jiraPriority } } }),
  });
  prioritySet = prioRes.ok;
  if (!prioritySet) console.warn(`Priority ${report.jiraPriority} not set on ${issueKey}: HTTP ${prioRes.status}`);

  await getJson(
    await c.requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(buildTriageComment(report, s)),
    }),
    'Post comment'
  );

  const property = {
    category: report.category,
    priority: report.priority,
    respondBy: report.sla.respondBy,
    resolveBy: report.sla.resolveBy,
    assetTags: report.assetTags,
    appliedAt: new Date().toISOString(),
    prioritySet,
  };
  const propRes = await c.requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify(property),
  });
  if (!propRes.ok) throw new Error(`Save triage property failed: HTTP ${propRes.status}`);
  return property;
}

module.exports = {
  PROPERTY_KEY,
  readIssue,
  readAppliedTriage,
  assetHistory,
  triageIssue,
  applyTriage,
  buildTriageComment,
};
