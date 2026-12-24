(() => {
  'use strict';

  const STORAGE_KEY = 'kelime_karti_words_v1';
  const CLOUD_KEY = 'kelime_karti_cloud_v1';

  // Uygulama otomatik kelime içermez; tüm kelimeler kullanıcı tarafından eklenir.
  let words = loadWords();
  let cloudConfig = loadCloudConfig();
  let syncStatusText = '';
  let activeTab = 'words';
  let filterMode = 'all'; // 'all' | 'toLearn' | 'learned'
  let searchQuery = '';
  let studyDirection = 'en-tr'; // 'en-tr' | 'tr-en'
  let onlyUnlearned = true;
  let activeStudyMode = null; // null | 'flashcard' | 'quiz' | 'match'

  // DOM
  const mainEl = document.getElementById('mainContainer');
  const pageTitleEl = document.getElementById('pageTitle');
  const headerActionsEl = document.getElementById('headerActions');
  const fileInputEl = document.getElementById('excelFileInput');
  const modalEl = document.getElementById('wordModal');
  const wordFormEl = document.getElementById('wordForm');

  // Service Worker Kaydı
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Event Listeners
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      activeStudyMode = null;
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  });

  document.getElementById('btnAddWord').addEventListener('click', () => openWordModal());
  document.getElementById('btnQuickImport').addEventListener('click', () => fileInputEl.click());
  document.getElementById('btnCancelModal').addEventListener('click', closeWordModal);
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) closeWordModal();
  });

  wordFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('editWordId').value;
    const english = document.getElementById('inputEn').value.trim();
    const turkish = document.getElementById('inputTr').value.trim();
    const example = document.getElementById('inputEx').value.trim();
    const category = document.getElementById('inputCat').value.trim();
    if (!english || !turkish) return;

    if (id) {
      const idx = words.findIndex((w) => w.id === id);
      if (idx !== -1) {
        words[idx] = { ...words[idx], english, turkish, example, category };
      }
    } else {
      words.unshift({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
        english,
        turkish,
        example,
        category,
        isLearned: false,
        createdAt: new Date().toISOString()
      });
    }
    saveWords();
    closeWordModal();
    render();
  });

  fileInputEl.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    fileInputEl.value = '';
    if (!file) return;
    await handleExcelImport(file);
  });

  // Persistence
  function loadWords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveWords(skipCloud = false) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(words));
    if (!skipCloud && cloudConfig.dbUrl && cloudConfig.room) {
      pushToCloud();
    }
  }

  function loadCloudConfig() {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlDb = params.get('db');
      const urlRoom = params.get('room');
      if (urlDb && urlRoom) {
        const cfg = { dbUrl: urlDb.replace(/\/+$/, ''), room: urlRoom.trim() };
        localStorage.setItem(CLOUD_KEY, JSON.stringify(cfg));
        window.history.replaceState({}, document.title, window.location.pathname);
        return cfg;
      }
      const raw = localStorage.getItem(CLOUD_KEY);
      return raw ? JSON.parse(raw) : { dbUrl: '', room: '' };
    } catch {
      return { dbUrl: '', room: '' };
    }
  }

  function saveCloudConfig(dbUrl, room) {
    cloudConfig = {
      dbUrl: dbUrl.trim().replace(/\/+$/, ''),
      room: room.trim()
    };
    localStorage.setItem(CLOUD_KEY, JSON.stringify(cloudConfig));
  }

  function getCloudEndpoint() {
    if (!cloudConfig.dbUrl || !cloudConfig.room) return null;
    return `${cloudConfig.dbUrl}/kelimekarti/${encodeURIComponent(cloudConfig.room)}.json`;
  }

  async function pullFromCloud(showAlertOnFail = false) {
    const endpoint = getCloudEndpoint();
    if (!endpoint) return;
    try {
      syncStatusText = '☁️ Eşitleniyor...';
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        words = data;
        saveWords(true);
        syncStatusText = '☁️ Senkronize';
        render();
      } else if (data === null && words.length > 0) {
        await pushToCloud();
      } else {
        syncStatusText = '☁️ Senkronize';
      }
    } catch (err) {
      syncStatusText = '⚠️ Bulut hatası';
      if (showAlertOnFail) {
        alert('Bulut senkronizasyonu başarısız: ' + err.message);
      }
    }
  }

  async function pushToCloud() {
    const endpoint = getCloudEndpoint();
    if (!endpoint) return;
    try {
      syncStatusText = '☁️ Kaydediliyor...';
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(words)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      syncStatusText = '☁️ Senkronize';
    } catch {
      syncStatusText = '⚠️ Çevrimdışı (yerel kaydedildi)';
    }
  }

  function speakEnglish(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }

  // Modal
  function openWordModal(word = null) {
    document.getElementById('modalTitle').textContent = word ? 'Kelimeyi Düzenle' : 'Yeni Kelime Ekle';
    document.getElementById('editWordId').value = word ? word.id : '';
    document.getElementById('inputEn').value = word ? word.english : '';
    document.getElementById('inputTr').value = word ? word.turkish : '';
    document.getElementById('inputEx').value = word ? (word.example || '') : '';
    document.getElementById('inputCat').value = word ? (word.category || '') : '';
    modalEl.classList.remove('hidden');
    document.getElementById('inputEn').focus();
  }

  function closeWordModal() {
    modalEl.classList.add('hidden');
  }

  // Excel Import & Export
  async function handleExcelImport(file) {
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let rows = [];

      if (ext === 'csv' || ext === 'txt') {
        const text = await file.text();
        rows = parseCSV(text);
      } else if (typeof XLSX !== 'undefined') {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
      } else {
        alert('Excel (.xlsx) kütüphanesi yüklenemedi. İnternet bağlantısını kontrol edin veya .csv dosyası yükleyin.');
        return;
      }

      const existing = new Set(words.map((w) => `${w.english.toLowerCase()}::${w.turkish.toLowerCase()}`));
      let added = 0;
      let skipped = 0;
      const newItems = [];

      rows.forEach((row, index) => {
        const en = String(row[0] ?? '').trim();
        const tr = String(row[1] ?? '').trim();
        const ex = String(row[2] ?? '').trim();
        const cat = String(row[3] ?? '').trim();
        const status = String(row[4] ?? '').trim().toLowerCase();

        if (index === 0 && (['ingilizce', 'english', 'word', 'en'].includes(en.toLowerCase()) || ['türkçe', 'turkce', 'turkish', 'tr'].includes(tr.toLowerCase()))) {
          return;
        }
        if (!en || !tr) {
          skipped++;
          return;
        }
        const key = `${en.toLowerCase()}::${tr.toLowerCase()}`;
        if (existing.has(key)) {
          skipped++;
          return;
        }
        existing.add(key);
        newItems.push({
          id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
          english: en,
          turkish: tr,
          example: ex,
          category: cat,
          isLearned: ['öğrenildi', 'ogrenildi', 'learned', 'true', '1'].includes(status),
          createdAt: new Date().toISOString()
        });
        added++;
      });

      if (newItems.length > 0) {
        words.unshift(...newItems);
        saveWords();
      }
      alert(`İçe aktarma tamamlandı: ${added} yeni kelime eklendi.${skipped ? ` (${skipped} satır atlandı)` : ''}`);
      render();
    } catch (err) {
      alert('Dosya okunurken hata oluştu: ' + err.message);
    }
  }

  function exportExcel(list, filename, format = 'xlsx') {
    const dataRows = [
      ['İngilizce', 'Türkçe', 'Örnek Cümle', 'Kategori', 'Durum'],
      ...list.map((w) => [
        w.english,
        w.turkish,
        w.example || '',
        w.category || '',
        w.isLearned ? 'Öğrenildi' : 'Öğrenilecek'
      ])
    ];

    if (format === 'xlsx' && typeof XLSX !== 'undefined') {
      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      ws['!cols'] = [{ wch: 22 }, { wch: 24 }, { wch: 36 }, { wch: 16 }, { wch: 14 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Kelimeler');
      XLSX.writeFile(wb, `${filename}.xlsx`);
    } else {
      const csv = '\uFEFF' + dataRows.map((r) => r.map(escapeCSV).join(',')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filename}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  function escapeCSV(val) {
    const s = String(val ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function parseCSV(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (!lines.length) return [];
    const delim = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
    return lines.map((line) => {
      const out = [];
      let cur = '';
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === delim && !inQ) {
          out.push(cur); cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur);
      return out;
    });
  }

  // Render Router
  function render() {
    headerActionsEl.style.display = activeTab === 'words' ? 'flex' : 'none';
    if (activeTab === 'words') {
      pageTitleEl.textContent = 'Kelimelerim';
      renderWordsTab();
    } else if (activeTab === 'study') {
      pageTitleEl.textContent = 'Çalış & Quiz';
      renderStudyTab();
    } else {
      pageTitleEl.textContent = 'Excel Aktarım';
      renderExcelTab();
    }
  }

  // 1. Kelimelerim Sekmesi
  function renderWordsTab() {
    const total = words.length;
    const learned = words.filter((w) => w.isLearned).length;
    const toLearn = total - learned;

    const filtered = words.filter((w) => {
      if (filterMode === 'toLearn' && w.isLearned) return false;
      if (filterMode === 'learned' && !w.isLearned) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        w.english.toLowerCase().includes(q) ||
        w.turkish.toLowerCase().includes(q) ||
        (w.category || '').toLowerCase().includes(q)
      );
    });

    mainEl.innerHTML = `
      <div class="stats-row">
        <div class="stat-pill pill-lavender"><span class="num">${total}</span><span class="lbl">Toplam</span></div>
        <div class="stat-pill pill-peach"><span class="num">${toLearn}</span><span class="lbl">Öğrenilecek</span></div>
        <div class="stat-pill pill-mint"><span class="num">${learned}</span><span class="lbl">Öğrenildi</span></div>
      </div>
    `;

    if (total === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = `
        <div class="empty-icon">📖</div>
        <h2 style="margin:0 0 8px;">Henüz Kelime Eklenmedi</h2>
        <p style="color:var(--text-secondary); max-width:380px; margin:0 auto 22px;">
          Kendi İngilizce - Türkçe kelime listenizi manuel ekleyin veya Excel (.xlsx) dosyanızdan toplu aktarın.
        </p>
        <div style="display:flex; flex-direction:column; gap:10px; max-width:260px; margin:0 auto;">
          <button class="btn btn-lavender btn-full" id="emptyAddBtn">+ Manuel Kelime Ekle</button>
          <button class="btn btn-mint-soft btn-full" id="emptyImportBtn">📥 Excel'den İçe Aktar</button>
        </div>
      `;
      mainEl.appendChild(empty);
      document.getElementById('emptyAddBtn').onclick = () => openWordModal();
      document.getElementById('emptyImportBtn').onclick = () => fileInputEl.click();
      return;
    }

    const controls = document.createElement('div');
    controls.className = 'toolbar-controls';
    controls.innerHTML = `
      <input class="search-input" id="searchInput" type="search" placeholder="İngilizce veya Türkçe ara..." value="${escapeHtml(searchQuery)}" />
      <div class="segmented">
        <button data-f="all" class="${filterMode === 'all' ? 'active' : ''}">Tümü</button>
        <button data-f="toLearn" class="${filterMode === 'toLearn' ? 'active' : ''}">Öğrenilecek</button>
        <button data-f="learned" class="${filterMode === 'learned' ? 'active' : ''}">Öğrenildi</button>
      </div>
    `;
    mainEl.appendChild(controls);

    const searchEl = document.getElementById('searchInput');
    searchEl.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderWordListItems(filteredListContainer, getFilteredWords());
    });

    controls.querySelectorAll('.segmented button').forEach((b) => {
      b.addEventListener('click', () => {
        filterMode = b.dataset.f;
        renderWordsTab();
      });
    });

    const filteredListContainer = document.createElement('div');
    filteredListContainer.className = 'word-grid';
    mainEl.appendChild(filteredListContainer);
    renderWordListItems(filteredListContainer, filtered);
  }

  function getFilteredWords() {
    const q = searchQuery.trim().toLowerCase();
    return words.filter((w) => {
      if (filterMode === 'toLearn' && w.isLearned) return false;
      if (filterMode === 'learned' && !w.isLearned) return false;
      if (!q) return true;
      return (
        w.english.toLowerCase().includes(q) ||
        w.turkish.toLowerCase().includes(q) ||
        (w.category || '').toLowerCase().includes(q)
      );
    });
  }

  function renderWordListItems(container, list) {
    container.innerHTML = '';
    if (list.length === 0) {
      container.innerHTML = `<p style="text-align:center; color:var(--text-secondary); grid-column:1/-1; padding:24px;">Eşleşen kelime bulunamadı.</p>`;
      return;
    }

    list.forEach((w) => {
      const card = document.createElement('div');
      card.className = 'card word-card';
      card.innerHTML = `
        <button class="check-btn ${w.isLearned ? 'learned' : ''}" title="Öğrenildi işaretle">${w.isLearned ? '✓' : ''}</button>
        <div class="word-info">
          <div class="word-en-row">
            <span class="word-en">${escapeHtml(w.english)}</span>
            ${w.category ? `<span class="badge-cat">${escapeHtml(w.category)}</span>` : ''}
          </div>
          <div class="word-tr">${escapeHtml(w.turkish)}</div>
          ${w.example ? `<div class="word-ex">“${escapeHtml(w.example)}”</div>` : ''}
        </div>
        <div class="word-actions">
          <button class="icon-btn btn-lavender-soft" title="Sesli Dinle">🔊</button>
          <button class="icon-btn btn-rose-soft" title="Sil">🗑️</button>
        </div>
      `;

      card.querySelector('.check-btn').onclick = () => {
        w.isLearned = !w.isLearned;
        saveWords();
        renderWordsTab();
      };
      card.querySelector('.word-info').onclick = () => openWordModal(w);
      card.querySelector('.btn-lavender-soft').onclick = () => speakEnglish(w.english);
      card.querySelector('.btn-rose-soft').onclick = () => {
        words = words.filter((item) => item.id !== w.id);
        saveWords();
        renderWordsTab();
      };

      container.appendChild(card);
    });
  }

  // 2. Çalış & Quiz Sekmesi
  function renderStudyTab() {
    if (words.length === 0) {
      mainEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">✨</div>
          <h2>Çalışmak İçin Kelime Ekleyin</h2>
          <p style="color:var(--text-secondary);">Önce Kelimelerim sekmesinden veya Excel'den kelime ekleyin.</p>
        </div>
      `;
      return;
    }

    if (activeStudyMode === 'flashcard') return renderFlashcards();
    if (activeStudyMode === 'quiz') return renderMultipleChoice();
    if (activeStudyMode === 'match') return renderMatchingGame();

    const pool = getStudyPool();
    mainEl.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:12px;">
          <strong>Çalışma Yönü</strong>
          <div class="segmented" style="grid-template-columns:1fr 1fr; width:180px;">
            <button id="dirEnTr" class="${studyDirection === 'en-tr' ? 'active' : ''}">EN → TR</button>
            <button id="dirTrEn" class="${studyDirection === 'tr-en' ? 'active' : ''}">TR → EN</button>
          </div>
        </div>
        <label style="display:flex; justify-content:space-between; align-items:center; cursor:pointer; padding-top:10px; border-top:1px solid rgba(0,0,0,0.06);">
          <div>
            <strong>Öncelikle öğrenilecek kelimeler</strong>
            <div style="font-size:0.8rem; color:var(--text-secondary);">Aktif havuz: ${pool.length} kelime</div>
          </div>
          <input type="checkbox" id="chkOnlyUnlearned" ${onlyUnlearned ? 'checked' : ''} style="width:20px; height:20px; accent-color:var(--mint-accent);" />
        </label>
      </div>

      <div class="study-grid">
        <button class="card mode-card" id="startFlashcards">
          <div class="mode-icon" style="background:var(--lavender-bg); color:var(--lavender-accent);">🃏</div>
          <div>
            <div style="font-size:1.1rem; font-weight:800;">Arkalı Önlü Kartlar</div>
            <div style="font-size:0.85rem; color:var(--text-secondary); margin-top:4px;">Kartı çevirerek ezber yapın ve telaffuzu dinleyin.</div>
          </div>
        </button>

        <button class="card mode-card" id="startQuiz" ${words.length < 2 ? 'disabled' : ''}>
          <div class="mode-icon" style="background:var(--sky-bg); color:var(--sky-accent);">✅</div>
          <div>
            <div style="font-size:1.1rem; font-weight:800;">Çoktan Seçmeli Quiz</div>
            <div style="font-size:0.85rem; color:var(--text-secondary); margin-top:4px;">${words.length < 2 ? 'En az 2 kelime gerekli' : '4 şıklı sorularla kendinizi test edin.'}</div>
          </div>
        </button>

        <button class="card mode-card" id="startMatch" ${words.length < 2 ? 'disabled' : ''}>
          <div class="mode-icon" style="background:var(--peach-bg); color:var(--peach-accent);">🧩</div>
          <div>
            <div style="font-size:1.1rem; font-weight:800;">Eşleştirme Oyunu</div>
            <div style="font-size:0.85rem; color:var(--text-secondary); margin-top:4px;">${words.length < 2 ? 'En az 2 kelime gerekli' : 'İngilizce ve Türkçe eşlerini hızlıca bulun.'}</div>
          </div>
        </button>
      </div>
    `;

    document.getElementById('dirEnTr').onclick = () => { studyDirection = 'en-tr'; renderStudyTab(); };
    document.getElementById('dirTrEn').onclick = () => { studyDirection = 'tr-en'; renderStudyTab(); };
    document.getElementById('chkOnlyUnlearned').onchange = (e) => { onlyUnlearned = e.target.checked; renderStudyTab(); };
    document.getElementById('startFlashcards').onclick = () => { activeStudyMode = 'flashcard'; renderStudyTab(); };
    document.getElementById('startQuiz').onclick = () => { activeStudyMode = 'quiz'; renderStudyTab(); };
    document.getElementById('startMatch').onclick = () => { activeStudyMode = 'match'; renderStudyTab(); };
  }

  function getStudyPool() {
    const unlearned = words.filter((w) => !w.isLearned);
    if (onlyUnlearned && unlearned.length > 0) return shuffle([...unlearned]);
    return shuffle([...words]);
  }

  // Flashcards
  function renderFlashcards() {
    const deck = getStudyPool();
    let idx = 0;
    let flipped = false;
    let learnedCount = 0;
    let reviewCount = 0;

    function draw() {
      if (idx >= deck.length) {
        mainEl.innerHTML = `
          <div class="card empty-state">
            <div class="empty-icon" style="background:var(--mint-bg); color:var(--mint-accent);">🎉</div>
            <h2>Tur Tamamlandı!</h2>
            <p style="color:var(--text-secondary);">Öğrenilen: ${learnedCount} • Tekrar Edilecek: ${reviewCount}</p>
            <div style="display:flex; gap:10px; justify-content:center; margin-top:18px;">
              <button class="btn btn-lavender" id="fcRestart">Yeniden Başla</button>
              <button class="btn btn-neutral" id="fcBack">Geri Dön</button>
            </div>
          </div>
        `;
        document.getElementById('fcRestart').onclick = () => renderFlashcards();
        document.getElementById('fcBack').onclick = () => { activeStudyMode = null; renderStudyTab(); };
        return;
      }

      const w = deck[idx];
      const front = studyDirection === 'en-tr' ? w.english : w.turkish;
      const back = studyDirection === 'en-tr' ? w.turkish : w.english;
      const frontLbl = studyDirection === 'en-tr' ? 'İNGİLİZCE' : 'TÜRKÇE';
      const backLbl = studyDirection === 'en-tr' ? 'TÜRKÇE' : 'İNGİLİZCE';

      mainEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <button class="btn btn-neutral" id="fcExit">← Geri</button>
          <strong style="color:var(--lavender-accent);">${idx + 1} / ${deck.length}</strong>
        </div>

        <div class="flashcard-scene" id="fcScene">
          <div class="flashcard-inner ${flipped ? 'flipped' : ''}" id="fcInner">
            <div class="flashcard-face flashcard-front">
              <div style="display:flex; width:100%; justify-content:space-between; align-items:center;">
                <span class="badge-cat" style="background:#fff; color:var(--lavender-accent);">${frontLbl}</span>
                <button class="icon-btn" style="background:#fff;" id="fcSpeakFront">🔊</button>
              </div>
              <div class="flashcard-word">${escapeHtml(front)}</div>
              <div style="font-size:0.82rem; color:var(--text-secondary);">Çevirmek için dokunun</div>
            </div>
            <div class="flashcard-face flashcard-back">
              <div style="display:flex; width:100%; justify-content:space-between; align-items:center;">
                <span class="badge-cat" style="background:#fff; color:var(--mint-accent);">${backLbl}</span>
                <button class="icon-btn" style="background:#fff;" id="fcSpeakBack">🔊</button>
              </div>
              <div>
                <div class="flashcard-word">${escapeHtml(back)}</div>
                ${w.example ? `<div class="word-ex" style="margin-top:8px;">“${escapeHtml(w.example)}”</div>` : ''}
              </div>
              <div style="font-size:0.82rem; color:var(--mint-accent); font-weight:700;">${escapeHtml(w.english)}</div>
            </div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <button class="btn btn-peach-soft btn-full" id="fcReview">↺ Tekrar Et</button>
          <button class="btn btn-mint-soft btn-full" id="fcLearned">✓ Öğrendim</button>
        </div>
      `;

      document.getElementById('fcExit').onclick = () => { activeStudyMode = null; renderStudyTab(); };
      document.getElementById('fcScene').onclick = (e) => {
        if (e.target.closest('button')) return;
        flipped = !flipped;
        document.getElementById('fcInner').classList.toggle('flipped', flipped);
      };
      document.getElementById('fcSpeakFront').onclick = () => speakEnglish(w.english);
      document.getElementById('fcSpeakBack').onclick = () => speakEnglish(w.english);

      const nextCard = (learned) => {
        w.isLearned = learned;
        saveWords();
        if (learned) learnedCount++; else reviewCount++;
        idx++;
        flipped = false;
        draw();
      };
      document.getElementById('fcReview').onclick = () => nextCard(false);
      document.getElementById('fcLearned').onclick = () => nextCard(true);
    }
    draw();
  }

  // Çoktan Seçmeli Quiz
  function renderMultipleChoice() {
    const selected = getStudyPool().slice(0, 15);
    const questions = selected.map((target) => {
      const prompt = studyDirection === 'en-tr' ? target.english : target.turkish;
      const correct = studyDirection === 'en-tr' ? target.turkish : target.english;
      const distractors = shuffle(
        words
          .filter((w) => w.id !== target.id)
          .map((w) => (studyDirection === 'en-tr' ? w.turkish : w.english))
          .filter((t) => t !== correct)
      ).slice(0, 3);
      const options = shuffle(Array.from(new Set([correct, ...distractors])));
      return { word: target, prompt, correct, options };
    });

    let qIdx = 0;
    let score = 0;
    const wrongList = [];

    function draw() {
      if (qIdx >= questions.length) {
        mainEl.innerHTML = `
          <div class="card empty-state">
            <div class="empty-icon" style="background:var(--sky-bg); color:var(--sky-accent);">🏆</div>
            <h2>Quiz Tamamlandı!</h2>
            <p style="color:var(--mint-accent); font-weight:800; font-size:1.15rem;">${questions.length} soruda ${score} doğru</p>
            ${wrongList.length ? `
              <div style="text-align:left; margin-top:16px;">
                <strong style="color:var(--rose-accent);">Yanlış Yapılanlar:</strong>
                ${wrongList.map((w) => `<div style="background:var(--rose-bg); padding:10px 12px; border-radius:12px; margin-top:8px; display:flex; justify-content:space-between;"><strong>${escapeHtml(w.english)}</strong><span>${escapeHtml(w.turkish)}</span></div>`).join('')}
              </div>
            ` : ''}
            <div style="display:flex; gap:10px; justify-content:center; margin-top:20px;">
              <button class="btn btn-lavender" id="qRestart">Tekrar Çöz</button>
              <button class="btn btn-neutral" id="qBack">Geri Dön</button>
            </div>
          </div>
        `;
        document.getElementById('qRestart').onclick = () => renderMultipleChoice();
        document.getElementById('qBack').onclick = () => { activeStudyMode = null; renderStudyTab(); };
        return;
      }

      const q = questions[qIdx];
      let answered = false;

      mainEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <button class="btn btn-neutral" id="qExit">← Geri</button>
          <strong style="color:var(--sky-accent);">Soru ${qIdx + 1} / ${questions.length} • Doğru: ${score}</strong>
        </div>

        <div class="card" style="background:var(--sky-bg); text-align:center; padding:26px 18px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <span class="badge-cat" style="background:#fff;">${studyDirection === 'en-tr' ? 'İNGİLİZCE' : 'TÜRKÇE'}</span>
            <button class="icon-btn" style="background:#fff;" id="qSpeak">🔊</button>
          </div>
          <div style="font-size:1.8rem; font-weight:800;">${escapeHtml(q.prompt)}</div>
        </div>

        <div class="quiz-options" id="qOptions"></div>
        <button class="btn btn-lavender btn-full hidden" id="qNext" style="margin-top:16px;">${qIdx + 1 < questions.length ? 'Sonraki Soru' : 'Sonucu Gör'}</button>
      `;

      document.getElementById('qExit').onclick = () => { activeStudyMode = null; renderStudyTab(); };
      document.getElementById('qSpeak').onclick = () => speakEnglish(q.word.english);

      const optsEl = document.getElementById('qOptions');
      const nextBtn = document.getElementById('qNext');

      q.options.forEach((opt) => {
        const btn = document.createElement('button');
        btn.className = 'quiz-option';
        btn.textContent = opt;
        btn.onclick = () => {
          if (answered) return;
          answered = true;
          const isCorrect = opt === q.correct;
          if (isCorrect) score++;
          else wrongList.push(q.word);

          optsEl.querySelectorAll('.quiz-option').forEach((b) => {
            if (b.textContent === q.correct) b.classList.add('correct');
            else if (b === btn) b.classList.add('wrong');
          });
          nextBtn.classList.remove('hidden');
        };
        optsEl.appendChild(btn);
      });

      nextBtn.onclick = () => {
        qIdx++;
        draw();
      };
    }
    draw();
  }

  // Eşleştirme Oyunu
  function renderMatchingGame() {
    const roundWords = getStudyPool().slice(0, 5);
    const rightWords = shuffle([...roundWords]);
    let selectedLeft = null;
    let selectedRight = null;
    const matched = new Set();
    let moves = 0;
    let seconds = 0;
    let locked = false;

    const timer = setInterval(() => {
      if (activeStudyMode !== 'match') { clearInterval(timer); return; }
      seconds++;
      const tEl = document.getElementById('mTimer');
      if (tEl) tEl.textContent = `⏱️ ${seconds} sn`;
    }, 1000);

    function draw() {
      if (matched.size === roundWords.length) {
        clearInterval(timer);
        mainEl.innerHTML = `
          <div class="card empty-state">
            <div class="empty-icon" style="background:var(--peach-bg); color:var(--peach-accent);">🧩</div>
            <h2>Harika Eşleştirme!</h2>
            <p style="color:var(--text-secondary);">${seconds} saniyede, ${moves} hamle ile tamamladınız.</p>
            <div style="display:flex; gap:10px; justify-content:center; margin-top:18px;">
              <button class="btn btn-lavender" id="mRestart">Yeni Tur</button>
              <button class="btn btn-neutral" id="mBack">Geri Dön</button>
            </div>
          </div>
        `;
        document.getElementById('mRestart').onclick = () => renderMatchingGame();
        document.getElementById('mBack').onclick = () => { activeStudyMode = null; renderStudyTab(); };
        return;
      }

      mainEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <button class="btn btn-neutral" id="mExit">← Geri</button>
          <span class="badge-cat" id="mTimer" style="background:var(--peach-bg); color:var(--peach-accent); padding:6px 12px;">⏱️ ${seconds} sn</span>
          <span class="badge-cat" style="background:var(--lavender-bg); color:var(--lavender-accent); padding:6px 12px;">👆 ${moves} hamle</span>
        </div>
        <p style="text-align:center; font-size:0.85rem; color:var(--text-secondary); margin:6px 0 0;">Soldan İngilizce, sağdan Türkçe karşılığını seçin.</p>
        <div class="matching-grid">
          <div class="match-col" id="mLeft"></div>
          <div class="match-col" id="mRight"></div>
        </div>
      `;

      document.getElementById('mExit').onclick = () => { clearInterval(timer); activeStudyMode = null; renderStudyTab(); };

      const leftEl = document.getElementById('mLeft');
      const rightEl = document.getElementById('mRight');

      roundWords.forEach((w) => {
        const b = document.createElement('button');
        b.className = `match-card ${matched.has(w.id) ? 'matched' : selectedLeft === w.id ? 'selected' : ''}`;
        b.textContent = w.english;
        b.disabled = matched.has(w.id);
        b.onclick = () => {
          if (locked) return;
          selectedLeft = w.id;
          checkOrDraw();
        };
        leftEl.appendChild(b);
      });

      rightWords.forEach((w) => {
        const b = document.createElement('button');
        b.className = `match-card ${matched.has(w.id) ? 'matched' : selectedRight === w.id ? 'selected' : ''}`;
        b.textContent = w.turkish;
        b.disabled = matched.has(w.id);
        b.onclick = () => {
          if (locked) return;
          selectedRight = w.id;
          checkOrDraw();
        };
        rightEl.appendChild(b);
      });
    }

    function checkOrDraw() {
      if (selectedLeft && selectedRight) {
        moves++;
        if (selectedLeft === selectedRight) {
          matched.add(selectedLeft);
          selectedLeft = null;
          selectedRight = null;
          draw();
        } else {
          locked = true;
          draw();
          document.querySelectorAll('.match-card.selected').forEach((el) => el.classList.add('error'));
          setTimeout(() => {
            selectedLeft = null;
            selectedRight = null;
            locked = false;
            draw();
          }, 500);
        }
      } else {
        draw();
      }
    }

    draw();
  }

  // 3. Excel & Bulut Aktarım Sekmesi
  function renderExcelTab() {
    const toLearn = words.filter((w) => !w.isLearned);
    const hasCloud = Boolean(cloudConfig.dbUrl && cloudConfig.room);
    mainEl.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <h3 style="margin:0;">☁️ Bulut Senkronizasyon</h3>
          ${hasCloud ? `<span class="badge-cat" style="background:var(--mint-bg); color:var(--mint-accent);">${escapeHtml(syncStatusText || 'Aktif')}</span>` : ''}
        </div>
        <p style="font-size:0.86rem; color:var(--text-secondary); line-height:1.5; margin-top:8px;">
          iPhone, iPad ve bilgisayarınızda aynı kelime listesini otomatik görmek için ücretsiz <strong>Firebase Realtime Database</strong> adresinizi ve kişisel oda adınızı girin.
        </p>
        <div class="form-group">
          <label for="cloudDbInput">Firebase Realtime Database URL</label>
          <input class="form-control" id="cloudDbInput" type="url" placeholder="https://proje-adi-default-rtdb.europe-west1.firebasedatabase.app" value="${escapeHtml(cloudConfig.dbUrl)}" />
        </div>
        <div class="form-group">
          <label for="cloudRoomInput">Kişisel Senkron Kodu (Oda Adı)</label>
          <input class="form-control" id="cloudRoomInput" type="text" placeholder="Örn: ferdi-kelimeler-2026" value="${escapeHtml(cloudConfig.room)}" />
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button class="btn btn-lavender" style="flex:1;" id="btnSaveCloud">Kaydet & Eşitle</button>
          ${hasCloud ? `<button class="btn btn-sky-soft" id="btnCopySyncLink">🔗 Kurulum Linki Kopyala</button>` : ''}
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <h3 style="margin-top:0;">📥 Excel'den Kelime Yükle</h3>
        <p style="font-size:0.88rem; color:var(--text-secondary); line-height:1.5;">
          Dosyanızda <strong>1. sütun İngilizce</strong>, <strong>2. sütun Türkçe</strong> olmalıdır. İsteğe bağlı olarak 3. sütuna Örnek Cümle, 4. sütuna Kategori yazabilirsiniz.
        </p>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button class="btn btn-mint" style="flex:1;" id="exImportBtn">Dosya Seç (.xlsx / .csv)</button>
          <button class="btn btn-mint-soft" id="exTemplateBtn">Şablon İndir (.xlsx)</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <h3 style="margin-top:0;">📤 Excel'e Dışa Aktar</h3>
        <p style="font-size:0.88rem; color:var(--text-secondary);">Toplam ${words.length} kelimenizi yedekleyin veya paylaşın.</p>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <button class="btn btn-lavender btn-full" id="exExportAll" ${words.length === 0 ? 'disabled' : ''}>Tüm Kelimeleri İndir (.xlsx)</button>
          <button class="btn btn-peach-soft btn-full" id="exExportUnlearned" ${toLearn.length === 0 ? 'disabled' : ''}>Sadece Öğrenilecekleri İndir (.xlsx)</button>
          <button class="btn btn-sky-soft btn-full" id="exExportCSV" ${words.length === 0 ? 'disabled' : ''}>CSV Olarak İndir (.csv)</button>
        </div>
      </div>

      ${words.length > 0 ? `
        <div class="card">
          <h3 style="margin-top:0;">🗑️ Veri Yönetimi</h3>
          <button class="btn btn-rose-soft btn-full" id="exClearAll">Tüm Kelimeleri Sil</button>
        </div>
      ` : ''}
    `;

    document.getElementById('btnSaveCloud').onclick = async () => {
      const dbUrl = document.getElementById('cloudDbInput').value;
      const room = document.getElementById('cloudRoomInput').value;
      if (!dbUrl.trim() || !room.trim()) {
        alert('Lütfen hem Firebase URL hem de Kişisel Senkron Kodu girin.');
        return;
      }
      saveCloudConfig(dbUrl, room);
      await pullFromCloud(true);
      renderExcelTab();
    };
    const copyLinkBtn = document.getElementById('btnCopySyncLink');
    if (copyLinkBtn) {
      copyLinkBtn.onclick = async () => {
        const base = `${window.location.origin}${window.location.pathname}`;
        const link = `${base}?db=${encodeURIComponent(cloudConfig.dbUrl)}&room=${encodeURIComponent(cloudConfig.room)}`;
        try {
          await navigator.clipboard.writeText(link);
          alert('Kurulum linki kopyalandı! Bu linki iPhone/iPad Safari ile açtığınızda senkronizasyon otomatik kurulur.');
        } catch {
          prompt('Bu linki kopyalayıp iPhone/iPad Safari ile açın:', link);
        }
      };
    }

    document.getElementById('exImportBtn').onclick = () => fileInputEl.click();
    document.getElementById('exTemplateBtn').onclick = () => exportExcel([], 'KelimeKarti_Sablon', 'xlsx');
    document.getElementById('exExportAll').onclick = () => exportExcel(words, 'KelimeKarti_Tum_Kelimeler', 'xlsx');
    document.getElementById('exExportUnlearned').onclick = () => exportExcel(toLearn, 'KelimeKarti_Ogrenilecekler', 'xlsx');
    document.getElementById('exExportCSV').onclick = () => exportExcel(words, 'KelimeKarti_Tum_Kelimeler', 'csv');
    const clearBtn = document.getElementById('exClearAll');
    if (clearBtn) {
      clearBtn.onclick = () => {
        if (confirm('Tüm kelimeler silinsin mi? Bu işlem geri alınamaz.')) {
          words = [];
          saveWords();
          renderExcelTab();
        }
      };
    }
  }

  // Utils
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  render();
  if (cloudConfig.dbUrl && cloudConfig.room) {
    pullFromCloud(false);
  }
})();
