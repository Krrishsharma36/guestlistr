/**
 * GuestListr v5 — Complete Application Logic
 * Compact UI, bulk WhatsApp, invite sent tracker, no VIP
 */

// ═══ STATE ═══
let contacts = {};
let rawLineCount = 0;
let mergeCount = 0;
let inviteMedia = { pdfUrl: '', videoUrl: '', pdfFileName: '', videoFileName: '', pdfDataUrl: '', videoDataUrl: '' };
let importedFileKeys = [];
let nameFilters = [];
let currentFilter = 'all';
let searchQuery = '';
let defaultCountry = 'IN';
const PAGE_SIZE = 80;
let visibleCount = PAGE_SIZE;

// ═══ INIT ═══
document.addEventListener('DOMContentLoaded', () => {
    loadState();
    wireEvents();
    refresh();
});

function wireEvents() {
    const fileInput = el('file-input');
    el('btn-import').onclick = () => fileInput.click();
    el('btn-import-empty').onclick = () => fileInput.click();
    fileInput.onchange = handleFiles;

    // Country
    const cs = el('country-select');
    defaultCountry = cs.value;
    cs.onchange = e => { defaultCountry = e.target.value; };

    // Search (debounced)
    let st;
    el('search-input').oninput = e => {
        clearTimeout(st);
        st = setTimeout(() => { searchQuery = e.target.value.trim().toLowerCase(); visibleCount = PAGE_SIZE; renderList(); }, 150);
    };

    // Filter pills
    el('filter-pills').onclick = e => {
        const pill = e.target.closest('.pill');
        if (!pill) return;
        document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentFilter = pill.dataset.f;
        visibleCount = PAGE_SIZE;
        renderList();
        syncRingHighlight();
    };

    // Load more
    el('btn-load-more').onclick = () => { visibleCount += PAGE_SIZE; renderList(); };

    // Select All (toggle all visible to online)
    el('btn-select-all').onclick = () => {
        const arr = getFiltered();
        const allOnline = arr.every(c => c.status === 'online' || c.status === 'both');
        arr.forEach(c => { c.status = allOnline ? 'none' : 'online'; });
        saveState();
        refresh();
        toast(allOnline ? 'All set to None' : 'All set to Online');
    };

    // Modals
    el('btn-media').onclick = () => openModal('modal-media');
    el('btn-export').onclick = () => openModal('modal-export');
    el('btn-invite').onclick = openShareModal;

    // Close modals
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('.modal-overlay').classList.remove('open'));
    document.querySelectorAll('.modal-overlay').forEach(o => o.onclick = e => { if (e.target === o) o.classList.remove('open'); });

    // Media file picks
    el('inp-pdf-file').onchange = e => {
        const f = e.target.files[0]; if (!f) return;
        el('pdf-file-name').textContent = f.name;
        el('inp-pdf-url').value = '';
        const reader = new FileReader();
        reader.onload = () => { inviteMedia.pdfDataUrl = reader.result; inviteMedia.pdfFileName = f.name; };
        reader.readAsDataURL(f);
    };
    el('inp-video-file').onchange = e => {
        const f = e.target.files[0]; if (!f) return;
        el('video-file-name').textContent = f.name;
        el('inp-video-url').value = '';
        const reader = new FileReader();
        reader.onload = () => { inviteMedia.videoDataUrl = reader.result; inviteMedia.videoFileName = f.name; };
        reader.readAsDataURL(f);
    };
    el('btn-save-media').onclick = () => {
        inviteMedia.pdfUrl = el('inp-pdf-url').value.trim();
        inviteMedia.videoUrl = el('inp-video-url').value.trim();
        saveState();
        closeModal('modal-media');
        toast('Media saved');
    };

    // Export
    el('exp-xlsx').onclick = () => { exportXLSX(); closeModal('modal-export'); };
    el('exp-csv').onclick = () => { exportCSV(); closeModal('modal-export'); };
    el('exp-txt').onclick = () => { exportTXT(); closeModal('modal-export'); };
    el('exp-json').onclick = () => { exportJSON(); closeModal('modal-export'); };

    // Template (WhatsApp-safe with emojis)
    const defaultTpl = "🙏 Hello!🙏\n\n💐 You are cordially invited to our wedding celebration! 💍✨\n\n📜 Invitation Card: {{pdfLink}}\n🎥 Video Invite: {{videoLink}}\n\n🎉 We look forward to your gracious presence. 🤗\nWith warm regards 💕";
    const savedTpl = localStorage.getItem('gl_template');
    el('inp-template').value = savedTpl || defaultTpl;
    el('inp-template').oninput = e => localStorage.setItem('gl_template', e.target.value);

    // Clickable ring cards → filter by status
    document.querySelectorAll('.ring-card[data-filter]').forEach(card => {
        card.onclick = () => {
            const f = card.dataset.filter;
            currentFilter = (currentFilter === f) ? 'all' : f;
            document.querySelectorAll('.pill').forEach(p => p.classList.toggle('active', p.dataset.f === currentFilter));
            syncRingHighlight();
            visibleCount = PAGE_SIZE;
            renderList();
            if (currentFilter !== 'all') el('list-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
    });

    // Template chip insert
    document.querySelectorAll('.t-chip').forEach(chip => {
        chip.onclick = () => {
            const ta = el('inp-template');
            const v = chip.dataset.v;
            const s = ta.selectionStart;
            ta.value = ta.value.slice(0, s) + v + ta.value.slice(ta.selectionEnd);
            ta.focus();
            ta.selectionStart = ta.selectionEnd = s + v.length;
        };
    });

    // Share: one-by-one
    el('share-send').onclick = shareSendNext;
    el('share-prev').onclick = sharePrev;

    // Share mode tabs
    document.querySelectorAll('.share-tab').forEach(tab => {
        tab.onclick = () => {
            document.querySelectorAll('.share-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            el('share-panel-one').classList.toggle('hidden', tab.dataset.mode !== 'one');
            el('share-panel-bulk').classList.toggle('hidden', tab.dataset.mode !== 'bulk');
            el('share-panel-copy').classList.toggle('hidden', tab.dataset.mode !== 'copy');
        };
    });

    // Copy buttons
    el('btn-copy-numbers').onclick = () => {
        const list = shareList.map(c => c.display).join('\n');
        copyText(list);
        toast('Phone numbers copied');
    };
    el('btn-copy-message').onclick = () => {
        copyText(el('inp-template').value);
        toast('Message copied');
    };
    el('btn-copy-list').onclick = () => {
        const list = shareList.map(c => `${c.primaryName} - ${c.display}`).join('\n');
        copyText(list);
        toast('Full list copied');
    };

    // Name filter
    el('btn-toggle-name-filter').onclick = () => {
        const row = el('name-filter-row');
        row.style.display = row.style.display === 'none' ? '' : 'none';
    };
    el('btn-add-name-filter').onclick = () => openModal('modal-name-filter');
    el('btn-apply-name-filter').onclick = () => {
        const v = el('inp-name-filter').value.trim();
        if (v && !nameFilters.includes(v.toLowerCase())) {
            nameFilters.push(v.toLowerCase());
            saveState(); renderNameFilterChips(); renderList();
        }
        el('inp-name-filter').value = '';
        closeModal('modal-name-filter');
    };

    // Clear data
    el('btn-clear-data').onclick = () => openModal('modal-clear');
    el('clear-cancel').onclick = () => closeModal('modal-clear');
    el('clear-confirm').onclick = () => {
        localStorage.clear();
        contacts = {}; rawLineCount = 0; mergeCount = 0;
        inviteMedia = { pdfUrl: '', videoUrl: '', pdfFileName: '', videoFileName: '', pdfDataUrl: '', videoDataUrl: '' };
        importedFileKeys = []; nameFilters = [];
        closeModal('modal-clear');
        refresh();
        toast('All data cleared');
    };
}

function syncRingHighlight() {
    document.querySelectorAll('.ring-card').forEach(rc => rc.classList.toggle('selected', rc.dataset.filter === currentFilter));
}

// ═══ FILE IMPORT ═══
async function handleFiles(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    let n = 0;
    for (const file of files) {
        const fk = file.name + '-' + file.size;
        if (importedFileKeys.includes(fk)) {
            const ok = await askDup(file.name);
            if (!ok) continue;
        }
        try {
            const ext = file.name.toLowerCase();
            if (ext.endsWith('.csv')) await parseCSV(file);
            else if (ext.endsWith('.vcf') || ext.endsWith('.vcard')) await parseVCard(file);
            if (!importedFileKeys.includes(fk)) importedFileKeys.push(fk);
            n++;
        } catch (err) { console.error('Parse error:', err); }
    }
    e.target.value = '';
    if (n) { saveState(); refresh(); toast(`Imported ${n} file(s)`); }
}

function askDup(name) {
    return new Promise(resolve => {
        el('dup-msg').textContent = `"${name}" was already imported. Import again?`;
        openModal('modal-dup');
        el('dup-skip').onclick = () => { closeModal('modal-dup'); resolve(false); };
        el('dup-merge').onclick = () => { closeModal('modal-dup'); resolve(true); };
    });
}

function parseCSV(file) {
    return new Promise((resolve, reject) => {
        Papa.parse(file, {
            header: true, skipEmptyLines: true,
            transformHeader: h => h.trim().toLowerCase().replace(/[^a-z0-9 ]/g, ''),
            complete: res => {
                res.data.forEach(row => {
                    const name = row['name'] || row['full name'] || row['first name'] || row['firstname'] || row['contact name'] || '';
                    const phone = row['phone'] || row['mobile'] || row['number'] || row['tel'] || row['phone number'] || row['mobile number'] || row['phone 1  value'] || '';
                    const email = row['email'] || row['email address'] || row['emailaddress'] || row['mail'] || row['e mail'] || '';
                    if (phone.trim()) addContact(name.trim(), phone.trim(), email.trim());
                });
                resolve();
            }, error: reject
        });
    });
}

async function parseVCard(file) {
    const text = await file.text();
    text.split(/BEGIN:VCARD/i).slice(1).forEach(block => {
        const unfolded = block.replace(/\r?\n[ \t]/g, '');
        const lines = unfolded.split(/\r?\n/);
        let name = '';
        const phones = [], emails = [];
        lines.forEach(line => {
            const ci = line.indexOf(':');
            if (ci < 1) return;
            const prop = line.substring(0, ci).toUpperCase().split(';')[0];
            const val = line.substring(ci + 1).trim();
            if (!val) return;
            if (prop === 'FN') name = val;
            else if (prop === 'TEL') phones.push(val.replace(/^tel:/i, ''));
            else if (prop === 'EMAIL') emails.push(val);
            else if (prop === 'N' && !name) {
                const p = val.split(';').map(s => s.trim()).filter(Boolean);
                name = p.length >= 2 ? p[1] + ' ' + p[0] : p[0] || '';
            }
        });
        if (!phones.length) return;
        phones.forEach(ph => addContact(name, ph, emails[0] || ''));
    });
}

// ═══ NORMALIZE & MERGE ═══
function normalizePhone(raw) {
    let cleaned = raw.replace(/[\s\-\(\)\.\\/\\,;]/g, '');
    try {
        const p = libphonenumber.parsePhoneNumber(cleaned, defaultCountry);
        if (p && p.isValid()) return { key: p.format('E.164'), display: p.formatInternational(), ok: true };
    } catch (_) { }
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length >= 7) return { key: digits, display: raw, ok: false };
    return { key: '_' + Math.random().toString(36).substr(2, 8), display: raw, ok: false };
}

function addContact(name, phone, email) {
    rawLineCount++;
    const norm = normalizePhone(phone);
    const key = norm.key;
    if (!contacts[key]) {
        contacts[key] = {
            id: key, primaryName: name || 'Unknown',
            names: [name].filter(Boolean), emails: [email].filter(Boolean), phones: [phone],
            display: norm.display, verified: norm.ok, status: 'none', sent: false, sources: 1
        };
    } else {
        const c = contacts[key];
        if (name && !c.names.includes(name)) c.names.push(name);
        if (email && !c.emails.includes(email)) c.emails.push(email);
        if (!c.phones.includes(phone)) c.phones.push(phone);
        c.sources++;
        c.primaryName = c.names.filter(Boolean).sort((a, b) => b.length - a.length)[0] || 'Unknown';
        mergeCount++;
    }
}

// ═══ RENDER ═══
function refresh() { renderDashboard(); renderList(); renderNameFilterChips(); }

function renderDashboard() {
    const arr = Object.values(contacts);
    const total = arr.length;
    const raw = { online: 0, offline: 0, both: 0, none: 0 };
    let sentCount = 0;
    arr.forEach(c => {
        if (raw[c.status] !== undefined) raw[c.status]++;
        if (c.sent) sentCount++;
    });
    // Online/Offline display counts include 'both' contacts
    const dispOnline = raw.online + raw.both;
    const dispOffline = raw.offline + raw.both;
    setRing('ring-online', dispOnline, total);
    setRing('ring-offline', dispOffline, total);
    setRing('ring-both', raw.both, total);
    setRing('ring-none', raw.none, total);
    setText('count-online', dispOnline);
    setText('count-offline', dispOffline);
    setText('count-both', raw.both);
    setText('count-none', raw.none);
    setText('pct-online', total ? Math.round(dispOnline / total * 100) + '%' : '0%');
    setText('pct-offline', total ? Math.round(dispOffline / total * 100) + '%' : '0%');
    setText('pct-both', total ? Math.round(raw.both / total * 100) + '%' : '0%');
    setText('pct-none', total ? Math.round(raw.none / total * 100) + '%' : '0%');
    setText('stat-total', total);
    setText('stat-merged', mergeCount);
    setText('stat-files', importedFileKeys.length);
    setText('stat-sent', sentCount);
}

function setRing(id, count, total) {
    const ring = document.getElementById(id);
    const r = 48, circ = 2 * Math.PI * r;
    ring.style.strokeDasharray = circ;
    ring.style.strokeDashoffset = circ * (1 - (total > 0 ? count / total : 0));
}

function renderList() {
    const arr = getFiltered();
    const total = Object.keys(contacts).length;
    if (total === 0) { el('empty-state').style.display = ''; el('list-section').style.display = 'none'; return; }
    el('empty-state').style.display = 'none';
    el('list-section').style.display = '';
    el('list-count').textContent = arr.length + ' contact' + (arr.length !== 1 ? 's' : '');

    const listEl = el('contact-list');
    listEl.innerHTML = '';
    const showing = Math.min(visibleCount, arr.length);
    for (let i = 0; i < showing; i++) listEl.appendChild(buildCard(arr[i]));

    const lm = el('load-more-wrap');
    if (showing < arr.length) {
        lm.style.display = '';
        el('btn-load-more').textContent = `Load more (${arr.length - showing})`;
    } else { lm.style.display = 'none'; }
}

function getFiltered() {
    return Object.values(contacts).filter(c => {
        // Sent/unsent filters
        if (currentFilter === 'sent' && !c.sent) return false;
        if (currentFilter === 'unsent' && c.sent) return false;
        // Status filters
        if (currentFilter !== 'all' && currentFilter !== 'sent' && currentFilter !== 'unsent') {
            if (currentFilter === 'online' && c.status !== 'online' && c.status !== 'both') return false;
            if (currentFilter === 'offline' && c.status !== 'offline' && c.status !== 'both') return false;
            if (currentFilter === 'both' && c.status !== 'both') return false;
            if (currentFilter === 'none' && c.status !== 'none') return false;
        }
        if (nameFilters.length && nameFilters.some(nf => c.primaryName.toLowerCase().includes(nf))) return false;
        if (!searchQuery) return true;
        const hay = (c.primaryName + ' ' + c.names.join(' ') + ' ' + c.id + ' ' + c.display + ' ' + c.emails.join(' ')).toLowerCase();
        return hay.includes(searchQuery);
    });
}

function buildCard(c) {
    const card = document.createElement('div');
    card.className = 'c-card';
    card.setAttribute('data-status', c.status);
    if (c.sent) card.classList.add('is-sent');

    const left = document.createElement('div');
    left.className = 'c-left';

    const nameRow = document.createElement('div');
    nameRow.className = 'c-name-row';

    const nm = document.createElement('div');
    nm.className = 'c-name';
    nm.textContent = c.primaryName;
    nameRow.appendChild(nm);

    // Sent badge
    if (c.sent) {
        const sentBadge = document.createElement('span');
        sentBadge.className = 'c-sent-badge';
        sentBadge.innerHTML = '✓ Sent';
        nameRow.appendChild(sentBadge);
    }

    left.appendChild(nameRow);

    const ph = document.createElement('div');
    ph.className = 'c-phone';
    let bHTML = c.display;
    if (!c.verified) bHTML += ' <span class="c-badge warn">?</span>';
    if (c.sources > 1) bHTML += ` <span class="c-badge src">${c.sources}x</span>`;
    ph.innerHTML = bHTML;
    left.appendChild(ph);
    card.appendChild(left);

    // Right side: sent toggle + status dots
    const right = document.createElement('div');
    right.className = 'c-right';

    // Manual sent toggle button
    const sentBtn = document.createElement('button');
    sentBtn.className = 'sent-toggle' + (c.sent ? ' active' : '');
    sentBtn.title = c.sent ? 'Mark as unsent' : 'Mark as sent';
    sentBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14"><polyline points="20 6 9 17 4 12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    sentBtn.onclick = ev => {
        ev.stopPropagation();
        c.sent = !c.sent;
        saveState(); refresh();
        toast(c.sent ? 'Marked as sent' : 'Marked as unsent');
    };
    right.appendChild(sentBtn);

    const dots = document.createElement('div');
    dots.className = 'c-dots';

    // Helper: is this type active for the current status?
    const isOn = (type) => {
        if (c.status === 'both') return type === 'online' || type === 'offline';
        return c.status === type;
    };

    // Online dot
    const dOnline = document.createElement('div');
    dOnline.className = 'dot dot-online' + (isOn('online') ? ' on' : '');
    dOnline.title = 'Online invite';
    dOnline.onclick = ev => {
        ev.stopPropagation();
        if (c.status === 'both') c.status = 'offline';
        else if (c.status === 'online') c.status = 'none';
        else if (c.status === 'offline') c.status = 'both';
        else c.status = 'online';
        saveState(); refresh();
    };
    dots.appendChild(dOnline);

    // Offline dot
    const dOffline = document.createElement('div');
    dOffline.className = 'dot dot-offline' + (isOn('offline') ? ' on' : '');
    dOffline.title = 'Offline invite';
    dOffline.onclick = ev => {
        ev.stopPropagation();
        if (c.status === 'both') c.status = 'online';
        else if (c.status === 'offline') c.status = 'none';
        else if (c.status === 'online') c.status = 'both';
        else c.status = 'offline';
        saveState(); refresh();
    };
    dots.appendChild(dOffline);

    // None dot (resets to none)
    const dNone = document.createElement('div');
    dNone.className = 'dot dot-none' + (c.status === 'none' ? ' on' : '');
    dNone.title = 'No invite';
    dNone.onclick = ev => {
        ev.stopPropagation();
        c.status = 'none';
        saveState(); refresh();
    };
    dots.appendChild(dNone);

    right.appendChild(dots);
    card.appendChild(right);
    return card;
}

function renderNameFilterChips() {
    const c = el('nf-chips');
    if (!c) return;
    c.innerHTML = '';
    nameFilters.forEach((nf, i) => {
        const chip = document.createElement('span');
        chip.className = 'nf-chip';
        chip.textContent = nf + ' ×';
        chip.onclick = () => { nameFilters.splice(i, 1); saveState(); renderNameFilterChips(); renderList(); };
        c.appendChild(chip);
    });
    if (nameFilters.length) el('name-filter-row').style.display = '';
}

// ═══ SHARING ═══
let shareList = [];
let shareIdx = 0;

function openShareModal() {
    shareList = Object.values(contacts).filter(c => c.status === 'online' || c.status === 'both');
    if (!shareList.length) { toast('No Online contacts'); return; }
    shareIdx = 0;
    bulkSentSet = new Set();
    renderShareListPreview('share-list-preview');
    updateShareUI();
    setText('bulk-count', shareList.length);
    setText('bulk-sent', '0');
    el('bulk-bar-fill').style.width = '0%';
    renderBulkList();
    // Reset to one-by-one tab
    document.querySelectorAll('.share-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === 'one'));
    el('share-panel-one').classList.remove('hidden');
    el('share-panel-bulk').classList.add('hidden');
    el('share-panel-copy').classList.add('hidden');
    openModal('modal-share');
}

function renderShareListPreview(containerId) {
    const c = el(containerId);
    c.innerHTML = '';
    shareList.forEach((ct, i) => {
        const item = document.createElement('div');
        item.className = 'share-item' + (i < shareIdx ? ' done' : '') + (i === shareIdx ? ' current' : '');
        item.innerHTML = `<span>${ct.primaryName}</span><span>${ct.display}${ct.sent ? ' ✓' : ''}</span>`;
        c.appendChild(item);
    });
}

function updateShareUI() {
    setText('share-idx', shareIdx);
    setText('share-total', shareList.length);
    el('share-bar-fill').style.width = (shareList.length ? shareIdx / shareList.length * 100 : 0) + '%';
    setText('share-current-name', shareIdx < shareList.length ? shareList[shareIdx].primaryName : 'Done!');
    el('share-send').textContent = shareIdx >= shareList.length ? 'Finish' : 'Send & Next';
    renderShareListPreview('share-list-preview');
}

function buildMessage(c) {
    const tpl = el('inp-template').value;
    const pdfLink = inviteMedia.pdfUrl || inviteMedia.pdfFileName || '';
    const videoLink = inviteMedia.videoUrl || inviteMedia.videoFileName || '';
    return tpl
        .replace(/\{\{primaryName\}\}/g, c.primaryName)
        .replace(/\{\{pdfLink\}\}/g, pdfLink)
        .replace(/\{\{videoLink\}\}/g, videoLink);
}

function shareSendNext() {
    if (shareIdx >= shareList.length) { closeModal('modal-share'); return; }
    const c = shareList[shareIdx];
    const msg = buildMessage(c);
    const phone = c.id.replace('+', '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
    // Auto-mark as sent
    c.sent = true;
    shareIdx++;
    saveState();
    updateShareUI();
    refresh();
}

function sharePrev() { if (shareIdx > 0) { shareIdx--; updateShareUI(); } }

// ── Bulk Send: per-contact Send buttons ──
let bulkSentSet = new Set();

function renderBulkList() {
    const container = el('bulk-send-list');
    container.innerHTML = '';
    shareList.forEach((c, i) => {
        const row = document.createElement('div');
        row.className = 'bulk-row' + (bulkSentSet.has(i) ? ' sent' : '');
        row.id = 'bulk-row-' + i;

        const info = document.createElement('div');
        info.className = 'br-info';
        info.innerHTML = `<div class="br-name">${c.primaryName}</div><div class="br-phone">${c.display}${c.sent ? ' <span class="br-sent-tag">✓</span>' : ''}</div>`;
        row.appendChild(info);

        if (bulkSentSet.has(i)) {
            const done = document.createElement('span');
            done.className = 'br-done';
            done.textContent = '✓ Sent';
            row.appendChild(done);
        } else {
            const btn = document.createElement('button');
            btn.className = 'br-btn';
            btn.textContent = 'Send';
            btn.onclick = (e) => {
                e.stopPropagation();
                const msg = buildMessage(c);
                const phone = c.id.replace('+', '');
                window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
                // Auto-mark as sent
                c.sent = true;
                bulkSentSet.add(i);
                saveState();
                updateBulkProgress();
                renderBulkList();
                refresh();
                // Auto-scroll to next unsent
                const nextUnsent = container.querySelector('.bulk-row:not(.sent)');
                if (nextUnsent) nextUnsent.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            };
            row.appendChild(btn);
        }
        container.appendChild(row);
    });
}

function updateBulkProgress() {
    const sent = bulkSentSet.size;
    setText('bulk-sent', sent);
    setText('bulk-count', shareList.length);
    el('bulk-bar-fill').style.width = (shareList.length ? sent / shareList.length * 100 : 0) + '%';
}

function copyText(text) {
    if (navigator.clipboard) {
        navigator.clipboard.writeText(text);
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    }
}

// ═══ EXPORT ═══
function exportXLSX() {
    const arr = Object.values(contacts);
    if (!arr.length) return toast('No contacts');

    const toRow = c => ({
        Name: c.primaryName,
        'All Names': c.names.join(' | '),
        Phone: c.display,
        Email: c.emails.join(' | '),
        Status: c.status === 'both' ? 'Online + Offline' : c.status.charAt(0).toUpperCase() + c.status.slice(1),
        'Invite Sent': c.sent ? 'Yes' : 'No',
        Sources: c.sources
    });

    const sheets = [
        { name: 'All Contacts', data: arr.map(toRow) },
        { name: 'Online Invite', data: arr.filter(c => c.status === 'online' || c.status === 'both').map(toRow) },
        { name: 'Offline Invite', data: arr.filter(c => c.status === 'offline' || c.status === 'both').map(toRow) },
        { name: 'Both Invites', data: arr.filter(c => c.status === 'both').map(toRow) },
        { name: 'No Invite', data: arr.filter(c => c.status === 'none').map(toRow) }
    ];

    const wb = XLSX.utils.book_new();
    sheets.forEach(s => {
        const ws = XLSX.utils.json_to_sheet(s.data.length ? s.data : [{ Name: '(empty)' }]);
        const cols = Object.keys(s.data[0] || { Name: '' });
        ws['!cols'] = cols.map(k => ({
            wch: Math.max(k.length, ...s.data.map(r => String(r[k] || '').length)) + 2
        }));
        XLSX.utils.book_append_sheet(wb, ws, s.name);
    });

    XLSX.writeFile(wb, 'GuestListr.xlsx');
    toast('Excel exported with ' + sheets.length + ' sheets');
}

function exportCSV() {
    const arr = Object.values(contacts);
    if (!arr.length) return toast('No contacts');
    const data = arr.map(c => ({ Phone: c.display, Name: c.primaryName, AllNames: c.names.join(' | '), Emails: c.emails.join(' | '), Status: c.status, InviteSent: c.sent ? 'Yes' : 'No', Sources: c.sources }));
    dl(Papa.unparse(data), 'GuestListr.csv', 'text/csv');
    toast('CSV exported');
}

function exportTXT() {
    const arr = Object.values(contacts);
    if (!arr.length) return toast('No contacts');
    let txt = 'GUESTLISTR SUMMARY\n\n';
    const sentCount = arr.filter(c => c.sent).length;
    txt += `INVITE SENT: ${sentCount} / ${arr.length}\n${'─'.repeat(30)}\n\n`;
    ['online', 'offline', 'both', 'none'].forEach(s => {
        const g = arr.filter(c => c.status === s);
        const lbl = s === 'online' ? 'ONLINE INVITE' : s === 'offline' ? 'OFFLINE INVITE' : s === 'both' ? 'BOTH (ONLINE + OFFLINE)' : 'NO INVITE';
        txt += `${lbl} (${g.length})\n${'─'.repeat(30)}\n`;
        g.forEach(c => txt += `  ${c.sent ? '✓' : '○'} ${c.primaryName}  ${c.display}\n`);
        txt += '\n';
    });
    dl(txt, 'GuestListr_Summary.txt', 'text/plain');
    toast('Summary exported');
}

function exportJSON() {
    const arr = Object.values(contacts);
    if (!arr.length) return toast('No contacts');
    dl(JSON.stringify({ contacts, media: inviteMedia, stats: { raw: rawLineCount, merged: mergeCount }, exportedAt: new Date().toISOString() }, null, 2), 'GuestListr_Backup.json', 'application/json');
    toast('Backup exported');
}

function dl(content, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; a.click();
}

// ═══ STORAGE ═══
function saveState() {
    localStorage.setItem('gl_contacts', JSON.stringify(contacts));
    localStorage.setItem('gl_media', JSON.stringify(inviteMedia));
    localStorage.setItem('gl_raw', rawLineCount);
    localStorage.setItem('gl_merge', mergeCount);
    localStorage.setItem('gl_files', JSON.stringify(importedFileKeys));
    localStorage.setItem('gl_namefilters', JSON.stringify(nameFilters));
}

function loadState() {
    try { const s = localStorage.getItem('gl_contacts'); if (s) contacts = JSON.parse(s); } catch (_) { }
    try {
        const s = localStorage.getItem('gl_media'); if (s) {
            inviteMedia = { pdfUrl: '', videoUrl: '', pdfFileName: '', videoFileName: '', pdfDataUrl: '', videoDataUrl: '', ...JSON.parse(s) };
            el('inp-pdf-url').value = inviteMedia.pdfUrl || '';
            el('inp-video-url').value = inviteMedia.videoUrl || '';
            if (inviteMedia.pdfFileName) el('pdf-file-name').textContent = inviteMedia.pdfFileName;
            if (inviteMedia.videoFileName) el('video-file-name').textContent = inviteMedia.videoFileName;
        }
    } catch (_) { }
    rawLineCount = parseInt(localStorage.getItem('gl_raw')) || 0;
    mergeCount = parseInt(localStorage.getItem('gl_merge')) || 0;
    try { const s = localStorage.getItem('gl_files'); if (s) importedFileKeys = JSON.parse(s); } catch (_) { }
    try { const s = localStorage.getItem('gl_namefilters'); if (s) nameFilters = JSON.parse(s); } catch (_) { }
    // Migration: ensure all contacts have 'sent' field and remove old 'vip' field
    for (const k of Object.keys(contacts)) {
        const c = contacts[k];
        if (!Array.isArray(c.names)) c.names = c.names ? Array.from(c.names) : [];
        if (!Array.isArray(c.emails)) c.emails = c.emails ? Array.from(c.emails) : [];
        if (!Array.isArray(c.phones)) c.phones = c.phones ? Array.from(c.phones) : [];
        if (c.sent === undefined) c.sent = false;
        delete c.vip;
    }
}

// ═══ UTILS ═══
function el(id) { return document.getElementById(id); }
function setText(id, v) { document.getElementById(id).textContent = v; }
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function toast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2000);
}
