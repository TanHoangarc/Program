import JSZip from 'jszip';

export const AMIS_EXTENSION_VERSION = '1.4.1';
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

  if (message.type === 'AMIS_SET_MAIN_WORLD_NUMBER') {
    (async () => {
      try {
        const tabId = _sender && _sender.tab ? _sender.tab.id : null;
        if (!tabId) {
          sendResponse({ ok: false });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          args: [message.targetId, message.value],
          func: (targetId, numVal) => {
            const el = document.querySelector('[data-kb-num-target="' + targetId + '"]');
            if (!el) return { ok: false, reason: 'not_found' };
            let updated = false;

            // 1) Global AutoNumeric registry
            try {
              if (window.AutoNumeric && typeof window.AutoNumeric.getAutoNumericElement === 'function') {
                const an = window.AutoNumeric.getAutoNumericElement(el);
                if (an && typeof an.set === 'function') {
                  an.set(numVal);
                  updated = true;
                }
              }
            } catch {}

            // 2) Direct AutoNumeric instance on input element
            try {
              const directAn = el.autoNumeric || el._autoNumeric || el.anElement;
              if (directAn && typeof directAn.set === 'function') {
                directAn.set(numVal);
                updated = true;
              }
            } catch {}

            // 3) Walk up DOM to MISA's Vue 2 / Vue 3 ms-number component and emit real model update
            let cur = el;
            for (let depth = 0; depth < 7 && cur; depth++) {
              if (cur.__vue__) {
                const vm = cur.__vue__;
                const name = String((vm.$options && (vm.$options.name || vm.$options._componentTag)) || '').toLowerCase();
                const hasNumericApi =
                  Boolean(vm.autoNumeric || vm.anElement || vm._autoNumeric) ||
                  name.includes('number') ||
                  name.includes('currency') ||
                  (vm.$props && ('value' in vm.$props || 'modelValue' in vm.$props));
                if (hasNumericApi) {
                  try {
                    const an = vm.autoNumeric || vm.anElement || vm._autoNumeric;
                    if (an && typeof an.set === 'function') an.set(numVal);
                  } catch {}
                  try {
                    if (typeof vm.setValue === 'function') vm.setValue(numVal);
                    else if (typeof vm.updateValue === 'function') vm.updateValue(numVal);
                  } catch {}
                  try {
                    if (typeof vm.$emit === 'function') {
                      vm.$emit('input', numVal);
                      vm.$emit('update:modelValue', numVal);
                      vm.$emit('change', numVal);
                    }
                  } catch {}
                  updated = true;
                  break;
                }
              }

              if (cur.__vueParentComponent) {
                const comp = cur.__vueParentComponent;
                const name = String((comp.type && (comp.type.name || comp.type.__name)) || '').toLowerCase();
                const proxy = comp.proxy || {};
                const props = comp.props || {};
                const hasNumericApi =
                  Boolean(proxy.autoNumeric || proxy.anElement || (comp.setupState && comp.setupState.autoNumeric)) ||
                  name.includes('number') ||
                  name.includes('currency') ||
                  'modelValue' in props ||
                  'value' in props;
                if (hasNumericApi) {
                  try {
                    const an = proxy.autoNumeric || proxy.anElement || (comp.setupState && comp.setupState.autoNumeric);
                    if (an && typeof an.set === 'function') an.set(numVal);
                  } catch {}
                  try {
                    if (typeof comp.emit === 'function') {
                      comp.emit('update:modelValue', numVal);
                      comp.emit('input', numVal);
                      comp.emit('change', numVal);
                    }
                  } catch {}
                  updated = true;
                  break;
                }
              }
              cur = cur.parentElement;
            }

            if (updated) {
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            }
            return { ok: updated, value: el.value };
          }
        });
        sendResponse((results && results[0] && results[0].result) || { ok: false });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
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

  function clickElement(el, useFullMouse = false) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    if (useFullMouse) {
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    }
    el.click();
  }

  function insertTextIntoElement(inputEl, text) {
    const strVal = text === null || text === undefined ? '' : String(text);
    inputEl.focus();
    try {
      inputEl.select();
    } catch {}
    if (typeof inputEl.setSelectionRange === 'function') {
      try {
        inputEl.setSelectionRange(0, (inputEl.value || '').length);
      } catch {}
    }
    try {
      document.execCommand('delete', false);
    } catch {}
    let ok = false;
    try {
      ok = document.execCommand('insertText', false, strVal);
    } catch {}
    if (!ok || inputEl.value !== strVal) {
      setNativeValue(inputEl, strVal);
      inputEl.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: strVal
        })
      );
    }
  }

  // Never press Enter here: in MISA AMIS grid, Enter spawns extra/duplicate rows
  async function typeAndCommitText(inputEl, text) {
    if (!inputEl) return false;
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(70);
    insertTextIntoElement(inputEl, text);
    await sleep(90);
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(90);
    return true;
  }

  function setNumberInMainWorld(inputEl, numVal) {
    return new Promise((resolve) => {
      try {
        const targetId = 'kb_num_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        inputEl.setAttribute('data-kb-num-target', targetId);
        chrome.runtime.sendMessage(
          {
            type: 'AMIS_SET_MAIN_WORLD_NUMBER',
            targetId,
            value: numVal
          },
          (res) => {
            inputEl.removeAttribute('data-kb-num-target');
            resolve(Boolean(res && res.ok));
          }
        );
      } catch {
        resolve(false);
      }
    });
  }

  // Fill MISA numeric inputs (Số lượng, Đơn giá) and VERIFY value persists AFTER real blur!
  async function fillNumericCell(inputEl, numericValue) {
    if (!inputEl) return false;
    const num = Number(numericValue);
    if (isNaN(num)) return false;
    const strVal = Number.isInteger(num) ? String(num) : String(num).replace('.', ',');
    const digitsOnly = strVal.replace(/[^0-9]/g, '');

    const parseMisaNumber = (v) => {
      const s = String(v || '').trim();
      if (!s) return NaN;
      const normalized = s.replace(/\\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
      return Number(normalized);
    };

    const matchesTarget = () => {
      const curNum = parseMisaNumber(inputEl.value);
      if (Number.isFinite(curNum) && Math.abs(curNum - num) < 0.001) return true;
      if (num === 0) return curNum === 0;
      const curDigits = String(inputEl.value || '').replace(/[^0-9]/g, '');
      return Boolean(digitsOnly && curDigits.startsWith(digitsOnly));
    };

    if (num !== 0 && matchesTarget()) {
      return true;
    }

    const selectAllInInput = () => {
      try {
        inputEl.select();
      } catch {}
      if (typeof inputEl.setSelectionRange === 'function') {
        try {
          inputEl.setSelectionRange(0, (inputEl.value || '').length);
        } catch {}
      }
    };

    const commitAndBlur = async () => {
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      inputEl.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      try {
        inputEl.blur();
      } catch {}
      inputEl.dispatchEvent(new Event('blur', { bubbles: false }));
      await sleep(140);
    };

    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });

    // Layer 1: Real ClipboardEvent('paste') (AutoNumeric & MISA ms-number listen directly to paste!)
    clickElement(inputEl, true);
    inputEl.focus();
    await sleep(90);
    selectAllInInput();
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', strVal);
      inputEl.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt
        })
      );
    } catch {}
    await sleep(90);
    await commitAndBlur();
    if (matchesTarget()) {
      return true;
    }

    // Layer 2: Direct MAIN-world AutoNumeric / Vue ms-number model commit
    clickElement(inputEl, true);
    inputEl.focus();
    await sleep(80);
    await setNumberInMainWorld(inputEl, num);
    await sleep(90);
    await commitAndBlur();
    if (matchesTarget()) {
      return true;
    }

    // Layer 3: Character-by-character typing with real keyCode/charCode + insertText + blur
    clickElement(inputEl, true);
    inputEl.focus();
    await sleep(90);
    selectAllInInput();
    try {
      document.execCommand('delete', false);
    } catch {}
    await sleep(40);
    for (const ch of strVal) {
      const kc = ch.charCodeAt(0);
      const code = ch >= '0' && ch <= '9' ? 'Digit' + ch : ch === ',' ? 'Comma' : 'Period';
      const kOpts = { key: ch, code, keyCode: kc, charCode: kc, which: kc, bubbles: true, cancelable: true };
      inputEl.dispatchEvent(new KeyboardEvent('keydown', kOpts));
      inputEl.dispatchEvent(new KeyboardEvent('keypress', kOpts));
      let inserted = false;
      try {
        inserted = document.execCommand('insertText', false, ch);
      } catch {}
      if (!inserted) {
        setNativeValue(inputEl, (inputEl.value || '') + ch);
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
      }
      inputEl.dispatchEvent(new KeyboardEvent('keyup', kOpts));
      await sleep(18);
    }
    await sleep(80);
    await commitAndBlur();
    return matchesTarget();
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
    const nodes = document.querySelectorAll(
      '.combo-dropdown-panel, .ms-combo-dropdown, .dropdown-body-container, [role="listbox"], .no-data, .empty-data, [class*="dropdown"]'
    );
    for (const node of nodes) {
      if (!isVisible(node)) continue;
      const txt = normalizeText(node.innerText || node.textContent);
      if (txt.includes('không có dữ liệu') || txt.includes('không tìm thấy')) {
        return true;
      }
    }
    return false;
  }

  function clickDropdownArrowForInput(inputEl) {
    if (!inputEl) return false;
    let cur = inputEl.parentElement;
    for (let depth = 0; depth < 3 && cur; depth++) {
      const arrow = cur.querySelector(
        '.btn-dropdown, .combo-actions, .icon-combo, .mi-arrow-dropdown, .arrow-dropdown, .select-arrow, [class*="arrow-dropdown"], [class*="combo-action"], [class*="btn-dropdown"]'
      );
      if (arrow && isVisible(arrow)) {
        clickElement(arrow, true);
        return true;
      }
      // Fallback: clickable button/icon sibling immediately to the right of the input
      const inputRect = inputEl.getBoundingClientRect();
      const rightSibling = Array.from(cur.querySelectorAll('button, div, span')).find((el) => {
        if (el === inputEl || el.contains(inputEl) || !isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return r.left >= inputRect.right - 4 && r.left <= inputRect.right + 36 && r.width <= 42 && r.height <= 42;
      });
      if (rightSibling) {
        clickElement(rightSibling, true);
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findAddNewF9Button() {
    const allNodes = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(isVisible);
    const matches = allNodes.filter((el) => {
      if (el.children.length > 4) return false;
      const txt = normalizeText(el.innerText || el.textContent);
      return txt.includes('thêm mới (f9)') || txt.includes('thêm mới(f9)');
    });
    if (matches.length > 0) {
      matches.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      return matches[0];
    }
    return null;
  }

  function findProjectCreateModal() {
    const markers = Array.from(document.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 3) return false;
      const t = normalizeText(el.textContent);
      return t === 'hạng mục công trình' || t === 'chủ đầu tư' || t === 'dự toán';
    });
    for (const marker of markers) {
      let cur = marker.parentElement;
      for (let depth = 0; depth < 14 && cur && cur !== document.body; depth++) {
        const txt = normalizeText(cur.innerText || '');
        const hasSave = Boolean(findButtonByText(['cất'], cur));
        const hasSaveAndAdd = Boolean(findButtonByText(['cất và thêm'], cur));
        if ((hasSave || hasSaveAndAdd) && (txt.includes('hạng mục công trình') || txt.includes('dự toán'))) {
          const inputs = Array.from(
            cur.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')
          ).filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);
          if (inputs.length >= 2) {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  async function selectFromCombobox(inputEl, searchValue, waitMs = 600) {
    if (!inputEl || searchValue === undefined || searchValue === null || searchValue === '') return false;
    const targetNorm = normalizeText(searchValue);
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(100);
    insertTextIntoElement(inputEl, String(searchValue));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    await sleep(waitMs);

    let items = [];
    for (let i = 0; i < 6; i++) {
      items = findOpenDropdownItems();
      if (items.length > 0) break;
      if (hasNoDataInDropdown()) break;
      if (i === 1) clickDropdownArrowForInput(inputEl);
      await sleep(180);
    }

    if (items.length > 0) {
      let best = items.find((item) => {
        const firstCell = item.querySelector('td');
        if (firstCell && normalizeText(firstCell.textContent) === targetNorm) return true;
        return normalizeText(item.innerText || item.textContent) === targetNorm;
      });
      if (!best) {
        best = items.find((item) => {
          const firstCell = item.querySelector('td');
          const txt = normalizeText(firstCell ? firstCell.textContent : item.innerText);
          return txt.startsWith(targetNorm) || txt.includes(targetNorm);
        });
      }
      if (!best) best = items[0];

      clickElement(best, true);
      await sleep(240);
      return true;
    }

    // Do NOT press Enter/Tab in grid cells; just blur to avoid spawning duplicate rows
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(150);
    return false;
  }

  async function selectOrCreateProject(row, colIndex, headerTh, projectCode, projectName, totalText) {
    if (!projectCode) return false;
    const inputEl = await activateCellInput(row, colIndex, headerTh);
    if (!inputEl) return false;

    const targetNorm = normalizeText(projectCode);
    inputEl.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    clickElement(inputEl);
    inputEl.focus();
    await sleep(100);
    insertTextIntoElement(inputEl, String(projectCode));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    await sleep(650);

    let items = [];
    let noData = false;
    for (let i = 0; i < 8; i++) {
      items = findOpenDropdownItems();
      if (items.length > 0) break;
      noData = hasNoDataInDropdown() || Boolean(findAddNewF9Button());
      if (noData && i >= 1) break;
      if (i === 1) {
        clickDropdownArrowForInput(inputEl);
      }
      await sleep(220);
    }

    const matched = items.find((item) => {
      const firstCell = item.querySelector('td');
      const txt = normalizeText(firstCell ? firstCell.textContent : item.innerText);
      return txt === targetNorm || txt.startsWith(targetNorm) || txt.includes(targetNorm);
    });

    if (matched) {
      clickElement(matched, true);
      await sleep(240);
      return true;
    }

    // Project NOT found -> Open "+ Thêm mới (F9)"
    updateHud('Chưa có Công trình ' + projectCode + ' → Đang bấm + Thêm mới (F9)...', undefined, totalText, true);

    let addNewBtn = findAddNewF9Button();
    if (!addNewBtn) {
      clickDropdownArrowForInput(inputEl);
      await sleep(450);
      addNewBtn = findAddNewF9Button();
    }

    if (addNewBtn) {
      clickElement(addNewBtn, true);
      if (addNewBtn.parentElement && addNewBtn.parentElement !== document.body) {
        await sleep(90);
        if (!findProjectCreateModal()) {
          clickElement(addNewBtn.parentElement, true);
        }
      }
    } else {
      inputEl.focus();
      pressKey(inputEl, 'F9', 'F9', 120);
    }

    let modal = null;
    for (let i = 0; i < 16; i++) {
      if (stopRequested) return false;
      await sleep(300);
      modal = findProjectCreateModal();
      if (modal) break;
      if (i === 2) {
        inputEl.focus();
        pressKey(inputEl, 'F9', 'F9', 120);
      }
    }

    if (!modal) {
      inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
      await sleep(150);
      return false;
    }

    const cleanName = (projectName || projectCode).trim();
    updateHud('Đang tạo Công trình mới: Mã = ' + projectCode + ', Tên = ' + cleanName + '...', undefined, totalText, true);
    await sleep(350);

    const modalInputs = Array.from(
      modal.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')
    ).filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);

    const codeField = findInputByLabel('Mã', modal) || modalInputs[0];
    const nameField = findInputByLabel('Tên', modal) || modalInputs[1];

    if (codeField) {
      await typeAndCommitText(codeField, String(projectCode));
    }
    if (nameField) {
      await typeAndCommitText(nameField, cleanName);
    }

    await sleep(320);
    const saveBtn = findButtonByText(['cất'], modal);
    if (saveBtn) {
      clickElement(saveBtn, true);
    }

    // Wait for modal to close after saving
    for (let i = 0; i < 22; i++) {
      if (stopRequested) return false;
      await sleep(300);
      if (!findProjectCreateModal()) break;
    }
    await sleep(550);

    // Ensure the project is selected in the row cell
    const cell = resolveCell(row, colIndex, headerTh);
    const cellText = normalizeText(cell ? (cell.innerText || cell.querySelector('input')?.value || '') : '');
    if (!cellText.includes(targetNorm)) {
      const retryInput = await activateCellInput(row, colIndex, headerTh);
      if (retryInput) {
        await selectFromCombobox(retryInput, projectCode, 500);
      }
    }
    return true;
  }

  // ==================== AMIS DOM LOCATORS ====================
  function findButtonByText(exactTexts, root = document) {
    const targets = exactTexts.map((t) => normalizeText(t).replace(/^\\+\\s*/, ''));
    const candidates = Array.from(
      root.querySelectorAll('button, [role="button"], .ms-button, .btn, [class*="btn"], a')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const rawTxt = normalizeText(el.innerText || el.textContent);
      const cleanTxt = rawTxt.replace(/^\\+\\s*/, '');
      return targets.includes(rawTxt) || targets.includes(cleanTxt);
    });
    if (candidates.length === 0) return null;

    // Prefer the innermost clickable element (e.g. inner <button> over outer wrapper <div>)
    const innermost = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
    const pool = innermost.length > 0 ? innermost : candidates;
    pool.sort((a, b) => {
      const aBtn = a.tagName === 'BUTTON' ? 0 : 1;
      const bBtn = b.tagName === 'BUTTON' ? 0 : 1;
      if (aBtn !== bBtn) return aBtn - bBtn;
      return a.getBoundingClientRect().width - b.getBoundingClientRect().width;
    });
    return pool[0];
  }

  function findVoucherRoot() {
    // Only match the actual editable "Chứng từ bán hàng" form (never the SAVoucher list page's read-only "Chi tiết" preview)
    const titles = Array.from(document.querySelectorAll('h1, h2, h3, .title, .header-title, .popup-title, div, span')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = normalizeText(el.textContent);
      return t.startsWith('chứng từ bán hàng');
    });

    for (let i = titles.length - 1; i >= 0; i--) {
      let cur = titles[i].parentElement;
      for (let depth = 0; depth < 16 && cur && cur !== document.body; depth++) {
        const hasEditableGridControls = Boolean(
          findButtonByText(['+ thêm dòng', 'thêm dòng', 'thêm ghi chú', '+ thêm ghi chú'], cur)
        );
        if (hasEditableGridControls) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }

    // Secondary check: visible editable toolbar buttons "+ Thêm dòng" & "Thêm ghi chú" on screen
    const hasAddRow = Boolean(findButtonByText(['+ thêm dòng', 'thêm dòng'], document));
    const hasAddNote = Boolean(findButtonByText(['thêm ghi chú', '+ thêm ghi chú'], document));
    if (hasAddRow && hasAddNote) {
      return document.body;
    }
    return null;
  }

  function isVoucherFormOpen() {
    return Boolean(findVoucherRoot());
  }

  function findAddVoucherButton() {
    // Specifically target the green "Thêm" button in the SAVoucher toolbar (not sidebar "+ Thêm nhanh", not "Thêm bằng AI", not the split dropdown arrow)
    const candidates = Array.from(document.querySelectorAll('button, [role="button"], .ms-button')).filter((el) => {
      if (!isVisible(el)) return false;
      // Exclude left navigation sidebar
      if (el.closest('nav, aside, [class*="sidebar"], [class*="menu-container"], [class*="left-menu"]')) return false;
      const rawTxt = normalizeText(el.innerText || el.textContent);
      return rawTxt === 'thêm';
    });
    if (candidates.length === 0) return null;

    // Pick innermost <button> (never outer split-button wrapper)
    const innermost = candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
    const pool = innermost.length > 0 ? innermost : candidates;
    pool.sort((a, b) => {
      const aBtn = a.tagName === 'BUTTON' ? 0 : 1;
      const bBtn = b.tagName === 'BUTTON' ? 0 : 1;
      if (aBtn !== bBtn) return aBtn - bBtn;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      // Prefer the toolbar button near the top-right (above the voucher list table)
      const aScore = (ra.top < 280 && ra.left > 240 ? 0 : 1000) + ra.width;
      const bScore = (rb.top < 280 && rb.left > 240 ? 0 : 1000) + rb.width;
      return aScore - bScore;
    });
    return pool[0];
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

  async function deleteRowByTrashIcon(row) {
    if (!row) return false;
    row.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'end' });
    await sleep(60);
    const tds = Array.from(row.querySelectorAll('td'));
    const lastTd = tds[tds.length - 1];
    if (!lastTd) return false;
    lastTd.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'end' });
    await sleep(50);

    const primaryTargets = Array.from(
      lastTd.querySelectorAll('button, [role="button"], .mi-delete, [class*="delete"], [class*="trash"], [class*="remove"], [title*="Xóa"], [title*="xóa"]')
    ).filter(isVisible);

    // Prefer the clickable button/icon wrapper
    const target =
      primaryTargets.find((el) => el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') ||
      primaryTargets[0] ||
      lastTd.querySelector('svg, i, div') ||
      lastTd;

    if (target) {
      clickElement(target, true);
      await sleep(220);
      // If row is still connected, try clicking its parent wrapper inside lastTd
      if (row.isConnected && target.parentElement && lastTd.contains(target.parentElement) && target.parentElement !== lastTd) {
        clickElement(target.parentElement, true);
        await sleep(220);
      }
      return true;
    }
    return false;
  }

  function isBlankFeeRow(row, colMap) {
    if (!row) return false;
    const codeTd = resolveCell(row, colMap.itemCode ?? 1, colMap.ths?.itemCode);
    const nameTd = resolveCell(row, colMap.itemName ?? 2, colMap.ths?.itemName);
    const codeVal = normalizeText(codeTd ? (codeTd.querySelector('input')?.value || codeTd.innerText) : '');
    const nameVal = normalizeText(nameTd ? (nameTd.querySelector('input')?.value || nameTd.innerText) : '');
    return !codeVal && !nameVal;
  }

  function findItemsTable(root = document) {
    const searchRoot = root || findVoucherRoot() || document;
    const tables = Array.from(searchRoot.querySelectorAll('table')).filter(isVisible);
    const matched = [];
    for (const table of tables) {
      const ths = Array.from(table.querySelectorAll('thead th, tr th'))
        .filter(isVisible)
        .map((th) => normalizeText(th.innerText || th.textContent));
      if (ths.some((t) => t.includes('mã hàng')) && ths.some((t) => t.includes('tên hàng') || t.includes('đơn giá'))) {
        matched.push(table);
      }
    }
    if (matched.length === 0) return null;
    // Prefer the last matching table in DOM order (topmost active voucher form overlay, not background list preview)
    return matched[matched.length - 1];
  }

  function getColumnMap(table) {
    const allHeaderRows = Array.from(table.querySelectorAll('thead tr, tr'));
    const headerRow =
      allHeaderRows.find((tr) => {
        if (!isVisible(tr)) return false;
        const txt = normalizeText(tr.innerText || tr.textContent);
        return txt.includes('mã hàng') && (txt.includes('đơn giá') || txt.includes('tên hàng'));
      }) || table.querySelector('thead tr') || table.querySelector('tr');
    if (!headerRow) return { ths: {} };

    // Use VISIBLE <th> elements so hidden columns never shift cell indices
    const visibleThs = Array.from(headerRow.querySelectorAll('th')).filter(isVisible);
    const map = { ths: {} };

    const assignCol = (key, idx, th, isExact) => {
      if (isExact || map[key] === undefined) {
        map[key] = idx;
        map.ths[key] = th;
      }
    };

    visibleThs.forEach((th, idx) => {
      const t = normalizeText(th.innerText || th.textContent);
      if (t === 'mã hàng' || t.includes('mã hàng')) {
        assignCol('itemCode', idx, th, t === 'mã hàng');
      } else if (t === 'tên hàng' || t.startsWith('tên hàng')) {
        assignCol('itemName', idx, th, t === 'tên hàng');
      } else if (t === 'đvt' || t.includes('đơn vị tính')) {
        assignCol('unit', idx, th, t === 'đvt');
      } else if (t === 'số lượng' || (t.includes('số lượng') && !t.includes('quy đổi'))) {
        assignCol('quantity', idx, th, t === 'số lượng');
      } else if (
        t === 'đơn giá' ||
        (t.includes('đơn giá') && !t.includes('sau thuế') && !t.includes('vốn') && !t.includes('quy đổi') && !t.includes('ngoại tệ'))
      ) {
        assignCol('unitPrice', idx, th, t === 'đơn giá');
      } else if (t === '% thuế gtgt' || t.includes('% thuế') || (t.includes('thuế gtgt') && t.includes('%'))) {
        assignCol('vatRate', idx, th, t === '% thuế gtgt');
      } else if (t === 'công trình') {
        assignCol('projectCode', idx, th, true);
      }
    });
    return map;
  }

  function resolveCell(row, colIndex, headerTh) {
    if (!row) return null;
    const visibleTds = Array.from(row.querySelectorAll('td')).filter(isVisible);
    const fallbackCell = colIndex !== undefined && colIndex >= 0 ? visibleTds[colIndex] || row.querySelectorAll('td')[colIndex] : null;

    if (headerTh && isVisible(headerTh)) {
      const thRect = headerTh.getBoundingClientRect();
      if (thRect.width > 0) {
        const thSticky = window.getComputedStyle(headerTh).position === 'sticky';
        // 1) Exact left + width alignment with the visible header <th>
        const exactMatch = visibleTds.find((td) => {
          const r = td.getBoundingClientRect();
          const tdSticky = window.getComputedStyle(td).position === 'sticky';
          if (thSticky !== tdSticky) return false;
          return Math.abs(r.left - thRect.left) <= 10 && Math.abs(r.width - thRect.width) <= 10;
        });
        if (exactMatch) return exactMatch;

        // 2) Center alignment fallback (matching sticky status)
        const thCenter = (thRect.left + thRect.right) / 2;
        const centerMatch = visibleTds.find((td) => {
          const r = td.getBoundingClientRect();
          const tdSticky = window.getComputedStyle(td).position === 'sticky';
          if (thSticky !== tdSticky) return false;
          return thCenter >= r.left - 4 && thCenter <= r.right + 4;
        });
        if (centerMatch) return centerMatch;
      }
    }
    return fallbackCell;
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

  async function activateCellInput(row, colIndex, headerTh) {
    // Scroll header column into view first so header <th> and body <td> share identical horizontal coordinates
    if (headerTh && isVisible(headerTh)) {
      headerTh.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
      await sleep(40);
    }
    const cell = resolveCell(row, colIndex, headerTh);
    if (!cell) return null;

    cell.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    await sleep(60);
    clickElement(cell, true);
    await sleep(150);

    let input = cell.querySelector('input:not([type="hidden"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])');
    if (!input) {
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await sleep(170);
      input = cell.querySelector('input:not([type="hidden"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])');
    }
    // Strictly ensure activeElement belongs to THIS cell so we never type into the wrong column
    if (
      !input &&
      document.activeElement &&
      cell.contains(document.activeElement) &&
      (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
    ) {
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
          updateHud('Đang bấm nút "Thêm" trên danh sách Bán hàng...', 12, totalText, true);
          const addBtn = findAddVoucherButton();
          if (!addBtn) {
            updateHud('Không tìm thấy nút "Thêm". Hãy mở trang Bán hàng (SAVoucher) hoặc tự bấm Thêm rồi bấm "Điền lại".', 100, totalText, false);
            return;
          }
          clickElement(addBtn, true);
          let opened = false;
          for (let i = 0; i < 32; i++) {
            if (stopRequested) return;
            await sleep(400);
            if (isVoucherFormOpen()) {
              opened = true;
              break;
            }
            // If clicking the split button opened a dropdown menu instead of directly opening the form, pick "Chứng từ bán hàng"
            if (i === 3) {
              const menuChoice = Array.from(document.querySelectorAll('li, .ms-dropdown-item, [role="menuitem"], div')).find((el) => {
                if (!isVisible(el) || el.children.length > 3) return false;
                const t = normalizeText(el.innerText || el.textContent);
                return t === 'chứng từ bán hàng' || t === 'bán hàng hóa, dịch vụ trong nước';
              });
              if (menuChoice) {
                clickElement(menuChoice, true);
              }
            }
          }
          if (!opened) {
            updateHud('Chờ form Chứng từ bán hàng quá lâu. Hãy bấm nút Thêm thủ công rồi bấm "Điền lại".', 100, totalText, false);
            return;
          }
          await sleep(800);
        } else {
          updateHud('Vui lòng bấm "Thêm" mở Chứng từ bán hàng rồi bấm "Điền lại".', 100, totalText, false);
          return;
        }
      }

      if (stopRequested) return;
      const voucherRoot = findVoucherRoot() || document;

      // Step 2: Fill Mã khách hàng FIRST & wait for AMIS to auto-fill Tên KH and Diễn giải
      if (payload.customerCode) {
        updateHud('Đang chọn Mã khách hàng: ' + payload.customerCode + '...', 22, totalText, true);
        const custInput = findInputByLabel('Mã khách hàng', voucherRoot);
        if (custInput) {
          await selectFromCombobox(custInput, payload.customerCode, 650);
          // Poll up to 3.2s until AMIS auto-populates Diễn giải ("Bán hàng CÔNG TY ...")
          const descCheck = findInputByLabel('Diễn giải', voucherRoot);
          for (let i = 0; i < 16; i++) {
            await sleep(200);
            const val = descCheck ? String(descCheck.value || '').trim() : '';
            if (val.length > 10 && normalizeText(val) !== 'bán hàng') {
              await sleep(250);
              break;
            }
          }
        }
      }

      if (stopRequested) return;

      // Step 3: Append " BILL <billCode>" directly after AMIS's auto-filled Diễn giải
      const billSuffixCode = String(payload.billCode || payload.projectCode || '').trim();
      if (billSuffixCode || payload.description) {
        updateHud('Đang nối BILL vào Diễn giải...', 32, totalText, true);
        const descInput = findInputByLabel('Diễn giải', voucherRoot);
        if (descInput) {
          const buildDesc = (baseText) => {
            const cur = String(baseText || '').trim();
            if (billSuffixCode) {
              if (cur && normalizeText(cur) !== 'bán hàng') {
                return cur.toUpperCase().includes(billSuffixCode.toUpperCase())
                  ? cur
                  : cur + ' BILL ' + billSuffixCode;
              }
              if (payload.description) return payload.description;
              return 'Bán hàng BILL ' + billSuffixCode;
            }
            return payload.description || cur;
          };

          const finalDesc = buildDesc(descInput.value);
          await typeAndCommitText(descInput, finalDesc);

          // Re-verify twice in case AMIS finishes a delayed customer auto-fill
          for (const waitCheck of [350, 450]) {
            await sleep(waitCheck);
            if (billSuffixCode && !String(descInput.value || '').toUpperCase().includes(billSuffixCode.toUpperCase())) {
              await typeAndCommitText(descInput, buildDesc(descInput.value));
            }
          }
        }
      }

      // Step 4: Optional Voucher Date override
      if (payload.voucherDate) {
        updateHud('Đang cập nhật Ngày chứng từ: ' + payload.voucherDate + '...', 38, totalText, true);
        const accountingDateInput = findInputByLabel('Ngày hạch toán', voucherRoot);
        if (accountingDateInput) await typeAndCommitText(accountingDateInput, payload.voucherDate);
        const voucherDateInput = findInputByLabel('Ngày chứng từ', voucherRoot);
        if (voucherDateInput) await typeAndCommitText(voucherDateInput, payload.voucherDate);
      }

      if (stopRequested) return;

      // Step 5: Locate Hàng tiền table strictly inside the active Chứng từ bán hàng form
      const table = findItemsTable(voucherRoot);
      if (!table) {
        updateHud('Không tìm thấy bảng Hàng tiền trên form AMIS.', 100, totalText, false);
        return;
      }

      const colMap = getColumnMap(table);
      const addNoteBtn = () => findButtonByText(['thêm ghi chú', '+ thêm ghi chú'], voucherRoot);
      const addRowBtn = () => findButtonByText(['+ thêm dòng', 'thêm dòng'], voucherRoot);

      async function insertNoteRow(noteText) {
        const btn = addNoteBtn();
        if (!btn) return null;
        const beforeRows = new Set(getDataRows(table));
        clickElement(btn, true);

        const prevCount = beforeRows.size;
        let noteRow = null;
        for (let w = 0; w < 14; w++) {
          await sleep(130);
          const rowsNow = getDataRows(table);
          if (rowsNow.length > prevCount) {
            // Prefer the row AMIS just focused, or a newly added row with empty '#' column
            noteRow =
              rowsNow.find((tr) => document.activeElement && tr.contains(document.activeElement) && normalizeText(tr.querySelectorAll('td')[0]?.innerText || '') === '') ||
              rowsNow.find((tr) => !beforeRows.has(tr) && normalizeText(tr.querySelectorAll('td')[0]?.innerText || '') === '') ||
              rowsNow.find((tr) => !beforeRows.has(tr)) ||
              rowsNow[rowsNow.length - 1];
            break;
          }
        }
        await sleep(220);

        if (!noteRow) {
          const rowsNow = getDataRows(table);
          noteRow =
            rowsNow.find((tr) => document.activeElement && tr.contains(document.activeElement)) ||
            rowsNow.find((tr) => normalizeText(tr.querySelectorAll('td')[0]?.innerText || '') === '') ||
            rowsNow[rowsNow.length - 1];
        }

        let noteInput = null;
        if (
          noteRow &&
          document.activeElement &&
          noteRow.contains(document.activeElement) &&
          (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
        ) {
          noteInput = document.activeElement;
        }
        if (!noteInput && noteRow) {
          noteInput = noteRow.querySelector('input:not([type="hidden"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])');
        }
        if (!noteInput && noteRow) {
          noteInput = await activateCellInput(noteRow, colMap.itemName ?? 2, colMap.ths?.itemName);
        }

        if (noteInput) {
          await typeAndCommitText(noteInput, noteText);
          await sleep(180);
          // Verify text actually stuck in the note row; retry once if needed
          const rowTextNow = normalizeText(noteRow ? (noteRow.innerText || noteInput.value) : noteInput.value);
          if (!rowTextNow.includes(normalizeText(noteText)) && noteRow) {
            const retryInput = await activateCellInput(noteRow, colMap.itemName ?? 2, colMap.ths?.itemName);
            if (retryInput) {
              await typeAndCommitText(retryInput, noteText);
              await sleep(160);
            }
          }
        }
        return noteRow;
      }

      // Step 6: Top Note (B/L: ...) -> Click "Thêm ghi chú", fill B/L (blank Row 1 above it will be deleted after all rows are filled)
      if (payload.topNote) {
        if (stopRequested) return;
        updateHud('Đang bấm "Thêm ghi chú" và điền: ' + payload.topNote, 46, totalText, true);
        await insertNoteRow(payload.topNote);
      } else if (payload.clearExistingRows) {
        const clearBtn = findButtonByText(['xóa hết dòng'], voucherRoot);
        if (clearBtn) {
          clickElement(clearBtn, true);
          await confirmPopupIfPresent();
          await sleep(250);
        }
      }

      // Step 7: Fill each fee row (never pressing Enter/Tab so AMIS never spawns extra/duplicate rows)
      const items = Array.isArray(payload.items) ? payload.items : [];
      for (let i = 0; i < items.length; i++) {
        if (stopRequested) return;
        const item = items[i];
        const pct = 50 + Math.round(((i + 1) / Math.max(items.length, 1)) * 35);
        updateHud(\`Đang điền dòng \${i + 1}/\${items.length}: \${item.itemCode}...\`, pct, totalText, true);

        // Reuse an existing trailing blank fee row if present; otherwise click "+ Thêm dòng" ONCE
        let currentRows = getDataRows(table);
        let row = currentRows[currentRows.length - 1];
        const canReuseLastRow =
          row &&
          isBlankFeeRow(row, colMap) &&
          normalizeText(row.querySelectorAll('td')[0]?.innerText || '') !== '';

        if (!canReuseLastRow) {
          const prevCount = currentRows.length;
          const btn = addRowBtn();
          if (btn) {
            clickElement(btn, true);
            for (let w = 0; w < 12; w++) {
              await sleep(120);
              const updatedRows = getDataRows(table);
              if (updatedRows.length > prevCount) {
                currentRows = updatedRows;
                break;
              }
            }
            await sleep(160);
          }
          row = currentRows[currentRows.length - 1];
        }
        if (!row) continue;

        // 7a. Mã hàng (TK công nợ & TK doanh thu tự động trên AMIS, không nhập lại)
        const codeInput = await activateCellInput(row, colMap.itemCode ?? 1, colMap.ths?.itemCode);
        if (codeInput) {
          await selectFromCombobox(codeInput, item.itemCode, 550);
          await sleep(500);
        }
        if (stopRequested) return;

        // 7b. Số lượng
        if (item.quantity !== undefined && colMap.quantity !== undefined) {
          const qtyInput = await activateCellInput(row, colMap.quantity, colMap.ths?.quantity);
          if (qtyInput) {
            await fillNumericCell(qtyInput, item.quantity);
          }
        }
        if (stopRequested) return;

        // 7c. Đơn giá (xác nhận đúng cột header "Đơn giá" + dùng ms-number input)
        if (item.unitPrice !== undefined && colMap.unitPrice !== undefined) {
          const priceInput = await activateCellInput(row, colMap.unitPrice, colMap.ths?.unitPrice);
          if (priceInput) {
            await fillNumericCell(priceInput, Math.round(Number(item.unitPrice) || 0));
            await sleep(150);
          }
        }
        if (stopRequested) return;

        // 7d. % Thuế GTGT
        if (item.vatRate !== undefined && item.vatRate !== '' && colMap.vatRate !== undefined) {
          const vatInput = await activateCellInput(row, colMap.vatRate, colMap.ths?.vatRate);
          if (vatInput) {
            await selectFromCombobox(vatInput, String(item.vatRate), 350);
          }
        }
        if (stopRequested) return;

        // 7e. Công trình: chỉ nhập (và tự bấm + Thêm mới (F9) nếu chưa có) ở dòng phí đầu tiên; các dòng tiếp theo không cần nhập lại
        if (i === 0 && item.projectCode && colMap.projectCode !== undefined) {
          const projName = item.projectName || payload.projectName || payload.billCode || item.projectCode;
          await selectOrCreateProject(row, colMap.projectCode, colMap.ths?.projectCode, item.projectCode, projName, totalText);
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

      // Step 9: Delete blank Row 1 (above B/L note / first filled fee row) AFTER all rows are entered
      if (payload.clearExistingRows) {
        updateHud('Đang xóa hàng trống #1 phía trên ghi chú...', 98, totalText, true);
        await sleep(220);
        const topNoteNorm = normalizeText(payload.topNote || '');
        for (let pass = 0; pass < 3; pass++) {
          const allRows = getDataRows(table);
          if (allRows.length <= 1) break;
          const firstRow = allRows[0];
          const firstRowNum = normalizeText(firstRow.querySelectorAll('td')[0]?.innerText || '');
          const firstRowText = normalizeText(firstRow.innerText);
          // Only delete if row 0 is a numbered blank fee row (empty Mã hàng & empty Tên hàng) and NOT a note row
          if (firstRowNum !== '' && (!topNoteNorm || !firstRowText.includes(topNoteNorm)) && isBlankFeeRow(firstRow, colMap)) {
            await deleteRowByTrashIcon(firstRow);
            await sleep(260);
          } else {
            break;
          }
        }
      }

      // Blur active cell cleanly so AMIS finishes recalculating totals
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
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
