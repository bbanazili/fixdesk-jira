import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Button,
  ButtonGroup,
  DatePicker,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  Toggle,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const WARRANTY_LOZENGE = { ok: 'success', expiring: 'moved', expired: 'removed', unknown: 'default' };
const EMPTY = { tag: '', type: 'computer', name: '', location: '', assignedTo: '', serial: '', purchaseDate: '', warrantyEnd: '', notes: '' };
const CSV_EXAMPLE = "tag,type,name,location,assignedTo,serial,purchaseDate,warrantyEnd,notes\nPC-0042,computer,HP ProDesk 400 G7,Accounting,Ayse,DEMO-0001,2023-02-01,2026-02-01,Main accounting PC\nLT-0007,laptop,Lenovo ThinkPad E14,Sales,Mehmet,DEMO-0002,2024-09-15,2026-12-31,\nPRN-007,printer,HP LaserJet Pro M428,Front desk,,DEMO-0003,2024-05-10,2027-05-10,Shared printer\nCAM-03,camera,Hikvision dome camera,Warehouse door,,DEMO-0004,2022-06-01,2024-06-01,\nNVR-1,nvr,Hikvision 8-channel NVR,Server cabinet,,DEMO-0005,2022-06-01,2025-06-01,\nSW-01,switch,TP-Link 24-port switch,Server cabinet,,DEMO-0006,2021-03-20,,\nUPS-01,ups,APC Back-UPS 1500,Server cabinet,,DEMO-0007,2023-11-11,2025-11-11,Battery replaced 2025\nPOS-1,other,Cash register terminal,Shop,,,2024-01-05,2027-01-05,Tag prefix POS is not in the default list";

const valueOf = (e) => (e && e.target ? e.target.value : e);

