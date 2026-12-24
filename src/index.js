import ResolverModule from '@forge/resolver';
import { triageIssue, applyTriage, readAppliedTriage, assetHistory } from './jira.js';
import { triage, describeTriage } from './triage.js';
import { normalizeAsset, importCsv, inventoryStats, warrantyStatus, ASSET_TYPES } from './inventory.js';
import * as store from './store.js';

// Works both under the Forge bundler and plain Node ESM (CJS default interop).
const Resolver = ResolverModule.default || ResolverModule;

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
const today = () => new Date().toISOString().slice(0, 10);

/* ---------------- Resolvers for the issue panel and the inventory page ---------------- */
const resolver = new Resolver();

resolver.define('getTriage', async ({ context }) => triageIssue(context.extension.issue.key, { asUser: true }));

resolver.define('applyTriage', async ({ context }) => {
  const key = context.extension.issue.key;
  const report = await triageIssue(key, { asUser: true });
  const settings = await store.getSettings();
  const applied = await applyTriage(key, report, { asUser: true, settings });
  return { ok: true, applied };
});

resolver.define('listInventory', async () => {
  const [assets, settings] = await Promise.all([store.listAssets(), store.getSettings()]);
  const day = today();
  return {
    assets: assets.map((a) => ({ ...a, warranty: warrantyStatus(a, day) })),
    stats: inventoryStats(assets, day),
    settings,
    types: Object.entries(ASSET_TYPES).map(([value, t]) => ({ value, label: t.label })),
  };
});

resolver.define('saveAsset', async ({ payload }) => {
  const { asset, errors } = normalizeAsset(payload || {});
  if (errors.length) return { ok: false, errors };
  return { ok: true, asset: await store.putAsset(asset) };
});

resolver.define('deleteAsset', async ({ payload }) => {
  if (!payload || !payload.tag) return { ok: false, errors: ['Missing tag.'] };
  await store.deleteAsset(payload.tag);
  return { ok: true };
});

resolver.define('importCsv', async ({ payload }) => {
  const { assets, errors } = importCsv((payload && payload.text) || '');
  let saved = 0;
  for (const a of assets) {
    await store.putAsset(a);
    saved += 1;
  }
  return { ok: errors.length === 0, saved, errors };
});

resolver.define('assetHistory', async ({ payload, context }) => {
  const projectKey = context.extension && context.extension.project ? context.extension.project.key : undefined;
  return assetHistory(payload.tag, { projectKey, asUser: true, max: 10 });
});

resolver.define('saveSettings', async ({ payload }) => ({ ok: true, settings: await store.saveSettings(payload || {}) }));

export const handler = resolver.getDefinitions();

/* ---------------- Trigger: auto-triage every new ticket ---------------- */
export async function onIssueCreated(event) {
  const issueKey = event && event.issue && (event.issue.key || event.issue.id);
  if (!issueKey) return;
  try {
    const settings = await store.getSettings();
    if (!settings.autoTriage) return;
    if (await readAppliedTriage(issueKey, false)) return; // already triaged
    const report = await triageIssue(issueKey, { asUser: false });
    await applyTriage(issueKey, report, { asUser: false, settings });
    console.log(`FixDesk triaged ${issueKey}: ${report.summaryLine}`);
  } catch (err) {
    console.error(`FixDesk trigger error on ${issueKey}: ${err.message}`);
  }
}

/* ---------------- Rovo actions (also exposed as MCP tools) ---------------- */
export async function triageAction(payload = {}) {
  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  const settings = await store.getSettings();

  // Free text: triage a problem description before (or without) creating a ticket.
  if (text) {
    const [first, ...rest] = text.split('\n');
    const t = triage({ summary: first, description: rest.join('\n'), createdAt: new Date(), settings });
    const assets = await store.getAssets(t.assetTags);
    return toAgentTriage({ ...t, summaryLine: describeTriage(t), assets }, null);
  }

  const inputKey = typeof payload.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
  const ctxKey = payload.context && payload.context.jira && payload.context.jira.issueKey;
  const issueKey = ISSUE_KEY_RE.test(inputKey) ? inputKey : ctxKey && String(ctxKey);
  if (!issueKey || !ISSUE_KEY_RE.test(issueKey)) {
    return { error: 'Give a Jira issue key such as IT-12, or describe the problem in text.' };
  }
  try {
    return toAgentTriage(await triageIssue(issueKey, { asUser: true }), issueKey);
  } catch (err) {
    return { error: `Could not triage ${issueKey}: ${err.message}` };
  }
}

export async function assetLookupAction(payload = {}) {
  const tag = typeof payload.tag === 'string' ? payload.tag.trim().toUpperCase() : '';
  if (!tag) return { error: 'Give an asset tag such as PC-0042.' };
  const asset = await store.getAsset(tag);
  if (!asset) return { found: false, tag, note: 'No asset with this tag in the FixDesk inventory.' };
  let history = [];
  try {
    history = await assetHistory(tag, { asUser: true, max: 10 });
  } catch (err) {
    history = [];
  }
  return {
    found: true,
    asset,
    warranty: warrantyStatus(asset, today()),
    ticketCount: history.length,
    recentTickets: history,
  };
}

function toAgentTriage(r, issueKey) {
  return {
    issueKey,
    summary: r.summaryLine,
    category: r.categoryLabel,
    priority: `${r.priority} ${r.priorityName}`,
    why: r.priorityReason,
    respondBy: r.sla.respondBy,
    resolveBy: r.sla.resolveBy,
    checklist: r.checklist,
    assets: (r.assets || []).map((a) => ({
      tag: a.tag,
      name: a.name,
      location: a.location,
      assignedTo: a.assignedTo,
      warranty: a.warranty ? a.warranty.state : warrantyStatus(a, today()).state,
      earlierTickets: a.history ? a.history.length : undefined,
    })),
    unknownAssetTags: r.unknownTags || r.assetTags.filter((t) => !(r.assets || []).some((a) => a.tag === t)),
    alreadyApplied: Boolean(r.applied),
  };
}
