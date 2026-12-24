import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { events, invoke } from '@forge/bridge';

const PRIORITY_LOZENGE = { P1: 'removed', P2: 'moved', P3: 'inprogress', P4: 'default' };
const SLA_LOZENGE = { ok: 'success', 'due-soon': 'moved', breached: 'removed' };
const WARRANTY_LOZENGE = { ok: 'success', expiring: 'moved', expired: 'removed', unknown: 'default' };

function when(iso) {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function App() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setReport(await invoke('getTriage'));
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke('applyTriage');
      setDone(res.applied && res.applied.prioritySet ? 'Labels, priority and checklist comment added.' : 'Labels and checklist comment added (priority left unchanged: this project uses a different priority scheme).');
      await load();
    } catch (e) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
    const sub = events.on('JIRA_ISSUE_CHANGED', () => load());
    return () => {
      sub.then((s) => s && s.unsubscribe && s.unsubscribe());
    };
  }, []);

  if (!report && !error) return <Spinner label="Triaging ticket" />;

  return (
    <Stack space="space.200">
      {error && (
        <SectionMessage appearance="error" title="FixDesk could not finish">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {done && (
        <SectionMessage appearance="success">
          <Text>{done}</Text>
        </SectionMessage>
      )}

      {report && (
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={PRIORITY_LOZENGE[report.priority]} isBold>
              {`${report.priority} ${report.priorityName}`}
            </Lozenge>
            <Lozenge appearance="new">{report.categoryLabel}</Lozenge>
            {report.applied && <Lozenge appearance="success">applied</Lozenge>}
          </Inline>
          <Text>
            Why: {report.priorityReason}
            {report.prioritySignals.length ? ` ("${report.prioritySignals.slice(0, 3).join('", "')}")` : ''}
          </Text>

          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Strong>Respond by</Strong>
            <Text>{when(report.sla.respondBy)}</Text>
            <Lozenge appearance={SLA_LOZENGE[report.slaStatus.response.state]}>{report.slaStatus.response.state}</Lozenge>
          </Inline>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Strong>Resolve by</Strong>
            <Text>{when(report.sla.resolveBy)}</Text>
            <Lozenge appearance={SLA_LOZENGE[report.slaStatus.resolution.state]}>{report.slaStatus.resolution.state}</Lozenge>
          </Inline>

          <Heading size="xsmall">First-line checklist</Heading>
          <Stack space="space.050">
            {report.checklist.map((step, i) => (
              <Text key={i}>{`${i + 1}. ${step}`}</Text>
            ))}
          </Stack>

          {(report.assets.length > 0 || report.unknownTags.length > 0) && <Heading size="xsmall">Devices in this ticket</Heading>}
          {report.assets.map((a) => (
            <SectionMessage
              key={a.tag}
              appearance={a.warranty.state === 'expired' || a.repeatIssue ? 'warning' : 'information'}
              title={`${a.tag} · ${a.name}`}
            >
              <Stack space="space.050">
                <Text>
                  {[a.location, a.assignedTo, a.serial && `S/N ${a.serial}`].filter(Boolean).join(' · ') || 'No location recorded'}
                </Text>
                <Inline space="space.100" alignBlock="center">
                  <Text>Warranty</Text>
                  <Lozenge appearance={WARRANTY_LOZENGE[a.warranty.state]}>
                    {a.warranty.state === 'unknown' ? 'unknown' : `${a.warranty.state} (${a.warrantyEnd})`}
                  </Lozenge>
                  <Text>Earlier tickets</Text>
                  <Badge appearance={a.repeatIssue ? 'important' : 'default'}>{a.history.length}</Badge>
                </Inline>
                {a.history.slice(0, 3).map((h) => (
                  <Text key={h.key}>{`${h.key} · ${h.status} · ${h.summary}`}</Text>
                ))}
                {a.repeatIssue && (
                  <Text>
                    <Strong>Repeat failure:</Strong>
                    {` this device already has ${a.history.length} earlier ticket(s).`}
                    {a.warranty.state === 'expired' ? ' It is out of warranty: consider replacing it instead of another repair.' : ' Check whether the root cause was fixed.'}
                  </Text>
                )}
                {!a.matchesCategory && <Text>This device type does not match the ticket category. Check the tag.</Text>}
              </Stack>
            </SectionMessage>
          ))}
          {report.unknownTags.length > 0 && (
            <Text>
              {`Not in inventory yet: ${report.unknownTags.join(', ')}.`} Add them on the FixDesk asset inventory page.
            </Text>
          )}
          {report.assetTags.length === 0 && <Text>Tip: write the device tag (for example PC-0042) in the ticket to see its warranty and history.</Text>}
        </Stack>
      )}

      <ButtonGroup>
        {report && (
          <Button appearance={report.applied ? 'default' : 'primary'} isDisabled={busy} onClick={apply}>
            {report.applied ? 'Re-apply triage' : 'Apply triage'}
          </Button>
        )}
        <Button appearance="subtle" isDisabled={busy} onClick={load}>
          {busy ? 'Working…' : 'Refresh'}
        </Button>
      </ButtonGroup>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