function Field({ label, id, children }) {
  return (
    <Stack space="space.050">
      <Label labelFor={id}>{label}</Label>
      {children}
    </Stack>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [csv, setCsv] = useState('');
  const [history, setHistory] = useState(null);
  const [settings, setSettings] = useState(null);

  const load = async () => {
    setError(null);
    try {
      const d = await invoke('listInventory');
      setData(d);
      setSettings({ ...d.settings, assetPrefixes: d.settings.assetPrefixes.join(', ') });
    } catch (e) {
      setError(e.message || String(e));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const call = async (fn, payload, okText) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await invoke(fn, payload);
      if (res && res.errors && res.errors.length) {
        const lines = res.errors.map((e) => (typeof e === 'string' ? e : `Line ${e.line}: ${e.messages.join(' ')}`));
        setError(lines.join(' · '));
      }
      if (res && res.ok !== false) setMsg(typeof okText === 'function' ? okText(res) : okText);
      await load();
      return res;
    } catch (e) {
      setError(e.message || String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const showHistory = async (tag) => {
    setHistory({ tag, items: null });
    try {
      setHistory({ tag, items: await invoke('assetHistory', { tag }) });
    } catch (e) {
      setHistory({ tag, items: [], error: e.message });
    }
  };

  if (!data && !error) return <Spinner label="Loading inventory" />;

  const set = (k) => (e) => setForm({ ...form, [k]: valueOf(e) || '' });
  const typeOptions = data ? data.types : [];

  const head = {
    cells: [
      { key: 'tag', content: 'Tag', isSortable: true },
      { key: 'name', content: 'Device', isSortable: true },
      { key: 'location', content: 'Location / user', isSortable: true },
      { key: 'warranty', content: 'Warranty', isSortable: true },
      { key: 'actions', content: '' },
    ],
  };
  const rows = (data ? data.assets : []).map((a) => ({
    key: a.tag,
    cells: [
      { key: a.tag, content: <Strong>{a.tag}</Strong> },
      { key: a.name, content: a.name },
      { key: a.location || '', content: [a.location, a.assignedTo].filter(Boolean).join(' · ') },
      {
        key: a.warranty.days == null ? 99999 : a.warranty.days,
        content: <Lozenge appearance={WARRANTY_LOZENGE[a.warranty.state]}>{a.warranty.state === 'unknown' ? 'unknown' : a.warrantyEnd}</Lozenge>,
      },
      {
        key: 'actions',
        content: (
          <ButtonGroup>
            <Button spacing="compact" appearance="subtle" onClick={() => showHistory(a.tag)}>Tickets</Button>
            <Button spacing="compact" appearance="subtle" onClick={() => setForm({ ...EMPTY, ...a })}>Edit</Button>
            <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={() => call('deleteAsset', { tag: a.tag }, `${a.tag} deleted.`)}>Delete</Button>
          </ButtonGroup>
        ),
      },
    ],
  }));

  const stats = data && data.stats;

  return (
    <Stack space="space.200">
      <Heading size="medium">FixDesk asset inventory</Heading>
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {msg && (
        <SectionMessage appearance="success">
          <Text>{msg}</Text>
        </SectionMessage>
      )}

      {stats && (
        <Inline space="space.200" alignBlock="center" shouldWrap>
          <Text>Devices <Badge>{stats.total}</Badge></Text>
          <Text>Warranty expired <Badge appearance="removed">{stats.byWarranty.expired}</Badge></Text>
          <Text>Expiring in 30 days <Badge appearance="important">{stats.byWarranty.expiring}</Badge></Text>
          <Text>No warranty date <Badge>{stats.byWarranty.unknown}</Badge></Text>
        </Inline>
      )}
      {stats && stats.attention.length > 0 && (
        <SectionMessage appearance="warning" title="Needs attention">
          <Stack space="space.050">
            {stats.attention.slice(0, 5).map((a) => (
              <Text key={a.tag}>
                {a.state === 'expired' ? `${a.tag} ${a.name}: warranty expired ${-a.days} days ago` : `${a.tag} ${a.name}: warranty ends in ${a.days} days`}
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Tabs id="fixdesk-tabs">
        <TabList>
          <Tab>Devices</Tab>
          <Tab>Add / edit</Tab>
          <Tab>Import CSV</Tab>
          <Tab>Settings</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.150">
            <DynamicTable head={head} rows={rows} rowsPerPage={15} emptyView="No devices yet. Add one or import a CSV." />
            {history && (
              <SectionMessage appearance="information" title={`Tickets mentioning ${history.tag}`}>
                {history.items === null && <Spinner />}
                {history.error && <Text>{history.error}</Text>}
                {history.items && history.items.length === 0 && !history.error && <Text>No tickets mention this tag yet.</Text>}
                {history.items &&
                  history.items.map((h) => <Text key={h.key}>{`${h.key} · ${h.status} · ${h.summary}`}</Text>)}
              </SectionMessage>
            )}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Inline space="space.200" shouldWrap>
              <Field label="Tag (on the device label)" id="tag">
                <Textfield id="tag" value={form.tag} placeholder="PC-0042" onChange={set('tag')} />
              </Field>
              <Field label="Type" id="type">
                <Select
                  inputId="type"
                  options={typeOptions}
                  value={typeOptions.find((o) => o.value === form.type) || null}
                  onChange={(o) => setForm({ ...form, type: o ? o.value : 'other' })}
                />
              </Field>
              <Field label="Name / model" id="name">
                <Textfield id="name" value={form.name} placeholder="HP ProDesk 400" onChange={set('name')} />
              </Field>
            </Inline>
            <Inline space="space.200" shouldWrap>
              <Field label="Location" id="location">
                <Textfield id="location" value={form.location} placeholder="Accounting, 1st floor" onChange={set('location')} />
              </Field>
              <Field label="Assigned to" id="assignedTo">
                <Textfield id="assignedTo" value={form.assignedTo} onChange={set('assignedTo')} />
              </Field>
              <Field label="Serial number" id="serial">
                <Textfield id="serial" value={form.serial} onChange={set('serial')} />
              </Field>
            </Inline>
            <Inline space="space.200" shouldWrap>
              <Field label="Purchase date" id="purchaseDate">
                <DatePicker id="purchaseDate" value={form.purchaseDate} onChange={set('purchaseDate')} />
              </Field>
              <Field label="Warranty end" id="warrantyEnd">
                <DatePicker id="warrantyEnd" value={form.warrantyEnd} onChange={set('warrantyEnd')} />
              </Field>
            </Inline>
            <Field label="Notes" id="notes">
              <TextArea id="notes" value={form.notes} onChange={set('notes')} />
            </Field>
            <ButtonGroup>
              <Button
                appearance="primary"
                isDisabled={busy || !form.tag}
                onClick={async () => {
                  const res = await call('saveAsset', form, (r) => `${r.asset.tag} saved.`);
                  if (res && res.ok) setForm(EMPTY);
                }}
              >
                Save device
              </Button>
              <Button appearance="subtle" onClick={() => setForm(EMPTY)}>Clear</Button>
            </ButtonGroup>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Text>Paste a CSV exported from Excel or Google Sheets. Columns: tag, type, name, location, assignedTo, serial, purchaseDate, warrantyEnd, notes. Dates as YYYY-MM-DD. Existing tags are updated.</Text>
            <TextArea value={csv} minimumRows={8} isMonospaced placeholder={CSV_EXAMPLE} onChange={(e) => setCsv(valueOf(e) || '')} />
            <ButtonGroup>
              <Button
                appearance="primary"
                isDisabled={busy || !csv.trim()}
                onClick={async () => {
                  const res = await call('importCsv', { text: csv }, (r) => `${r.saved} devices imported.`);
                  if (res && res.ok) setCsv('');
                }}
              >
                Import
              </Button>
              <Button appearance="subtle" onClick={() => setCsv(CSV_EXAMPLE)}>Use example</Button>
            </ButtonGroup>
          </Stack>
        </TabPanel>

        <TabPanel>
          {settings && (
            <Stack space="space.150">
              <Inline space="space.100" alignBlock="center">
                <Toggle id="auto" isChecked={settings.autoTriage} onChange={() => setSettings({ ...settings, autoTriage: !settings.autoTriage })} />
                <Label labelFor="auto">Triage new tickets automatically (labels, priority, checklist comment)</Label>
              </Inline>
              <Inline space="space.200" shouldWrap>
                <Field label="Checklist language" id="lang">
                  <Select
                    inputId="lang"
                    options={[{ label: 'English', value: 'en' }, { label: 'Türkçe', value: 'tr' }]}
                    value={settings.language === 'tr' ? { label: 'Türkçe', value: 'tr' } : { label: 'English', value: 'en' }}
                    onChange={(o) => setSettings({ ...settings, language: o ? o.value : 'en' })}
                  />
                </Field>
                <Field label="Time zone (UTC offset, minutes)" id="tz">
                  <Textfield id="tz" type="number" value={String(settings.utcOffsetMinutes)} onChange={(e) => setSettings({ ...settings, utcOffsetMinutes: Number(valueOf(e)) })} />
                </Field>
                <Field label="Workday starts (hour)" id="ws">
                  <Textfield id="ws" type="number" value={String(settings.workdayStart)} onChange={(e) => setSettings({ ...settings, workdayStart: Number(valueOf(e)) })} />
                </Field>
                <Field label="Workday ends (hour)" id="we">
                  <Textfield id="we" type="number" value={String(settings.workdayEnd)} onChange={(e) => setSettings({ ...settings, workdayEnd: Number(valueOf(e)) })} />
                </Field>
              </Inline>
              <Field label="Asset tag prefixes (comma separated)" id="prefixes">
                <Textfield id="prefixes" value={settings.assetPrefixes} onChange={(e) => setSettings({ ...settings, assetPrefixes: valueOf(e) })} />
              </Field>
              <Button appearance="primary" isDisabled={busy} onClick={() => call('saveSettings', settings, 'Settings saved.')}>
                Save settings
              </Button>
            </Stack>
          )}
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
