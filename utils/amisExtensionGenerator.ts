import JSZip from 'jszip';

export const AMIS_EXTENSION_VERSION = '1.1.0';
export const AMIS_VOUCHER_URL = 'https://actapp.misa.vn/app/SA/SAVoucher';

export interface AmisVoucherLinePayload {
  itemCode: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  vatRate: string;
  projectCode: string;
  projectName?: string;
}

export interface AmisVoucherPayload {
  customerCode: string;
  customerName: string;
  billCode: string;
  projectCode: string;
  projectName?: string;
  description: string;
  voucherDate?: string; // DD/MM/YYYY optional
  topNote?: string;
  bottomNotes: string[];
  items: AmisVoucherLinePayload[];
  expectedTotal: number;
  autoClickAdd: boolean;
  clearExistingRows: boolean;
}

const MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "Kimberry → MISA AMIS Auto-Fill",
  "version": "${AMIS_EXTENSION_VERSION}",
  "description": "Tự động lấy dữ liệu từ Debit Note (Kimberry) và điền vào Chứng từ bán hàng trên MISA AMIS Kế toán (actapp.misa.vn).",
  "permissions": [
    "tabs",
    "storage",
    "scripting"
  ],
  "host_permissions": [
    "https://actapp.misa.vn/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "action": {
    "default_title": "Kimberry → MISA AMIS Auto-Fill",
    "default_popup": "popup.html"
  },
  "content_scripts": [
    {
      "matches": [
        "https://actapp.misa.vn/*"
      ],
      "js": [
        "amis_filler.js"
      ],
      "run_at": "document_idle"
    },
    {
      "matches": [
        "<all_urls>"
      ],
      "exclude_matches": [
        "https://actapp.misa.vn/*"
      ],
      "js": [
        "bridge.js"
      ],
      "run_at": "document_idle"
    }
  ]
}
`;

const BACKGROUND_JS = `const AMIS_ORIGIN = 'https://actapp.misa.vn';
const AMIS_VOUCHER_URL = 'https://actapp.misa.vn/app/SA/SAVoucher';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForTabComplete(tabId, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab && tab.status === 'complete') {
        await sleep(1200);
        return true;
      }
    } catch {
      return false;
    }
    await sleep(300);
  }
  return false;
}

