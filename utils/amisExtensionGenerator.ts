import JSZip from 'jszip';

export const AMIS_EXTENSION_VERSION = '1.7.2';
export const AMIS_VOUCHER_URL = 'https://actapp.misa.vn/app/SA/SAVoucher';
export const KML_DESKTOP_URL = 'http://kml.kimberryline.com/desktop/index';
export const UVN_DESKTOP_URL = 'http://uvn.longmerchant-in.com/desktop';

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
  fillContainerUnit?: boolean;
}

const MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "Kimberry → MISA AMIS, KML & UVN Auto-Fill",
  "version": "${AMIS_EXTENSION_VERSION}",
  "description": "Tiện ích nội bộ Kimberry: tự động điền MISA AMIS (actapp.misa.vn), tải Consol / Cost từ System KML (kml.kimberryline.com) và Upload HBL từ UVN (uvn.longmerchant-in.com).",
  "permissions": [
    "tabs",
    "storage",
    "scripting"
  ],
  "host_permissions": [
    "https://actapp.misa.vn/*",
    "http://kml.kimberryline.com/*",
    "https://kml.kimberryline.com/*",
    "http://uvn.longmerchant-in.com/*",
    "https://uvn.longmerchant-in.com/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "action": {
    "default_title": "Kimberry → MISA AMIS, KML & UVN",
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
        "http://kml.kimberryline.com/*",
        "https://kml.kimberryline.com/*"
      ],
      "js": [
        "kml_loader.js"
      ],
      "run_at": "document_idle",
      "all_frames": false
    },
    {
      "matches": [
        "http://uvn.longmerchant-in.com/*",
        "https://uvn.longmerchant-in.com/*"
      ],
      "js": [
        "uvn_loader.js"
      ],
      "run_at": "document_idle",
      "all_frames": false
    },
    {
      "matches": [
        "<all_urls>"
      ],
      "exclude_matches": [
        "https://actapp.misa.vn/*",
        "http://kml.kimberryline.com/*",
        "https://kml.kimberryline.com/*",
        "http://uvn.longmerchant-in.com/*",
        "https://uvn.longmerchant-in.com/*"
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
const KML_DESKTOP_URL = 'http://kml.kimberryline.com/desktop/index';
const UVN_DESKTOP_URL = 'http://uvn.longmerchant-in.com/desktop';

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

  if (message.type === 'KML_CLICK_MAIN_WORLD') {
    (async () => {
      try {
        const tabId = _sender && _sender.tab ? _sender.tab.id : null;
        if (!tabId || !message.clickId) {
          sendResponse({ ok: false });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          args: [message.clickId, Boolean(message.dbl)],
          func: (clickId, dbl) => {
            const el = document.querySelector('[data-kb-kml-click="' + clickId + '"]');
            if (!el) return false;
            el.removeAttribute('data-kb-kml-click');
            el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            el.click();
            if (dbl) {
              el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
            }
            return true;
          }
        });
        const ok = Boolean((results || []).some((r) => r && r.result));
        sendResponse({ ok });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === 'KML_SELECT_COMBO_MAIN_WORLD') {
    (async () => {
      try {
        const tabId = _sender && _sender.tab ? _sender.tab.id : null;
        if (!tabId || !message.comboId) {
          sendResponse({ ok: false });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          args: [message.comboId, Array.isArray(message.targetTexts) ? message.targetTexts : []],
          func: (comboId, targetTexts) => {
            const norm = (s) =>
              String(s || '')
                .replace(/\\u00a0/g, ' ')
                .replace(/\\s+/g, ' ')
                .trim()
                .toLowerCase();
            const targets = (targetTexts || []).map(norm).filter(Boolean);
            const comboEl = document.querySelector('[data-kb-kml-combo="' + comboId + '"]');
            if (!comboEl) return { ok: false };
            comboEl.removeAttribute('data-kb-kml-combo');

            const $ = window.jQuery || window.$ || null;

            // Plain native <select>
            if (comboEl.tagName === 'SELECT') {
              const opts = Array.from(comboEl.options || []);
              const matchOpt =
                opts.find((o) => targets.includes(norm(o.text)) || targets.includes(norm(o.value))) ||
                opts.find((o) => targets.some((t) => norm(o.text).includes(t) || norm(o.value).includes(t)));
              if (!matchOpt) return { ok: false, reason: 'option_not_found' };
              comboEl.value = matchOpt.value;
              comboEl.dispatchEvent(new Event('change', { bubbles: true }));
              return { ok: true, selectedText: matchOpt.text, selectedValue: matchOpt.value };
            }

            // EasyUI combobox: locate backing .combobox-f / .combo-f element
            let srcEl = null;
            if (
              comboEl.previousElementSibling &&
              (comboEl.previousElementSibling.classList.contains('combobox-f') ||
                comboEl.previousElementSibling.classList.contains('combo-f') ||
                comboEl.previousElementSibling.tagName === 'SELECT')
            ) {
              srcEl = comboEl.previousElementSibling;
            }
            if (!srcEl && $ && $.data) {
              const allF = Array.from(document.querySelectorAll('.combobox-f, .combo-f, select'));
              for (const el of allF) {
                try {
                  const st = $.data(el, 'combo');
                  if (st && st.combo && st.combo[0] === comboEl) {
                    srcEl = el;
                    break;
                  }
                } catch {}
              }
            }

            if (srcEl && $) {
              try {
                const opts = $(srcEl).combobox('options') || {};
                const valField = opts.valueField || 'value';
                const textField = opts.textField || 'text';
                let data = [];
                try {
                  data = $(srcEl).combobox('getData') || [];
                } catch {}

                if (Array.isArray(data) && data.length > 0) {
                  let matchItem = data.find((item) => {
                    const tv = norm(item && item[textField]);
                    const vv = norm(item && item[valField]);
                    return targets.includes(tv) || targets.includes(vv);
                  });
                  if (!matchItem) {
                    matchItem = data.find((item) => {
                      const tv = norm(item && item[textField]);
                      const vv = norm(item && item[valField]);
                      return targets.some((t) => tv.includes(t) || vv.includes(t));
                    });
                  }
                  if (matchItem) {
                    const nextVal = matchItem[valField];
                    const nextText = matchItem[textField];
                    try {
                      $(srcEl).combobox('select', nextVal);
                    } catch {}
                    try {
                      $(srcEl).combobox('setValue', nextVal);
                    } catch {}
                    return { ok: true, selectedText: String(nextText || ''), selectedValue: String(nextVal || '') };
                  }
                }

                // Fallback: <select> options inside backing element
                if (srcEl.tagName === 'SELECT') {
                  const sOpts = Array.from(srcEl.options || []);
                  const matchOpt =
                    sOpts.find((o) => targets.includes(norm(o.text)) || targets.includes(norm(o.value))) ||
                    sOpts.find((o) => targets.some((t) => norm(o.text).includes(t) || norm(o.value).includes(t)));
                  if (matchOpt) {
                    try {
                      $(srcEl).combobox('select', matchOpt.value);
                    } catch {}
                    try {
                      $(srcEl).combobox('setValue', matchOpt.value);
                    } catch {}
                    return { ok: true, selectedText: matchOpt.text, selectedValue: matchOpt.value };
                  }
                }
              } catch {}
            }

            return { ok: false, reason: 'easyui_api_unavailable' };
          }
        });
        const hit = (results || []).find((r) => r && r.result && r.result.ok);
        sendResponse(hit ? hit.result : { ok: false });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    })();
    return true;
  }

  async function sendKmlMessage(tabId, msg, maxAttempts = 6) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await chrome.tabs.sendMessage(tabId, msg);
        if (res) return res;
      } catch {
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['kml_loader.js']
          });
        } catch {}
      }
      await sleep(500);
    }
    return null;
  }

  async function resolveKmlJobEditUrls(desktopTabId) {
    try {
      const execResults = await chrome.scripting.executeScript({
        target: { tabId: desktopTabId, allFrames: true },
        world: 'MAIN',
        func: () => {
          const rows = Array.from(document.querySelectorAll('tr[data-kb-kml-job][data-kb-kml-seq]'));
          if (rows.length === 0) return [];
          rows.sort((a, b) => Number(a.getAttribute('data-kb-kml-seq')) - Number(b.getAttribute('data-kb-kml-seq')));

          const $ = window.jQuery || window.$ || null;
          const out = [];

          for (const tr of rows) {
            const jobCode = tr.getAttribute('data-kb-kml-job') || '';
            const seq = Number(tr.getAttribute('data-kb-kml-seq') || '0');
            let editUrl = '';
            let debugNote = '';

            // 1) Direct anchor or inline HTML URL
            try {
              const anchor = tr.querySelector('a[href*="biz_shipment/edit"]');
              if (anchor && anchor.getAttribute('href')) {
                editUrl = new URL(anchor.getAttribute('href'), location.href).href;
              }
              if (!editUrl) {
                const html = tr.innerHTML || '';
                const m = html.match(/(\\/?biz_shipment\\/edit\\/\\d+)/i);
                if (m && m[1]) {
                  editUrl = new URL(m[1].startsWith('/') ? m[1] : '/' + m[1], location.href).href;
                }
              }
            } catch {}

            // Locate EasyUI datagrid table, options, and row JSON data for this subgrid row
            let tableF = null;
            let rowIdx = Number(tr.getAttribute('datagrid-row-index'));
            let dgOpts = null;
            let rData = null;

            if ($) {
              try {
                const dgView = tr.closest('.datagrid-view');
                if (dgView) {
                  tableF =
                    dgView.querySelector(':scope > table.datagrid-f') ||
                    dgView.querySelector('table.datagrid-f') ||
                    (dgView.parentElement ? dgView.parentElement.querySelector('table.datagrid-f') : null);
                }
                if (tableF) {
                  try {
                    dgOpts = $(tableF).datagrid('options');
                  } catch {}
                  let dataRows = null;
                  try {
                    dataRows = $(tableF).datagrid('getRows');
                  } catch {}
                  if (!Array.isArray(dataRows) && $.data) {
                    const st = $.data(tableF, 'datagrid');
                    if (st && st.data && Array.isArray(st.data.rows)) dataRows = st.data.rows;
                    if (!dgOpts && st && st.options) dgOpts = st.options;
                  }
                  if (Array.isArray(dataRows)) {
                    if (!isNaN(rowIdx) && dataRows[rowIdx]) {
                      rData = dataRows[rowIdx];
                    } else if (jobCode) {
                      rData = dataRows.find((r) => JSON.stringify(r || '').toUpperCase().includes(jobCode.toUpperCase())) || null;
                    }
                  }
                }
              } catch {}
            }

            // 2) Capture exact URL from KML's own dblclick / onDblClickRow / onDblClickCell by hooking window.open & <a>.click()
            if (!editUrl) {
              let captured = '';
              const hookedWins = [];
              const origAnchorClick = window.HTMLAnchorElement && window.HTMLAnchorElement.prototype ? window.HTMLAnchorElement.prototype.click : null;

              const captureIfUrl = (u) => {
                if (!u) return false;
                const s = String(u).trim();
                if (!s || s === 'about:blank' || /^javascript:/i.test(s)) return false;
                captured = s;
                return true;
              };

              try {
                let curWin = window;
                for (let depth = 0; depth < 6 && curWin; depth++) {
                  try {
                    const orig = curWin.open;
                    hookedWins.push({ win: curWin, orig });
                    curWin.open = function (url) {
                      captureIfUrl(url);
                      return null;
                    };
                    if (curWin === curWin.parent) break;
                    curWin = curWin.parent;
                  } catch {
                    break;
                  }
                }

                if (origAnchorClick) {
                  window.HTMLAnchorElement.prototype.click = function () {
                    const hrefAttr = this.getAttribute('href') || this.href || '';
                    if (this.target === '_blank' || /biz_shipment|edit/i.test(hrefAttr)) {
                      if (captureIfUrl(hrefAttr)) return;
                    }
                    return origAnchorClick.apply(this, arguments);
                  };
                }

                // 2a. Directly invoke EasyUI onDblClickRow / onDblClickCell if defined
                if (dgOpts && typeof dgOpts.onDblClickRow === 'function' && rData) {
                  try {
                    dgOpts.onDblClickRow.call(tableF, isNaN(rowIdx) ? 0 : rowIdx, rData);
                  } catch {}
                }
                if (!captured && dgOpts && typeof dgOpts.onDblClickCell === 'function') {
                  try {
                    const jobTd = tr.querySelector('td[field*="job"], td[field]') || tr.querySelector('td');
                    const fld = jobTd ? jobTd.getAttribute('field') || '' : '';
                    dgOpts.onDblClickCell.call(tableF, isNaN(rowIdx) ? 0 : rowIdx, fld, jobCode);
                  } catch {}
                }

                // 2b. Trigger jQuery & native dblclick on cell and row
                const targetCell = tr.querySelector('td[field*="job"], td[field]') || tr.querySelector('td') || tr;
                if (!captured && $) {
                  try {
                    $(targetCell).trigger('dblclick');
                  } catch {}
                  if (!captured) {
                    try {
                      $(tr).trigger('dblclick');
                    } catch {}
                  }
                }
                if (!captured) {
                  try {
                    targetCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2, view: window }));
                  } catch {}
                }
              } finally {
                for (const item of hookedWins) {
                  try {
                    item.win.open = item.orig;
                  } catch {}
                }
                if (origAnchorClick) {
                  window.HTMLAnchorElement.prototype.click = origAnchorClick;
                }
              }

              if (captured) {
                try {
                  editUrl = new URL(captured, location.href).href;
                } catch {
                  editUrl = captured;
                }
              }
            }

            // 3) Inspect onDblClickRow source + EasyUI row JSON data for shipment ID
            if (!editUrl && rData) {
              try {
                // 3a. Parse exact field name from onDblClickRow function source if present
                if (dgOpts && typeof dgOpts.onDblClickRow === 'function') {
                  const fnSrc = dgOpts.onDblClickRow.toString();
                  const srcMatch = fnSrc.match(/biz_shipment\\/edit\\/['"]?\\s*\\+\\s*[a-zA-Z0-9_$]+\\.([a-zA-Z0-9_$]+)/i);
                  if (srcMatch && srcMatch[1] && rData[srcMatch[1]]) {
                    editUrl = new URL('/biz_shipment/edit/' + String(rData[srcMatch[1]]).trim(), location.href).href;
                  }
                }
                // 3b. Known ID keys on row data
                if (!editUrl) {
                  const preferredKeys = ['id', 'shipment_id', 'biz_shipment_id', 'ship_id', 's_id', 'biz_id', 'job_id', 'shipmentId', 'ID'];
                  let idVal = null;
                  for (const k of preferredKeys) {
                    if (rData[k] !== undefined && rData[k] !== null && /^\\d+$/.test(String(rData[k]).trim())) {
                      idVal = String(rData[k]).trim();
                      break;
                    }
                  }
                  if (!idVal) {
                    for (const [k, v] of Object.entries(rData)) {
                      if (/id$/i.test(k) && v !== null && v !== undefined && /^\\d+$/.test(String(v).trim()) && Number(v) > 0) {
                        idVal = String(v).trim();
                        break;
                      }
                    }
                  }
                  if (idVal) {
                    editUrl = new URL('/biz_shipment/edit/' + idVal, location.href).href;
                  }
                }
              } catch {}
            }

            if (!editUrl) {
              const rKeys = rData ? Object.keys(rData).slice(0, 8).join(',') : 'no_rData';
              debugNote = 'tableF=' + Boolean(tableF) + ',idx=' + rowIdx + ',keys=' + rKeys;
            }

            out.push({ seq, jobCode, editUrl, debugNote });
          }

          return out;
        }
      });

      const merged = [];
      for (const item of execResults || []) {
        if (item && Array.isArray(item.result) && item.result.length > 0) {
          merged.push(...item.result);
        }
      }
      merged.sort((a, b) => a.seq - b.seq);
      return merged;
    } catch {
      return [];
    }
  }

  async function triggerMainWorldDblClickRow(desktopTabId, seq, jobCode) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: desktopTabId, allFrames: true },
        world: 'MAIN',
        args: [seq, jobCode],
        func: (targetSeq, targetJob) => {
          const tr =
            document.querySelector('tr[data-kb-kml-seq="' + targetSeq + '"]') ||
            (targetJob ? document.querySelector('tr[data-kb-kml-job="' + targetJob + '"]') : null);
          if (!tr) return false;
          const $ = window.jQuery || window.$ || null;
          const targetCell = tr.querySelector('td[field*="job"], td[field]') || tr.querySelector('td') || tr;

          // 1) Try native click + dblclick sequence
          try {
            targetCell.scrollIntoView({ behavior: 'instant', block: 'nearest' });
          } catch {}
          targetCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1, view: window }));
          targetCell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, detail: 1, view: window }));
          targetCell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, view: window }));
          targetCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2, view: window }));
          targetCell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, detail: 2, view: window }));
          targetCell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2, view: window }));
          targetCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2, view: window }));

          // 2) Also trigger via jQuery if present
          if ($) {
            try {
              $(targetCell).trigger('dblclick');
            } catch {}
          }
          return true;
        }
      });
    } catch {}
  }

  async function waitForNewKmlTab(beforeTabIds, timeoutMs = 5500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const tabs = await chrome.tabs.query({
        url: ['http://kml.kimberryline.com/*', 'https://kml.kimberryline.com/*']
      });
      const created = tabs.find((t) => t.id !== undefined && !beforeTabIds.has(t.id));
      if (created) return created;
      await sleep(250);
    }
    return null;
  }

  if (message.type === 'KIMBERRY_FETCH_KML_BOOKING') {
    (async () => {
      const originTabId = _sender && _sender.tab ? _sender.tab.id : null;
      const originWindowId = _sender && _sender.tab ? _sender.tab.windowId : null;
      const requestId = message.requestId || '';

      const notifyProgress = (text) => {
        if (originTabId !== null && originTabId !== undefined) {
          chrome.tabs
            .sendMessage(originTabId, {
              type: 'KIMBERRY_KML_PROGRESS',
              requestId,
              text
            })
            .catch(() => {});
        }
      };

      const switchBackToKimberry = async () => {
        try {
          if (originWindowId !== undefined && originWindowId !== null) {
            await chrome.windows.update(originWindowId, { focused: true }).catch(() => {});
          }
          if (originTabId !== undefined && originTabId !== null) {
            await chrome.tabs.update(originTabId, { active: true }).catch(() => {});
          }
        } catch {}
      };

      try {
        const mode = message.mode === 'booking_cost' ? 'booking_cost' : 'payment_import';
        const searchField = message.searchField === 'consol_no' ? 'consol_no' : 'booking';
        const booking = String(message.booking || '').trim();
        const consolQuery = String(message.consol || '').trim();
        const searchValue = searchField === 'consol_no' ? (consolQuery || booking) : (booking || consolQuery);

        if (!searchValue) {
          sendResponse({
            ok: false,
            error: searchField === 'consol_no' ? 'Chưa có số Consol để tìm trên KML.' : 'Chưa có số Booking để tìm trên KML.'
          });
          return;
        }

        const kmlTabs = await chrome.tabs.query({
          url: ['http://kml.kimberryline.com/*', 'https://kml.kimberryline.com/*']
        });
        let targetTab =
          kmlTabs.find((t) => (t.url || '').includes('/desktop/index')) ||
          kmlTabs.find((t) => t.active) ||
          kmlTabs[0];

        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: KML_DESKTOP_URL, active: true });
          await waitForTabComplete(targetTab.id, 25000);
        } else {
          if (targetTab.windowId !== undefined) {
            await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
          }
          await chrome.tabs.update(targetTab.id, { active: true });
          await sleep(350);
        }

        notifyProgress(
          searchField === 'consol_no'
            ? 'Đang tìm Consol ' + searchValue + ' (consol_no) trong mục Shipment trên System KML...'
            : 'Đang tìm Booking ' + searchValue + ' trong mục Shipment trên System KML...'
        );

        let activeBooking = booking;
        let searchResult = await sendKmlMessage(
          targetTab.id,
          {
            type: 'KML_EXECUTE_SEARCH',
            booking: activeBooking,
            consol: consolQuery,
            searchField,
            searchValue,
            mode
          },
          5
        );

        // Fallback: if searching BOOKING NO returned 0 rows, try 4合1搜索 to resolve the real Booking No
        if (
          searchResult &&
          !searchResult.ok &&
          searchField === 'booking' &&
          searchResult.canFallbackFourInOne
        ) {
          notifyProgress(
            'Không thấy ' + activeBooking + ' theo BOOKING NO — đang tra cứu ô 4合1搜索 để lấy Booking đúng...'
          );

          const before4in1Tabs = await chrome.tabs.query({
            url: ['http://kml.kimberryline.com/*', 'https://kml.kimberryline.com/*']
          });
          const before4in1Ids = new Set(before4in1Tabs.map((t) => t.id));

          const trig = await sendKmlMessage(
            targetTab.id,
            {
              type: 'KML_TRIGGER_FOUR_IN_ONE',
              booking: activeBooking
            },
            4
          );

          let resolvedBooking = '';
          if (trig && trig.ok) {
            for (let tick = 0; tick < 26; tick++) {
              // Path A: 4合1搜索 opened a new browser tab
              const curKmlTabs = await chrome.tabs.query({
                url: ['http://kml.kimberryline.com/*', 'https://kml.kimberryline.com/*']
              });
              const fourTab = curKmlTabs.find(
                (t) => t.id !== undefined && !before4in1Ids.has(t.id)
              );
              if (fourTab && fourTab.id !== undefined) {
                try {
                  await waitForTabComplete(fourTab.id, 18000);
                  const scraped4 = await sendKmlMessage(
                    fourTab.id,
                    {
                      type: 'KML_SCRAPE_FOUR_IN_ONE_BOOKING',
                      query: activeBooking,
                      waitForResults: true
                    },
                    6
                  );
                  if (scraped4 && scraped4.ok && scraped4.bookingNo) {
                    resolvedBooking = String(scraped4.bookingNo).trim();
                  }
                } finally {
                  if (fourTab.id !== targetTab.id) {
                    await chrome.tabs.remove(fourTab.id).catch(() => {});
                  }
                  await chrome.tabs.update(targetTab.id, { active: true }).catch(() => {});
                  await sleep(300);
                }
                break;
              }

              // Path B: 4合1搜索 opened a modal/iframe inside the current KML desktop tab
              const inTab4 = await sendKmlMessage(
                targetTab.id,
                {
                  type: 'KML_SCRAPE_FOUR_IN_ONE_BOOKING',
                  query: activeBooking,
                  waitForResults: false
                },
                1
              );
              if (inTab4 && inTab4.ok && inTab4.bookingNo) {
                resolvedBooking = String(inTab4.bookingNo).trim();
                break;
              }

              await sleep(380);
            }
          }

          if (resolvedBooking) {
            activeBooking = resolvedBooking;
            notifyProgress(
              'Đã tìm thấy Booking đúng từ 4合1搜索: ' +
                resolvedBooking +
                ' — đang nhập vào ô bên cạnh like và tìm lại...'
            );
            await chrome.tabs.update(targetTab.id, { active: true }).catch(() => {});
            await sleep(300);

            searchResult = await sendKmlMessage(
              targetTab.id,
              {
                type: 'KML_EXECUTE_SEARCH',
                booking: resolvedBooking,
                consol: consolQuery,
                searchField: 'booking',
                searchValue: resolvedBooking,
                mode,
                isRetry: true
              },
              5
            );
          } else {
            searchResult = {
              ok: false,
              error:
                'Không tìm thấy Booking ' +
                booking +
                ' trên System KML (đã thử tra cứu thêm ở ô 4合1搜索 nhưng không có mã Booking tương ứng).'
            };
          }
        }

        if (!searchResult) {
          await switchBackToKimberry();
          sendResponse({
            ok: false,
            error: 'Không kết nối được với tab KML (http://kml.kimberryline.com/desktop/index). Hãy tải lại (F5) tab KML rồi thử lại.'
          });
          return;
        }

        if (!searchResult.ok) {
          await switchBackToKimberry();
          sendResponse(searchResult);
          return;
        }

        const consol = searchResult.consol || consolQuery || '';
        const jobCodes = Array.isArray(searchResult.jobCodes) ? searchResult.jobCodes : [];
        const baseItems = Array.isArray(searchResult.items)
          ? searchResult.items
          : jobCodes.map((code, idx) => ({ seq: idx, jobCode: code, directUrl: '' }));

        // Resolve each job's edit URL (/biz_shipment/edit/<id>) in reversed order (last row -> first row)
        const resolvedList = await resolveKmlJobEditUrls(targetTab.id);
        const urlBySeq = new Map();
        for (const r of resolvedList) {
          if (r && r.editUrl) urlBySeq.set(r.seq, r.editUrl);
        }

        const detailedJobs = [];
        const totalJobs = baseItems.length;
        let stoppedZeroCost = false;
        let stoppedJobCode = '';

        for (let idx = 0; idx < totalJobs; idx++) {
          const item = baseItems[idx];
          const jobCode = item.jobCode;
          const editUrl = item.directUrl || urlBySeq.get(item.seq) || '';
          const stepLabel =
            mode === 'booking_cost'
              ? 'Đang mở Job ' + (idx + 1) + '/' + totalJobs + ' (' + jobCode + '): mở Billing POD lấy VND Cost & VND Sell...'
              : 'Đang mở Job ' + (idx + 1) + '/' + totalJobs + ' (' + jobCode + '): lấy Container & Billing POD (VND Sell)...';
          notifyProgress(stepLabel);
          chrome.tabs
            .sendMessage(targetTab.id, {
              type: 'KML_UPDATE_HUD',
              text: stepLabel,
              percent: Math.round(20 + ((idx + 0.3) / Math.max(totalJobs, 1)) * 75)
            })
            .catch(() => {});

          let jobTab = null;
          let hitZeroCostThisJob = false;
          let hitZeroCostCode = jobCode;
          try {
            if (editUrl) {
              jobTab = await chrome.tabs.create({ url: editUrl, active: true });
            } else {
              // Fallback: activate desktop tab, real MAIN-world double-click on subgrid row, and detect newly opened tab
              await chrome.tabs.update(targetTab.id, { active: true }).catch(() => {});
              await sleep(250);
              const existingTabs = await chrome.tabs.query({
                url: ['http://kml.kimberryline.com/*', 'https://kml.kimberryline.com/*']
              });
              const beforeIds = new Set(existingTabs.map((t) => t.id));
              await triggerMainWorldDblClickRow(targetTab.id, item.seq, jobCode);
              jobTab = await waitForNewKmlTab(beforeIds, 6000);
            }

            if (jobTab && jobTab.id !== undefined) {
              await chrome.tabs.update(jobTab.id, { active: true }).catch(() => {});
              await waitForTabComplete(jobTab.id, 22000);

              const scraped = await sendKmlMessage(
                jobTab.id,
                {
                  type: 'KML_SCRAPE_JOB_DETAIL',
                  jobCode,
                  index: idx + 1,
                  total: totalJobs,
                  mode
                },
                6
              );

              if (scraped && scraped.ok) {
                const resolvedCode = scraped.jobCode || jobCode;
                const resolvedCost = Number(scraped.cost) || 0;
                const resolvedCostFound = Boolean(scraped.costFound);
                detailedJobs.push({
                  jobCode: resolvedCode,
                  cont20: Number(scraped.cont20) || 0,
                  cont40: Number(scraped.cont40) || 0,
                  sell: Number(scraped.sell) || 0,
                  sellFound: Boolean(scraped.sellFound),
                  cost: resolvedCost,
                  costFound: resolvedCostFound,
                  rawBoxInfo: scraped.rawBoxInfo || '',
                  sellSource: scraped.sellSource || '',
                  costSource: scraped.costSource || ''
                });

                if (mode === 'booking_cost' && resolvedCostFound && resolvedCost === 0) {
                  hitZeroCostThisJob = true;
                  hitZeroCostCode = resolvedCode;
                }
              } else {
                detailedJobs.push({
                  jobCode,
                  cont20: 0,
                  cont40: 0,
                  sell: 0,
                  sellFound: false,
                  cost: 0,
                  costFound: false,
                  rawBoxInfo: '',
                  sellSource: (scraped && scraped.error) || 'scrape_failed',
                  costSource: (scraped && scraped.error) || 'scrape_failed'
                });
              }
            } else {
              detailedJobs.push({
                jobCode,
                cont20: 0,
                cont40: 0,
                sell: 0,
                sellFound: false,
                cost: 0,
                costFound: false,
                rawBoxInfo: '',
                sellSource: 'tab_open_failed',
                costSource: 'tab_open_failed'
              });
            }
          } catch {
            detailedJobs.push({
              jobCode,
              cont20: 0,
              cont40: 0,
              sell: 0,
              sellFound: false,
              cost: 0,
              costFound: false,
              rawBoxInfo: '',
              sellSource: 'error',
              costSource: 'error'
            });
          } finally {
            if (jobTab && jobTab.id !== undefined && jobTab.id !== targetTab.id) {
              await chrome.tabs.remove(jobTab.id).catch(() => {});
            }
          }

          if (hitZeroCostThisJob) {
            stoppedZeroCost = true;
            stoppedJobCode = hitZeroCostCode;
            const stopMsg =
              'DỪNG UPLOAD COST: Job ' +
              stoppedJobCode +
              ' (Consol ' +
              consol +
              ') có VND cost = 0 tại Billing POD!';
            notifyProgress(stopMsg);
            chrome.tabs
              .sendMessage(targetTab.id, {
                type: 'KML_UPDATE_HUD',
                text: stopMsg,
                percent: 100,
                keepVisible: false
              })
              .catch(() => {});
            break;
          }
        }

        if (stoppedZeroCost) {
          await switchBackToKimberry();
          sendResponse({
            ok: false,
            stoppedZeroCost: true,
            stoppedJobCode,
            consol,
            jobCodes,
            jobs: detailedJobs,
            error:
              'Đã dừng tất cả: Job ' +
              stoppedJobCode +
              ' (Consol ' +
              consol +
              ') có giá trị VND cost = 0 trên Billing POD.'
          });
          return;
        }

        chrome.tabs
          .sendMessage(targetTab.id, {
            type: 'KML_UPDATE_HUD',
            text:
              mode === 'booking_cost'
                ? 'Hoàn tất đọc VND Cost & VND Sell cho ' + detailedJobs.length + ' Job từ KML! Đang quay lại Kimberry...'
                : 'Hoàn tất tải ' + detailedJobs.length + ' Job từ KML! Đang quay lại Kimberry...',
            percent: 100,
            keepVisible: false
          })
          .catch(() => {});

        await switchBackToKimberry();

        sendResponse({
          ok: true,
          consol,
          jobCodes,
          jobs: detailedJobs
        });
      } catch (err) {
        await switchBackToKimberry();
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    })();
    return true;
  }

  async function sendUvnMessage(tabId, msg, maxAttempts = 6) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await chrome.tabs.sendMessage(tabId, msg);
        if (res) return res;
      } catch {
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['uvn_loader.js']
          });
        } catch {}
      }
      await sleep(500);
    }
    return null;
  }

  if (message.type === 'KIMBERRY_FETCH_UVN_HBL') {
    (async () => {
      const originTabId = _sender && _sender.tab ? _sender.tab.id : null;
      const originWindowId = _sender && _sender.tab ? _sender.tab.windowId : null;
      const requestId = message.requestId || '';

      const notifyProgress = (text, current, total) => {
        if (originTabId !== null && originTabId !== undefined) {
          chrome.tabs
            .sendMessage(originTabId, {
              type: 'KIMBERRY_UVN_PROGRESS',
              requestId,
              text,
              current,
              total
            })
            .catch(() => {});
        }
      };

      const notifyItemResult = (item) => {
        if (originTabId !== null && originTabId !== undefined) {
          chrome.tabs
            .sendMessage(originTabId, {
              type: 'KIMBERRY_UVN_ITEM_RESULT',
              requestId,
              jobId: item.jobId,
              jobCode: item.jobCode,
              hbl: item.hbl,
              codes: item.codes || []
            })
            .catch(() => {});
        }
      };

      const switchBackToKimberry = async () => {
        try {
          if (originWindowId !== undefined && originWindowId !== null) {
            await chrome.windows.update(originWindowId, { focused: true }).catch(() => {});
          }
          if (originTabId !== undefined && originTabId !== null) {
            await chrome.tabs.update(originTabId, { active: true }).catch(() => {});
          }
        } catch {}
      };

      const results = [];
      try {
        const inputJobs = Array.isArray(message.jobs) ? message.jobs : [];
        const pendingJobs = inputJobs
          .map((j) => ({
            jobId: String((j && j.jobId) || '').trim(),
            jobCode: String((j && j.jobCode) || '').trim()
          }))
          .filter((j) => j.jobId && j.jobCode);

        if (pendingJobs.length === 0) {
          sendResponse({
            ok: false,
            error: 'Không có Job nào thiếu HBL để tìm trên UVN.',
            results: []
          });
          return;
        }

        const uvnTabs = await chrome.tabs.query({
          url: ['http://uvn.longmerchant-in.com/*', 'https://uvn.longmerchant-in.com/*']
        });
        let targetTab =
          uvnTabs.find((t) => (t.url || '').includes('/desktop')) ||
          uvnTabs.find((t) => t.active) ||
          uvnTabs[0];

        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: UVN_DESKTOP_URL, active: true });
          await waitForTabComplete(targetTab.id, 25000);
        } else {
          if (targetTab.windowId !== undefined) {
            await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
          }
          await chrome.tabs.update(targetTab.id, { active: true });
          await sleep(350);
        }

        const total = pendingJobs.length;
        let stoppedEarly = false;
        let fatalError = '';

        for (let idx = 0; idx < total; idx++) {
          const item = pendingJobs[idx];
          const progressText =
            'Đang tìm HBL trên UVN (' + (idx + 1) + '/' + total + '): ' + item.jobCode + '...';
          notifyProgress(progressText, idx + 1, total);

          const res = await sendUvnMessage(
            targetTab.id,
            {
              type: 'UVN_SEARCH_HBL',
              jobCode: item.jobCode,
              index: idx + 1,
              total
            },
            5
          );

          if (!res) {
            fatalError =
              'Không kết nối được với tab UVN (http://uvn.longmerchant-in.com/desktop). Hãy tải lại (F5) tab UVN rồi thử lại.';
            break;
          }

          if (res.stopped) {
            stoppedEarly = true;
            break;
          }

          if (res.fatal) {
            fatalError = res.error || 'Lỗi khi thao tác trên trang UVN.';
            break;
          }

          const hblValue = String(res.hbl || '').trim();
          const codes = Array.isArray(res.codes) ? res.codes : [];
          const entry = {
            jobId: item.jobId,
            jobCode: item.jobCode,
            hbl: hblValue,
            codes,
            error: res.ok ? '' : (res.error || '')
          };
          results.push(entry);

          if (hblValue) {
            notifyItemResult(entry);
          }

          await sleep(220);
        }

        const foundCount = results.filter((r) => r.hbl).length;
        chrome.tabs
          .sendMessage(targetTab.id, {
            type: 'UVN_UPDATE_HUD',
            text: fatalError
              ? 'Dừng Upload HBL: ' + fatalError
              : stoppedEarly
                ? 'Đã dừng theo yêu cầu. Đã lấy HBL cho ' + foundCount + '/' + results.length + ' Job.'
                : 'Hoàn tất Upload HBL (' + foundCount + '/' + total + ' Job có mã VNSHA). Đang quay lại Kimberry...',
            percent: 100,
            keepVisible: false
          })
          .catch(() => {});

        await switchBackToKimberry();

        if (fatalError && foundCount === 0) {
          sendResponse({
            ok: false,
            error: fatalError,
            results
          });
          return;
        }

        sendResponse({
          ok: true,
          stopped: stoppedEarly,
          warning: fatalError || undefined,
          results
        });
      } catch (err) {
        await switchBackToKimberry();
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err),
          results
        });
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
      return;
    }

    if (event.data.type === 'KIMBERRY_KML_LOAD') {
      const requestId = event.data.requestId || '';
      try {
        chrome.runtime.sendMessage(
          {
            type: 'KIMBERRY_FETCH_KML_BOOKING',
            requestId,
            booking: event.data.booking,
            consol: event.data.consol,
            searchField: event.data.searchField,
            mode: event.data.mode
          },
          (response) => {
            const runtimeErr = chrome.runtime.lastError;
            window.postMessage(
              {
                type: 'KIMBERRY_KML_LOAD_RESULT',
                requestId,
                ok: !runtimeErr && Boolean(response && response.ok),
                stoppedZeroCost: Boolean(response && response.stoppedZeroCost),
                stoppedJobCode: response && response.stoppedJobCode ? response.stoppedJobCode : '',
                consol: response && response.consol ? response.consol : '',
                jobCodes: response && Array.isArray(response.jobCodes) ? response.jobCodes : [],
                jobs: response && Array.isArray(response.jobs) ? response.jobs : [],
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
            type: 'KIMBERRY_KML_LOAD_RESULT',
            requestId,
            ok: false,
            consol: '',
            jobCodes: [],
            jobs: [],
            error: err && err.message ? err.message : 'Lỗi kết nối Extension khi tải KML.'
          },
          '*'
        );
      }
      return;
    }

    if (event.data.type === 'KIMBERRY_UVN_UPLOAD_HBL') {
      const requestId = event.data.requestId || '';
      try {
        chrome.runtime.sendMessage(
          {
            type: 'KIMBERRY_FETCH_UVN_HBL',
            requestId,
            jobs: Array.isArray(event.data.jobs) ? event.data.jobs : []
          },
          (response) => {
            const runtimeErr = chrome.runtime.lastError;
            window.postMessage(
              {
                type: 'KIMBERRY_UVN_UPLOAD_HBL_RESULT',
                requestId,
                ok: !runtimeErr && Boolean(response && response.ok),
                stopped: Boolean(response && response.stopped),
                warning: response && response.warning ? response.warning : undefined,
                results: response && Array.isArray(response.results) ? response.results : [],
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
            type: 'KIMBERRY_UVN_UPLOAD_HBL_RESULT',
            requestId,
            ok: false,
            results: [],
            error: err && err.message ? err.message : 'Lỗi kết nối Extension khi tải HBL từ UVN.'
          },
          '*'
        );
      }
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || !message.type) return;

    if (message.type === 'KIMBERRY_KML_PROGRESS') {
      window.postMessage(
        {
          type: 'KIMBERRY_KML_PROGRESS',
          requestId: message.requestId || '',
          text: message.text || ''
        },
        '*'
      );
      return;
    }

    if (message.type === 'KIMBERRY_UVN_PROGRESS') {
      window.postMessage(
        {
          type: 'KIMBERRY_UVN_PROGRESS',
          requestId: message.requestId || '',
          text: message.text || '',
          current: message.current,
          total: message.total
        },
        '*'
      );
      return;
    }

    if (message.type === 'KIMBERRY_UVN_ITEM_RESULT') {
      window.postMessage(
        {
          type: 'KIMBERRY_UVN_ITEM_RESULT',
          requestId: message.requestId || '',
          jobId: message.jobId || '',
          jobCode: message.jobCode || '',
          hbl: message.hbl || '',
          codes: Array.isArray(message.codes) ? message.codes : []
        },
        '*'
      );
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

  async function selectUnitFromCombobox(inputEl, unitText) {
    if (!inputEl || !unitText) return false;
    const raw = String(unitText).trim();
    if (!raw) return false;

    const okExact = await selectFromCombobox(inputEl, raw, 420);
    if (okExact) return true;

    // Fallback: try without apostrophe (e.g. "Cont 20'" -> "Cont 20") if AMIS unit list omits it
    const alt = raw.replace(/['\\u2032]/g, '').trim();
    if (alt && alt !== raw) {
      return await selectFromCombobox(inputEl, alt, 420);
    }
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
      const detectedHasCont20 = items.some((it) => {
        const u = normalizeText(it && it.unit);
        return u.includes('cont') && u.includes('20');
      });
      const detectedHasCont40 = items.some((it) => {
        const u = normalizeText(it && it.unit);
        return u.includes('cont') && u.includes('40');
      });
      const shouldFillContainerUnit =
        payload.fillContainerUnit !== undefined
          ? Boolean(payload.fillContainerUnit)
          : detectedHasCont20 && detectedHasCont40;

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

        // 7a-2. ĐVT: chỉ nhập rõ từng loại (Cont 20' / Cont 40') khi bảng có đủ cả 2 loại cont;
        // nếu chỉ có 1 loại "Cont" thì giữ nguyên ĐVT mặc định của AMIS như code cũ.
        if (shouldFillContainerUnit && item.unit && colMap.unit !== undefined) {
          const unitNorm = normalizeText(item.unit);
          if (unitNorm.includes('cont') && (unitNorm.includes('20') || unitNorm.includes('40'))) {
            const unitInput = await activateCellInput(row, colMap.unit, colMap.ths?.unit);
            if (unitInput) {
              await selectUnitFromCombobox(unitInput, item.unit);
              await sleep(220);
            }
          }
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

const KML_LOADER_JS = `(() => {
  if (window.__KIMBERRY_KML_LOADER_LOADED__) return;
  window.__KIMBERRY_KML_LOADER_LOADED__ = true;

  let isRunning = false;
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
    const win = el.ownerDocument && el.ownerDocument.defaultView ? el.ownerDocument.defaultView : window;
    const style = win.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getAllDocs(rootDoc = document, visited = new Set()) {
    const docs = [];
    if (!rootDoc || visited.has(rootDoc)) return docs;
    visited.add(rootDoc);
    docs.push(rootDoc);
    try {
      const frames = rootDoc.querySelectorAll('iframe, frame');
      for (const fr of frames) {
        try {
          if (fr.contentDocument && !visited.has(fr.contentDocument)) {
            docs.push(...getAllDocs(fr.contentDocument, visited));
          }
        } catch {}
      }
    } catch {}
    return docs;
  }

  function clickEl(el, dbl = false) {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    } catch {}

    const anchor = el.closest ? el.closest('a[href]') : null;
    const rawHref = anchor ? String(anchor.getAttribute('href') || '').trim() : '';
    const isJsUrl = /^javascript:/i.test(rawHref);
    const isDummyJsUrl = /^javascript:\\s*(?:void\\s*\\(\\s*0\\s*\\)|;)?\\s*;?\\s*$/i.test(rawHref);

    // Real javascript:fn() URL must be clicked in MAIN world so Chrome MV3 extension CSP doesn't block it
    if (isJsUrl && !isDummyJsUrl) {
      const clickId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      el.setAttribute('data-kb-kml-click', clickId);
      try {
        chrome.runtime.sendMessage({ type: 'KML_CLICK_MAIN_WORLD', clickId, dbl });
      } catch {}
      return;
    }

    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));

    // For EasyUI dummy <a href="javascript:void(0)"> links, capture-phase preventDefault stops MV3 CSP error even if inner handlers call stopPropagation()
    if (anchor && isDummyJsUrl) {
      const preventDummyNav = (ev) => {
        ev.preventDefault();
      };
      anchor.addEventListener('click', preventDummyNav, { capture: true, once: true });
      try {
        el.click();
      } finally {
        anchor.removeEventListener('click', preventDummyNav, { capture: true });
      }
    } else {
      el.click();
    }

    if (dbl) {
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    }
  }

  function setInputValue(inputEl, val) {
    if (!inputEl) return;
    const strVal = val === null || val === undefined ? '' : String(val);
    const win = inputEl.ownerDocument && inputEl.ownerDocument.defaultView ? inputEl.ownerDocument.defaultView : window;
    const proto = inputEl.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    inputEl.focus();
    if (desc && desc.set) {
      desc.set.call(inputEl, strVal);
    } else {
      inputEl.value = strVal;
    }
    // Also sync jQuery EasyUI textbox hidden value input if present
    const textboxWrap = inputEl.closest('.textbox, .combo');
    if (textboxWrap) {
      const hiddenInputs = textboxWrap.querySelectorAll('input.textbox-value, input[type="hidden"]');
      for (const h of hiddenInputs) {
        h.value = strVal;
      }
    }
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
  }

  // ==================== FLOATING STATUS HUD ====================
  function updateHud(text, percent, keepVisible = true) {
    let hud = document.getElementById('kb-kml-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'kb-kml-hud';
      hud.style.cssText = [
        'position:fixed',
        'right:18px',
        'bottom:18px',
        'z-index:2147483647',
        'width:330px',
        'background:#0f172a',
        'color:#f8fafc',
        'border-radius:12px',
        'padding:13px 15px',
        'box-shadow:0 16px 36px rgba(15,23,42,0.4)',
        'border:1px solid rgba(251,146,60,0.45)',
        'font-family:Inter,system-ui,-apple-system,sans-serif',
        'font-size:13px'
      ].join(';');
      hud.innerHTML = \`
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-weight:700;color:#fb923c;">
          <span>Kimberry ← KML Auto-Load</span>
          <button id="kb-kml-close" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;line-height:1;">×</button>
        </div>
        <div id="kb-kml-status" style="color:#e2e8f0;margin-bottom:8px;">Đang kết nối System KML...</div>
        <div style="height:5px;background:#1e293b;border-radius:999px;overflow:hidden;">
          <div id="kb-kml-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#f97316,#38bdf8);transition:width 0.25s ease;"></div>
        </div>
      \`;
      document.body.appendChild(hud);
      hud.querySelector('#kb-kml-close').addEventListener('click', () => hud.remove());
    }
    const st = hud.querySelector('#kb-kml-status');
    const bar = hud.querySelector('#kb-kml-bar');
    if (st) st.textContent = text;
    if (bar && typeof percent === 'number') bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    if (!keepVisible) {
      setTimeout(() => {
        const el = document.getElementById('kb-kml-hud');
        if (el) el.remove();
      }, 3500);
    }
  }

  // ==================== KML DOM LOCATORS ====================
  function isLoginPage() {
    const passInput = document.querySelector('input[type="password"]');
    return Boolean(passInput && isVisible(passInput));
  }

  function findShipmentDesktopIcon() {
    const nodes = Array.from(document.querySelectorAll('a, li, div, span, td')).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('.window, .panel-header, .tabs, .datagrid')) return false;
      const t = normalizeText(el.innerText || el.textContent);
      return t === 'shipment';
    });
    if (nodes.length === 0) return null;
    // Prefer the clickable desktop icon wrapper (prefer element containing an <img> or innermost icon box)
    const withImg = nodes.find((el) => el.querySelector('img'));
    if (withImg) return withImg;
    nodes.sort((a, b) => a.children.length - b.children.length);
    return nodes[0];
  }

  function findShipmentGridDoc() {
    for (const doc of getAllDocs()) {
      const headers = Array.from(doc.querySelectorAll('.datagrid-header td, th')).filter(isVisible);
      const texts = headers.map((h) => normalizeText(h.innerText || h.textContent));
      if (
        texts.some((t) => t.includes('booking_etd') || t === 'pol' || t.includes('consol pod') || t.includes('shipment pod')) &&
        texts.some((t) => t.includes('vessel') || t.includes('carrier'))
      ) {
        return doc;
      }
    }
    return null;
  }

  function findQueryDialogInfo() {
    for (const doc of getAllDocs()) {
      // 1) Strongly prefer the full EasyUI Query window/dialog that contains BOTH the top 4合1搜索 row AND the bottom "reset" button
      const fullDialogs = Array.from(doc.querySelectorAll('.window, .panel, .dialog-content, form, div')).filter((el) => {
        if (!isVisible(el)) return false;
        const txt = normalizeText(el.innerText || '');
        const hasSearch = txt.includes('search');
        const hasReset = txt.includes('reset');
        const hasFourOrBooking =
          txt.includes('4合1搜索') ||
          txt.includes('booking no') ||
          txt.includes('consol_no') ||
          txt.includes('query');
        if (!hasSearch || !hasReset || !hasFourOrBooking) return false;
        const visibleInputs = Array.from(
          el.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])')
        ).filter(isVisible);
        return visibleInputs.length >= 2;
      });
      if (fullDialogs.length > 0) {
        fullDialogs.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        return { doc, container: fullDialogs[0] };
      }

      // 2) Fallback: EasyUI .window whose title is "Query"
      const queryWin = Array.from(doc.querySelectorAll('.window')).find((w) => {
        if (!isVisible(w)) return false;
        const title = normalizeText(w.querySelector('.panel-title')?.innerText || '');
        return title === 'query' || title.includes('query');
      });
      if (queryWin) {
        return { doc, container: queryWin };
      }
    }
    return null;
  }

  function findShipmentToolbarSearchBtn(doc) {
    const candidates = Array.from(doc.querySelectorAll('a, button, span, div')).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('.window, .messager-window')) return false;
      const t = normalizeText(el.innerText || el.textContent);
      return t === 'search';
    });
    if (candidates.length === 0) return null;
    const innermost = candidates.filter((el) => !candidates.some((o) => o !== el && el.contains(o)));
    const pool = innermost.length > 0 ? innermost : candidates;
    // Toolbar search button is near top of the Shipment window (top < 120)
    pool.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return pool[0];
  }

  function isGridLoading(doc) {
    const masks = Array.from(doc.querySelectorAll('.datagrid-mask, .datagrid-mask-msg')).filter(isVisible);
    return masks.length > 0;
  }

  function getMainShipmentRows(doc) {
    // Exclude rows inside nested .datagrid-row-detail subgrids
    const rows = Array.from(doc.querySelectorAll('.datagrid-view2 .datagrid-btable tbody tr.datagrid-row, .datagrid-btable tbody tr.datagrid-row')).filter((tr) => {
      if (!isVisible(tr)) return false;
      if (tr.closest('.datagrid-row-detail')) return false;
      return true;
    });
    // Deduplicate by datagrid-row-index (EasyUI renders view1 & view2 rows)
    const seen = new Set();
    const unique = [];
    for (const r of rows) {
      const idx = r.getAttribute('datagrid-row-index');
      if (idx !== null) {
        if (seen.has(idx)) continue;
        seen.add(idx);
      }
      unique.push(r);
    }
    return unique;
  }

  function findFirstExpander(doc) {
    const expanders = Array.from(doc.querySelectorAll('.datagrid-row-expander')).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('.datagrid-row-detail')) return false;
      return true;
    });
    if (expanders.length > 0) return expanders[0];

    // Fallback: first cell in first row with '+' text or expand class
    const alt = Array.from(doc.querySelectorAll('.datagrid-btable td')).find((td) => {
      if (!isVisible(td) || td.closest('.datagrid-row-detail')) return false;
      return td.querySelector('[class*="expand"], [class*="plus"]') || normalizeText(td.innerText) === '+';
    });
    return alt || null;
  }

  function extractSubgridData(doc, bookingNo) {
    const bookingUpper = String(bookingNo || '').trim().toUpperCase();
    const allDocs = getAllDocs();

    const extractCodeFromRow = (tr, jobField, consolField) => {
      let consol = '';
      const consolCell = consolField ? tr.querySelector('td[field="' + consolField + '"]') : null;
      const consolSearchText = (consolCell ? consolCell.innerText : '') + ' ' + (tr.innerText || '');
      const cMatch = consolSearchText.match(/\\bKML00[A-Z0-9]+\\b/i);
      if (cMatch) consol = cMatch[0].toUpperCase();

      let jobCode = '';
      const jobCell = jobField ? tr.querySelector('td[field="' + jobField + '"]') : null;

      const pickJobLineFromCell = (cell) => {
        if (!cell) return '';
        const lines = String(cell.innerText || cell.textContent || '')
          .split(/[\\r\\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const firstValid = lines.find((line) => {
          const up = line.toUpperCase();
          if (/^KML00[A-Z0-9]+$/i.test(up)) return false;
          if (bookingUpper && up === bookingUpper) return false;
          return /^[A-Z0-9][A-Z0-9_-]{5,}$/i.test(up);
        });
        if (firstValid) return firstValid.toUpperCase();
        const link = cell.querySelector('a');
        if (link && link.textContent) {
          const lt = link.textContent.trim().toUpperCase();
          if (lt && !/^KML00[A-Z0-9]+$/i.test(lt) && lt !== bookingUpper) return lt;
        }
        return '';
      };

      if (jobCell) {
        jobCode = pickJobLineFromCell(jobCell);
      }

      // Check any multi-line cell in this row that contains KML00... (the Job No cell on KML has JobCode on line 1, KML00... on line 2)
      if (!jobCode) {
        const tds = Array.from(tr.querySelectorAll('td'));
        for (const td of tds) {
          const tdTxt = String(td.innerText || td.textContent || '');
          if (/\\bKML00[A-Z0-9]+\\b/i.test(tdTxt) && /[\\r\\n]/.test(tdTxt)) {
            const candidate = pickJobLineFromCell(td);
            if (candidate) {
              jobCode = candidate;
              break;
            }
          }
        }
      }

      // Fallback: scan full row text for typical KML job code (e.g. KMLSHA12140028) that isn't KML00...
      if (!jobCode) {
        const tokens = String(tr.innerText || tr.textContent || '').match(/\\b[A-Z]{2,}[A-Z0-9]{6,}\\b/gi) || [];
        const matchTok = tokens.find((tok) => {
          const up = tok.toUpperCase();
          if (/^KML00/.test(up)) return false;
          if (bookingUpper && up === bookingUpper) return false;
          return /^KML[A-Z]{2,}\\d+/i.test(up);
        });
        if (matchTok) jobCode = matchTok.toUpperCase();
      }

      let directUrl = '';
      const a = tr.querySelector('a[href*="biz_shipment/edit"]');
      if (a && a.getAttribute('href')) {
        try {
          directUrl = new URL(a.getAttribute('href'), tr.ownerDocument.location.href).href;
        } catch {}
      }

      return { consol, jobCode, directUrl };
    };

    const finalizeEntries = (foundConsol, rawEntries) => {
      if (rawEntries.length === 0 && !foundConsol) return null;

      // Clear any stale row tags from previous runs
      for (const d of allDocs) {
        for (const oldTr of d.querySelectorAll('tr[data-kb-kml-job]')) {
          oldTr.removeAttribute('data-kb-kml-job');
          oldTr.removeAttribute('data-kb-kml-seq');
        }
      }

      // Reverse order: take from LAST row to FIRST row as requested by user & tag DOM rows for double-click opening
      const reversedUnique = [];
      const reversedItems = [];
      const seenCodes = new Set();
      for (let i = rawEntries.length - 1; i >= 0; i--) {
        const entry = rawEntries[i];
        if (!seenCodes.has(entry.jobCode)) {
          const seq = reversedItems.length;
          seenCodes.add(entry.jobCode);
          reversedUnique.push(entry.jobCode);
          entry.tr.setAttribute('data-kb-kml-job', entry.jobCode);
          entry.tr.setAttribute('data-kb-kml-seq', String(seq));
          reversedItems.push({
            seq,
            jobCode: entry.jobCode,
            directUrl: entry.directUrl || ''
          });
        }
      }

      return {
        consol: foundConsol,
        jobCodes: reversedUnique,
        items: reversedItems
      };
    };

    const tryExtractFromRoot = (rootEl) => {
      if (!rootEl) return null;

      let jobField = null;
      let consolField = null;
      const headerTds = Array.from(
        rootEl.querySelectorAll('.datagrid-view2 .datagrid-header td[field], .datagrid-header td[field], thead th, thead td')
      );
      for (const h of headerTds) {
        const txt = normalizeText(h.innerText || h.textContent);
        const fld = h.getAttribute('field');
        if (fld) {
          if (txt === 'job no' || txt.includes('job no') || fld.toLowerCase().includes('job')) {
            if (!jobField || txt === 'job no') jobField = fld;
          }
          if (txt === 'consol_no' || txt.includes('consol_no') || fld.toLowerCase().includes('consol')) {
            if (!consolField || txt === 'consol_no') consolField = fld;
          }
        }
      }

      const bodyContainer =
        rootEl.querySelector('.datagrid-view2 .datagrid-body') ||
        rootEl.querySelector('.datagrid-body') ||
        rootEl;

      const rawRows = Array.from(bodyContainer.querySelectorAll('tr.datagrid-row, tbody tr')).filter((tr) => {
        if (tr.querySelector('th')) return false;
        if (tr.querySelector('table')) return false; // leaf rows only
        if (tr.closest('.datagrid-header')) return false;
        const txt = normalizeText(tr.innerText || tr.textContent);
        return txt.length > 0;
      });

      if (rawRows.length === 0) return null;

      let foundConsol = '';
      const rawEntries = [];
      for (const tr of rawRows) {
        const { consol, jobCode, directUrl } = extractCodeFromRow(tr, jobField, consolField);
        if (!foundConsol && consol) foundConsol = consol;
        if (jobCode) {
          rawEntries.push({ jobCode, tr, directUrl });
        }
      }

      return finalizeEntries(foundConsol, rawEntries);
    };

    const getHeaderText = (rootEl) => {
      const headers = Array.from(rootEl.querySelectorAll('.datagrid-header, thead'));
      return normalizeText(headers.map((h) => h.innerText || h.textContent || '').join(' '));
    };

    const isSubgridHeader = (hTxt) => {
      if (hTxt.includes('booking_etd') || hTxt.includes('consol pod')) return false;
      return (
        hTxt.includes('job no') &&
        (hTxt.includes('consol') || hTxt.includes('shipper_ref') || hTxt.includes('cus_no') || hTxt.includes('node'))
      );
    };

    // Strategy 1: Try ALL matching EasyUI subgrid views across all docs (prioritize actually visible views with rect > 0)
    const candidateViews = [];
    for (const d of allDocs) {
      const views = Array.from(d.querySelectorAll('.datagrid-view, .datagrid-wrap'));
      for (const v of views) {
        const hTxt = getHeaderText(v);
        if (isSubgridHeader(hTxt)) {
          candidateViews.push(v);
        }
      }
    }
    const innermostViews = candidateViews.filter((v) => !candidateViews.some((o) => o !== v && v.contains(o)));
    const orderedViews = [...innermostViews].sort((a, b) => (isVisible(b) ? 1 : 0) - (isVisible(a) ? 1 : 0));
    for (const v of orderedViews) {
      const res = tryExtractFromRoot(v);
      if (res && (res.jobCodes.length > 0 || res.consol)) return res;
    }

    // Strategy 2: Try ALL .datagrid-row-detail containers (including any iframe inside them)
    for (const d of allDocs) {
      const details = Array.from(d.querySelectorAll('.datagrid-row-detail')).sort(
        (a, b) => (isVisible(b) ? 1 : 0) - (isVisible(a) ? 1 : 0)
      );
      for (const det of details) {
        const fr = det.querySelector('iframe, frame');
        if (fr) {
          try {
            if (fr.contentDocument && fr.contentDocument.body) {
              const res = tryExtractFromRoot(fr.contentDocument.querySelector('.datagrid-view') || fr.contentDocument.body);
              if (res && (res.jobCodes.length > 0 || res.consol)) return res;
            }
          } catch {}
        }
        const res = tryExtractFromRoot(det.querySelector('.datagrid-view') || det);
        if (res && (res.jobCodes.length > 0 || res.consol)) return res;
      }
    }

    // Strategy 3: Direct leaf-TR scan across ALL accessible docs for rows containing a Consol code (KML00...)
    let directConsol = '';
    const directEntries = [];
    for (const d of allDocs) {
      const allTrs = Array.from(d.querySelectorAll('tr')).filter((tr) => {
        if (!isVisible(tr)) return false;
        if (tr.querySelector('th') || tr.querySelector('table')) return false;
        if (tr.closest('.datagrid-header')) return false;
        const txt = String(tr.innerText || tr.textContent || '');
        return /\\bKML00[A-Z0-9]+\\b/i.test(txt);
      });
      for (const tr of allTrs) {
        const { consol, jobCode, directUrl } = extractCodeFromRow(tr, null, null);
        if (!directConsol && consol) directConsol = consol;
        if (jobCode) {
          directEntries.push({ jobCode, tr, directUrl });
        }
      }
      if (directEntries.length > 0 || directConsol) break;
    }

    return finalizeEntries(directConsol, directEntries);
  }

  function getSubgridDiagnostic() {
    const docs = getAllDocs();
    let detailCount = 0;
    let kml00Count = 0;
    let frameCount = 0;
    let blockedFrames = 0;
    const frameSrcs = [];
    for (const d of docs) {
      detailCount += d.querySelectorAll('.datagrid-row-detail').length;
      const bodyTxt = String((d.body && d.body.innerText) || '');
      if (/\\bKML00[A-Z0-9]+\\b/i.test(bodyTxt)) kml00Count++;
      for (const fr of d.querySelectorAll('iframe, frame')) {
        frameCount++;
        const src = fr.getAttribute('src') || '';
        if (src) frameSrcs.push(src.slice(0, 60));
        try {
          if (!fr.contentDocument) blockedFrames++;
        } catch {
          blockedFrames++;
        }
      }
    }
    return 'docs=' + docs.length + ', details=' + detailCount + ', kml00Docs=' + kml00Count + ', frames=' + frameCount + ' (blocked=' + blockedFrames + ')' + (frameSrcs.length ? ', srcs=' + frameSrcs.slice(0, 3).join('|') : '');
  }

  // ==================== JOB DETAIL SCRAPER (/biz_shipment/edit/*) ====================
  function parseKmlNumber(raw) {
    if (raw === null || raw === undefined) return NaN;
    const cleaned = String(raw).replace(/[^0-9,.-]/g, '').trim();
    if (!cleaned) return NaN;

    const commaCount = (cleaned.match(/,/g) || []).length;
    const dotCount = (cleaned.match(/\\./g) || []).length;

    // Both ',' and '.' present -> whichever comes last is decimal separator
    if (commaCount > 0 && dotCount > 0) {
      if (cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')) {
        return Number(cleaned.replace(/,/g, ''));
      }
      return Number(cleaned.replace(/\\./g, '').replace(',', '.'));
    }

    // Multiple dots (e.g. 12.345.000) -> VN thousands separator
    if (dotCount >= 2) {
      return Number(cleaned.replace(/\\./g, ''));
    }

    // Multiple commas (e.g. 12,345,000) -> English thousands separator
    if (commaCount >= 2) {
      return Number(cleaned.replace(/,/g, ''));
    }

    // Single comma: if followed by exactly 3 digits (e.g. 5,000), treat as thousands; else decimal
    if (commaCount === 1) {
      const parts = cleaned.split(',');
      if (parts[1] && parts[1].length === 3) {
        return Number(parts[0] + parts[1]);
      }
      return Number(cleaned.replace(',', '.'));
    }

    return Number(cleaned);
  }

  function addContPair(acc, typeStr, qtyVal) {
    const t = String(typeStr || '').trim().toUpperCase();
    const qty = Number(qtyVal);
    if (!t || !isFinite(qty) || qty <= 0) return;
    if (/^20/.test(t)) {
      acc.cont20 += qty;
    } else if (/^(40|45)/.test(t)) {
      acc.cont40 += qty;
    }
  }

  function extractBoxInfoFromDoc(rootDoc) {
    const acc = { cont20: 0, cont40: 0, rawParts: [] };
    const docs = getAllDocs(rootDoc);

    for (const doc of docs) {
      // Find label cell "box_info" (ignoring disabled/readonly restrictions because Basic Registration is read-only)
      const labelCells = Array.from(doc.querySelectorAll('td, th, label, span, div')).filter((el) => {
        if (!isVisible(el)) return false;
        const txt = normalizeText(el.innerText || el.textContent);
        return txt === 'box_info' || txt === 'box info';
      });
      if (labelCells.length === 0) continue;
      labelCells.sort((a, b) => a.children.length - b.children.length);
      const labelEl = labelCells[0];
      const labelTd = labelEl.closest('td, th');
      const labelTr = labelTd ? labelTd.closest('tr') : labelEl.closest('tr');

      const valueContainers = [];
      if (labelTd && labelTd.nextElementSibling) {
        valueContainers.push(labelTd.nextElementSibling);
      } else if (labelEl.nextElementSibling) {
        valueContainers.push(labelEl.nextElementSibling);
      }

      // Also check immediately following rows with empty label before "Part of" / "freetime" (multi-line box_info)
      if (labelTr) {
        let nextTr = labelTr.nextElementSibling;
        for (let step = 0; step < 6 && nextTr; step++) {
          const rowTxt = normalizeText(nextTr.innerText || '');
          if (rowTxt.includes('part of') || rowTxt.includes('freetime') || rowTxt.includes('booking_etd')) {
            break;
          }
          const tds = nextTr.querySelectorAll('td, th');
          if (tds.length >= 2 && normalizeText(tds[0].innerText || '') === '') {
            valueContainers.push(tds[1]);
          } else {
            break;
          }
          nextTr = nextTr.nextElementSibling;
        }
      }

      for (const container of valueContainers) {
        // Read distinct control values in DOM order without double-counting EasyUI textbox/combo hidden inputs
        const visitedControls = new Set();
        const tokens = [];

        const readControls = (node) => {
          if (!node || node.nodeType !== 1) return;
          if (visitedControls.has(node)) return;

          // EasyUI combo or textbox wrapper counts as ONE logical control
          if (node.classList && (node.classList.contains('combo') || node.classList.contains('textbox'))) {
            visitedControls.add(node);
            const txtInp = node.querySelector('input.textbox-text');
            const valInp = node.querySelector('input.textbox-value, input[type="hidden"]');
            const v = String((txtInp && txtInp.value) || (valInp && valInp.value) || '').trim();
            if (v) tokens.push(v);
            return;
          }

          if (node.tagName === 'SELECT') {
            // Skip hidden select replaced by EasyUI combo if sibling .combo exists
            if (node.classList.contains('combo-f') && node.nextElementSibling && node.nextElementSibling.classList.contains('combo')) {
              return;
            }
            visitedControls.add(node);
            const opt = node.options && node.selectedIndex >= 0 ? node.options[node.selectedIndex] : null;
            const v = String((opt && (opt.text || opt.value)) || node.value || '').trim();
            if (v) tokens.push(v);
            return;
          }

          if (node.tagName === 'INPUT') {
            const typ = (node.getAttribute('type') || 'text').toLowerCase();
            if (typ === 'hidden' || typ === 'checkbox' || typ === 'radio' || typ === 'button' || typ === 'submit') {
              return;
            }
            if (node.classList.contains('textbox-f') && node.nextElementSibling && node.nextElementSibling.classList.contains('textbox')) {
              return;
            }
            visitedControls.add(node);
            const v = String(node.value || '').trim();
            if (v) tokens.push(v);
            return;
          }

          for (const child of node.children) {
            readControls(child);
          }
        };

        readControls(container);

        // Pair container type token (e.g. 20GP, 20'GP, 40HQ, 40HC) with its quantity token (e.g. 1, 2)
        for (let i = 0; i < tokens.length; i++) {
          const tok = tokens[i].toUpperCase();
          if (/^(20|40|45)[\\x27\\u2032]?\\s*[A-Z]{0,4}$/.test(tok)) {
            const nextTok = tokens[i + 1];
            const qty = nextTok !== undefined ? parseKmlNumber(nextTok) : NaN;
            if (isFinite(qty) && qty > 0 && qty < 1000) {
              addContPair(acc, tok, qty);
              acc.rawParts.push(tok + 'x' + qty);
              i++; // consumed qty
            }
          }
        }

        // Fallback text regex inside container if not found via controls
        if (acc.cont20 === 0 && acc.cont40 === 0) {
          const flat = (tokens.join(' ') + ' ' + (container.innerText || '')).toUpperCase();
          const re1 = /\\b((?:20|40|45)[\\x27\\u2032]?[A-Z]{0,4})\\s*[X*]\\s*(\\d+)\\b/g;
          let m;
          while ((m = re1.exec(flat)) !== null) {
            addContPair(acc, m[1], Number(m[2]));
            acc.rawParts.push(m[1] + 'x' + m[2]);
          }
          if (acc.cont20 === 0 && acc.cont40 === 0) {
            const re2 = /\\b(\\d+)\\s*[X*]\\s*((?:20|40|45)[\\x27\\u2032]?[A-Z]{0,4})\\b/g;
            while ((m = re2.exec(flat)) !== null) {
              addContPair(acc, m[2], Number(m[1]));
              acc.rawParts.push(m[2] + 'x' + m[1]);
            }
          }
        }
      }

      if (acc.cont20 > 0 || acc.cont40 > 0) break;
    }

    return {
      cont20: Math.round(acc.cont20),
      cont40: Math.round(acc.cont40),
      rawBoxInfo: acc.rawParts.join(', ')
    };
  }

  function findBillingPodTab(doc) {
    const candidates = Array.from(doc.querySelectorAll('.tabs li a, .tabs li span.tabs-title, .tabs li, a, span')).filter((el) => {
      if (!isVisible(el)) return false;
      const t = normalizeText(el.innerText || el.textContent);
      return t === 'billing pod';
    });
    if (candidates.length === 0) return null;
    const inTabs = candidates.filter((el) => el.closest('.tabs'));
    const pool = inTabs.length > 0 ? inTabs : candidates;
    return pool.find((el) => el.tagName === 'A') || pool.find((el) => el.classList.contains('tabs-title')) || pool[0];
  }

  function getActiveTabPanel(doc, tabEl) {
    const tabsWrap = tabEl ? tabEl.closest('.tabs-container, .easyui-tabs') : doc.querySelector('.tabs-container, .easyui-tabs');
    if (tabsWrap) {
      const tabLis = Array.from(tabsWrap.querySelectorAll('.tabs-header ul.tabs > li'));
      const tabLi = tabEl ? tabEl.closest('li') : tabLis.find((li) => li.classList.contains('tabs-selected'));
      const tabIdx = tabLi ? tabLis.indexOf(tabLi) : -1;
      let panels = Array.from(tabsWrap.querySelectorAll(':scope > .tabs-panels > .panel'));
      if (panels.length === 0) {
        const panelsWrap = tabsWrap.querySelector('.tabs-panels');
        if (panelsWrap) {
          panels = Array.from(panelsWrap.children).filter((ch) => ch.classList && ch.classList.contains('panel'));
        }
      }
      if (tabIdx >= 0 && panels[tabIdx]) {
        return isVisible(panels[tabIdx]) ? panels[tabIdx] : null;
      }
      const visiblePanel = panels.find((p) => isVisible(p));
      if (visiblePanel) return visiblePanel;
      return null;
    }
    return doc.body;
  }

  function isTabSelected(tabEl) {
    if (!tabEl) return false;
    const li = tabEl.closest('li');
    if (!li) return true;
    return li.classList.contains('tabs-selected');
  }

  function isPureNumericText(raw) {
    const s = String(raw || '').replace(/\\u00a0/g, ' ').trim();
    if (!s) return false;
    return /^[+-]?\\d[\\d,.]*(?:\\s*vnd)?$/i.test(s);
  }

  function isInsideDatagridGridArea(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('.datagrid-body, .datagrid-header'));
  }

  function extractExactBillingPodMetric(panelEl, metric) {
    const roots = getPanelSearchRoots(panelEl);
    if (roots.length === 0) return null;

    const exactLabels =
      metric === 'cost'
        ? new Set(['vnd cost', 'cost vnd', 'cost(vnd)', 'cost (vnd)', 'vnd_cost', 'vnd-cost', 'total cost(vnd)', 'total vnd cost'])
        : new Set(['vnd sell', 'sell vnd', 'sell(vnd)', 'sell (vnd)', 'vnd_sell', 'vnd-sell', 'total sell(vnd)', 'total vnd sell']);

    const exactPattern1 =
      metric === 'cost'
        ? /(?:^|[^a-z])vnd\\s*[-_:/]?\\s*cost\\s*[:=：]\\s*([+-]?\\d[\\d,.]*)/i
        : /(?:^|[^a-z])vnd\\s*[-_:/]?\\s*sell\\s*[:=：]\\s*([+-]?\\d[\\d,.]*)/i;
    const exactPattern2 =
      metric === 'cost'
        ? /(?:^|[^a-z])vnd\\s+cost\\s+([+-]?\\d[\\d,.]*)/i
        : /(?:^|[^a-z])vnd\\s+sell\\s+([+-]?\\d[\\d,.]*)/i;
    const exactPattern3 =
      metric === 'cost'
        ? /(?:^|[^a-z])cost\\s*\\(\\s*vnd\\s*\\)\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i
        : /(?:^|[^a-z])sell\\s*\\(\\s*vnd\\s*\\)\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i;

    // Tier 1A: Exact label element outside datagrid body/header
    for (const root of roots) {
      const labelEls = Array.from(root.querySelectorAll('td, th, label, span, div, p, b, strong')).filter((el) => {
        if (!isVisible(el) || isInsideDatagridGridArea(el)) return false;
        const t = normalizeText(el.innerText || el.textContent).replace(/[:：]+$/g, '').trim();
        return t.length > 0 && t.length <= 32 && exactLabels.has(t);
      });

      for (const lbl of labelEls) {
        // 1. Direct next text node (e.g. <b>VND cost:</b> 20082108.00)
        let nextNode = lbl.nextSibling;
        while (nextNode && nextNode.nodeType === 3 && !String(nextNode.textContent || '').trim()) {
          nextNode = nextNode.nextSibling;
        }
        if (nextNode && nextNode.nodeType === 3 && isPureNumericText(nextNode.textContent)) {
          const n = parseKmlNumber(nextNode.textContent);
          if (isFinite(n)) return { value: Math.round(n), source: 'exact_label_textnode', exact: true };
        }

        // 2. Direct nextElementSibling ONLY if it holds a pure numeric value (never another label like "USD total cost:")
        const nextEl = lbl.nextElementSibling;
        if (nextEl && isVisible(nextEl)) {
          const inp = nextEl.tagName === 'INPUT' ? nextEl : nextEl.querySelector('input:not([type="hidden"])');
          const valStr = inp ? inp.value : nextEl.innerText || nextEl.textContent;
          if (isPureNumericText(valStr)) {
            const n = parseKmlNumber(valStr);
            if (isFinite(n)) return { value: Math.round(n), source: 'exact_label_sibling', exact: true };
          }
        }

        // 3. Same parent container with exact "VND cost: <num>" text
        const parentEl = lbl.parentElement;
        if (parentEl && !isInsideDatagridGridArea(parentEl)) {
          const pTxt = String(parentEl.innerText || '').replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim();
          if (pTxt.length <= 160) {
            const pm = pTxt.match(exactPattern1) || pTxt.match(exactPattern2) || pTxt.match(exactPattern3);
            if (pm && pm[1]) {
              const n = parseKmlNumber(pm[1]);
              if (isFinite(n)) return { value: Math.round(n), source: 'exact_label_parent', exact: true };
            }
          }
        }

        // 4. Table cell sibling ONLY if the cell itself only contains the label (not label + value)
        const hostCell = lbl.closest('td, th');
        if (hostCell && hostCell !== lbl) {
          const cellLabel = normalizeText(hostCell.innerText || hostCell.textContent).replace(/[:：]+$/g, '').trim();
          if (exactLabels.has(cellLabel) && hostCell.nextElementSibling && isVisible(hostCell.nextElementSibling)) {
            const cellNext = hostCell.nextElementSibling;
            const inp = cellNext.tagName === 'INPUT' ? cellNext : cellNext.querySelector('input:not([type="hidden"])');
            const valStr = inp ? inp.value : cellNext.innerText || cellNext.textContent;
            if (isPureNumericText(valStr)) {
              const n = parseKmlNumber(valStr);
              if (isFinite(n)) return { value: Math.round(n), source: 'exact_td_sibling', exact: true };
            }
          }
        }
      }
    }

    // Tier 1B: Summary strip / footer / table outside datagrid body/header containing exact "VND cost: <num>"
    for (const root of roots) {
      const candidates = Array.from(
        root.querySelectorAll('.panel-footer, .datagrid-pager, footer, tr, p, div, span, td, table')
      ).filter((el) => {
        if (!isVisible(el) || isInsideDatagridGridArea(el)) return false;
        const txt = String(el.innerText || '').trim();
        if (txt.length < 8 || txt.length > 900) return false;
        const low = txt.toLowerCase();
        return low.includes('vnd') && low.includes(metric);
      });

      // Prefer summary blocks containing "vnd profit" or "usd total" first, then smallest element
      candidates.sort((a, b) => {
        const aTxt = String(a.innerText || '').toLowerCase();
        const bTxt = String(b.innerText || '').toLowerCase();
        const aScore = (aTxt.includes('vnd profit') || aTxt.includes('usd total') ? 0 : 1);
        const bScore = (bTxt.includes('vnd profit') || bTxt.includes('usd total') ? 0 : 1);
        if (aScore !== bScore) return aScore - bScore;
        return aTxt.length - bTxt.length;
      });

      for (const el of candidates) {
        const raw = String(el.innerText || '').replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ');
        const m = raw.match(exactPattern1) || raw.match(exactPattern2) || raw.match(exactPattern3);
        if (m && m[1]) {
          const n = parseKmlNumber(m[1]);
          if (isFinite(n)) return { value: Math.round(n), source: 'exact_summary_strip', exact: true };
        }
      }
    }

    return null;
  }

  function getPanelSearchRoots(panelEl) {
    const roots = [];
    if (!panelEl) return roots;
    roots.push(panelEl);
    const frames = panelEl.querySelectorAll('iframe, frame');
    for (const fr of frames) {
      try {
        if (fr.contentDocument && fr.contentDocument.body) {
          roots.push(fr.contentDocument.body);
          for (const subDoc of getAllDocs(fr.contentDocument)) {
            if (subDoc !== fr.contentDocument && subDoc.body) {
              roots.push(subDoc.body);
            }
          }
        }
      } catch {}
    }
    return roots;
  }

  function isPanelStillLoading(panelEl) {
    if (!panelEl) return true;
    const roots = getPanelSearchRoots(panelEl);
    for (const root of roots) {
      if (Array.from(root.querySelectorAll('.datagrid-mask, .datagrid-mask-msg, .panel-loading')).some(isVisible)) {
        return true;
      }
    }
    const frames = panelEl.querySelectorAll('iframe, frame');
    for (const fr of frames) {
      try {
        if (fr.contentDocument && fr.contentDocument.readyState !== 'complete') {
          return true;
        }
      } catch {}
    }
    return false;
  }

  function extractVndFromSellSegment(text) {
    if (!text) return null;
    const raw = String(text).replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ');

    // 1) Explicit "VND sell: 12,345,000" or "VND-sell 12345000"
    let m = raw.match(/vnd\\s*[-_:/]?\\s*sell\\s*[:=]?\\s*([+-]?\\d[\\d,.]*)/i);
    if (m && m[1]) {
      const n = parseKmlNumber(m[1]);
      if (isFinite(n)) return { value: n, source: 'text:vnd_sell' };
    }

    // 2) Explicit "Sell(VND): 12,345,000" or "Sell VND: 12,345,000"
    m = raw.match(/sell\\s*\\(?\\s*vnd\\s*\\)?\\s*[:=]?\\s*([+-]?\\d[\\d,.]*)/i);
    if (m && m[1]) {
      const n = parseKmlNumber(m[1]);
      if (isFinite(n)) return { value: n, source: 'text:sell_vnd' };
    }

    // 3) Segment starting at "Sell" stopping before "Cost" / "Profit" / "AP" / "Pay" -> find "VND <num>" or "<num> VND"
    const sellSegMatch = raw.match(/(?:total\\s*)?sell\\b([\\s\\S]{0,180}?)(?=\\b(?:cost|profit|payable|pay\\b|ap\\b|应付|利润)|$)/i);
    if (sellSegMatch && sellSegMatch[1]) {
      const seg = sellSegMatch[1];
      let vm = seg.match(/vnd\\s*[:=]?\\s*([+-]?\\d[\\d,.]*)/i);
      if (vm && vm[1]) {
        const n = parseKmlNumber(vm[1]);
        if (isFinite(n)) return { value: n, source: 'text:sell_segment_vnd_before' };
      }
      vm = seg.match(/([+-]?\\d[\\d,.]*)\\s*vnd\\b/i);
      if (vm && vm[1]) {
        const n = parseKmlNumber(vm[1]);
        if (isFinite(n)) return { value: n, source: 'text:sell_segment_vnd_after' };
      }
    }

    // 4) Segment starting at "VND" stopping before another currency -> find "sell <num>"
    const vndSegMatch = raw.match(/\\bvnd\\b([\\s\\S]{0,100}?)(?=\\b(?:usd|rmb|cny|eur|hkd|sgd|jpy|cost|profit)|$)/i);
    if (vndSegMatch && vndSegMatch[1]) {
      const sm = vndSegMatch[1].match(/sell\\s*[:=]?\\s*([+-]?\\d[\\d,.]*)/i);
      if (sm && sm[1]) {
        const n = parseKmlNumber(sm[1]);
        if (isFinite(n)) return { value: n, source: 'text:vnd_segment_sell' };
      }
    }

    return null;
  }

  function extractBillingPodVndSell(panelEl) {
    const exactHit = extractExactBillingPodMetric(panelEl, 'sell');
    if (exactHit && isFinite(exactHit.value)) {
      return exactHit;
    }

    const roots = getPanelSearchRoots(panelEl);

    // ===== STRATEGY 1 (Fallback): Summary strip / footer / pager outside datagrid body/header =====
    for (const root of roots) {
      const summaryCandidates = Array.from(
        root.querySelectorAll('.datagrid-toolbar, .panel-footer, .panel-header, .datagrid-pager, footer, p, div, span, td')
      ).filter((el) => {
        if (!isVisible(el) || isInsideDatagridGridArea(el)) return false;
        const txt = String(el.innerText || '').trim();
        if (txt.length < 6 || txt.length > 500) return false;
        const low = txt.toLowerCase();
        return low.includes('vnd') && low.includes('sell');
      });
      summaryCandidates.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      for (const el of summaryCandidates) {
        const hit = extractVndFromSellSegment(el.innerText || '');
        if (hit && isFinite(hit.value)) {
          return { value: Math.round(hit.value), source: hit.source };
        }
      }
    }

    // ===== STRATEGY 2: Summary tables (VND sell column OR Currency x Sell matrix OR Sell row x VND column) =====
    for (const root of roots) {
      const tables = Array.from(root.querySelectorAll('table')).filter(isVisible);
      for (const tbl of tables) {
        const rows = Array.from(tbl.querySelectorAll('tr')).filter(isVisible);
        if (rows.length < 2) continue;
        const headerCells = Array.from(rows[0].querySelectorAll('th, td'));
        const headers = headerCells.map((c) => normalizeText(c.innerText || c.textContent));

        // 2a. Explicit "VND sell" column
        const vndSellIdx = headers.findIndex((h) => h.includes('vnd') && h.includes('sell'));
        if (vndSellIdx >= 0) {
          for (let r = rows.length - 1; r >= 1; r--) {
            const cells = rows[r].querySelectorAll('td, th');
            if (cells[vndSellIdx]) {
              const n = parseKmlNumber(cells[vndSellIdx].innerText || cells[vndSellIdx].textContent);
              if (isFinite(n)) return { value: Math.round(n), source: 'table:vnd_sell_col' };
            }
          }
        }

        // 2b. Currency column + Sell column (Row where currency === VND)
        const currIdx = headers.findIndex((h) => h === 'currency' || h === 'curr' || h === 'ccy' || h.includes('currency') || h.includes('币种'));
        const sellColIdx = headers.findIndex((h) => h === 'sell' || h === 'ar' || h === 'receivable' || h === 'total sell' || h === '应收');
        if (currIdx >= 0 && sellColIdx >= 0 && rows.length <= 12) {
          for (let r = 1; r < rows.length; r++) {
            const cells = rows[r].querySelectorAll('td, th');
            const cText = normalizeText(cells[currIdx] ? cells[currIdx].innerText : '');
            if (cText === 'vnd' || cText.startsWith('vnd ')) {
              const n = parseKmlNumber(cells[sellColIdx] ? cells[sellColIdx].innerText : '');
              if (isFinite(n)) return { value: Math.round(n), source: 'table:curr_x_sell' };
            }
          }
        }

        // 2c. Column header "VND" + Row label "Sell"
        const vndColIdx = headers.findIndex((h) => h === 'vnd' || h === 'vnd total' || h.startsWith('vnd '));
        if (vndColIdx >= 0) {
          for (let r = 1; r < rows.length; r++) {
            const cells = rows[r].querySelectorAll('td, th');
            const firstLabel = normalizeText(cells[0] ? cells[0].innerText : '');
            if (firstLabel === 'sell' || firstLabel === 'total sell' || firstLabel === 'ar' || firstLabel === 'receivable' || firstLabel.includes('应收')) {
              const n = parseKmlNumber(cells[vndColIdx] ? cells[vndColIdx].innerText : '');
              if (isFinite(n)) return { value: Math.round(n), source: 'table:sell_row_x_vnd_col' };
            }
          }
        }
      }
    }

    // ===== STRATEGY 3: EasyUI Sell / Receivable datagrid (footer total or sum of VND rows) =====
    for (const root of roots) {
      const dgViews = Array.from(root.querySelectorAll('.datagrid-view, .datagrid-wrap')).filter(isVisible);
      // Deduplicate nested wrap/view
      const uniqueViews = dgViews.filter((v) => !dgViews.some((o) => o !== v && v.contains(o)));
      if (uniqueViews.length === 0) continue;

      const scoreView = (v) => {
        const panel = v.closest('.panel') || v.parentElement;
        const titleTxt = normalizeText(
          (panel && panel.querySelector('.panel-title') ? panel.querySelector('.panel-title').innerText : '') +
            ' ' +
            (v.id || '') +
            ' ' +
            (v.className || '')
        );
        const isCost =
          (titleTxt.includes('cost') || titleTxt.includes('payable') || titleTxt.includes('应付') || /\\bap\\b/.test(titleTxt)) &&
          !titleTxt.includes('sell') &&
          !titleTxt.includes('receivable') &&
          !titleTxt.includes('应收');
        if (isCost) return -100;
        const isSell =
          titleTxt.includes('sell') ||
          titleTxt.includes('receivable') ||
          titleTxt.includes('income') ||
          titleTxt.includes('应收') ||
          /\\bar\\b/.test(titleTxt);
        return isSell ? 10 : 1;
      };

      const rankedViews = uniqueViews
        .map((v) => ({ v, score: scoreView(v) }))
        .filter((x) => x.score >= 0)
        .sort((a, b) => b.score - a.score);

      for (const { v } of rankedViews) {
        // Check footer text first for explicit VND total
        const footerEl = v.querySelector('.datagrid-footer, .datagrid-ftable');
        if (footerEl && isVisible(footerEl)) {
          const ftText = String(footerEl.innerText || '');
          const hit = extractVndFromSellSegment(ftText);
          if (hit && isFinite(hit.value)) {
            return { value: Math.round(hit.value), source: 'datagrid_footer_text' };
          }
        }

        // Map headers by EasyUI field attribute
        const headerTds = Array.from(v.querySelectorAll('.datagrid-header td[field]'));
        let currField = null;
        let typeField = null;
        let amountField = null;
        let amountPriority = -1;

        for (const h of headerTds) {
          const fld = h.getAttribute('field') || '';
          const txt = normalizeText(h.innerText || h.textContent);
          const fl = fld.toLowerCase();

          if (!currField && (txt === 'currency' || txt === 'curr' || txt === 'ccy' || txt.includes('currency') || txt.includes('币种') || fl.includes('curr') || fl === 'ccy')) {
            currField = fld;
          }
          if (!typeField && (txt === 'ar/ap' || txt === 'type' || txt.includes('收付') || txt === 'direction' || fl === 'ar_ap' || fl === 'pay_type' || fl === 'fee_direction')) {
            typeField = fld;
          }

          // Exclude unit price / qty / rate columns
          if (
            txt.includes('unit') ||
            txt.includes('price') ||
            txt.includes('qty') ||
            txt.includes('quantity') ||
            txt.includes('rate') ||
            txt.includes('tax%') ||
            fl.includes('price') ||
            fl.includes('qty') ||
            fl.includes('rate')
          ) {
            continue;
          }

          let prio = -1;
          if (txt.includes('vnd') && txt.includes('sell')) prio = 100;
          else if (txt === 'total' || txt === 'total amount' || txt === 'amount' || txt === 'sell' || txt === 'sell amount' || txt === 'subtotal' || txt.includes('含税') || txt.includes('金额')) prio = 80;
          else if (txt.includes('total') || txt.includes('amount') || txt.includes('money') || txt.includes('sell') || fl.includes('total') || fl.includes('amount') || fl.includes('money')) prio = 50;

          if (prio > amountPriority) {
            amountPriority = prio;
            amountField = fld;
          }
        }

        if (currField && amountField) {
          const bodyContainer = v.querySelector('.datagrid-view2 .datagrid-body') || v;
          const bodyRows = Array.from(bodyContainer.querySelectorAll('tr.datagrid-row, tbody tr')).filter((tr) => !tr.querySelector('th'));
          let sum = 0;
          let matchedRows = 0;

          for (const tr of bodyRows) {
            // If this is a combined AR/AP table, only sum Sell/AR rows
            if (typeField) {
              const tCell = tr.querySelector('td[field="' + typeField + '"]');
              const tVal = normalizeText(tCell ? tCell.innerText : '');
              if (
                tVal.includes('cost') ||
                tVal.includes('ap') ||
                tVal.includes('pay') ||
                tVal.includes('应付') ||
                tVal === '付'
              ) {
                continue;
              }
            }
            const cCell = tr.querySelector('td[field="' + currField + '"]');
            const cVal = normalizeText(cCell ? cCell.innerText : '');
            if (cVal === 'vnd' || cVal.startsWith('vnd ')) {
              const aCell = tr.querySelector('td[field="' + amountField + '"]');
              const n = parseKmlNumber(aCell ? aCell.innerText : '');
              if (isFinite(n)) {
                sum += n;
                matchedRows++;
              }
            }
          }

          if (matchedRows > 0) {
            return { value: Math.round(sum), source: 'datagrid_vnd_rows(' + matchedRows + ')' };
          }
        }
      }
    }

    return null;
  }

  function extractVndFromCostSegment(text) {
    if (!text) return null;
    const raw = String(text).replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ');

    // 1) Explicit "VND cost: 0.00" or "VND cost: 20,082,108.00"
    let m = raw.match(/vnd\\s*[-_:/]?\\s*cost\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i);
    if (m && m[1]) {
      const n = parseKmlNumber(m[1]);
      if (isFinite(n)) return { value: n, source: 'text:vnd_cost' };
    }

    // 2) Explicit "Cost(VND): 20,082,108" or "Cost VND: 20,082,108"
    m = raw.match(/cost\\s*\\(?\\s*vnd\\s*\\)?\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i);
    if (m && m[1]) {
      const n = parseKmlNumber(m[1]);
      if (isFinite(n)) return { value: n, source: 'text:cost_vnd' };
    }

    // 3) Segment starting at "Cost" stopping before "Profit" / "Sell" / "Receivable" / "AR" -> find "VND <num>" or "<num> VND"
    const costSegMatch = raw.match(/(?:total\\s*)?cost\\b([\\s\\S]{0,180}?)(?=\\b(?:profit|sell|receivable|ar\\b|usd|应收|利润)|$)/i);
    if (costSegMatch && costSegMatch[1]) {
      const seg = costSegMatch[1];
      let vm = seg.match(/vnd\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i);
      if (vm && vm[1]) {
        const n = parseKmlNumber(vm[1]);
        if (isFinite(n)) return { value: n, source: 'text:cost_segment_vnd_before' };
      }
      vm = seg.match(/([+-]?\\d[\\d,.]*)\\s*vnd\\b/i);
      if (vm && vm[1]) {
        const n = parseKmlNumber(vm[1]);
        if (isFinite(n)) return { value: n, source: 'text:cost_segment_vnd_after' };
      }
    }

    // 4) Segment starting at "VND" stopping before another currency/label -> find "cost <num>"
    const vndSegMatch = raw.match(/\\bvnd\\b([\\s\\S]{0,100}?)(?=\\b(?:usd|rmb|cny|eur|hkd|sgd|jpy|sell|profit)|$)/i);
    if (vndSegMatch && vndSegMatch[1]) {
      const cm = vndSegMatch[1].match(/cost\\s*[:=：]?\\s*([+-]?\\d[\\d,.]*)/i);
      if (cm && cm[1]) {
        const n = parseKmlNumber(cm[1]);
        if (isFinite(n)) return { value: n, source: 'text:vnd_segment_cost' };
      }
    }

    return null;
  }

  function extractBillingPodVndCost(panelEl) {
    const exactHit = extractExactBillingPodMetric(panelEl, 'cost');
    if (exactHit && isFinite(exactHit.value)) {
      return exactHit;
    }

    const roots = getPanelSearchRoots(panelEl);

    // ===== STRATEGY 1 (Fallback): Summary strip / footer / pager outside datagrid body/header =====
    for (const root of roots) {
      const summaryCandidates = Array.from(
        root.querySelectorAll('.datagrid-toolbar, .panel-footer, .panel-header, .datagrid-pager, footer, tr, p, div, span, td, table')
      ).filter((el) => {
        if (!isVisible(el) || isInsideDatagridGridArea(el)) return false;
        const txt = String(el.innerText || '').trim();
        if (txt.length < 6 || txt.length > 800) return false;
        const low = txt.toLowerCase();
        return low.includes('vnd') && low.includes('cost');
      });
      summaryCandidates.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      for (const el of summaryCandidates) {
        const hit = extractVndFromCostSegment(el.innerText || '');
        if (hit && isFinite(hit.value)) {
          return { value: Math.round(hit.value), source: hit.source };
        }
      }
    }

    // ===== STRATEGY 2: Summary tables (VND cost column OR Currency x Cost matrix OR Cost row x VND column) =====
    for (const root of roots) {
      const tables = Array.from(root.querySelectorAll('table')).filter((t) => isVisible(t) && !isInsideDatagridGridArea(t));
      for (const tbl of tables) {
        const rows = Array.from(tbl.querySelectorAll('tr')).filter(isVisible);
        if (rows.length < 2) continue;
        const headerCells = Array.from(rows[0].querySelectorAll('th, td'));
        const headers = headerCells.map((c) => normalizeText(c.innerText || c.textContent));

        // 2a. Explicit "VND cost" column
        const vndCostIdx = headers.findIndex((h) => h.includes('vnd') && h.includes('cost'));
        if (vndCostIdx >= 0) {
          for (let r = rows.length - 1; r >= 1; r--) {
            const cells = rows[r].querySelectorAll('td, th');
            if (cells[vndCostIdx] && isPureNumericText(cells[vndCostIdx].innerText || cells[vndCostIdx].textContent)) {
              const n = parseKmlNumber(cells[vndCostIdx].innerText || cells[vndCostIdx].textContent);
              if (isFinite(n)) return { value: Math.round(n), source: 'table:vnd_cost_col' };
            }
          }
        }

        // 2b. Currency column + Cost column
        const currIdx = headers.findIndex((h) => h === 'currency' || h === 'curr' || h === 'ccy' || h.includes('currency') || h.includes('币种'));
        const costColIdx = headers.findIndex((h) => h === 'cost' || h === 'ap' || h === 'payable' || h === 'total cost' || h === '应付');
        if (currIdx >= 0 && costColIdx >= 0 && rows.length <= 12) {
          for (let r = 1; r < rows.length; r++) {
            const cells = rows[r].querySelectorAll('td, th');
            const cText = normalizeText(cells[currIdx] ? cells[currIdx].innerText : '');
            if (cText === 'vnd' || cText.startsWith('vnd ')) {
              const rawVal = cells[costColIdx] ? cells[costColIdx].innerText : '';
              if (isPureNumericText(rawVal)) {
                const n = parseKmlNumber(rawVal);
                if (isFinite(n)) return { value: Math.round(n), source: 'table:curr_x_cost' };
              }
            }
          }
        }

        // 2c. Column header "VND" + Row label "Cost"
        const vndColIdx = headers.findIndex((h) => h === 'vnd' || h === 'vnd total' || h.startsWith('vnd '));
        if (vndColIdx >= 0) {
          for (let r = 1; r < rows.length; r++) {
            const cells = rows[r].querySelectorAll('td, th');
            const firstLabel = normalizeText(cells[0] ? cells[0].innerText : '');
            if (firstLabel === 'cost' || firstLabel === 'total cost' || firstLabel === 'ap' || firstLabel === 'payable' || firstLabel.includes('应付')) {
              const rawVal = cells[vndColIdx] ? cells[vndColIdx].innerText : '';
              if (isPureNumericText(rawVal)) {
                const n = parseKmlNumber(rawVal);
                if (isFinite(n)) return { value: Math.round(n), source: 'table:cost_row_x_vnd_col' };
              }
            }
          }
        }
      }
    }

    // ===== STRATEGY 3: EasyUI datagrid footer or cost_amount VND rows =====
    for (const root of roots) {
      const dgViews = Array.from(root.querySelectorAll('.datagrid-view, .datagrid-wrap')).filter(isVisible);
      const uniqueViews = dgViews.filter((v) => !dgViews.some((o) => o !== v && v.contains(o)));
      for (const v of uniqueViews) {
        const footerEl = v.querySelector('.datagrid-footer, .datagrid-ftable');
        if (footerEl && isVisible(footerEl)) {
          const hit = extractVndFromCostSegment(String(footerEl.innerText || ''));
          if (hit && isFinite(hit.value)) {
            return { value: Math.round(hit.value), source: 'datagrid_footer_text' };
          }
        }

        const headerTds = Array.from(v.querySelectorAll('.datagrid-header td[field]'));
        let costCurrField = null;
        let costAmtField = null;
        for (const h of headerTds) {
          const fld = h.getAttribute('field') || '';
          const txt = normalizeText(h.innerText || h.textContent);
          const fl = fld.toLowerCase();
          if (!costCurrField && (txt === 'cost' || fl === 'cost_currency' || fl === 'cost_curr' || fl === 'cost')) {
            costCurrField = fld;
          }
          if (!costAmtField && (txt === 'cost_amount' || fl === 'cost_amount' || (txt.includes('cost') && txt.includes('amount')))) {
            costAmtField = fld;
          }
        }
        if (costCurrField && costAmtField) {
          const bodyContainer = v.querySelector('.datagrid-view2 .datagrid-body') || v;
          const bodyRows = Array.from(bodyContainer.querySelectorAll('tr.datagrid-row, tbody tr')).filter((tr) => !tr.querySelector('th'));
          let sum = 0;
          let matchedRows = 0;
          for (const tr of bodyRows) {
            const cCell = tr.querySelector('td[field="' + costCurrField + '"]');
            const cVal = normalizeText(cCell ? cCell.innerText : '');
            if (cVal === 'vnd' || cVal.startsWith('vnd ')) {
              const aCell = tr.querySelector('td[field="' + costAmtField + '"]');
              const n = parseKmlNumber(aCell ? aCell.innerText : '');
              if (isFinite(n)) {
                sum += n;
                matchedRows++;
              }
            }
          }
          if (matchedRows > 0) {
            return { value: Math.round(sum), source: 'datagrid_vnd_cost_rows(' + matchedRows + ')' };
          }
        }
      }
    }

    return null;
  }

  async function runScrapeJobDetailWorkflow(jobCode, index, total, mode) {
    const label = index && total ? ' (' + index + '/' + total + ')' : '';
    const isCostMode = mode === 'booking_cost';

    try {
      // Cost & Sell sync mode (Booking -> Upload Cost): go straight to Billing POD and read exact VND cost & VND sell with stability confirmation
      if (isCostMode) {
        updateHud('Đang mở Billing POD' + label + ' (' + (jobCode || '') + ') để lấy VND Cost & VND Sell...', 40, true);

        let billingPodTab = null;
        for (let i = 0; i < 20; i++) {
          billingPodTab = findBillingPodTab(document);
          if (billingPodTab) break;
          await sleep(250);
        }

        let vndCost = 0;
        let costFound = false;
        let costSource = 'no_billing_pod_tab';
        let vndSell = 0;
        let sellFound = false;
        let sellSource = 'no_billing_pod_tab';

        if (billingPodTab) {
          const clickTarget = billingPodTab.closest('a') || billingPodTab;
          clickEl(clickTarget, false);
          await sleep(600);

          let lastSignature = '';
          let stableTicks = 0;
          let zeroConfirmTicks = 0;

          for (let i = 0; i < 40; i++) {
            // Ensure Billing POD tab actually switched to selected state
            if (!isTabSelected(billingPodTab)) {
              clickEl(clickTarget, false);
              await sleep(450);
              continue;
            }

            const activePanel = getActiveTabPanel(document, billingPodTab);
            const loading = isPanelStillLoading(activePanel);

            if (!loading && activePanel) {
              // Strictly prefer the exact "VND cost:" / "VND sell:" summary block first
              const exactCost = extractExactBillingPodMetric(activePanel, 'cost');
              const exactSell = extractExactBillingPodMetric(activePanel, 'sell');

              if (exactCost && isFinite(exactCost.value)) {
                vndCost = exactCost.value;
                costFound = true;
                costSource = exactCost.source;
              }
              if (exactSell && isFinite(exactSell.value)) {
                vndSell = exactSell.value;
                sellFound = true;
                sellSource = exactSell.source;
              }

              if (exactCost && exactSell) {
                const sig = exactCost.value + '|' + exactSell.value;
                if (sig === lastSignature) {
                  stableTicks++;
                } else {
                  lastSignature = sig;
                  stableTicks = 1;
                }

                if (exactCost.value > 0 && exactSell.value > 0 && stableTicks >= 2) {
                  break;
                }
                if (exactCost.value === 0) {
                  // Confirm 5 consecutive settled ticks (~1.75s) so AJAX never gets mistaken for 0.00
                  zeroConfirmTicks++;
                  if (zeroConfirmTicks >= 5 && stableTicks >= 3) {
                    break;
                  }
                } else if (stableTicks >= 4) {
                  // e.g. cost > 0 and sell === 0 (settled)
                  break;
                }
              } else if (i >= 18) {
                // Fallback after waiting ~6.3s if page has no standard summary block
                const fallbackCost = exactCost || extractBillingPodVndCost(activePanel);
                const fallbackSell = exactSell || extractBillingPodVndSell(activePanel);
                if (fallbackCost && isFinite(fallbackCost.value)) {
                  vndCost = fallbackCost.value;
                  costFound = true;
                  costSource = fallbackCost.source;
                } else if (!costFound) {
                  costSource = 'not_found_in_billing_pod';
                }
                if (fallbackSell && isFinite(fallbackSell.value)) {
                  vndSell = fallbackSell.value;
                  sellFound = true;
                  sellSource = fallbackSell.source;
                } else if (!sellFound) {
                  sellSource = 'not_found_in_billing_pod';
                }
                break;
              }
            }
            await sleep(350);
          }
        }

        updateHud(
          'Xong ' +
            (jobCode || 'Job') +
            ': VND Cost = ' +
            Number(vndCost).toLocaleString('en-US') +
            (sellFound ? ' | VND Sell = ' + Number(vndSell).toLocaleString('en-US') : ''),
          100,
          false
        );

        return {
          ok: true,
          jobCode: jobCode || '',
          cont20: 0,
          cont40: 0,
          sell: vndSell,
          sellFound,
          cost: vndCost,
          costFound,
          rawBoxInfo: '',
          sellSource,
          costSource
        };
      }

      updateHud('Đang đọc Container' + label + ': ' + (jobCode || '') + '...', 25, true);

      // Step A: Wait for Basic Registration box_info to render
      let boxResult = { cont20: 0, cont40: 0, rawBoxInfo: '' };
      for (let i = 0; i < 16; i++) {
        boxResult = extractBoxInfoFromDoc(document);
        if (boxResult.cont20 > 0 || boxResult.cont40 > 0) break;
        const hasLabel = Array.from(document.querySelectorAll('td, th, label, span')).some(
          (el) => isVisible(el) && normalizeText(el.innerText || el.textContent) === 'box_info'
        );
        if (hasLabel && i >= 3) break;
        await sleep(300);
      }

      // Step B: Click "Billing POD" tab
      updateHud('Đang mở Billing POD' + label + ' để lấy VND Sell...', 58, true);
      const billingPodTab = findBillingPodTab(document);
      let vndSell = 0;
      let sellSource = 'no_billing_pod_tab';

      if (billingPodTab) {
        clickEl(billingPodTab, false);
        await sleep(450);

        // Wait for Billing POD tab panel & any nested iframe/datagrid to finish loading
        let activePanel = getActiveTabPanel(document, billingPodTab);
        for (let i = 0; i < 32; i++) {
          activePanel = getActiveTabPanel(document, billingPodTab);
          const loading = isPanelStillLoading(activePanel);
          const found = !loading ? extractBillingPodVndSell(activePanel) : null;
          if (found && isFinite(found.value)) {
            vndSell = found.value;
            sellSource = found.source;
            break;
          }
          // If panel has rendered tables & is no longer loading for several ticks, try once more then exit
          const panelText = normalizeText(
            getPanelSearchRoots(activePanel)
              .map((r) => r.innerText || '')
              .join(' ')
          );
          if (!loading && panelText.length > 30 && i >= 10) {
            const finalTry = extractBillingPodVndSell(activePanel);
            if (finalTry && isFinite(finalTry.value)) {
              vndSell = finalTry.value;
              sellSource = finalTry.source;
            } else {
              sellSource = 'not_found_in_billing_pod';
            }
            break;
          }
          await sleep(350);
        }
      }

      updateHud(
        'Xong ' + (jobCode || 'Job') + ': 20ft=' + boxResult.cont20 + ', 40ft=' + boxResult.cont40 + ', Sell=' + Number(vndSell).toLocaleString('en-US'),
        100,
        false
      );

      return {
        ok: true,
        jobCode: jobCode || '',
        cont20: boxResult.cont20,
        cont40: boxResult.cont40,
        sell: vndSell,
        cost: 0,
        costFound: false,
        rawBoxInfo: boxResult.rawBoxInfo,
        sellSource,
        costSource: ''
      };
    } catch (err) {
      return {
        ok: false,
        jobCode: jobCode || '',
        cont20: 0,
        cont40: 0,
        sell: 0,
        cost: 0,
        costFound: false,
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  // ==================== QUERY FIELD COMBOBOX HELPER ====================
  function getComboDisplayValue(comboEl) {
    if (!comboEl) return '';
    if (comboEl.tagName === 'SELECT') {
      const opt = comboEl.options && comboEl.selectedIndex >= 0 ? comboEl.options[comboEl.selectedIndex] : null;
      return normalizeText((opt && opt.text) || comboEl.value);
    }
    const txtInp = comboEl.querySelector('input.textbox-text, input:not([type="hidden"])');
    return normalizeText((txtInp && txtInp.value) || comboEl.innerText || '');
  }

  function findQueryFieldCombo(qContainer, fourInOneInput) {
    // Find visible EasyUI .combo wrappers (or native <select>) inside the Query popup below the 4合1搜索 row
    const combos = Array.from(qContainer.querySelectorAll('.combo, select')).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.tagName === 'SELECT' && el.classList.contains('combo-f') && el.nextElementSibling && el.nextElementSibling.classList.contains('combo')) {
        return false;
      }
      return true;
    });
    if (combos.length === 0) return null;

    // 1) Prefer combos on the same horizontal row as the "like" / "=" operator combo, picking the leftmost one (left of "like")
    const opCombo = combos.find((c) => {
      const v = getComboDisplayValue(c);
      return v === 'like' || v === '=' || v === 'equal' || v === 'in' || v === 'not like';
    });
    if (opCombo) {
      const opRect = opCombo.getBoundingClientRect();
      const leftOfOp = combos.filter((c) => {
        if (c === opCombo) return false;
        const r = c.getBoundingClientRect();
        return Math.abs(r.top - opRect.top) <= 28 && r.left < opRect.left;
      });
      leftOfOp.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      if (leftOfOp.length > 0) return leftOfOp[0];
    }

    // 2) Fallback: leftmost combo positioned below 4合1搜索 input
    let filtered = combos;
    if (fourInOneInput) {
      const fRect = fourInOneInput.getBoundingClientRect();
      const below = combos.filter((c) => c.getBoundingClientRect().top > fRect.bottom - 4);
      if (below.length > 0) filtered = below;
    }
    filtered.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return filtered[0] || null;
  }

  async function selectQueryFieldCombobox(qDoc, fieldCombo, targetField) {
    if (!fieldCombo) return false;
    const targetTexts =
      targetField === 'consol_no'
        ? ['consol_no', 'consol no']
        : ['booking no', 'booking_no'];

    const matchesTarget = (val) => {
      const nv = normalizeText(val);
      return targetTexts.some((t) => nv === t);
    };

    if (matchesTarget(getComboDisplayValue(fieldCombo))) {
      return true;
    }

    // Tier 1: Switch via MAIN-world jQuery EasyUI combobox API
    const comboId = 'cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    fieldCombo.setAttribute('data-kb-kml-combo', comboId);
    try {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'KML_SELECT_COMBO_MAIN_WORLD', comboId, targetTexts },
          (res) => resolve(res || { ok: false })
        );
      });
    } catch {}
    await sleep(220);

    if (matchesTarget(getComboDisplayValue(fieldCombo))) {
      return true;
    }

    // Tier 2: Open EasyUI dropdown via .combo-arrow and click the visible .combobox-item
    const arrow = fieldCombo.querySelector('.combo-arrow, .textbox-icon') || fieldCombo;
    clickEl(arrow, false);
    await sleep(320);

    const docsToCheck = [qDoc, ...getAllDocs().filter((d) => d !== qDoc)];
    for (let attempt = 0; attempt < 5; attempt++) {
      for (const d of docsToCheck) {
        const items = Array.from(d.querySelectorAll('.combobox-item, .combo-panel div, .combo-p div')).filter((el) => {
          if (!isVisible(el)) return false;
          if (el.children.length > 0) return false;
          const t = normalizeText(el.innerText || el.textContent);
          return targetTexts.includes(t);
        });
        if (items.length > 0) {
          const item = items[0];
          try {
            item.scrollIntoView({ behavior: 'instant', block: 'nearest' });
          } catch {}
          clickEl(item, false);
          await sleep(260);
          if (matchesTarget(getComboDisplayValue(fieldCombo))) {
            return true;
          }
        }
      }
      await sleep(200);
    }

    return matchesTarget(getComboDisplayValue(fieldCombo));
  }

  // ==================== MAIN KML LOAD WORKFLOW ====================
  async function runKmlSearchWorkflow(bookingNo, options = {}) {
    if (isRunning) {
      return { ok: false, error: 'Đang thực hiện tải dữ liệu KML, vui lòng chờ hoàn tất.' };
    }
    isRunning = true;
    const searchField = options && options.searchField === 'consol_no' ? 'consol_no' : 'booking';
    const booking = String(bookingNo || '').trim();
    const consolQuery = String((options && options.consol) || '').trim();
    const searchValue = String(
      (options && options.searchValue) || (searchField === 'consol_no' ? consolQuery : booking) || booking || consolQuery
    ).trim();
    const displayLabel = searchField === 'consol_no' ? 'Consol ' + searchValue : 'Booking ' + searchValue;

    try {
      if (isLoginPage()) {
        return {
          ok: false,
          error: 'Tab System KML chưa đăng nhập. Vui lòng đăng nhập http://kml.kimberryline.com/desktop/index trước rồi bấm lại.'
        };
      }

      updateHud('Đang mở mục Shipment trên System KML...', 15, true);

      // Step 1: Open Shipment window if not already open
      let gridDoc = findShipmentGridDoc();
      let queryInfo = findQueryDialogInfo();

      if (!gridDoc && !queryInfo) {
        const shipIcon = findShipmentDesktopIcon();
        if (!shipIcon) {
          updateHud('Không tìm thấy biểu tượng Shipment trên KML.', 100, false);
          return {
            ok: false,
            error: 'Không tìm thấy biểu tượng Shipment trên trang KML. Hãy mở sẵn http://kml.kimberryline.com/desktop/index rồi thử lại.'
          };
        }
        clickEl(shipIcon, false);
        await sleep(650);
        gridDoc = findShipmentGridDoc();
        queryInfo = findQueryDialogInfo();
        if (!gridDoc && !queryInfo) {
          clickEl(shipIcon, true);
        }

        for (let i = 0; i < 28; i++) {
          await sleep(400);
          queryInfo = findQueryDialogInfo();
          gridDoc = findShipmentGridDoc();
          if (queryInfo || gridDoc) break;
        }
        await sleep(500);
      }

      if (!gridDoc && !queryInfo) {
        updateHud('Chờ cửa sổ Shipment mở quá lâu.', 100, false);
        return { ok: false, error: 'Chờ cửa sổ Shipment mở trên KML quá lâu. Hãy kiểm tra lại tab KML.' };
      }

      // Step 2: Open Query popup if not visible
      queryInfo = findQueryDialogInfo();
      if (!queryInfo && gridDoc) {
        updateHud('Đang mở hộp thoại tìm kiếm (Search)...', 30, true);
        const toolbarSearch = findShipmentToolbarSearchBtn(gridDoc);
        if (toolbarSearch) {
          clickEl(toolbarSearch, false);
          for (let i = 0; i < 16; i++) {
            await sleep(300);
            queryInfo = findQueryDialogInfo();
            if (queryInfo) break;
          }
        }
      }

      if (!queryInfo) {
        updateHud('Không mở được bảng Query tìm kiếm trên KML.', 100, false);
        return { ok: false, error: 'Không tìm thấy bảng Query (Search) trong Shipment trên KML.' };
      }

      // Step 3: Select search field (BOOKING NO or consol_no), fill value & click Search
      updateHud('Đang tìm ' + displayLabel + '...', 48, true);
      const qContainer = queryInfo.container;
      const qDoc = queryInfo.doc;

      const getVisibleTextInputs = () =>
        Array.from(
          qContainer.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])')
        ).filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);

      let allTextInputs = getVisibleTextInputs();

      // Identify "4合1搜索" input (top row: placeholder bkg NO/MBL NO... OR on same row as "4合1搜索" text)
      let fourInOneInput = allTextInputs.find((inp) => {
        const ph = normalizeText(inp.getAttribute('placeholder'));
        return ph.includes('bkg no') || ph.includes('mbl no');
      });
      if (!fourInOneInput) {
        const fourLabel = Array.from(qContainer.querySelectorAll('span, label, td, div')).find((el) => {
          if (!isVisible(el)) return false;
          const t = normalizeText(el.innerText || el.textContent);
          return t === '4合1搜索:' || t === '4合1搜索';
        });
        if (fourLabel) {
          const flRect = fourLabel.getBoundingClientRect();
          fourInOneInput = allTextInputs.find((inp) => {
            const r = inp.getBoundingClientRect();
            return Math.abs(r.top - flRect.top) <= 22 && r.left >= flRect.left;
          });
        }
      }

      // Switch field dropdown (BOOKING NO <-> consol_no)
      const fieldCombo = findQueryFieldCombo(qContainer, fourInOneInput);
      if (fieldCombo) {
        updateHud(
          searchField === 'consol_no'
            ? 'Đang chuyển ô tìm kiếm sang consol_no...'
            : 'Đang chọn ô tìm kiếm BOOKING NO...',
          42,
          true
        );
        const switched = await selectQueryFieldCombobox(qDoc, fieldCombo, searchField);
        if (searchField === 'consol_no' && !switched) {
          updateHud('Không chuyển được ô tìm kiếm sang consol_no.', 100, false);
          return {
            ok: false,
            error: 'Không chuyển được ô BOOKING NO sang consol_no trong hộp thoại Query trên KML.'
          };
        }
        await sleep(180);
      } else if (searchField === 'consol_no') {
        updateHud('Không tìm thấy ô chọn trường tìm kiếm (BOOKING NO / consol_no).', 100, false);
        return {
          ok: false,
          error: 'Không tìm thấy ô chọn trường tìm kiếm (BOOKING NO -> consol_no) trong hộp thoại Query trên KML.'
        };
      }

      // Re-query inputs after dropdown selection
      allTextInputs = getVisibleTextInputs();

      const isDropdownInput = (inp) => {
        if (inp.closest('.combo')) return true;
        const v = normalizeText(inp.value);
        return v === 'booking no' || v === 'consol_no' || v === 'like' || v === '=' || v === 'equal';
      };

      // Candidate non-dropdown inputs excluding "4合1搜索"
      const nonComboInputs = allTextInputs.filter((inp) => inp !== fourInOneInput && !isDropdownInput(inp));

      // Identify "<field> | like | <input>" row input via 3 robust locators
      let queryRowInput = null;

      // Locator A: Same horizontal row & to the right of "like" / "consol_no" / "BOOKING NO" dropdown
      const rowAnchor = Array.from(qContainer.querySelectorAll('input, select, span, div, td')).find((el) => {
        if (!isVisible(el)) return false;
        let val = '';
        if (el.tagName === 'INPUT') {
          val = normalizeText(el.value);
        } else if (el.tagName === 'SELECT') {
          const opt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
          val = normalizeText((opt && opt.text) || el.value);
        } else if (el.children.length === 0) {
          val = normalizeText(el.innerText || el.textContent);
        }
        return val === 'like' || val === 'consol_no' || val === 'booking no';
      });
      if (rowAnchor) {
        const aRect = rowAnchor.getBoundingClientRect();
        const sameRow = nonComboInputs.filter((inp) => {
          const r = inp.getBoundingClientRect();
          return Math.abs(r.top - aRect.top) <= 28 && r.left > aRect.left;
        });
        sameRow.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        if (sameRow.length > 0) queryRowInput = sameRow[0];
      }

      // Locator B: Immediately to the left of the "+" button on the search row
      if (!queryRowInput) {
        const plusBtn = Array.from(qContainer.querySelectorAll('button, input[type="button"], a, span')).find((el) => {
          if (!isVisible(el)) return false;
          const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
          return t === '+';
        });
        if (plusBtn) {
          const pRect = plusBtn.getBoundingClientRect();
          const leftOfPlus = nonComboInputs.filter((inp) => {
            const r = inp.getBoundingClientRect();
            return Math.abs(r.top - pRect.top) <= 28 && r.left < pRect.left;
          });
          leftOfPlus.sort((a, b) => b.getBoundingClientRect().left - a.getBoundingClientRect().left);
          if (leftOfPlus.length > 0) queryRowInput = leftOfPlus[0];
        }
      }

      // Locator C: First visible non-dropdown input positioned BELOW the 4合1搜索 input
      if (!queryRowInput && fourInOneInput && nonComboInputs.length > 0) {
        const fRect = fourInOneInput.getBoundingClientRect();
        const below = nonComboInputs.filter((inp) => inp.getBoundingClientRect().top > fRect.bottom - 4);
        below.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        if (below.length > 0) queryRowInput = below[0];
      }

      // Find clickable "search" buttons inside Query popup (exclude plain text label "search" on left of field dropdown)
      const clickableBtns = Array.from(
        qContainer.querySelectorAll('button, input[type="button"], input[type="submit"], a.l-btn, a.easyui-linkbutton, a')
      ).filter(isVisible);

      const searchBtns = clickableBtns.filter((el) => {
        const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
        return t === 'search';
      });
      const resetBtn = clickableBtns.find((el) => {
        const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
        return t === 'reset';
      });

      // Capture current grid doc before clicking search
      gridDoc = gridDoc || qDoc;
      const prevRowSignature = getMainShipmentRows(gridDoc).map((r) => r.innerText).join('|');

      let clickedSearchBtn = null;
      if (queryRowInput) {
        if (fourInOneInput) setInputValue(fourInOneInput, '');
        setInputValue(queryRowInput, searchValue);
        queryRowInput.dispatchEvent(new Event('blur', { bubbles: true }));
        await sleep(200);

        // Pick the big bottom "search" button (same row & to the left of "reset", else widest/lowest search button)
        if (resetBtn) {
          const rRect = resetBtn.getBoundingClientRect();
          clickedSearchBtn = searchBtns.find((btn) => {
            const br = btn.getBoundingClientRect();
            return Math.abs(br.top - rRect.top) <= 26 && br.left < rRect.left;
          });
        }
        if (!clickedSearchBtn && searchBtns.length > 0) {
          const sortedBottom = [...searchBtns].sort(
            (a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width || b.getBoundingClientRect().top - a.getBoundingClientRect().top
          );
          clickedSearchBtn = sortedBottom[0];
        }
      } else if (searchField !== 'consol_no' && fourInOneInput) {
        setInputValue(fourInOneInput, searchValue);
        await sleep(180);
        const fRect = fourInOneInput.getBoundingClientRect();
        clickedSearchBtn =
          searchBtns.find((b) => Math.abs(b.getBoundingClientRect().top - fRect.top) <= 24) ||
          searchBtns[0];
      } else if (allTextInputs.length > 0) {
        setInputValue(allTextInputs[0], searchValue);
        await sleep(180);
        clickedSearchBtn = searchBtns[searchBtns.length - 1] || searchBtns[0];
      }

      if (!clickedSearchBtn) {
        updateHud('Không tìm thấy nút Search trong bảng Query.', 100, false);
        return { ok: false, error: 'Không tìm thấy nút Search trong hộp thoại Query của KML.' };
      }

      clickEl(clickedSearchBtn, false);
      await sleep(700);

      // Wait for loading mask to disappear and result row to appear
      let sawMaskOrChange = false;
      let emptyAfterMaskTicks = 0;
      for (let i = 0; i < 32; i++) {
        gridDoc = findShipmentGridDoc() || gridDoc;
        if (isGridLoading(gridDoc)) {
          sawMaskOrChange = true;
          emptyAfterMaskTicks = 0;
          await sleep(350);
          continue;
        }
        const rows = getMainShipmentRows(gridDoc);
        const sig = rows.map((r) => r.innerText).join('|');
        const qStillOpen = Boolean(findQueryDialogInfo());
        if (!qStillOpen && rows.length > 0 && (sawMaskOrChange || sig !== prevRowSignature || i >= 4)) {
          break;
        }
        if (!qStillOpen && rows.length === 0) {
          if (sawMaskOrChange) {
            emptyAfterMaskTicks++;
            if (emptyAfterMaskTicks >= 3) break;
          } else if (i >= 7) {
            break;
          }
        }
        await sleep(350);
      }

      gridDoc = findShipmentGridDoc() || gridDoc;
      const resultRows = getMainShipmentRows(gridDoc);
      if (resultRows.length === 0) {
        if (searchField === 'booking' && !(options && options.isRetry)) {
          updateHud('Không thấy ' + displayLabel + ' — chuyển sang tra cứu ô 4合1搜索...', 52, true);
          return {
            ok: false,
            emptyResult: true,
            canFallbackFourInOne: true,
            error: 'Không tìm thấy dữ liệu cho ' + displayLabel + ' trên System KML.'
          };
        }
        updateHud('Không tìm thấy ' + displayLabel + ' trên KML.', 100, false);
        return { ok: false, error: 'Không tìm thấy dữ liệu cho ' + displayLabel + ' trên System KML.' };
      }

      // Step 4: Click the "+" expand button on the first result row
      updateHud('Đang bấm dấu + mở chi tiết Shipment...', 72, true);
      const expander = findFirstExpander(gridDoc);
      if (!expander) {
        updateHud('Không tìm thấy nút dấu + mở chi tiết.', 100, false);
        return { ok: false, error: 'Tìm thấy ' + displayLabel + ' trên KML nhưng không thấy nút dấu (+) để mở chi tiết.' };
      }

      const alreadyExpanded = expander.classList.contains('datagrid-row-collapse');
      if (!alreadyExpanded) {
        clickEl(expander, false);
      }

      // Step 5: Wait for subgrid detail rows to load & extract Consol + Job Codes (last -> first)
      let extracted = null;
      for (let i = 0; i < 28; i++) {
        await sleep(380);
        extracted = extractSubgridData(gridDoc, booking || searchValue);
        if (extracted && (extracted.jobCodes.length > 0 || extracted.consol)) {
          break;
        }
      }

      if (!extracted || (extracted.jobCodes.length === 0 && !extracted.consol)) {
        const diag = getSubgridDiagnostic();
        updateHud('Không đọc được chi tiết Job Code / Consol từ KML (' + diag + ').', 100, false);
        return {
          ok: false,
          error: 'Đã bấm dấu (+) nhưng chưa đọc được cột Job No / Consol trên KML [' + diag + '].'
        };
      }

      updateHud(
        'Đã lấy Consol ' + (extracted.consol || consolQuery || '-') + ' & ' + extracted.jobCodes.length + ' Job Code! Đang mở chi tiết từng Job...',
        20,
        true
      );

      return {
        ok: true,
        consol: extracted.consol || consolQuery || '',
        jobCodes: extracted.jobCodes,
        items: extracted.items || []
      };
    } catch (err) {
      updateHud('Lỗi tải KML: ' + (err && err.message ? err.message : String(err)), 100, false);
      return { ok: false, error: err && err.message ? err.message : String(err) };
    } finally {
      isRunning = false;
    }
  }

  // ==================== 4合1搜索 FALLBACK HELPERS ====================
  async function runTriggerFourInOneSearch(bookingQuery) {
    const val = String(bookingQuery || '').trim();
    if (!val) return { ok: false, error: 'Thiếu giá trị tra cứu 4合1搜索.' };

    try {
      let queryInfo = findQueryDialogInfo();
      if (!queryInfo) {
        const gridDoc = findShipmentGridDoc();
        const searchBtn = findShipmentToolbarSearchBtn(gridDoc);
        if (!searchBtn) {
          return { ok: false, error: 'Không tìm thấy nút Search để mở lại hộp thoại Query.' };
        }
        clickEl(searchBtn, false);
        for (let i = 0; i < 20; i++) {
          await sleep(250);
          queryInfo = findQueryDialogInfo();
          if (queryInfo) break;
        }
      }

      if (!queryInfo) {
        return { ok: false, error: 'Không mở lại được hộp thoại Query để tra cứu 4合1搜索.' };
      }

      const qContainer = queryInfo.container;
      const allInputs = Array.from(
        qContainer.querySelectorAll(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])'
        )
      ).filter((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly && !inp.closest('.combo'));

      let fourInOneInput = allInputs.find((inp) => {
        const ph = normalizeText(inp.getAttribute('placeholder'));
        return ph.includes('bkg no') || ph.includes('mbl no') || ph.includes('container no') || ph.includes('ref no');
      });
      if (!fourInOneInput) {
        const fourLabel = Array.from(qContainer.querySelectorAll('span, label, td, div')).find((el) => {
          if (!isVisible(el)) return false;
          const t = normalizeText(el.innerText || el.textContent);
          return t === '4合1搜索:' || t === '4合1搜索' || t === 'all in one box:' || t === 'all in one box';
        });
        if (fourLabel) {
          const flRect = fourLabel.getBoundingClientRect();
          fourInOneInput = allInputs.find((inp) => {
            const r = inp.getBoundingClientRect();
            return Math.abs(r.top - flRect.top) <= 24 && r.left >= flRect.left;
          });
        }
      }
      if (!fourInOneInput && allInputs.length > 0) {
        const sortedTop = [...allInputs].sort(
          (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
        );
        fourInOneInput = sortedTop[0];
      }

      if (!fourInOneInput) {
        return { ok: false, error: 'Không tìm thấy ô nhập 4合1搜索 trong hộp thoại Query.' };
      }

      updateHud('Đang nhập ' + val + ' vào ô 4合1搜索 và bấm search...', 56, true);
      setInputValue(fourInOneInput, val);
      fourInOneInput.dispatchEvent(new Event('blur', { bubbles: true }));
      await sleep(180);

      const clickableBtns = Array.from(
        qContainer.querySelectorAll('button, input[type="button"], input[type="submit"], a.l-btn, a')
      ).filter((el) => isVisible(el));

      const searchBtns = clickableBtns.filter((el) => {
        const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
        return t === 'search';
      });

      const fRect = fourInOneInput.getBoundingClientRect();
      let topSearchBtn = searchBtns.find((btn) => {
        const br = btn.getBoundingClientRect();
        return Math.abs(br.top - fRect.top) <= 26 && br.left >= fRect.right - 14;
      });
      if (!topSearchBtn && searchBtns.length > 0) {
        const sortedTop = [...searchBtns].sort(
          (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
        );
        topSearchBtn = sortedTop[0];
      }

      if (!topSearchBtn) {
        return { ok: false, error: 'Không tìm thấy nút search bên cạnh ô 4合1搜索.' };
      }

      clickEl(topSearchBtn, false);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function extractFourInOneBookingOnce(queryValue) {
    const qUpper = String(queryValue || '').trim().toUpperCase();
    const docs = getAllDocs();

    for (const d of docs) {
      // Strategy 1: EasyUI datagrid with "shipment no" + "booking no" (+ "mbl no"/"sales"/"operator")
      const dgViews = Array.from(d.querySelectorAll('.datagrid-view')).filter((v) => isVisible(v));
      for (const view of dgViews) {
        const hdrCells = Array.from(view.querySelectorAll('.datagrid-header td[field]'));
        if (hdrCells.length < 2) continue;
        const labels = hdrCells.map((td) => ({
          field: String(td.getAttribute('field') || '').trim(),
          label: normalizeText(td.innerText || td.textContent)
        }));
        const hasShipmentNo = labels.some((x) => x.label === 'shipment no' || x.label === 'shipment_no' || x.label === 'job no' || x.label === 'job_no');
        const hasMblOrSales = labels.some((x) => x.label === 'mbl no' || x.label === 'mbl_no' || x.label === 'sales' || x.label === 'operator');
        const bookingCol = labels.find(
          (x) =>
            x.label === 'booking no' ||
            x.label === 'booking_no' ||
            (x.label.includes('booking') && !x.label.includes('etd'))
        );
        if (!bookingCol || (!hasShipmentNo && !hasMblOrSales)) continue;

        const mblCol = labels.find((x) => x.label === 'mbl no' || x.label === 'mbl_no' || x.label.includes('mbl'));
        const rows = Array.from(view.querySelectorAll('.datagrid-body tr.datagrid-row')).filter((tr) => isVisible(tr));
        if (rows.length === 0) continue;

        let fallbackBooking = '';
        for (const tr of rows) {
          const bCell = tr.querySelector('td[field="' + bookingCol.field + '"]');
          const bVal = String((bCell ? bCell.innerText || bCell.textContent : '') || '')
            .replace(/[\\r\\n]+/g, ' ')
            .trim();
          if (!bVal) continue;
          if (!fallbackBooking) fallbackBooking = bVal;

          const mCell = mblCol ? tr.querySelector('td[field="' + mblCol.field + '"]') : null;
          const mText = String((mCell ? mCell.innerText || mCell.textContent : '') || '').toUpperCase();
          const rowText = String(tr.innerText || tr.textContent || '').toUpperCase();
          if (qUpper && (mText.includes(qUpper) || rowText.includes(qUpper))) {
            return { bookingNo: bVal, container: view.closest('.window, .panel-window') || null };
          }
        }
        if (fallbackBooking) {
          return { bookingNo: fallbackBooking, container: view.closest('.window, .panel-window') || null };
        }
      }

      // Strategy 2: Plain HTML table with "shipment no" / "booking no" / "mbl no"
      const tables = Array.from(d.querySelectorAll('table')).filter((t) => isVisible(t) && !t.closest('.datagrid-view'));
      for (const tbl of tables) {
        const rows = Array.from(tbl.querySelectorAll('tr')).filter((tr) => isVisible(tr));
        if (rows.length < 2) continue;
        const headerCells = Array.from(rows[0].querySelectorAll('th, td'));
        const headers = headerCells.map((c) => normalizeText(c.innerText || c.textContent));
        const bkgIdx = headers.findIndex(
          (h) => h === 'booking no' || h === 'booking_no' || (h.includes('booking') && !h.includes('etd'))
        );
        const hasContext = headers.some(
          (h) => h === 'shipment no' || h === 'mbl no' || h === 'sales' || h === 'operator'
        );
        if (bkgIdx < 0 || !hasContext) continue;

        let fallbackBooking = '';
        for (let r = 1; r < rows.length; r++) {
          const cells = rows[r].querySelectorAll('td, th');
          const bVal = String((cells[bkgIdx] ? cells[bkgIdx].innerText || cells[bkgIdx].textContent : '') || '')
            .replace(/[\\r\\n]+/g, ' ')
            .trim();
          if (!bVal) continue;
          if (!fallbackBooking) fallbackBooking = bVal;
          const rowText = String(rows[r].innerText || rows[r].textContent || '').toUpperCase();
          if (qUpper && rowText.includes(qUpper)) {
            return { bookingNo: bVal, container: tbl.closest('.window, .panel-window') || null };
          }
        }
        if (fallbackBooking) {
          return { bookingNo: fallbackBooking, container: tbl.closest('.window, .panel-window') || null };
        }
      }
    }

    return null;
  }

  async function runScrapeFourInOneBooking(queryValue, waitForResults) {
    const q = String(queryValue || '').trim();
    const maxAttempts = waitForResults ? 32 : 1;
    let retriedQueryBtn = false;

    for (let i = 0; i < maxAttempts; i++) {
      const loading = getAllDocs().some((d) => isGridLoading(d));
      if (!loading) {
        const hit = extractFourInOneBookingOnce(q);
        if (hit && hit.bookingNo) {
          // If this 4-in-1 table appeared inside an EasyUI popup window in the desktop tab, close it cleanly
          if (!waitForResults && hit.container) {
            const closeBtn = hit.container.querySelector('.panel-tool-close');
            if (closeBtn && isVisible(closeBtn)) {
              clickEl(closeBtn, false);
              await sleep(180);
            }
          }
          return { ok: true, bookingNo: hit.bookingNo };
        }

        // If on the dedicated 4-in-1 tab and rows haven't loaded after ~2.2s, click its "query" button once
        if (waitForResults && !retriedQueryBtn && i >= 7) {
          const docs = getAllDocs();
          for (const d of docs) {
            const bodyTxt = normalizeText(d.body ? d.body.innerText : '');
            if (!bodyTxt.includes('find correct job_no') && !bodyTxt.includes('in one box')) continue;
            const qBtn = Array.from(
              d.querySelectorAll('button, input[type="button"], input[type="submit"], a.l-btn, a')
            ).find((el) => {
              if (!isVisible(el)) return false;
              const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
              return t === 'query' || t === 'search';
            });
            const qInp = Array.from(
              d.querySelectorAll('input:not([type="hidden"]):not([type="button"]):not([type="submit"])')
            ).find((inp) => isVisible(inp) && !inp.disabled && !inp.readOnly);
            if (qInp && !String(qInp.value || '').trim() && q) {
              setInputValue(qInp, q);
            }
            if (qBtn) {
              retriedQueryBtn = true;
              clickEl(qBtn, false);
              break;
            }
          }
        }
      }
      if (i + 1 < maxAttempts) {
        await sleep(300);
      }
    }

    return { ok: false, bookingNo: '' };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    if (message.type === 'KML_EXECUTE_SEARCH') {
      runKmlSearchWorkflow(message.booking, {
        searchField: message.searchField,
        consol: message.consol,
        searchValue: message.searchValue,
        mode: message.mode,
        isRetry: Boolean(message.isRetry)
      }).then(sendResponse);
      return true;
    }

    if (message.type === 'KML_TRIGGER_FOUR_IN_ONE') {
      runTriggerFourInOneSearch(message.booking).then(sendResponse);
      return true;
    }

    if (message.type === 'KML_SCRAPE_FOUR_IN_ONE_BOOKING') {
      runScrapeFourInOneBooking(message.query, Boolean(message.waitForResults)).then(sendResponse);
      return true;
    }

    if (message.type === 'KML_SCRAPE_JOB_DETAIL') {
      runScrapeJobDetailWorkflow(message.jobCode, message.index, message.total, message.mode).then(sendResponse);
      return true;
    }

    if (message.type === 'KML_DBLCLICK_SUBGRID_ROW') {
      let clicked = false;
      for (const d of getAllDocs()) {
        const tr =
          d.querySelector('tr[data-kb-kml-seq="' + message.seq + '"]') ||
          (message.jobCode ? d.querySelector('tr[data-kb-kml-job="' + message.jobCode + '"]') : null);
        if (tr) {
          const targetCell = tr.querySelector('td[field]') || tr.querySelector('td') || tr;
          clickEl(targetCell, true);
          clicked = true;
          break;
        }
      }
      sendResponse({ ok: clicked });
      return true;
    }

    if (message.type === 'KML_UPDATE_HUD') {
      updateHud(message.text || '', message.percent, message.keepVisible !== false);
      sendResponse({ ok: true });
      return true;
    }
  });
})();
`;

const UVN_LOADER_JS = `(() => {
  if (window.__KIMBERRY_UVN_LOADER_LOADED__) return;
  window.__KIMBERRY_UVN_LOADER_LOADED__ = true;

  let stopRequested = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function normalizeText(str) {
    return String(str || '')
      .replace(/\\u00a0/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function getAllDocs() {
    const docs = [document];
    const seen = new Set([document]);
    const queue = [document];
    while (queue.length > 0) {
      const cur = queue.shift();
      let frames = [];
      try {
        frames = Array.from(cur.querySelectorAll('iframe, frame'));
      } catch {
        frames = [];
      }
      for (const fr of frames) {
        try {
          const d = fr.contentDocument;
          if (d && !seen.has(d)) {
            seen.add(d);
            docs.push(d);
            queue.push(d);
          }
        } catch {}
      }
    }
    return docs;
  }

  function ensureHud() {
    let hud = document.getElementById('kimberry-uvn-hud');
    if (hud) return hud;
    hud = document.createElement('div');
    hud.id = 'kimberry-uvn-hud';
    hud.style.cssText = [
      'position:fixed',
      'top:14px',
      'right:14px',
      'z-index:2147483647',
      'width:355px',
      'background:#0f172a',
      'color:#f8fafc',
      'border:1px solid #0284c7',
      'border-radius:12px',
      'padding:12px 14px',
      'box-shadow:0 12px 30px rgba(0,0,0,0.35)',
      'font-family:Inter,system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'line-height:1.45'
    ].join(';');
    hud.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px;">' +
      '<strong style="color:#38bdf8;font-size:13px;">Kimberry ← UVN Upload HBL</strong>' +
      '<div style="display:flex;align-items:center;gap:6px;">' +
      '<button id="kimberry-uvn-stop" style="background:#dc2626;color:#fff;border:none;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:600;cursor:pointer;">Dừng</button>' +
      '<button id="kimberry-uvn-close" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;line-height:1;">×</button>' +
      '</div></div>' +
      '<div id="kimberry-uvn-status" style="color:#e2e8f0;margin-bottom:8px;">Đang khởi chạy trên UVN...</div>' +
      '<div style="height:5px;background:#1e293b;border-radius:99px;overflow:hidden;">' +
      '<div id="kimberry-uvn-bar" style="height:100%;width:10%;background:#0ea5e9;transition:width .25s ease;"></div></div>';
    document.body.appendChild(hud);
    const closeBtn = hud.querySelector('#kimberry-uvn-close');
    if (closeBtn) closeBtn.addEventListener('click', () => hud.remove());
    const stopBtn = hud.querySelector('#kimberry-uvn-stop');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => {
        stopRequested = true;
        const st = hud.querySelector('#kimberry-uvn-status');
        if (st) st.textContent = 'Đang dừng sau Job hiện tại...';
      });
    }
    return hud;
  }

  function updateHud(text, percent, keepVisible = true) {
    const hud = ensureHud();
    const st = hud.querySelector('#kimberry-uvn-status');
    const bar = hud.querySelector('#kimberry-uvn-bar');
    if (st) st.textContent = text;
    if (bar && typeof percent === 'number') {
      bar.style.width = Math.max(5, Math.min(100, percent)) + '%';
    }
    if (!keepVisible) {
      setTimeout(() => {
        const el = document.getElementById('kimberry-uvn-hud');
        if (el) el.remove();
      }, 4500);
    }
  }

  function clickEl(el, dbl = false) {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
    } catch {}

    // Prevent MV3 CSP errors on dummy href="javascript:void(0)" anchors
    const anchor =
      el.tagName === 'A'
        ? el
        : typeof el.closest === 'function'
          ? el.closest('a')
          : null;
    const isJsAnchor = Boolean(
      anchor &&
        /^javascript:/i.test(String(anchor.getAttribute('href') || '').trim())
    );
    const preventDummyNav = (ev) => ev.preventDefault();
    if (isJsAnchor) {
      anchor.addEventListener('click', preventDummyNav, { capture: true, once: true });
    }

    const opts = { bubbles: true, cancelable: true, view: el.ownerDocument.defaultView || window };
    el.dispatchEvent(new MouseEvent('mouseover', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
    if (dbl) {
      el.dispatchEvent(new MouseEvent('dblclick', opts));
    }

    if (isJsAnchor) {
      setTimeout(() => {
        try {
          anchor.removeEventListener('click', preventDummyNav, { capture: true });
        } catch {}
      }, 0);
    }
  }

  function setInputValue(input, value) {
    if (!input) return;
    const doc = input.ownerDocument || document;
    const win = doc.defaultView || window;
    input.focus();
    const proto =
      input.tagName === 'TEXTAREA'
        ? win.HTMLTextAreaElement.prototype
        : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(input, value);
    else input.value = value;

    // Sync EasyUI textbox hidden value & backing .textbox-f element if wrapped in .textbox
    const tbWrap = typeof input.closest === 'function' ? input.closest('.textbox') : null;
    if (tbWrap) {
      const hiddenVal = tbWrap.querySelector('input.textbox-value');
      if (hiddenVal && hiddenVal !== input) {
        hiddenVal.value = value;
      }
      const prevF = tbWrap.previousElementSibling;
      if (prevF && prevF.tagName === 'INPUT' && prevF.classList.contains('textbox-f')) {
        prevF.value = value;
      }
    }

    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
  }

  function isLoginPage() {
    const pw = document.querySelector('input[type="password"]');
    if (pw && isVisible(pw)) {
      const hasDesktop = Boolean(
        findShipmentDesktopIcon() || findShipmentGridDoc() || findQueryDialogInfo()
      );
      return !hasDesktop;
    }
    return false;
  }

  function findShipmentDesktopIcon() {
    const docs = getAllDocs();
    for (const d of docs) {
      const candidates = Array.from(d.querySelectorAll('a, li, div, span, td, p')).filter((el) => {
        if (!isVisible(el)) return false;
        const txt = normalizeText(el.innerText || el.textContent);
        if (txt !== 'shipment') return false;
        const r = el.getBoundingClientRect();
        return r.width <= 180 && r.height <= 140;
      });
      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const aHasImg = a.querySelector('img') || a.closest('a, li, div')?.querySelector('img') ? 0 : 1;
          const bHasImg = b.querySelector('img') || b.closest('a, li, div')?.querySelector('img') ? 0 : 1;
          if (aHasImg !== bHasImg) return aHasImg - bHasImg;
          return a.getBoundingClientRect().left - b.getBoundingClientRect().left;
        });
        const best = candidates[0];
        const clickable = best.closest('a, li, .shortcut, .desktop-icon, .icon') || best.parentElement || best;
        return isVisible(clickable) ? clickable : best;
      }
    }
    return null;
  }

  function findShipmentGridDoc() {
    const docs = getAllDocs();
    for (const d of docs) {
      const headers = Array.from(d.querySelectorAll('.datagrid-header td, th')).map((el) =>
        normalizeText(el.innerText || el.textContent)
      );
      const hasShipmentCols =
        headers.some((h) => h === 'shipment_no' || h.includes('shipment_no')) ||
        (headers.some((h) => h === 'created_time' || h === 'created by') &&
          headers.some((h) => h === 'node' || h === 'client code' || h === 'import or export'));
      if (hasShipmentCols) return d;
    }
    return null;
  }

  function findShipmentToolbarQueryBtn(doc) {
    const queryDlg = findQueryDialogInfo();
    const docs = doc ? [doc, ...getAllDocs().filter((x) => x !== doc)] : getAllDocs();
    for (const d of docs) {
      const btns = Array.from(
        d.querySelectorAll('.datagrid-toolbar a, .datagrid-toolbar button, .l-btn, a, button')
      ).filter((el) => {
        if (!isVisible(el)) return false;
        if (el.closest('.messager-window')) return false;
        if (queryDlg && queryDlg.container && queryDlg.container !== d.body && queryDlg.container.contains(el)) {
          return false;
        }
        const t = normalizeText(el.innerText || el.textContent);
        if (t !== 'query' && t !== 'search') return false;
        const r = el.getBoundingClientRect();
        return r.width <= 130 && r.height <= 48;
      });
      if (btns.length > 0) {
        // Prefer exact "query" toolbar button (with magnifying glass icon on UVN)
        btns.sort((a, b) => {
          const at = normalizeText(a.innerText || a.textContent) === 'query' ? 0 : 1;
          const bt = normalizeText(b.innerText || b.textContent) === 'query' ? 0 : 1;
          if (at !== bt) return at - bt;
          const aTb = a.closest('.datagrid-toolbar') ? 0 : 1;
          const bTb = b.closest('.datagrid-toolbar') ? 0 : 1;
          return aTb - bTb;
        });
        return btns[0];
      }
    }
    return null;
  }

  function findQueryDialogInfo() {
    const docs = getAllDocs();
    for (const d of docs) {
      const windows = Array.from(
        d.querySelectorAll('.window, .panel.window, .easyui-window, .easyui-dialog, [class*="window"]')
      ).filter((w) => {
        if (!isVisible(w)) return false;
        const t = normalizeText(w.innerText || w.textContent);
        return (
          (t.includes('query') || t.includes('all in one box')) &&
          t.includes('search') &&
          (t.includes('reset') || t.includes('mbl no') || t.includes('like') || t.includes('all in one box'))
        );
      });
      if (windows.length > 0) {
        windows.sort((a, b) => {
          const za = Number(window.getComputedStyle(a).zIndex) || 0;
          const zb = Number(window.getComputedStyle(b).zIndex) || 0;
          return zb - za;
        });
        return { doc: d, container: windows[0] };
      }

      // Direct check if Query dialog is inside an iframe
      const bodyText = normalizeText(d.body ? d.body.innerText : '');
      if (
        (bodyText.includes('all in one box') || (bodyText.includes('mbl no') && bodyText.includes('like'))) &&
        bodyText.includes('search') &&
        bodyText.includes('reset')
      ) {
        return { doc: d, container: d.body };
      }
    }
    return null;
  }

  function isGridLoading(doc) {
    if (!doc) return false;
    const masks = Array.from(doc.querySelectorAll('.datagrid-mask, .datagrid-mask-msg'));
    return masks.some((m) => isVisible(m));
  }

  function getMainShipmentGridView(doc) {
    if (!doc) return null;
    const views = Array.from(doc.querySelectorAll('.datagrid-view')).filter((v) => {
      if (!isVisible(v)) return false;
      if (v.closest('.datagrid-row-detail, .ddv, .messager-window')) return false;
      const hdr = normalizeText(v.querySelector('.datagrid-header')?.innerText || '');
      return hdr.includes('shipment_no') || hdr.includes('created_time') || hdr.includes('client code');
    });
    return views[0] || doc.querySelector('.datagrid-view') || doc;
  }

  function getMainShipmentRows(doc) {
    if (!doc) return [];
    const scope = getMainShipmentGridView(doc) || doc;
    // Prefer view2 (main scrollable columns containing shipment_no)
    const view2 = scope.querySelector('.datagrid-view2');
    const rawRows = Array.from((view2 || scope).querySelectorAll('.datagrid-body tr.datagrid-row')).filter((tr) => {
      if (tr.closest('.datagrid-row-detail, .ddv')) return false;
      return isVisible(tr);
    });
    const byIdx = new Map();
    const fallback = [];
    for (const tr of rawRows) {
      const idx = tr.getAttribute('datagrid-row-index');
      if (idx !== null && idx !== '') {
        if (!byIdx.has(idx)) byIdx.set(idx, tr);
      } else {
        fallback.push(tr);
      }
    }
    if (byIdx.size > 0) {
      return Array.from(byIdx.entries())
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map((e) => e[1]);
    }
    return fallback;
  }

  function findShipmentNoField(doc) {
    const scope = getMainShipmentGridView(doc) || doc;
    if (!scope) return '';
    const headerCells = Array.from(scope.querySelectorAll('.datagrid-header td[field]'));
    for (const td of headerCells) {
      const field = String(td.getAttribute('field') || '').trim();
      const label = normalizeText(td.innerText || td.textContent);
      if (label === 'shipment_no' || normalizeText(field) === 'shipment_no') {
        return field;
      }
    }
    for (const td of headerCells) {
      const field = String(td.getAttribute('field') || '').trim();
      const label = normalizeText(td.innerText || td.textContent);
      if (label.includes('shipment_no') || normalizeText(field).includes('shipment_no')) {
        return field;
      }
    }
    return '';
  }

  function extractCellLines(cell) {
    if (!cell) return [];
    const lines = [];
    const pushText = (txt) => {
      String(txt || '')
        .split(/[\\r\\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => lines.push(s));
    };

    if (cell.innerText) {
      pushText(cell.innerText);
    }

    // Also inspect direct child elements (links, spans, divs) in case innerText concatenates inline tags
    const childNodes = Array.from(cell.querySelectorAll('a, div, p, span, li'));
    for (const node of childNodes) {
      if (node.children.length === 0) {
        pushText(node.innerText || node.textContent);
      }
    }

    if (lines.length === 0) {
      pushText(cell.textContent);
    }
    return lines;
  }

  function extractVnshaCodesFromGrid(doc) {
    const rows = getMainShipmentRows(doc);
    if (rows.length === 0) return { codes: [], rowCount: 0 };

    const shipmentNoField = findShipmentNoField(doc);
    const seen = new Set();
    const codes = [];

    const addFromText = (text) => {
      const tokens = String(text || '').split(/[\\r\\n\\s,;|/]+/);
      for (const tok of tokens) {
        const clean = tok.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9_-]+$/g, '');
        if (/^VNSHA[A-Z0-9_-]*$/i.test(clean) && clean.length >= 6) {
          const upper = clean.toUpperCase();
          if (!seen.has(upper)) {
            seen.add(upper);
            codes.push(upper);
          }
        }
      }
    };

    for (const tr of rows) {
      let targetCell = null;
      if (shipmentNoField) {
        targetCell = tr.querySelector('td[field="' + shipmentNoField + '"]');
      }
      if (!targetCell) {
        targetCell =
          tr.querySelector('td[field="shipment_no"]') ||
          tr.querySelector('td[field*="shipment_no"]');
      }

      if (targetCell) {
        const lines = extractCellLines(targetCell);
        for (const line of lines) addFromText(line);
      } else {
        // Fallback: scan all cells in row for VNSHA...
        const cells = Array.from(tr.querySelectorAll('td'));
        for (const c of cells) {
          const lines = extractCellLines(c);
          for (const line of lines) addFromText(line);
        }
      }
    }

    return { codes, rowCount: rows.length };
  }

  async function selectEasyUiComboOption(qDoc, comboEl, targetTexts) {
    if (!comboEl) return false;
    const targets = (targetTexts || []).map(normalizeText).filter(Boolean);

    // 1) Try MAIN-world EasyUI API first
    const comboId = 'uvn_combo_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
    comboEl.setAttribute('data-kb-kml-combo', comboId);
    try {
      const mainRes = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'KML_SELECT_COMBO_MAIN_WORLD', comboId, targetTexts },
          (res) => resolve(res || { ok: false })
        );
      });
      if (mainRes && mainRes.ok) {
        await sleep(180);
        return true;
      }
    } catch {}
    comboEl.removeAttribute('data-kb-kml-combo');

    // 2) Fallback: click combo arrow & click option in visible panel
    const arrow = comboEl.querySelector('.combo-arrow, .textbox-icon, a') || comboEl;
    clickEl(arrow, false);
    await sleep(320);

    const panels = Array.from(qDoc.querySelectorAll('.combo-p, .combobox-panel, .panel.combo-p')).filter((p) =>
      isVisible(p)
    );
    for (const panel of panels) {
      const items = Array.from(panel.querySelectorAll('.combobox-item, li, div')).filter((el) => {
        if (!isVisible(el)) return false;
        const txt = normalizeText(el.innerText || el.textContent);
        return targets.includes(txt);
      });
      if (items.length > 0) {
        clickEl(items[0], false);
        await sleep(180);
        return true;
      }
    }
    return false;
  }

  function findConditionRowControls(qContainer) {
    const allTextInputs = Array.from(
      qContainer.querySelectorAll(
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])'
      )
    ).filter((inp) => {
      if (!isVisible(inp)) return false;
      if (inp.disabled || inp.readOnly) return false;
      // Only exclude EasyUI .combo dropdowns (do NOT exclude .textbox, because EasyUI text inputs are wrapped in .textbox!)
      if (inp.closest('.combo')) return false;
      return true;
    });

    let fourInOneInput = allTextInputs.find((inp) => {
      const ph = normalizeText(inp.getAttribute('placeholder'));
      return ph.includes('bkg') || ph.includes('mbl') || ph.includes('container') || ph.includes('ref');
    });
    if (!fourInOneInput) {
      const allInOneLbl = Array.from(qContainer.querySelectorAll('span, label, td, div')).find((el) => {
        if (!isVisible(el)) return false;
        const t = normalizeText(el.innerText || el.textContent);
        return t === 'all in one box:' || t === 'all in one box';
      });
      if (allInOneLbl) {
        const lr = allInOneLbl.getBoundingClientRect();
        fourInOneInput = allTextInputs.find((inp) => {
          const ir = inp.getBoundingClientRect();
          return Math.abs(ir.top - lr.top) <= 24 && ir.left >= lr.left;
        });
      }
    }

    const allCombos = Array.from(qContainer.querySelectorAll('.combo, select')).filter((el) =>
      isVisible(el)
    );

    const getComboText = (el) => {
      if (!el) return '';
      if (el.tagName === 'SELECT') {
        const opt = el.options && el.options[el.selectedIndex];
        return normalizeText((opt && opt.text) || el.value);
      }
      const inp = el.querySelector('input.combo-text, input.textbox-text, input');
      return normalizeText((inp && inp.value) || el.innerText || el.textContent);
    };

    const likeCombo = allCombos.find((el) => {
      const t = getComboText(el);
      return t === 'like' || t === '=' || t === '!=' || t === 'in';
    });

    let fieldCombo = null;
    if (likeCombo) {
      const lr = likeCombo.getBoundingClientRect();
      fieldCombo = allCombos.find((el) => {
        if (el === likeCombo) return false;
        const er = el.getBoundingClientRect();
        return Math.abs(er.top - lr.top) <= 26 && er.right <= lr.left + 12;
      });
    }
    if (!fieldCombo) {
      fieldCombo = allCombos.find((el) => {
        const t = getComboText(el);
        return t === 'mbl no' || t.includes('mbl') || t.includes('booking');
      });
    }

    // Find checkbox on the condition row (left of fieldCombo or labeled "query")
    let rowCheckbox = null;
    const checkboxes = Array.from(qContainer.querySelectorAll('input[type="checkbox"]')).filter((cb) =>
      isVisible(cb)
    );
    if (fieldCombo && checkboxes.length > 0) {
      const fr = fieldCombo.getBoundingClientRect();
      rowCheckbox =
        checkboxes.find((cb) => {
          const cr = cb.getBoundingClientRect();
          return Math.abs(cr.top - fr.top) <= 26 && cr.left < fr.left;
        }) || checkboxes[0];
    } else if (checkboxes.length > 0) {
      rowCheckbox = checkboxes[0];
    }

    // Find the text input directly beside "like" (and to the left of "+" button if present)
    let queryRowInput = null;
    if (likeCombo) {
      const lr = likeCombo.getBoundingClientRect();
      const sameRowRight = allTextInputs.filter((inp) => {
        if (inp === fourInOneInput) return false;
        const ir = inp.getBoundingClientRect();
        return Math.abs(ir.top - lr.top) <= 28 && ir.left >= lr.right - 12;
      });
      if (sameRowRight.length > 0) {
        sameRowRight.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        queryRowInput = sameRowRight[0];
      }
    }

    if (!queryRowInput) {
      // Fallback: find the "+" button and pick the visible text input directly to its left
      const plusBtn = Array.from(qContainer.querySelectorAll('button, input[type="button"], a')).find((el) => {
        if (!isVisible(el)) return false;
        const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
        return t === '+';
      });
      if (plusBtn) {
        const pr = plusBtn.getBoundingClientRect();
        const leftInputs = allTextInputs.filter((inp) => {
          if (inp === fourInOneInput) return false;
          const ir = inp.getBoundingClientRect();
          return Math.abs(ir.top - pr.top) <= 28 && ir.right <= pr.left + 12;
        });
        if (leftInputs.length > 0) {
          leftInputs.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
          queryRowInput = leftInputs[0];
        }
      }
    }

    if (!queryRowInput) {
      const nonFour = allTextInputs.filter((inp) => inp !== fourInOneInput);
      if (nonFour.length > 0) queryRowInput = nonFour[0];
    }

    return {
      fourInOneInput,
      rowCheckbox,
      fieldCombo,
      fieldComboText: getComboText(fieldCombo),
      likeCombo,
      likeComboText: getComboText(likeCombo),
      queryRowInput,
      allTextInputs
    };
  }

  function findQuerySearchButton(qContainer, fourInOneInput) {
    const clickableBtns = Array.from(
      qContainer.querySelectorAll('button, input[type="button"], input[type="submit"], a.l-btn, a')
    ).filter((el) => isVisible(el));

    const searchBtns = clickableBtns.filter((el) => {
      const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
      return t === 'search';
    });

    const resetBtn = clickableBtns.find((el) => {
      const t = el.tagName === 'INPUT' ? normalizeText(el.value) : normalizeText(el.innerText || el.textContent);
      return t === 'reset';
    });

    // Prefer the wide "search" button on the same row and to the left of "Reset"
    if (resetBtn) {
      const rRect = resetBtn.getBoundingClientRect();
      const besideReset = searchBtns.find((btn) => {
        const br = btn.getBoundingClientRect();
        return Math.abs(br.top - rRect.top) <= 26 && br.left < rRect.left;
      });
      if (besideReset) return besideReset;
    }

    // Exclude the small search button beside "all in one box"
    const nonTopBtns = fourInOneInput
      ? searchBtns.filter((btn) => {
          const br = btn.getBoundingClientRect();
          const fr = fourInOneInput.getBoundingClientRect();
          return Math.abs(br.top - fr.top) > 22;
        })
      : searchBtns;

    const pool = nonTopBtns.length > 0 ? nonTopBtns : searchBtns;
    if (pool.length === 0) return null;
    pool.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    return pool[0];
  }

  async function ensureShipmentAndQueryOpen(jobCode, index, total, basePercent) {
    let queryInfo = findQueryDialogInfo();
    let gridDoc = findShipmentGridDoc();

    if (!gridDoc && !queryInfo) {
      updateHud('(' + index + '/' + total + ') Đang mở mục Shipment trên UVN...', basePercent, true);
      const shipmentIcon = findShipmentDesktopIcon();
      if (!shipmentIcon) {
        return {
          ok: false,
          fatal: true,
          error: 'Không tìm thấy biểu tượng Shipment trên UVN. Hãy đảm bảo bạn đã đăng nhập tại http://uvn.longmerchant-in.com/desktop.'
        };
      }
      clickEl(shipmentIcon, true);
      for (let i = 0; i < 32; i++) {
        await sleep(350);
        gridDoc = findShipmentGridDoc();
        queryInfo = findQueryDialogInfo();
        if (gridDoc || queryInfo) break;
      }
      if (!gridDoc && !queryInfo) {
        return {
          ok: false,
          fatal: true,
          error: 'Đã bấm Shipment trên UVN nhưng cửa sổ Shipment chưa mở ra.'
        };
      }
      await sleep(450);
    }

    queryInfo = findQueryDialogInfo();
    if (!queryInfo) {
      updateHud('(' + index + '/' + total + ') Đang mở hộp thoại Query cho ' + jobCode + '...', basePercent + 2, true);
      const queryBtn = findShipmentToolbarQueryBtn(gridDoc);
      if (!queryBtn) {
        return {
          ok: false,
          fatal: true,
          error: 'Không tìm thấy nút "query" trên thanh công cụ Shipment của UVN.'
        };
      }
      clickEl(queryBtn, false);
      for (let i = 0; i < 20; i++) {
        await sleep(250);
        queryInfo = findQueryDialogInfo();
        if (queryInfo) break;
      }
      if (!queryInfo) {
        return {
          ok: false,
          fatal: true,
          error: 'Đã bấm nút "query" trên UVN nhưng hộp thoại Query không hiện ra.'
        };
      }
    }

    return { ok: true, gridDoc: findShipmentGridDoc() || gridDoc, queryInfo };
  }

  async function runUvnSearchHbl(jobCode, index, total) {
    if (index === 1) stopRequested = false;
    if (stopRequested) {
      return { ok: false, stopped: true };
    }

    const code = String(jobCode || '').trim();
    const basePercent = Math.round(((index - 1) / Math.max(total, 1)) * 90) + 5;

    if (!code) {
      return { ok: true, hbl: '', codes: [], rowCount: 0 };
    }

    if (isLoginPage()) {
      updateHud('Trang UVN chưa đăng nhập!', 100, false);
      return {
        ok: false,
        fatal: true,
        error: 'Trang UVN chưa đăng nhập. Vui lòng đăng nhập tại http://uvn.longmerchant-in.com/desktop rồi bấm Upload HBL lại.'
      };
    }

    try {
      const openRes = await ensureShipmentAndQueryOpen(code, index, total, basePercent);
      if (!openRes.ok) {
        updateHud(openRes.error || 'Lỗi mở Shipment/Query trên UVN.', 100, false);
        return openRes;
      }

      let gridDoc = openRes.gridDoc || openRes.queryInfo.doc;
      const qDoc = openRes.queryInfo.doc;
      const qContainer = openRes.queryInfo.container;

      updateHud('(' + index + '/' + total + ') Đang tìm Job: ' + code + '...', basePercent + 4, true);

      const controls = findConditionRowControls(qContainer);

      // Ensure condition row checkbox ("query") is checked
      if (controls.rowCheckbox && !controls.rowCheckbox.checked) {
        clickEl(controls.rowCheckbox, false);
        await sleep(120);
      }

      // Ensure field combobox is MBL NO
      if (
        controls.fieldCombo &&
        controls.fieldComboText &&
        controls.fieldComboText !== 'mbl no' &&
        !controls.fieldComboText.includes('mbl')
      ) {
        await selectEasyUiComboOption(qDoc, controls.fieldCombo, ['mbl no', 'mbl_no', 'mbl']);
      }

      // Ensure operator combobox is like
      if (
        controls.likeCombo &&
        controls.likeComboText &&
        controls.likeComboText !== 'like'
      ) {
        await selectEasyUiComboOption(qDoc, controls.likeCombo, ['like']);
      }

      if (!controls.queryRowInput) {
        return {
          ok: false,
          fatal: true,
          error: 'Không tìm thấy ô nhập giá trị bên cạnh "like" trong hộp thoại Query của UVN.'
        };
      }

      // Clear "all in one box" if it has stale text
      if (controls.fourInOneInput && controls.fourInOneInput.value) {
        setInputValue(controls.fourInOneInput, '');
      }

      // Fill Job Code beside "like"
      setInputValue(controls.queryRowInput, code);
      controls.queryRowInput.dispatchEvent(new Event('blur', { bubbles: true }));
      await sleep(160);

      const searchBtn = findQuerySearchButton(qContainer, controls.fourInOneInput);
      if (!searchBtn) {
        return {
          ok: false,
          fatal: true,
          error: 'Không tìm thấy nút "search" trong hộp thoại Query của UVN.'
        };
      }

      gridDoc = findShipmentGridDoc() || gridDoc;
      const prevRowSig = getMainShipmentRows(gridDoc)
        .map((r) => normalizeText(r.innerText || r.textContent))
        .join('|');

      clickEl(searchBtn, false);

      // Wait for EasyUI datagrid to reload (handle fast responses, 0-row responses, and loading mask)
      let sawMask = false;
      let sawChange = false;
      const searchStart = Date.now();
      let postMaskQuietTicks = 0;

      for (let i = 0; i < 80; i++) {
        await sleep(160);
        gridDoc = findShipmentGridDoc() || gridDoc;
        const loading = isGridLoading(gridDoc);
        if (loading) {
          sawMask = true;
          postMaskQuietTicks = 0;
          continue;
        }

        const qStillOpen = Boolean(findQueryDialogInfo());
        const curSig = getMainShipmentRows(gridDoc)
          .map((r) => normalizeText(r.innerText || r.textContent))
          .join('|');
        if (curSig !== prevRowSig) {
          sawChange = true;
        }

        const elapsed = Date.now() - searchStart;
        if (sawMask) {
          postMaskQuietTicks++;
          if (postMaskQuietTicks >= 2 && (!qStillOpen || elapsed >= 1200)) {
            break;
          }
        } else if (sawChange && !qStillOpen && elapsed >= 650) {
          break;
        } else if (!qStillOpen && elapsed >= 2000) {
          break;
        } else if (elapsed >= 3200) {
          break;
        }
      }

      await sleep(220);
      gridDoc = findShipmentGridDoc() || gridDoc;
      const { codes, rowCount } = extractVnshaCodesFromGrid(gridDoc);
      const hbl = codes.join('+');

      const donePercent = Math.round((index / Math.max(total, 1)) * 95);
      updateHud(
        hbl
          ? '(' + index + '/' + total + ') ' + code + ' → ' + hbl
          : '(' + index + '/' + total + ') ' + code + ' → Không có mã VNSHA',
        donePercent,
        true
      );

      return { ok: true, hbl, codes, rowCount };
    } catch (err) {
      return {
        ok: false,
        fatal: false,
        hbl: '',
        codes: [],
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    if (message.type === 'UVN_SEARCH_HBL') {
      runUvnSearchHbl(message.jobCode, message.index || 1, message.total || 1).then(sendResponse);
      return true;
    }

    if (message.type === 'UVN_UPDATE_HUD') {
      updateHud(message.text || '', message.percent, message.keepVisible !== false);
      sendResponse({ ok: true });
      return true;
    }
  });
})();
`;

const POPUP_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <title>Kimberry AMIS, KML & UVN Extension</title>
    <style>
      body {
        width: 290px;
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
    <div class="title">Kimberry AMIS, KML & UVN v${AMIS_EXTENSION_VERSION}</div>
    <div class="desc">Hỗ trợ tự động điền <b>MISA AMIS</b> (Debit Note), tải <b>Consol / Job / Sell / Cost</b> trên <b>System KML</b> và tự động <b>Upload HBL (VNSHA...)</b> từ <b>UVN</b> cho khách hàng Long Hoang Logistics.</div>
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

const README_TXT = `HƯỚNG DẪN CÀI ĐẶT TIỆN ÍCH CHROME: KIMBERRY -> MISA AMIS, SYSTEM KML & UVN
=========================================================================

Bước 1: Giải nén tệp ZIP này ra một thư mục cố định (ví dụ: D:\\Kimberry-AMIS-Extension).
Bước 2: Mở Google Chrome, gõ lên thanh địa chỉ: chrome://extensions rồi nhấn Enter.
Bước 3: Bật công tắc "Developer mode" (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
Bước 4: Bấm nút "Load unpacked" (Tải tiện ích đã giải nén) -> chọn thư mục vừa giải nén ở Bước 1.
Bước 5: Tải lại (F5) tab Kimberry, tab MISA AMIS (https://actapp.misa.vn/app/SA/SAVoucher), tab KML (http://kml.kimberryline.com/desktop/index) và tab UVN (http://uvn.longmerchant-in.com/desktop).

Tính năng:
1. Tự động nhập Chứng từ bán hàng MISA AMIS từ trang Debit Note.
2. Tự động tải Consol (KML00...), danh sách Job Code (từ hàng cuối đến hàng đầu), số Container (20'/40' từ box_info) và VND Sell (từ Billing POD) trên System KML vào form "Nhập Job từ Thanh toán".
3. Tự động Upload Cost từ System KML (tìm theo consol_no -> mở từng Job -> Billing POD -> lấy VND cost) và cập nhật trực tiếp Cost + Profit cho các Job trong chi tiết Booking.
4. Tự động Upload HBL từ UVN (http://uvn.longmerchant-in.com/desktop -> Shipment -> query -> tìm Job Code bên cạnh like -> lấy các mã VNSHA... trong cột shipment_no, ghép bằng dấu + nếu có nhiều dòng) cho các Job chưa có HBL khi lọc Năm + Tháng + LONG HOANG LOGISTICS.
`;

export async function downloadAmisExtensionZip(): Promise<void> {
  const zip = new JSZip();
  const folder = zip.folder('kimberry-amis-extension');
  if (!folder) return;

  folder.file('manifest.json', MANIFEST_JSON);
  folder.file('background.js', BACKGROUND_JS);
  folder.file('bridge.js', BRIDGE_JS);
  folder.file('amis_filler.js', AMIS_FILLER_JS);
  folder.file('kml_loader.js', KML_LOADER_JS);
  folder.file('uvn_loader.js', UVN_LOADER_JS);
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
