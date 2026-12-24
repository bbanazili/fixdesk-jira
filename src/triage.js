'use strict';
/**
 * FixDesk triage engine. Pure functions, no Forge imports, so it runs in unit tests.
 *
 * Reads the words a non-technical employee writes in a ticket ("the printer in
 * accounting is jammed again", "internet yok, herkes etkileniyor") and turns them into:
 *   - an IT category (network, printer, computer, cctv, software, email, power, phone, account)
 *   - a priority P1..P4 from impact/urgency signals
 *   - SLA response / resolution deadlines in business hours
 *   - asset tags mentioned in the text (PC-0042, PRN-007 …)
 *   - a first-line troubleshooting checklist (English or Turkish)
 */

/** Lower-case and fold Turkish letters so "Yazıcı" and "yazici" match the same keyword. */
function normalize(text) {
  return String(text || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLowerCase()
    .replace(/[çÇ]/g, 'c')
    .replace(/[ğĞ]/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/[öÖ]/g, 'o')
    .replace(/[şŞ]/g, 's')
    .replace(/[üÜ]/g, 'u');
}

/**
 * Keyword lists are written in folded form (no Turkish letters). A keyword starting
 * with "=" must match a whole word; others match as a word prefix ("yazici" matches
 * "yazicim", "yaziciya").
 */
const CATEGORIES = {
  network: {
    label: 'Network & internet',
    keywords: ['internet', 'wifi', 'wi-fi', 'wireless', 'kablosuz', 'modem', 'router', 'switch', '=ag', 'network',
      'baglanti', 'connection', 'vpn', 'ping', 'ethernet', 'kablo', 'cable', 'dns', 'ip adres', 'access point', 'erisim noktasi'],
    checklist: {
      en: [
        'Check whether only this user or the whole office is affected.',
        'Look at the modem/router lights; restart it (power off 30 seconds).',
        'Confirm the network cable is plugged in, or reconnect to the correct Wi-Fi.',
        'Run "ipconfig /all" and check the PC received an IP address (not 169.254.x.x).',
        'Ping the gateway and 8.8.8.8 to separate a local fault from an ISP outage.',
        'If the ISP is down, open a ticket with the provider and note their reference number.',
      ],
      tr: [
        'Yalnız bu kullanıcı mı, tüm ofis mi etkileniyor, kontrol edin.',
        'Modem/router ışıklarına bakın; cihazı 30 saniye kapatıp açın.',
        'Ağ kablosunun takılı olduğunu ya da doğru Wi-Fi ağına bağlanıldığını doğrulayın.',
        '"ipconfig /all" ile bilgisayarın IP aldığını kontrol edin (169.254.x.x olmamalı).',
        'Ağ geçidine ve 8.8.8.8 adresine ping atarak yerel arıza ile servis sağlayıcı kesintisini ayırın.',
        'Sorun sağlayıcıdaysa arıza kaydı açın ve referans numarasını not edin.',
      ],
    },
  },
  printer: {
    label: 'Printer & scanner',
    keywords: ['printer', 'yazici', 'print', 'yazdir', 'toner', 'kartus', 'cartridge', 'kagit', 'paper', 'jam', 'sikis',
      'scanner', 'tarayici', 'scan', '=tara', 'tarama', 'fotokopi', 'copier', 'mfp'],
    checklist: {
      en: [
        'Check the printer display for an error code, paper jam or empty toner.',
        'Turn the printer off and on; wait until it is "Ready".',
        'Clear the print queue on the PC and send a test page.',
        'Confirm the printer still has the same IP address (print a network configuration page).',
        'Reinstall or update the printer driver if only one PC is affected.',
        'Order toner/drum if levels are low and record the part number on the asset.',
      ],
      tr: [
        'Yazıcı ekranında hata kodu, kağıt sıkışması ya da biten toner olup olmadığına bakın.',
        'Yazıcıyı kapatıp açın; "Hazır" durumuna gelmesini bekleyin.',
        'Bilgisayardaki yazdırma kuyruğunu temizleyip deneme sayfası gönderin.',
        'Yazıcının IP adresinin değişmediğini ağ yapılandırma sayfası yazdırarak doğrulayın.',
        'Yalnız bir bilgisayar etkileniyorsa yazıcı sürücüsünü yeniden kurun ya da güncelleyin.',
        'Toner/drum azsa sipariş verin ve parça numarasını envantere not edin.',
      ],
    },
  },
  computer: {
    label: 'Computer & hardware',
    keywords: ['computer', 'bilgisayar', '=pc', 'laptop', 'notebook', 'dizustu', 'desktop', 'masaustu', 'monitor', 'ekran',
      'screen', 'keyboard', 'klavye', 'mouse', 'fare', 'acilmiyor', 'wont boot', 'boot', 'blue screen', 'mavi ekran',
      'bsod', '=pos', 'yazarkasa', 'cash register', 'barcode', 'barkod', 'slow', 'yavas', 'donuyor', 'freez', 'kasiyor', '=ram', 'disk', 'harddisk', 'ssd', 'fan', 'isiniyor', 'overheat'],
    checklist: {
      en: [
        'Note the exact error message or take a photo of the screen.',
        'Restart the computer and check whether the problem returns.',
        'Check free disk space and Task Manager for a process using 100% CPU, memory or disk.',
        'Check cables, power adapter and peripherals; try another monitor or keyboard.',
        'Make sure Windows updates and antivirus are not stuck mid-install.',
        'If hardware fails, check the warranty date on the asset before ordering parts.',
      ],
      tr: [
        'Hata mesajını aynen not edin ya da ekranın fotoğrafını çekin.',
        'Bilgisayarı yeniden başlatın ve sorunun tekrarlayıp tekrarlamadığına bakın.',
        'Boş disk alanını ve Görev Yöneticisi\'nde %100 CPU/bellek/disk kullanan işlemi kontrol edin.',
        'Kabloları, güç adaptörünü ve çevre birimlerini kontrol edin; başka monitör/klavye deneyin.',
        'Windows güncellemesinin ya da antivirüsün yarıda takılmadığından emin olun.',
        'Donanım arızasında parça siparişinden önce envanterdeki garanti tarihine bakın.',
      ],
    },
  },
  cctv: {
    label: 'Cameras & CCTV',
    keywords: ['camera', 'kamera', 'cctv', '=nvr', '=dvr', 'kayit cihazi', 'recorder', 'goruntu yok', 'no video',
      'no signal', 'sinyal yok', 'hikvision', 'dahua', 'ip kamera', 'guvenlik kamerasi'],
    checklist: {
      en: [
        'Check which cameras are offline on the NVR/DVR screen and since when.',
        'Check the PoE switch or camera power adapter; restart the affected camera.',
        'Confirm the recorder is still recording (playback the last hour) and the disk is healthy.',
        'Check the recorder date/time; wrong time makes footage hard to find.',
        'Verify remote viewing (mobile app) after the fix.',
        'If footage must be preserved for an incident, export it before any reset.',
      ],
      tr: [
        'NVR/DVR ekranında hangi kameraların ne zamandan beri kapalı olduğunu kontrol edin.',
        'PoE switch\'i ya da kamera adaptörünü kontrol edin; etkilenen kamerayı yeniden başlatın.',
        'Kayıt cihazının kayda devam ettiğini (son 1 saati izleyerek) ve diskin sağlam olduğunu doğrulayın.',
        'Kayıt cihazının tarih/saatini kontrol edin; yanlış saat kaydı bulmayı zorlaştırır.',
        'Düzeltmeden sonra uzaktan izlemeyi (mobil uygulama) doğrulayın.',
        'Bir olay için görüntü saklanacaksa sıfırlamadan önce dışa aktarın.',
      ],
    },
  },
  software: {
    label: 'Software & business apps',
    keywords: ['software', 'yazilim', 'program', 'uygulama', 'application', '=app', '=erp', 'logo', 'netsis', 'mikro',
      'sap', 'excel', 'word', 'ms office', 'office 365', 'microsoft 365', 'lisans', 'license', 'install', 'kurulum', 'yukle', 'update', 'guncelle',
      'crash', 'cokuyor', 'kapaniyor', 'hata veriyor', 'error'],
    checklist: {
      en: [
        'Record the program name, version and the exact error message.',
        'Close and reopen the program; restart the PC if it still fails.',
        'Check whether other users of the same program have the problem (server vs. client issue).',
        'Check licence status and expiry for the program.',
        'Repair or reinstall the program; keep the user\'s data and settings backed up first.',
        'Escalate to the software vendor with the error details if it is a known business app (ERP, accounting).',
      ],
      tr: [
        'Program adını, sürümünü ve hata mesajını aynen not edin.',
        'Programı kapatıp açın; düzelmezse bilgisayarı yeniden başlatın.',
        'Aynı programı kullanan başka kişilerde de sorun var mı bakın (sunucu mu, istemci mi).',
        'Programın lisans durumunu ve bitiş tarihini kontrol edin.',
        'Önce kullanıcı verisini yedekleyip programı onarın ya da yeniden kurun.',
        'ERP/muhasebe gibi bir iş uygulamasıysa hata ayrıntılarıyla yazılım firmasına iletin.',
      ],
    },
  },
  email: {
    label: 'E-mail',
    keywords: ['email', 'e-mail', 'e-posta', 'eposta', 'mail', 'outlook', 'gmail', 'inbox', 'gelen kutusu', 'spam',
      'smtp', 'imap', 'mailbox', 'posta kutusu', 'gonderemiyorum', 'cannot send'],
    checklist: {
      en: [
        'Check whether webmail works; if yes, the problem is the mail client on the PC.',
        'Check the mailbox quota; a full mailbox blocks sending and receiving.',
        'Look in the spam/junk folder and the client\'s outbox.',
        'Re-check the account password and server settings (IMAP/SMTP, ports, SSL).',
        'Rebuild the Outlook profile if only this PC is affected.',
        'If mails bounce, read the bounce message for the reason before changing anything.',
      ],
      tr: [
        'Web posta çalışıyor mu bakın; çalışıyorsa sorun bilgisayardaki posta programındadır.',
        'Posta kutusu kotasını kontrol edin; dolu kutu gönderip almayı engeller.',
        'Spam/gereksiz klasörüne ve giden kutusuna bakın.',
        'Hesap şifresini ve sunucu ayarlarını (IMAP/SMTP, port, SSL) yeniden kontrol edin.',
        'Yalnız bu bilgisayar etkileniyorsa Outlook profilini yeniden oluşturun.',
        'Mail geri dönüyorsa değişiklik yapmadan önce geri dönüş mesajındaki nedeni okuyun.',
      ],
    },
  },
  power: {
    label: 'Power & UPS',
    keywords: ['=ups', 'power', 'elektrik', 'kesinti', 'outage', 'battery', 'aku', 'priz', 'socket', 'sigorta',
      'fuse', 'jenerator', 'generator', 'enerji'],
    checklist: {
      en: [
        'Check whether the outage is building-wide or only one circuit/socket.',
        'Check the UPS display for alarms, battery level and load percentage.',
        'Make sure critical devices (server, NVR, modem) are on the UPS-protected outlets.',
        'Shut down servers cleanly if the UPS runtime is about to end.',
        'Check the UPS battery age; batteries usually need replacing every 3–5 years.',
        'After power returns, confirm the server, NVR and network came back online.',
      ],
      tr: [
        'Kesinti tüm binada mı, yalnız bir hat/prizde mi kontrol edin.',
        'UPS ekranında alarm, akü seviyesi ve yük yüzdesine bakın.',
        'Kritik cihazların (sunucu, NVR, modem) UPS korumalı prizlere takılı olduğundan emin olun.',
        'UPS süresi bitmek üzereyse sunucuları düzgünce kapatın.',
        'UPS akü yaşını kontrol edin; aküler genelde 3-5 yılda bir değişir.',
        'Elektrik gelince sunucu, NVR ve ağın tekrar açıldığını doğrulayın.',
      ],
    },
  },
  phone: {
    label: 'Phones & PBX',
    keywords: ['phone', 'telefon', 'santral', '=pbx', 'voip', 'dahili', 'extension', '=hat', 'hatlar', 'cagri', 'call',
      'ses gelmiyor', 'no dial tone'],
    checklist: {
      en: [
        'Check whether one phone or all lines are affected.',
        'Restart the IP phone (unplug the network/PoE cable for 10 seconds).',
        'Check the PBX/VoIP panel for the extension\'s registration status.',
        'Test an outgoing and an incoming call; note the exact error tone or message.',
        'Contact the line provider if all external lines are down.',
      ],
      tr: [
        'Tek telefon mu, tüm hatlar mı etkileniyor kontrol edin.',
        'IP telefonu yeniden başlatın (ağ/PoE kablosunu 10 saniye çıkarın).',
        'Santral/VoIP panelinde dahilinin kayıt durumuna bakın.',
        'Giden ve gelen arama deneyin; hata sesini ya da mesajını not edin.',
        'Tüm dış hatlar kapalıysa hat sağlayıcısını arayın.',
      ],
    },
  },
  account: {
    label: 'Accounts & access',
    keywords: ['password', 'sifre', 'parola', 'locked', 'kilitlendi', 'kilitli', 'login', 'giris yapamiyorum',
      'oturum', 'hesap', 'account', 'yetki', 'permission', 'access denied', 'erisim', 'new user', 'yeni kullanici',
      'yeni personel', 'new employee', 'onboarding', 'offboarding', 'isten ayrilan'],
    checklist: {
      en: [
        'Confirm the user\'s identity through a known channel before resetting anything.',
        'Unlock the account or reset the password; require a change at next sign-in.',
        'For a new employee: create the account, mailbox and shared-folder access from the role template.',
        'For a leaver: disable the account, forward the mailbox and collect assigned assets.',
        'Update the asset inventory with who now holds which device.',
      ],
      tr: [
        'Bir şey sıfırlamadan önce kullanıcının kimliğini bilinen bir kanaldan doğrulayın.',
        'Hesabın kilidini açın ya da şifreyi sıfırlayın; ilk girişte değiştirmeyi zorunlu kılın.',
        'Yeni personel için hesap, posta kutusu ve paylaşılan klasör erişimini rol şablonuna göre açın.',
        'Ayrılan personel için hesabı kapatın, postasını yönlendirin ve zimmetli cihazları teslim alın.',
        'Envanterde hangi cihazın kimde olduğunu güncelleyin.',
      ],
    },
  },
};

const GENERAL_CHECKLIST = {
  en: [
    'Ask what exactly happens, since when, and who is affected.',
    'Get a screenshot or photo of any error.',
    'Restart the affected device and check again.',
    'Add the asset tag of the device to the ticket so its history is visible.',
  ],
  tr: [
    'Tam olarak ne olduğunu, ne zamandan beri olduğunu ve kimlerin etkilendiğini sorun.',
    'Hata varsa ekran görüntüsü ya da fotoğraf alın.',
    'Etkilenen cihazı yeniden başlatıp tekrar kontrol edin.',
    'Geçmişinin görünmesi için cihazın envanter etiketini kayda ekleyin.',
  ],
};

/** Priority signals, strongest first. */
const PRIORITY_RULES = [
  {
    priority: 'P1',
    reason: 'business-wide outage',
    keywords: ['everyone', 'everybody', 'all users', 'whole office', 'entire office', 'nobody can', 'nobody in', 'no one in', 'no one can', 'herkes', 'tum ofis',
      'butun ofis', 'tum personel', 'kimse', 'production stopped', 'production down', 'uretim durdu', 'uretim durmus',
      'hat durdu', 'line stopped', '=pos', 'kasa calismiyor', 'cash register', 'server down', 'sunucu cokt',
      'sunucu calismiyor', 'all cameras', 'tum kameralar', 'hicbir kamera'],
  },
  {
    priority: 'P2',
    reason: 'user cannot work',
    keywords: ['urgent', 'acil', 'asap', 'hemen', 'cannot work', 'cant work', 'calisamiyorum', 'is yapamiyorum',
      'not working', 'calismiyor', '=down', 'acilmiyor', 'wont start', 'won\'t start', 'broken', 'bozuldu', '=yok',
      'dead', 'blocked', 'customer waiting', 'musteri bekliyor'],
  },
  {
    priority: 'P4',
    reason: 'request or question',
    keywords: ['request', 'talep', 'please install', 'kurar misiniz', 'new user', 'yeni kullanici', 'question', '=soru',
      'nasil', 'how do i', 'how to', 'when you have time', 'musait oldugunuzda', 'oneri', 'suggestion', 'istek'],
  },
  {
    priority: 'P3',
    reason: 'degraded / intermittent',
    keywords: ['slow', 'yavas', 'sometimes', 'bazen', 'intermittent', 'ara ara', 'arada', 'occasionally', 'kasiyor'],
  },
];

const PRIORITY_INFO = {
  P1: { name: 'Critical', jiraPriority: 'Highest', responseHours: 1, resolveHours: 4 },
  P2: { name: 'High', jiraPriority: 'High', responseHours: 2, resolveHours: 8 },
  P3: { name: 'Normal', jiraPriority: 'Medium', responseHours: 4, resolveHours: 24 },
  P4: { name: 'Low', jiraPriority: 'Low', responseHours: 8, resolveHours: 72 },
};

const DEFAULT_SETTINGS = {
  utcOffsetMinutes: 180, // Türkiye (UTC+3); editable in the inventory page settings
  workdayStart: 9,
  workdayEnd: 18,
  workdays: [1, 2, 3, 4, 5], // Mon..Fri (0 = Sunday)
  language: 'en',
  autoTriage: true,
  assetPrefixes: ['PC', 'LT', 'NB', 'PRN', 'CAM', 'NVR', 'DVR', 'SW', 'RTR', 'AP', 'UPS', 'SRV', 'PHN', 'MON', 'NAS'],
};

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when keyword occurs in folded text, at a word start ("=" prefix: whole word). */
function hasKeyword(folded, keyword) {
  const whole = keyword.startsWith('=');
  const kw = escapeRegExp(whole ? keyword.slice(1) : keyword);
  const re = new RegExp(`(^|[^a-z0-9])${kw}${whole ? '(?![a-z0-9])' : ''}`);
  return re.test(folded);
}

function matchedKeywords(folded, keywords) {
  return keywords.filter((k) => hasKeyword(folded, k)).map((k) => k.replace(/^=/, ''));
}

/** Rank categories by number of keyword hits (summary hits count double). */
function classify(summary, description) {
  const fs = normalize(summary);
  const fd = normalize(description);
  const scores = Object.entries(CATEGORIES).map(([key, cat]) => {
    const inSummary = matchedKeywords(fs, cat.keywords);
    const inBody = matchedKeywords(fd, cat.keywords);
    const matched = [...new Set([...inSummary, ...inBody])];
    return { key, label: cat.label, score: inSummary.length * 2 + inBody.length, matched };
  });
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  if (!best || best.score === 0) {
    return { category: 'general', label: 'General IT', confidence: 0, matched: [], alternatives: [] };
  }
  const total = scores.reduce((s, x) => s + x.score, 0);
  return {
    category: best.key,
    label: best.label,
    confidence: Math.round((best.score / total) * 100) / 100,
    matched: best.matched,
    alternatives: scores.slice(1).filter((s) => s.score > 0).map((s) => s.key),
  };
}

function prioritize(summary, description) {
  const folded = normalize(`${summary || ''}\n${description || ''}`);
  for (const rule of PRIORITY_RULES) {
    const hits = matchedKeywords(folded, rule.keywords);
    if (hits.length) return { priority: rule.priority, reason: rule.reason, signals: hits };
  }
  return { priority: 'P3', reason: 'no impact signal, default', signals: [] };
}

/** Asset tags such as PC-0042 or PRN-7, for the configured prefixes. */
function findAssetTags(text, prefixes = DEFAULT_SETTINGS.assetPrefixes) {
  if (!text || !prefixes || !prefixes.length) return [];
  const alt = prefixes.map((p) => escapeRegExp(String(p).toUpperCase())).join('|');
  const re = new RegExp(`(^|[^A-Za-z0-9])((?:${alt})-\\d{1,6})(?![A-Za-z0-9])`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(String(text))) !== null) {
    const tag = m[2].toUpperCase();
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

/* ---------------- Business-hours SLA clock ---------------- */

/**
 * Add `hours` of business time to `start` (Date). Working days and hours are read in
 * the team's local time, given as a UTC offset so the result does not depend on the
 * server's own time zone.
 */
function addBusinessHours(start, hours, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const offsetMs = s.utcOffsetMinutes * 60000;
  // Work in "local wall-clock as UTC" space.
  let t = new Date(start.getTime() + offsetMs);
  let remaining = Math.round(hours * 60); // minutes

  const isWorkday = (d) => s.workdays.includes(d.getUTCDay());
  const at = (d, h) => {
    const x = new Date(d.getTime());
    x.setUTCHours(h, 0, 0, 0);
    return x;
  };
  const nextDayStart = (d) => {
    const x = at(d, s.workdayStart);
    x.setUTCDate(x.getUTCDate() + 1);
    return x;
  };

  let guard = 0;
  while (remaining > 0 && guard++ < 1000) {
    if (!isWorkday(t)) {
      t = nextDayStart(t);
      continue;
    }
    const open = at(t, s.workdayStart);
    const close = at(t, s.workdayEnd);
    if (t < open) t = open;
    if (t >= close) {
      t = nextDayStart(t);
      continue;
    }
    const available = Math.round((close - t) / 60000);
    if (remaining <= available) {
      t = new Date(t.getTime() + remaining * 60000);
      remaining = 0;
    } else {
      remaining -= available;
      t = nextDayStart(t);
    }
  }
  return new Date(t.getTime() - offsetMs);
}

function slaFor(priority, createdAt, settings) {
  const info = PRIORITY_INFO[priority] || PRIORITY_INFO.P3;
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt || Date.now());
  return {
    responseHours: info.responseHours,
    resolveHours: info.resolveHours,
    respondBy: addBusinessHours(created, info.responseHours, settings).toISOString(),
    resolveBy: addBusinessHours(created, info.resolveHours, settings).toISOString(),
  };
}

/** Remaining time state of a deadline: ok / due-soon (<25% of budget left or <1h) / breached. */
function slaState(deadlineIso, now = new Date(), budgetHours = 8) {
  const left = (new Date(deadlineIso).getTime() - now.getTime()) / 3600000;
  if (left < 0) return { state: 'breached', hoursLeft: Math.round(left * 10) / 10 };
  if (left < Math.max(1, budgetHours * 0.25)) return { state: 'due-soon', hoursLeft: Math.round(left * 10) / 10 };
  return { state: 'ok', hoursLeft: Math.round(left * 10) / 10 };
}

/** Full triage of one ticket. */
function triage({ summary = '', description = '', createdAt, settings } = {}) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const lang = s.language === 'tr' ? 'tr' : 'en';
  const cls = classify(summary, description);
  const pri = prioritize(summary, description);
  const info = PRIORITY_INFO[pri.priority];
  const checklist = cls.category === 'general' ? GENERAL_CHECKLIST[lang] : CATEGORIES[cls.category].checklist[lang];
  return {
    category: cls.category,
    categoryLabel: cls.label,
    confidence: cls.confidence,
    matchedKeywords: cls.matched,
    alternatives: cls.alternatives,
    priority: pri.priority,
    priorityName: info.name,
    jiraPriority: info.jiraPriority,
    priorityReason: pri.reason,
    prioritySignals: pri.signals,
    sla: slaFor(pri.priority, createdAt, s),
    assetTags: findAssetTags(`${summary}\n${description}`, s.assetPrefixes),
    checklist,
    labels: [`fixdesk-${cls.category}`, `fixdesk-${pri.priority.toLowerCase()}`],
  };
}

/** One-line human summary used by the agent and the comment. */
function describeTriage(t) {
  const assets = t.assetTags.length ? ` Asset(s): ${t.assetTags.join(', ')}.` : '';
  return `FixDesk: ${t.categoryLabel}, ${t.priority} ${t.priorityName} (${t.priorityReason}). ` +
    `Respond by ${t.sla.respondBy}, resolve by ${t.sla.resolveBy}.${assets}`;
}

module.exports = {
  CATEGORIES,
  PRIORITY_INFO,
  DEFAULT_SETTINGS,
  normalize,
  classify,
  prioritize,
  findAssetTags,
  addBusinessHours,
  slaFor,
  slaState,
  triage,
  describeTriage,
};