async function sendFillToTab(tabId, payload) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, {
        type: 'AMIS_EXECUTE_FILL',
        payload
      });
      if (res && res.ok) return res;
    } catch {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['amis_filler.js']
        });
      } catch {}
    }
    await sleep(600);
  }
  return { ok: false, error: 'Không kết nối được với tab MISA AMIS. Hãy tải lại (F5) tab AMIS rồi thử lại.' };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === 'KIMBERRY_SEND_TO_AMIS') {
    (async () => {
      try {
        const payload = message.payload;
        await chrome.storage.local.set({
          lastAmisPayload: payload,
          lastAmisPayloadAt: Date.now()
        });

        const amisTabs = await chrome.tabs.query({ url: AMIS_ORIGIN + '/*' });
        let targetTab =
          amisTabs.find((t) => (t.url || '').includes('/SA/SAVoucher')) ||
          amisTabs.find((t) => t.active) ||
          amisTabs[0];

        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: AMIS_VOUCHER_URL, active: true });
          await waitForTabComplete(targetTab.id);
        } else {
          if (targetTab.windowId !== undefined) {
            await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
          }
          await chrome.tabs.update(targetTab.id, { active: true });
          await sleep(300);
        }

        const result = await sendFillToTab(targetTab.id, payload);
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === 'POPUP_REPLAY_LAST') {
    (async () => {
      const data = await chrome.storage.local.get(['lastAmisPayload']);
      if (!data.lastAmisPayload) {
        sendResponse({ ok: false, error: 'Chưa có dữ liệu Debit Note nào được gửi.' });
        return;
      }
      const amisTabs = await chrome.tabs.query({ url: AMIS_ORIGIN + '/*' });
      const targetTab =
        amisTabs.find((t) => (t.url || '').includes('/SA/SAVoucher')) ||
        amisTabs[0];
      if (!targetTab) {
        sendResponse({ ok: false, error: 'Chưa mở tab MISA AMIS (actapp.misa.vn).' });
        return;
      }
      await chrome.tabs.update(targetTab.id, { active: true });
      const res = await sendFillToTab(targetTab.id, data.lastAmisPayload);
      sendResponse(res);
    })();
    return true;
  }
});
`;

const BRIDGE_JS = `(() => {
  const EXT_VERSION = '${AMIS_EXTENSION_VERSION}';
  window.document.documentElement.setAttribute('data-kimberry-amis-ext', EXT_VERSION);

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;

    if (event.data.type === 'KIMBERRY_AMIS_PING') {
      window.postMessage(
        {
          type: 'KIMBERRY_AMIS_PONG',
          version: EXT_VERSION
        },
        '*'
      );
      return;
    }

    if (event.data.type === 'KIMBERRY_AMIS_FILL') {
      const requestId = event.data.requestId || '';
      try {
        chrome.runtime.sendMessage(
          {
            type: 'KIMBERRY_SEND_TO_AMIS',
            payload: event.data.payload
          },
          (response) => {
            const runtimeErr = chrome.runtime.lastError;
            window.postMessage(
              {
                type: 'KIMBERRY_AMIS_FILL_RESULT',
                requestId,
                ok: !runtimeErr && Boolean(response && response.ok),
                error: runtimeErr
                  ? runtimeErr.message
                  : response && response.error
                    ? response.error
                    : undefined
              },
              '*'
            );
          }
        );
      } catch (err) {
        window.postMessage(
          {
            type: 'KIMBERRY_AMIS_FILL_RESULT',
            requestId,
            ok: false,
            error: err && err.message ? err.message : 'Lỗi kết nối Extension.'
          },
          '*'
        );
      }
    }
  });
})();
`;

const AMIS_FILLER_JS = `(() => {
  if (window.__KIMBERRY_AMIS_FILLER_LOADED__) return;
  window.__KIMBERRY_AMIS_FILLER_LOADED__ = true;

  let stopRequested = false;
  let isRunning = false;
  let lastPayload = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function normalizeText(str) {
    return String(str || '')
      .replace(/\\u00a0/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  // ==================== FLOATING STATUS HUD ====================
  function ensureHud() {
    let hud = document.getElementById('kb-amis-hud');
    if (hud) return hud;
    hud = document.createElement('div');
    hud.id = 'kb-amis-hud';
    hud.style.cssText = [
      'position:fixed',
      'right:18px',
      'bottom:18px',
      'z-index:2147483647',
      'width:340px',
      'max-width:calc(100vw - 24px)',
      'background:#0f172a',
      'color:#f8fafc',
      'border-radius:14px',
      'padding:14px 16px',
      'box-shadow:0 18px 40px rgba(15,23,42,0.38)',
      'border:1px solid rgba(56,189,248,0.35)',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'font-size:13px',
      'line-height:1.45'
    ].join(';');
    hud.innerHTML = \`
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;font-weight:700;color:#38bdf8;">
          <span style="display:inline-block;width:9px;height:9px;border-radius:999px;background:#22c55e;"></span>
          <span>Kimberry → AMIS Auto-Fill</span>
        </div>
        <button id="kb-hud-close" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px;">×</button>
      </div>
      <div id="kb-hud-status" style="color:#e2e8f0;font-weight:500;margin-bottom:8px;">Sẵn sàng điền chứng từ...</div>
      <div style="height:6px;background:#1e293b;border-radius:999px;overflow:hidden;margin-bottom:10px;">
        <div id="kb-hud-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#14b8a6,#38bdf8);transition:width 0.25s ease;"></div>
      </div>
      <div id="kb-hud-meta" style="font-size:11px;color:#94a3b8;margin-bottom:10px;"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button id="kb-hud-stop" style="display:none;background:#ef4444;color:#fff;border:none;border-radius:8px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;">Dừng ngay</button>
        <button id="kb-hud-retry" style="display:none;background:#0d9488;color:#fff;border:none;border-radius:8px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;">Điền lại</button>
      </div>
    \`;
    document.body.appendChild(hud);
    hud.querySelector('#kb-hud-close').addEventListener('click', () => {
      stopRequested = true;
      hud.remove();
    });
    hud.querySelector('#kb-hud-stop').addEventListener('click', () => {
      stopRequested = true;
      updateHud('Đã yêu cầu dừng giữa chừng.', 100, '', false);
    });
    hud.querySelector('#kb-hud-retry').addEventListener('click', () => {
      if (lastPayload && !isRunning) {
        runFillWorkflow(lastPayload);
      }
    });
    return hud;
  }

  function updateHud(statusText, percent, metaText = '', running = true) {
    const hud = ensureHud();
    const st = hud.querySelector('#kb-hud-status');
    const bar = hud.querySelector('#kb-hud-bar');
    const meta = hud.querySelector('#kb-hud-meta');
    const stopBtn = hud.querySelector('#kb-hud-stop');
    const retryBtn = hud.querySelector('#kb-hud-retry');
    if (st) st.textContent = statusText;
    if (bar && typeof percent === 'number') bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    if (meta && metaText !== undefined) meta.textContent = metaText;
    if (stopBtn) stopBtn.style.display = running ? 'inline-block' : 'none';
    if (retryBtn) retryBtn.style.display = !running && lastPayload ? 'inline-block' : 'none';
  }

  // ==================== LOW-LEVEL INPUT / EVENT HELPERS ====================
  function setNativeValue(el, value) {
    const strVal = value === null || value === undefined ? '' : String(value);
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, strVal);
    } else {
      el.value = strVal;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pressKey(el, key, code, keyCode) {
    const opts = { key, code: code || key, keyCode: keyCode || 0, which: keyCode || 0, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', opts));
    el.dispatchEvent(new KeyboardEvent('keypress', opts));
    el.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  function clickElement(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    el.click();
  }

  async function typeAndCommitText(inputEl, text) {
    if (!inputEl) return false;
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(80);
    setNativeValue(inputEl, '');
    await sleep(40);
    setNativeValue(inputEl, text);
    await sleep(100);
    pressKey(inputEl, 'Enter', 'Enter', 13);
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(100);
    return true;
  }

  function findOpenDropdownItems() {
    const selectors = [
      '.combo-dropdown-panel tr',
      '.combo-dropdown-panel .combobox-item',
      '.ms-combo-dropdown tr',
      '.ms-combo-dropdown .combobox-item',
      '.ms-dropdown-item',
      '.dropdown-body-container tr',
      '.dropdown-table tbody tr',
      '.combobox-item',
      '[role="listbox"] [role="option"]',
      '.el-select-dropdown:not([style*="display: none"]) .el-select-dropdown__item'
    ];
    const items = [];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (isVisible(node)) {
          // Ignore table header rows
          if (node.tagName === 'TR' && node.querySelector('th')) continue;
          const txt = normalizeText(node.innerText || node.textContent);
          if (
            !txt ||
            txt.includes('không có dữ liệu') ||
            txt.includes('không tìm thấy') ||
            txt.includes('thêm mới') ||
            txt.includes('tìm nhanh')
          ) {
            continue;
          }
          items.push(node);
        }
      }
    }
    return items;
  }

  function hasNoDataInDropdown() {
    const nodes = document.querySelectorAll('.combo-dropdown-panel, .ms-combo-dropdown, .dropdown-body-container, [role="listbox"], .no-data, .empty-data');
    for (const node of nodes) {
      if (!isVisible(node)) continue;
      const txt = normalizeText(node.innerText || node.textContent);
      if (txt.includes('không có dữ liệu') || txt.includes('không tìm thấy')) {
        return true;
      }
    }
    return false;
  }

  function findAddNewF9Button() {
    const containers = Array.from(
      document.querySelectorAll('.combo-dropdown-panel, .ms-combo-dropdown, .dropdown-footer, .ms-combo-footer, [class*="dropdown"]')
    ).filter(isVisible);

    const searchIn = (root) => {
      const nodes = Array.from(root.querySelectorAll('button, [role="button"], a, div, span')).filter(isVisible);
      // Prefer innermost leaf/button matching "thêm mới (f9)"
      const matches = nodes.filter((el) => {
        if (el.children.length > 3) return false;
        const txt = normalizeText(el.innerText || el.textContent);
        return txt.includes('thêm mới (f9)') || txt === '+ thêm mới (f9)' || txt === 'thêm mới';
      });
      if (matches.length > 0) {
        matches.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        return matches[0];
      }
      return null;
    };

    for (const c of containers) {
      const found = searchIn(c);
      if (found) return found;
    }
    return searchIn(document);
  }

  function findProjectCreateModal() {
    const markerNodes = Array.from(document.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = normalizeText(el.textContent);
      return t === 'hạng mục công trình';
    });
    for (const marker of markerNodes) {
      let cur = marker.parentElement;
      for (let depth = 0; depth < 12 && cur && cur !== document.body; depth++) {
        const saveBtn = findButtonByText(['cất'], cur);
        const inputs = Array.from(cur.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])'))
          .filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);
        if (saveBtn && inputs.length >= 2) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  async function selectFromCombobox(inputEl, searchValue, waitMs = 600) {
    if (!inputEl || !searchValue) return false;
    const targetNorm = normalizeText(searchValue);
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(120);
    setNativeValue(inputEl, '');
    await sleep(60);
    setNativeValue(inputEl, String(searchValue));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    await sleep(waitMs);

    // Wait briefly for dropdown items to render
    let items = [];
    for (let i = 0; i < 6; i++) {
      items = findOpenDropdownItems();
      if (items.length > 0) break;
      if (hasNoDataInDropdown()) break;
      await sleep(180);
    }

    if (items.length > 0) {
      // 1) Exact first-cell or exact text match
      let best = items.find((item) => {
        const firstCell = item.querySelector('td');
        if (firstCell && normalizeText(firstCell.textContent) === targetNorm) return true;
        return normalizeText(item.innerText || item.textContent) === targetNorm;
      });
      // 2) Starts-with match
      if (!best) {
        best = items.find((item) => {
          const firstCell = item.querySelector('td');
          const txt = normalizeText(firstCell ? firstCell.textContent : item.innerText);
          return txt.startsWith(targetNorm) || txt.includes(targetNorm);
        });
      }
      // 3) Fallback to first visible suggestion
      if (!best) best = items[0];

      clickElement(best);
      await sleep(220);
      return true;
    }

    // Fallback: Enter + Tab lets MISA auto-pick top suggestion
    pressKey(inputEl, 'Enter', 'Enter', 13);
    await sleep(140);
    pressKey(inputEl, 'Tab', 'Tab', 9);
    await sleep(160);
    return true;
  }

  async function selectOrCreateProject(row, colIndex, projectCode, projectName, totalText) {
    if (!projectCode) return false;
    const inputEl = await activateCellInput(row, colIndex);
    if (!inputEl) return false;

    const targetNorm = normalizeText(projectCode);
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(120);
    setNativeValue(inputEl, '');
    await sleep(60);
    setNativeValue(inputEl, String(projectCode));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    await sleep(650);

    let items = [];
    for (let i = 0; i < 7; i++) {
      items = findOpenDropdownItems();
      if (items.length > 0) break;
      if (hasNoDataInDropdown() && i >= 2) break;
      await sleep(200);
    }

    // Check if an actual matching project exists in the dropdown
    const matched = items.find((item) => {
      const firstCell = item.querySelector('td');
      const txt = normalizeText(firstCell ? firstCell.textContent : item.innerText);
      return txt === targetNorm || txt.startsWith(targetNorm) || txt.includes(targetNorm);
    });

    if (matched) {
      clickElement(matched);
      await sleep(220);
      return true;
    }

    // Project NOT found -> Click "+ Thêm mới (F9)"
    updateHud('Chưa có Công trình ' + projectCode + ' → Đang bấm + Thêm mới (F9)...', undefined, totalText, true);

    const addNewBtn = findAddNewF9Button();
    if (addNewBtn) {
      clickElement(addNewBtn);
    } else {
      pressKey(inputEl, 'F9', 'F9', 120);
    }

    let modal = null;
    for (let i = 0; i < 15; i++) {
      if (stopRequested) return false;
      await sleep(300);
      modal = findProjectCreateModal();
      if (modal) break;
      if (i === 2) {
        pressKey(inputEl, 'F9', 'F9', 120);
      }
    }

    if (!modal) {
      // Fallback: commit typed text
      pressKey(inputEl, 'Enter', 'Enter', 13);
      await sleep(160);
      return false;
    }

    const cleanName = (projectName || projectCode).trim();
    updateHud('Đang tạo Công trình mới: Mã = ' + projectCode + ', Tên = ' + cleanName + '...', undefined, totalText, true);
    await sleep(250);

    const modalInputs = Array.from(modal.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])'))
      .filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);

    const codeField = findInputByLabel('Mã', modal) || modalInputs[0];
    const nameField = findInputByLabel('Tên', modal) || modalInputs[1];

    if (codeField) {
      await typeAndCommitText(codeField, String(projectCode));
    }
    if (nameField) {
      await typeAndCommitText(nameField, cleanName);
    }

    await sleep(300);
    const saveBtn = findButtonByText(['cất'], modal);
    if (saveBtn) {
      clickElement(saveBtn);
    }

    // Wait for modal to close after saving
    for (let i = 0; i < 20; i++) {
      if (stopRequested) return false;
      await sleep(300);
      if (!findProjectCreateModal()) break;
    }
    await sleep(500);

    // Ensure the project is selected in the row cell
    const cell = row.querySelectorAll('td')[colIndex];
    const cellText = normalizeText(cell ? (cell.innerText || cell.querySelector('input')?.value || '') : '');
    if (!cellText.includes(targetNorm)) {
      const retryInput = await activateCellInput(row, colIndex);
      if (retryInput) {
        await selectFromCombobox(retryInput, projectCode, 500);
      }
    }
    return true;
  }

  // ==================== AMIS DOM LOCATORS ====================
  function findButtonByText(exactTexts, root = document) {
    const targets = exactTexts.map((t) => normalizeText(t).replace(/^\\+\\s*/, ''));
    const candidates = Array.from(root.querySelectorAll('button, [role="button"], .ms-button, .btn, [class*="btn"]'));
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const rawTxt = normalizeText(el.innerText || el.textContent);
      const cleanTxt = rawTxt.replace(/^\\+\\s*/, '');
      if (targets.includes(rawTxt) || targets.includes(cleanTxt)) {
        return el;
      }
    }
    return null;
  }

  function isVoucherFormOpen() {
    const headers = Array.from(document.querySelectorAll('h1, h2, h3, .title, .header-title, .popup-title, div, span'));
    const hasTitle = headers.some((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = normalizeText(el.textContent);
      return t.startsWith('chứng từ bán hàng');
    });
    if (hasTitle) return true;
    return Boolean(findItemsTable());
  }

  function findInputByLabel(labelText, root = document) {
    const target = normalizeText(labelText).replace(/\\*$/g, '').trim();
    const allNodes = Array.from(root.querySelectorAll('label, .label, .ms-input-title, .title-input, span, div'));
    const labelEl = allNodes.find((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = normalizeText(el.textContent).replace(/\\*$/g, '').trim();
      return t === target;
    });

    if (!labelEl) return null;

    // 1) Look inside ancestor container (up to 3 levels)
    let parent = labelEl.parentElement;
    for (let depth = 0; depth < 3 && parent && parent !== root.parentElement; depth++) {
      const inputs = Array.from(parent.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea'))
        .filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);
      if (inputs.length === 1) return inputs[0];
      if (inputs.length > 1) {
        const lRect = labelEl.getBoundingClientRect();
        inputs.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const da = Math.abs(ra.top - lRect.bottom) + Math.abs(ra.left - lRect.left);
          const db = Math.abs(rb.top - lRect.bottom) + Math.abs(rb.left - lRect.left);
          return da - db;
        });
        return inputs[0];
      }
      parent = parent.parentElement;
    }

    // 2) Geometric fallback: nearest visible input right below the label
    const lRect = labelEl.getBoundingClientRect();
    const allInputs = Array.from(root.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea'))
      .filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);

    let best = null;
    let bestScore = Infinity;
    for (const inp of allInputs) {
      const r = inp.getBoundingClientRect();
      const dy = r.top - lRect.bottom;
      const dx = Math.abs(r.left - lRect.left);
      if (dy >= -8 && dy <= 55 && dx <= 120) {
        const score = dy * 2 + dx;
        if (score < bestScore) {
          bestScore = score;
          best = inp;
        }
      }
    }
    return best;
  }

  function findItemsTable() {
    const tables = Array.from(document.querySelectorAll('table')).filter(isVisible);
    for (const table of tables) {
      const ths = Array.from(table.querySelectorAll('thead th, tr th')).map((th) => normalizeText(th.innerText || th.textContent));
      if (ths.some((t) => t.includes('mã hàng')) && ths.some((t) => t.includes('tên hàng') || t.includes('đơn giá'))) {
        return table;
      }
    }
    return null;
  }

  function getColumnMap(table) {
    const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
    if (!headerRow) return {};
    const ths = Array.from(headerRow.querySelectorAll('th'));
    const map = {};
    ths.forEach((th, idx) => {
      const t = normalizeText(th.innerText || th.textContent);
      if (t.includes('mã hàng')) map.itemCode = idx;
      else if (t === 'tên hàng' || t.startsWith('tên hàng')) map.itemName = idx;
      else if (t === 'đvt' || t.includes('đơn vị tính')) map.unit = idx;
      else if (t.includes('số lượng')) map.quantity = idx;
      else if (t.includes('đơn giá')) map.unitPrice = idx;
      else if (t.includes('% thuế') || t.includes('thuế gtgt') && t.includes('%')) map.vatRate = idx;
      else if (t === 'công trình') map.projectCode = idx;
    });
    return map;
  }

  function getDataRows(table) {
    const tbody = table.querySelector('tbody');
    if (!tbody) return [];
    return Array.from(tbody.querySelectorAll('tr')).filter((tr) => {
      if (!isVisible(tr)) return false;
      const txt = normalizeText(tr.innerText);
      if (txt.startsWith('tổng') || tr.classList.contains('tr-summary') || tr.classList.contains('summary-row')) {
        return false;
      }
      return tr.querySelectorAll('td').length >= 3;
    });
  }

  async function activateCellInput(row, colIndex) {
    if (colIndex === undefined || colIndex < 0) return null;
    const tds = row.querySelectorAll('td');
    const cell = tds[colIndex];
    if (!cell) return null;

    cell.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    await sleep(60);
    clickElement(cell);
    await sleep(140);

    let input = cell.querySelector('input:not([type="hidden"]), textarea');
    if (!input) {
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await sleep(160);
      input = cell.querySelector('input:not([type="hidden"]), textarea');
    }
    if (!input && document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
      input = document.activeElement;
    }
    return input;
  }

  async function confirmPopupIfPresent() {
    await sleep(220);
    const confirmBtn = findButtonByText(['có', 'đồng ý', 'xác nhận', 'ok']);
    if (confirmBtn) {
      clickElement(confirmBtn);
      await sleep(260);
    }
  }

  // ==================== MAIN FILL WORKFLOW ====================
  async function runFillWorkflow(payload) {
    if (isRunning) return;
    isRunning = true;
    stopRequested = false;
    lastPayload = payload;

    const totalText = payload.expectedTotal
      ? 'Tổng dự kiến Debit Note: ' + Number(payload.expectedTotal).toLocaleString('vi-VN') + ' VND'
      : '';

    try {
      updateHud('Đang kiểm tra màn hình MISA AMIS...', 5, totalText, true);

      // Step 1: Open Add Voucher form if not open
      if (!isVoucherFormOpen()) {
        if (payload.autoClickAdd) {
          updateHud('Đang bấm nút "Thêm" để mở Chứng từ bán hàng...', 12, totalText, true);
          const addBtn = findButtonByText(['thêm']);
          if (!addBtn) {
            updateHud('Không tìm thấy nút "Thêm". Hãy mở trang Bán hàng (SAVoucher) hoặc tự bấm Thêm rồi bấm "Điền lại".', 100, totalText, false);
            return;
          }
          clickElement(addBtn);
          let opened = false;
          for (let i = 0; i < 30; i++) {
            if (stopRequested) return;
            await sleep(400);
            if (isVoucherFormOpen()) {
              opened = true;
              break;
            }
          }
          if (!opened) {
            updateHud('Chờ form Chứng từ bán hàng quá lâu. Hãy mở form rồi bấm "Điền lại".', 100, totalText, false);
            return;
          }
          await sleep(700);
        } else {
          updateHud('Vui lòng bấm "Thêm" mở Chứng từ bán hàng rồi bấm "Điền lại".', 100, totalText, false);
          return;
        }
      }

      if (stopRequested) return;

      // Step 2: Fill Mã khách hàng FIRST (AMIS auto-populates Tên KH, Địa chỉ, MST, Diễn giải)
      if (payload.customerCode) {
        updateHud('Đang chọn Mã khách hàng: ' + payload.customerCode + '...', 22, totalText, true);
        const custInput = findInputByLabel('Mã khách hàng');
        if (custInput) {
          await selectFromCombobox(custInput, payload.customerCode, 650);
          await sleep(850); // Wait for AMIS to auto-fill customer details & default Diễn giải
        }
      }

      if (stopRequested) return;

      // Step 3: Fill Diễn giải AFTER customer selection so AMIS does not overwrite it
      if (payload.description) {
        updateHud('Đang điền Diễn giải...', 32, totalText, true);
        const descInput = findInputByLabel('Diễn giải');
        if (descInput) {
          await typeAndCommitText(descInput, payload.description);
        }
      }

      // Step 4: Optional Voucher Date override
      if (payload.voucherDate) {
        updateHud('Đang cập nhật Ngày chứng từ: ' + payload.voucherDate + '...', 38, totalText, true);
        const accountingDateInput = findInputByLabel('Ngày hạch toán');
        if (accountingDateInput) await typeAndCommitText(accountingDateInput, payload.voucherDate);
        const voucherDateInput = findInputByLabel('Ngày chứng từ');
        if (voucherDateInput) await typeAndCommitText(voucherDateInput, payload.voucherDate);
      }

      if (stopRequested) return;

      // Step 5: Locate Hàng tiền table
      const table = findItemsTable();
      if (!table) {
        updateHud('Không tìm thấy bảng Hàng tiền trên form AMIS.', 100, totalText, false);
        return;
      }

      // Clear default blank row(s) so B/L note appears cleanly at row 1
      if (payload.clearExistingRows) {
        const clearBtn = findButtonByText(['xóa hết dòng']);
        if (clearBtn) {
          updateHud('Đang dọn trống bảng Hàng tiền...', 42, totalText, true);
          clickElement(clearBtn);
          await confirmPopupIfPresent();
          await sleep(250);
        }
      }

      const colMap = getColumnMap(table);
      const addNoteBtn = () => findButtonByText(['thêm ghi chú', '+ thêm ghi chú']);
      const addRowBtn = () => findButtonByText(['+ thêm dòng', 'thêm dòng']);

      async function insertNoteRow(noteText) {
        const btn = addNoteBtn();
        if (!btn) return false;
        const prevCount = getDataRows(table).length;
        clickElement(btn);
        await sleep(360);

        // AMIS automatically focuses the note input in the "Tên hàng" column right after clicking "Thêm ghi chú"
        let activeInput = null;
        if (
          document.activeElement &&
          (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') &&
          table.contains(document.activeElement)
        ) {
          activeInput = document.activeElement;
        }

        if (!activeInput) {
          const rows = getDataRows(table);
          const noteRow = rows.length > prevCount ? rows[rows.length - 1] : rows[rows.length - 1] || rows[0];
          if (noteRow) {
            activeInput = await activateCellInput(noteRow, colMap.itemName ?? 2);
          }
        }

        if (activeInput) {
          await typeAndCommitText(activeInput, noteText);
          await sleep(160);
          return true;
        }
        return false;
      }

      // Step 6: Top Note (B/L: ...) -> Click "Thêm ghi chú" first, then fill content
      if (payload.topNote) {
        if (stopRequested) return;
        updateHud('Đang bấm "Thêm ghi chú" và điền: ' + payload.topNote, 48, totalText, true);
        await insertNoteRow(payload.topNote);
      }

      // Step 7: Fill each fee row
      const items = Array.isArray(payload.items) ? payload.items : [];
      for (let i = 0; i < items.length; i++) {
        if (stopRequested) return;
        const item = items[i];
        const pct = 50 + Math.round(((i + 1) / Math.max(items.length, 1)) * 35);
        updateHud(\`Đang điền dòng \${i + 1}/\${items.length}: \${item.itemCode}...\`, pct, totalText, true);

        const btn = addRowBtn();
        if (btn) {
          clickElement(btn);
          await sleep(320);
        }

        const currentRows = getDataRows(table);
        const row = currentRows[currentRows.length - 1];
        if (!row) continue;

        // 7a. Mã hàng
        const codeInput = await activateCellInput(row, colMap.itemCode ?? 1);
        if (codeInput) {
          await selectFromCombobox(codeInput, item.itemCode, 550);
          await sleep(450); // Let AMIS auto-fill Tên hàng, ĐVT, TK công nợ, TK doanh thu
        }
        if (stopRequested) return;

        // 7b. Số lượng
        if (item.quantity !== undefined && colMap.quantity !== undefined) {
          const qtyInput = await activateCellInput(row, colMap.quantity);
          if (qtyInput) {
            await typeAndCommitText(qtyInput, String(item.quantity));
          }
        }
        if (stopRequested) return;

        // 7c. Đơn giá
        if (item.unitPrice !== undefined && colMap.unitPrice !== undefined) {
          const priceInput = await activateCellInput(row, colMap.unitPrice);
          if (priceInput) {
            await typeAndCommitText(priceInput, String(Math.round(Number(item.unitPrice) || 0)));
          }
        }
        if (stopRequested) return;

        // 7d. % Thuế GTGT
        if (item.vatRate !== undefined && item.vatRate !== '' && colMap.vatRate !== undefined) {
          const vatInput = await activateCellInput(row, colMap.vatRate);
          if (vatInput) {
            await selectFromCombobox(vatInput, String(item.vatRate), 350);
          }
        }
        if (stopRequested) return;

        // 7e. Công trình (tự bấm + Thêm mới (F9) nếu chưa có trong AMIS)
        if (item.projectCode && colMap.projectCode !== undefined) {
          const projName = item.projectName || payload.projectName || payload.billCode || item.projectCode;
          await selectOrCreateProject(row, colMap.projectCode, item.projectCode, projName, totalText);
        }

        await sleep(180);
      }

      // Step 8: Bottom Notes (Vessel/Voy, POL, POD)
      const bottomNotes = Array.isArray(payload.bottomNotes) ? payload.bottomNotes.filter(Boolean) : [];
      for (let i = 0; i < bottomNotes.length; i++) {
        if (stopRequested) return;
        updateHud(\`Đang thêm ghi chú cuối (\${i + 1}/\${bottomNotes.length})...\`, 88 + Math.round(((i + 1) / bottomNotes.length) * 10), totalText, true);
        await insertNoteRow(bottomNotes[i]);
      }

      updateHud('Hoàn tất! Hãy kiểm tra Tổng tiền thanh toán rồi bấm "Cất".', 100, totalText, false);
    } catch (err) {
      updateHud('Lỗi khi điền AMIS: ' + (err && err.message ? err.message : String(err)), 100, totalText, false);
    } finally {
      isRunning = false;
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === 'AMIS_EXECUTE_FILL' && message.payload) {
      sendResponse({ ok: true });
      runFillWorkflow(message.payload);
      return true;
    }
  });
})();
`;

const POPUP_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <title>Kimberry AMIS Auto-Fill</title>
    <style>
      body {
        width: 280px;
        margin: 0;
        padding: 14px;
        font-family: Inter, system-ui, -apple-system, sans-serif;
        background: #f8fafc;
        color: #0f172a;
      }
      .title {
        font-size: 14px;
        font-weight: 700;
        color: #0f766e;
        margin-bottom: 6px;
      }
      .desc {
        font-size: 12px;
        color: #475569;
        line-height: 1.45;
        margin-bottom: 12px;
      }
      .card {
        background: #fff;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 10px;
        font-size: 12px;
        margin-bottom: 10px;
      }
      button {
        width: 100%;
        padding: 9px 12px;
        border: none;
        border-radius: 8px;
        background: #0d9488;
        color: #fff;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
      }
      button:hover {
        background: #0f766e;
      }
      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .status {
        margin-top: 8px;
        font-size: 11px;
        color: #334155;
      }
    </style>
  </head>
  <body>
    <div class="title">Kimberry → MISA AMIS v${AMIS_EXTENSION_VERSION}</div>
    <div class="desc">Bấm nút <b>Nhập vào AMIS</b> trên trang Debit Note để tự động điền Chứng từ bán hàng vào tab AMIS.</div>
    <div class="card" id="last-info">Đang kiểm tra dữ liệu gần nhất...</div>
    <button id="replay-btn" disabled>Điền lại phiếu gần nhất vào AMIS</button>
    <div class="status" id="status"></div>
    <script src="popup.js"></script>
  </body>
</html>
`;

const POPUP_JS = `document.addEventListener('DOMContentLoaded', async () => {
  const infoEl = document.getElementById('last-info');
  const btn = document.getElementById('replay-btn');
  const statusEl = document.getElementById('status');

  const data = await chrome.storage.local.get(['lastAmisPayload']);
  const payload = data.lastAmisPayload;
  if (payload) {
    infoEl.innerHTML =
      '<b>Mã KH:</b> ' + (payload.customerCode || '(chưa có)') + '<br/>' +
      '<b>B/L:</b> ' + (payload.billCode || '-') + '<br/>' +
      '<b>Số dòng phí:</b> ' + (payload.items ? payload.items.length : 0) + '<br/>' +
      '<b>Tổng tiền:</b> ' + Number(payload.expectedTotal || 0).toLocaleString('vi-VN') + ' VND';
    btn.disabled = false;
  } else {
    infoEl.textContent = 'Chưa có Debit Note nào được gửi từ Kimberry.';
  }

  btn.addEventListener('click', () => {
    statusEl.textContent = 'Đang gửi sang tab AMIS...';
    chrome.runtime.sendMessage({ type: 'POPUP_REPLAY_LAST' }, (res) => {
      if (res && res.ok) {
        statusEl.textContent = 'Đã bắt đầu điền trên tab AMIS!';
      } else {
        statusEl.textContent = (res && res.error) || 'Không gửi được sang tab AMIS.';
      }
    });
  });
});
`;

const README_TXT = `HƯỚNG DẪN CÀI ĐẶT TIỆN ÍCH CHROME: KIMBERRY -> MISA AMIS AUTO-FILL
====================================================================

Bước 1: Giải nén tệp ZIP này ra một thư mục cố định (ví dụ: D:\\Kimberry-AMIS-Extension).
Bước 2: Mở Google Chrome, gõ lên thanh địa chỉ: chrome://extensions rồi nhấn Enter.
Bước 3: Bật công tắc "Developer mode" (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
Bước 4: Bấm nút "Load unpacked" (Tải tiện ích đã giải nén) -> chọn thư mục vừa giải nén ở Bước 1.
Bước 5: Tải lại (F5) cả tab Kimberry (Debit Note) và tab MISA AMIS (https://actapp.misa.vn/app/SA/SAVoucher).

Cách sử dụng:
- Đăng nhập sẵn MISA AMIS Kế toán trên một tab Chrome.
- Tại trang Debit Note trên Kimberry, chọn Job -> bấm nút "Nhập vào AMIS" -> kiểm tra thông tin -> bấm "Gửi & Tự điền sang AMIS".
- Tiện ích sẽ tự chuyển sang tab AMIS, bấm Thêm (để AMIS tự cấp số chứng từ mới nhất), tự điền Mã KH, Diễn giải, B/L, các dòng phí, Công trình và Note tàu/cảng.
- Kiểm tra lại Tổng tiền thanh toán trên AMIS rồi tự bấm "Cất".
`;

export async function downloadAmisExtensionZip(): Promise<void> {
  const zip = new JSZip();
  const folder = zip.folder('kimberry-amis-extension');
  if (!folder) return;

  folder.file('manifest.json', MANIFEST_JSON);
  folder.file('background.js', BACKGROUND_JS);
  folder.file('bridge.js', BRIDGE_JS);
  folder.file('amis_filler.js', AMIS_FILLER_JS);
  folder.file('popup.html', POPUP_HTML);
  folder.file('popup.js', POPUP_JS);
  folder.file('HUONG_DAN_CAI_DAT.txt', README_TXT);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kimberry-amis-extension-v${AMIS_EXTENSION_VERSION}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
