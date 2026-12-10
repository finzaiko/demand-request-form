/* Helper tampilan bersama */
var UI = {
  PRIORITY: { P1: "P1/Critical", P2: "P2/High", P3: "P3/Medium", P4: "P4/Low" },
  STATUS: { draft: "Draft", published: "Published", in_progress: "In Progress", on_hold: "On Hold", done: "Done", cancelled: "Cancelled" },
  TYPE: { new_software: "New Software", new_feature: "New Feature", enhancement: "Enhancement", bug_fix: "Bug Fix", other: "Other" },
  FIELD_LABEL: { general: "General attachments", as_is: "As-Is", to_be: "To-Be", impact: "Impact Analysis" },

  esc: function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  },

  date: function (s) {
    if (!s) return "-";
    var d = new Date(String(s).length === 10 ? s + "T00:00:00" : s);
    if (isNaN(d)) return "-";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  },
  datetime: function (s) {
    if (!s) return "-";
    var d = new Date(s);
    if (isNaN(d)) return "-";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) + " " +
      d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  },
  size: function (n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
    return (n / 1024 / 1024).toFixed(1) + " MB";
  },

  priorityBadge: function (p) {
    return '<span class="badge b-' + String(p).toLowerCase() + '">' + UI.esc(UI.PRIORITY[p] || p) + "</span>";
  },
  statusBadge: function (s) {
    return '<span class="badge s-' + s + '">' + UI.esc(UI.STATUS[s] || s) + "</span>";
  },
  chip: function (t) {
    var c = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#64748b";
    return '<span class="chip" style="border-color:' + c + ";color:" + c + '">' + UI.esc(t.name) + "</span>";
  },

  toast: function (text, type) {
    webix.message({ text: text, type: type || "success", expire: type === "error" ? 6000 : 3000 });
  },
  fail: function (e) { UI.toast((e && e.message) || "An error occurred", "error"); },

  /** Promise: resolve kalau OK, reject kalau Batal. */
  confirm: function (text, okLabel, danger) {
    return webix.confirm({ title: "Confirm", text: text, ok: okLabel || "Yes", cancel: "Cancel", type: danger ? "confirm-error" : "confirm-warning" });
  },

  modal: function (opts) {
    var id = opts.id;
    if ($$(id)) $$(id).close();
    return webix.ui({
      view: "window", id: id, modal: true, move: true, position: "center", resize: !!opts.resize,
      width: opts.width || 520, height: opts.height, css: "app-window",
      head: {
        view: "toolbar", height: 46, cols: [
          { view: "label", label: UI.esc(opts.title), css: "win-title" },
          { view: "icon", icon: "wxi-close", width: 40, click: function () { $$(id).close(); } }
        ]
      },
      body: opts.body
    });
  },

  copy: function (text) {
    var done = function () { UI.toast("Link copied"); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () { UI.toast("Copy failed", "error"); });
      return;
    }
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); done(); } catch (e) { UI.toast("Copy failed", "error"); }
    document.body.removeChild(ta);
  },

  /** Pengganti multicombo (fitur PRO): daftar checkbox bernama prefix+id. */
  checks: function (label, prefix, items, disabled) {
    return { view: "fieldset", label: label, body: { rows: items.map(function (i) {
      return { view: "checkbox", name: prefix + i.id, labelRight: UI.esc(i.value), labelWidth: 0, height: 30, disabled: !!disabled };
    }).concat(items.length ? [] : [{ template: '<div class="form-hint">No data yet</div>', borderless: true, height: 30 }]) } };
  },
  checkValues: function (prefix, items, ids) {
    var o = {};
    items.forEach(function (i) { o[prefix + i.id] = ids.indexOf(i.id) >= 0 ? 1 : 0; });
    return o;
  },
  pickChecked: function (values, prefix, items) {
    return items.filter(function (i) { return Number(values[prefix + i.id]); }).map(function (i) { return i.id; });
  },

  isPreviewable: function (name) { return /\.(pdf|png|jpe?g)$/i.test(name || ""); },

  download: function (id, name) {
    var a = document.createElement("a");
    a.href = "/api/files/" + id + "?download=1"; a.download = name || "";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  },

  /** PDF/gambar -> preview inline (iframe); docx/xlsx -> unduh. */
  openFile: function (id, name) {
    if (!UI.isPreviewable(name)) return UI.download(id, name);
    var w = Math.min(1000, window.innerWidth - 60), h = window.innerHeight - 70;
    UI.modal({
      id: "previewWin", title: name, width: w, height: h, resize: true,
      body: { rows: [
        { view: "iframe", src: "/api/files/" + id },
        { view: "toolbar", height: 44, cols: [
          {},
          { view: "button", value: "Download", width: 110, click: function () { UI.download(id, name); } },
          { view: "button", value: "Close", width: 100, css: "webix_primary", click: function () { $$("previewWin").close(); } }
        ] }
      ] }
    }).show();
  },

  /** HTML daftar lampiran (untuk template detail/revisi). */
  attachmentLinks: function (atts) {
    if (!atts || !atts.length) return "";
    return '<div class="atts">' + atts.map(function (a) {
      return '<span class="att-link" data-id="' + a.id + '" data-name="' + UI.esc(a.original_name) + '">' +
        UI.esc(a.original_name) + '<span class="att-size">' + UI.size(a.size) + "</span></span>";
    }).join("") + "</div>";
  },
  attachmentClick: function (ev, id, node) {
    var el = node && node.getAttribute ? node : ev.target;
    while (el && !(el.getAttribute && el.getAttribute("data-id"))) el = el.parentNode;
    if (el) UI.openFile(el.getAttribute("data-id"), el.getAttribute("data-name"));
  },

  /** Judul halaman + tombol aksi di sebelah kanan. */
  pageBar: function (title, buttons) {
    return { view: "toolbar", css: "page-bar", height: 54, paddingX: 8, cols:
      [{ view: "template", borderless: true, css: "page-title", template: UI.esc(title), autowidth: false }].concat(buttons || []) };
  },

  loading: function (text) {
    return { view: "template", borderless: true, css: "page-body", template: '<div class="form-hint" style="padding:24px">' + UI.esc(text || "Loading…") + "</div>" };
  },
  message: function (text, linkHash, linkText) {
    return { view: "template", borderless: true, css: "page-body", template:
      '<div style="padding:28px"><div style="font-size:16px;margin-bottom:10px">' + UI.esc(text) + "</div>" +
      (linkHash ? '<a href="' + linkHash + '">' + UI.esc(linkText || "Back") + "</a>" : "") + "</div>" };
  }
};
