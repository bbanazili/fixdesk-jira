# FixDesk for Jira

Developed by [SİSTEK Bilişim ve Güvenlik](https://ereglisistek.com.tr) · [Türkçe](#türkçe)

IT help desk for small businesses, built on Atlassian Forge. It runs inside Jira and can be operated by the company itself or by the IT provider that supports it.

- **Auto-triage on every new ticket.** FixDesk reads the ticket and sets three things:
  - a category: network, printer, computer, CCTV, software, e-mail, power/UPS, phone or account
  - a priority from P1 to P4, based on business impact
  - response and resolution deadlines, counted in business hours
  
  It then adds labels, sets the Jira priority and posts a first-line checklist as a comment. English and Turkish tickets are both understood.
- **Hardware inventory with warranty tracking.** This is a project page with the device list, CSV import and warranty alerts.
  - Asset tags written in a ticket (such as `PC-0042` or `PRN-007`) are linked to the device.
  - The panel shows the device's location and user, its warranty state, and the earlier tickets for the same device.
  - Devices that break again and again stand out.
- **Rovo agent "FixDesk IT helper", plus two actions that are also exposed over MCP:**
  - *Triage an IT request*
  - *Look up an IT asset*

## Status

- Installed on a Jira Cloud site in December 2026. CSV import, auto-triage on a new ticket (labels, comment) and the issue panel worked there. That was with slightly older versions of the Forge packages than the ones locked here.
- The Rovo agent and the MCP tools pass the manifest check but have **not** been tried on a live site yet.
- This is source code, not a Marketplace app: you register and deploy it under your own Atlassian account.

## Know before you install

- **The inventory is shared by the whole Jira site**, not kept per project. If you serve several companies, use a separate site for each.
- **Anyone who can open the project page can add, change or delete devices and change the settings.** There is no administrator check, and *Delete* does not ask for confirmation.
- **Any Jira user who can use the app can read the whole inventory**, serial numbers and notes included, also through Rovo and MCP.
- FixDesk triages every new ticket in every project it can access, as soon as it is installed. To stop that, turn auto-triage off under *Settings*.
- The comment it posts shows the device's name, location, assigned person and number of earlier tickets to everyone who can see the ticket. The number counts tickets in all projects the app can access, including ones the reader cannot see. Anyone who can create a ticket can trigger this by typing a tag; in Jira Service Management that may include portal customers.
- Deadlines use UTC+3, 09:00-18:00, Monday to Friday until you change the settings. Public holidays are not taken into account. The deadlines appear in the comment and the panel only; FixDesk sends no reminders.
- *Re-apply triage* posts a new comment each time and overwrites a priority you set by hand.
- The checklist is in English unless you choose Turkish in the settings. The headings and category names stay in English.
- Triage is keyword matching, not a language model. Check the priority before you rely on the deadline.

## Forge modules

| Module | Key | Purpose |
|---|---|---|
| `jira:issuePanel` (UI Kit) | `fixdesk-issue-panel` | Triage, SLA clock, checklist, linked assets, *Apply triage* |
| `jira:projectPage` (UI Kit) | `fixdesk-inventory` | Devices, add/edit, CSV import, settings |
| `trigger` `avi:jira:created:issue` | `fixdesk-auto-triage` | Auto-triage, idempotent via the `fixdesk-triage` issue property |
| `action` ×2 | `fixdesk-triage`, `fixdesk-asset-lookup` | Rovo actions |
| `rovo:agent` | `fixdesk-agent` | Answers in English or Turkish |
| `rovo:mcp` | `fixdesk-mcp` | The same two tools for MCP clients |

Scopes: `read:jira-work`, `write:jira-work`, `storage:app`. No external egress. The inventory is stored in Forge KVS (`@forge/kvs`).

## Code layout

- `src/triage.js` holds the triage engine. It is a pure module covering classification, priority rules, the business-hours SLA clock and asset tag detection.
- `src/inventory.js` holds asset validation, warranty state, the CSV parser and import, and the history JQL.
- `src/settings.js` validates the settings.
- `src/store.js` handles KVS storage.
- `src/jira.js` holds the Jira REST v3 calls: read the issue, apply the triage, and search the history.
- `src/index.js` holds the resolvers, the trigger and the Rovo actions.
- `src/frontend/*.jsx` holds the UI Kit screens.

## Develop and test

```bash
npm ci
npm test            # 23 unit tests, node:test
```

## Deploy

Use Node 22 or 24 for the Forge CLI. `app.id` in `manifest.yml` is a placeholder, so run `forge register` first.

```bash
npm install -g @forge/cli
forge login                       # Atlassian account e-mail + API token
forge register                    # replaces the placeholder app id in manifest.yml with yours
forge deploy -e production
forge install -e production       # choose your Jira Cloud site
```

To share the app, open the Developer console, go to your app and choose *Distribution* → *Share*. This gives you an installation link.

## Try it

1. Open **Project → Apps → FixDesk asset inventory** and go to **Import CSV**. Paste [`docs/sample-assets.csv`](docs/sample-assets.csv) and click **Import**.
2. Create a ticket titled `Accounting printer PRN-007 not working, urgent` (or in Turkish: `Muhasebe yazıcısı PRN-007 çalışmıyor`).
3. After a few seconds you should see the following on the ticket:
   - the labels `fixdesk-printer` and `fixdesk-p2`
   - priority High
   - a FixDesk comment with the deadlines and the checklist
4. Open the **FixDesk – IT triage** panel. It shows the SLA clock, and the linked printer with its warranty. Create a second `PRN-007` ticket to see the earlier one listed.
5. Create a ticket titled `Nobody in the office has internet` to see P1 Critical with a 1-hour response deadline.
6. (Not yet tried on a live site.) In Rovo chat, pick **FixDesk IT helper** and ask: `Is CAM-03 still under warranty?` or `Our POS is down, what do we check first?`

## License and notices

The code in this repository is [MIT](LICENSE). The `@forge/*` packages are installed separately and come under Atlassian's own license terms.

`npm audit` still reports one high-severity advisory (`prosemirror-view`, shown as 8 affected packages). It comes in through Atlassian's own UI packages and needs a fix from them.

Jira, Rovo, Forge and Atlassian are trademarks of Atlassian. This project is not affiliated with or endorsed by Atlassian. The device names in the sample inventory belong to their owners, and the people and serial numbers in it are placeholders.

## Türkçe

FixDesk, küçük işletmelerin ve onlara bilişim hizmeti verenlerin Jira içinde kullanacağı bir arıza masasıdır.

- **Yeni kaydı kendisi ayrıştırır:** kategori (ağ, yazıcı, bilgisayar, kamera, yazılım, e-posta, elektrik/UPS, telefon, hesap), iş etkisine göre P1-P4 öncelik ve mesai saatine göre yanıt/çözüm süresi. Kayda etiket ve ilk kontrol listesi ekler. Türkçe ve İngilizce kayıtları anlar.
- **Cihaz envanteri tutar:** CSV ile içe aktarılır, garanti bitişini gösterir. Kayıtta geçen etiketi (`PRN-007` gibi) cihaza bağlar, sık bozulan cihazı belli eder.
- **Rovo ajanı ve MCP araçları** aynı işleri sohbetten yapar (canlı sitede henüz denenmedi).

**Kurmadan önce bilin:** envanter bütün Jira sitesi için ortaktır. Proje sayfasını açabilen herkes cihaz silebilir ve ayarları değiştirebilir. Kayda eklenen yorumda cihazın adı, konumu, zimmetli kişi ve önceki kayıt sayısı, kaydı gören herkese görünür. Kurulur kurulmaz erişebildiği her projedeki yeni kayıtları ayrıştırır; istemiyorsanız ayarlardan kapatın. Kontrol listesi, ayarlardan Türkçe seçilene kadar İngilizcedir; başlıklar ve kategori adları İngilizce kalır.

Kurulum için yukarıdaki *Deploy* adımlarını izleyin: uygulamayı kendi Atlassian hesabınızla kaydedip kurarsınız.

Geliştiren: [SİSTEK Bilişim ve Güvenlik](https://ereglisistek.com.tr). Karadeniz Ereğli ve çevresinde güvenlik sistemleri, ağ ve sunucu kurulumu, yapısal kablolama, bakım, özel yazılım ve sistem entegrasyonu hizmeti veriyoruz.
