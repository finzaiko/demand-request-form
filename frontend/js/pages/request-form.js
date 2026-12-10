/* Form buat / ubah request */
App.pages.form = function (token, slug) {
  if (!slug) {
    if (!App.can("request.create")) return App.mountIf(token, UI.message("You do not have permission to create requests.", "#/requests"));
    return render(token, null);
  }
  API.get("/api/requests/" + slug).then(function (d) {
    if (!d.perms.can_edit) return App.mountIf(token, UI.message("You cannot edit this request.", "#/r/" + slug, "Back to details"));
    render(token, d);
  }, function (e) { App.mountIf(token, UI.message(e.message, "#/requests", "Back to list")); });

  function render(token, d) {
    var L = App.lookups;
    var isNew = !d;
    var r = d ? d.request : null;
    var state = { lock: r ? r.lock_version : null, atts: d ? d.attachments : [], created: null };
    var ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg";
    var EXT_OK = ["pdf", "docx", "xlsx", "png", "jpg", "jpeg"];

    /* ---- komponen ---- */
    function label(title, sub) {
      return { view: "template", borderless: true, autoheight: true, template:
        '<div class="fl-title">' + UI.esc(title) + "</div>" + (sub ? '<div class="fl-sub">' + UI.esc(sub) + "</div>" : "") };
    }

    function attList(field) {
      return {
        view: "list", id: "att_" + field, autoheight: true, scroll: false, borderless: true, type: { height: 34 },
        template: function (o) {
          return '<span class="att-name" data-id="' + o.id + '">' + UI.esc(o.original_name) + '</span><span class="att-size">' + UI.size(o.size) +
            '</span><span class="att-del" title="Remove attachment">&times;</span>';
        },
        onClick: {
          "att-name": function (e, id) { var a = this.getItem(id); UI.openFile(a.id, a.original_name); return false; },
          "att-del": function (e, id) {
            var a = this.getItem(id);
            UI.confirm('Remove attachment "' + a.original_name + '"?', "Delete", true).then(function () {
              return API.del("/api/requests/" + slug + "/attachments/" + a.id).then(refreshAtts);
            }, function () {}).catch(UI.fail);
            return false;
          }
        }
      };
    }

    function uploader(field) {
      return {
        view: "uploader", id: "up_" + field, value: "Add attachment", width: 170, height: 34, multiple: true, autosend: true,
        accept: ACCEPT, upload: "/api/requests/" + slug + "/attachments", formData: { field: field },
        on: {
          onBeforeFileAdd: function (f) {
            if (EXT_OK.indexOf(String(f.type).toLowerCase()) < 0) { UI.toast(f.name + ": file type not allowed (pdf, docx, xlsx, png, jpg)", "error"); return false; }
            if (f.size > 5 * 1024 * 1024) { UI.toast(f.name + ": file exceeds 5MB", "error"); return false; }
          },
          onFileUploadError: function (f) {
            var msg = "Failed to upload " + f.name;
            try { msg = JSON.parse(f.xhr.responseText).error || msg; } catch (e) { if (f.xhr && f.xhr.status === 413) msg = f.name + ": file exceeds 5MB"; }
            UI.toast(msg, "error");
          },
          onUploadComplete: function () { this.files.clearAll(); refreshAtts(); }
        }
      };
    }

    /** Blok lampiran satu field. Hanya aktif setelah draft tersimpan. */
    function attBlock(field) {
      if (isNew) return { template: '<div class="form-hint">Save the draft first to add attachments (pdf, docx, xlsx, png, jpg — max. 5MB per file).</div>', borderless: true, autoheight: true };
      return { rows: [{ cols: [uploader(field), { template: '<div class="form-hint">pdf, docx, xlsx, png, jpg · max. 5MB per file</div>', borderless: true, height: 34 }] }, attList(field)] };
    }

    function textBlock(title, sub, name, field, height) {
      var rows = [label(title, sub), { view: "textarea", name: name, height: height || 110 }];
      if (field) rows.push(attBlock(field));
      return { rows: rows };
    }

    function refreshAtts() {
      return API.get("/api/requests/" + slug + "/attachments").then(function (rows) {
        state.atts = rows;
        ["general", "as_is", "to_be", "impact"].forEach(function (f) {
          var l = $$("att_" + f);
          if (!l) return;
          l.clearAll();
          l.parse(rows.filter(function (a) { return a.field === f; }));
        });
      }, UI.fail);
    }

    /* ---- simpan ---- */
    function collect() {
      var v = $$("reqForm").getValues();
      return {
        title: (v.title || "").trim(), request_type: v.request_type, requestor_id: Number(v.requestor_id),
        department_id: v.department_id ? Number(v.department_id) : null,
        background: v.background || "", as_is: v.as_is || "", to_be: v.to_be || "", impact_analysis: v.impact_analysis || "",
        expected_completion_date: v.expected_completion_date || null, priority: v.priority, benefit: v.benefit || ""
      };
    }

    /** Simpan ke server. Promise<slug>. */
    function save() {
      var body = collect();
      if (!body.title) { UI.toast("Request title is required", "error"); $$("reqForm").focus("title"); return Promise.reject(null); }
      if (!body.requestor_id) { UI.toast("Requestor is required", "error"); return Promise.reject(null); }
      if (isNew) return API.post("/api/requests", body).then(function (res) { state.created = res.unique_slug; return res.unique_slug; });
      body.lock_version = state.lock;
      return API.put("/api/requests/" + slug, body).then(function (res) { state.lock = res.lock_version; return slug; });
    }

    function onSave() {
      save().then(function (s) {
        if (isNew) {
          UI.toast("Draft saved. You can now add attachments.");
          location.hash = "#/r/" + s + "/edit";
        } else {
          UI.toast("Changes saved");
          location.hash = "#/r/" + s;
        }
      }).catch(function (e) { if (e) UI.fail(e); });
    }

    function onSavePublish() {
      var next = isNew || !r.published_at ? 0 : r.revision + 1;
      UI.confirm(isNew || !r.published_at
        ? "Publish this request as revision 0?"
        : "Re-publish this request? Revision " + next + " will be created and earlier revisions are kept.", "Publish").then(function () {
        return save().then(function (s) {
          // untuk request baru: lock_version awal = 1 setelah insert
          var lock = isNew ? 1 : state.lock;
          return API.post("/api/requests/" + s + "/publish", { lock_version: lock }).then(function () {
            UI.toast("Request published");
            location.hash = "#/r/" + s;
          });
        });
      }, function () {}).catch(function (e) {
        if (e) UI.fail(e);
        // draft sudah terbuat tapi publish gagal: pindah ke mode ubah agar tidak membuat draft ganda
        if (e && isNew && state.created) location.hash = "#/r/" + state.created + "/edit";
      });
    }

    /* ---- layout ---- */
    var canPickRequestor = App.can("request.edit_all");
    var buttons = [
      { view: "button", value: "Cancel", width: 90, click: function () { location.hash = isNew ? "#/requests" : "#/r/" + slug; } },
      { view: "button", value: "Save", width: 110, css: "webix_primary", click: onSave },
      { view: "button", value: "Save & Publish", width: 160, css: "webix_primary", click: onSavePublish }
    ];

    var cfg = {
      rows: [
        UI.pageBar(isNew ? "New request" : "Edit request " + r.request_no, buttons),
        { view: "scrollview", scroll: "y", css: "page-body", body: { cols: [{
          view: "form", id: "reqForm", borderless: true, padding: { top: 18, bottom: 40, left: 24, right: 24 }, margin: 18, maxWidth: 940, minWidth: 600, gravity: 3,
          elements: [].concat(
            !isNew && r.published_at ? [{ template: '<div class="form-note">This request is already published (Rev ' + r.revision + '). Changes are saved as a working copy; a new revision is created when you click <b>Publish</b>.</div>', borderless: true, autoheight: true }] : [],
            [
              { cols: [
                { view: "text", name: "title", label: "Request title", labelPosition: "top", attributes: { maxlength: 200 }, placeholder: "Short, e.g. Warehouse stock management app" },
                { view: "combo", name: "request_type", label: "Request type", labelPosition: "top", options: L.request_types, width: 240 }
              ], margin: 16 },
              { cols: [
                { view: "combo", name: "requestor_id", label: "Requestor", labelPosition: "top", options: L.users, disabled: !canPickRequestor },
                { view: "combo", name: "department_id", label: "Department", labelPosition: "top", options: L.departments, placeholder: "Select department" }
              ], margin: 16 },
              textBlock("Background", "(Explain the current problem, justify reasons for this request)", "background", null, 120),
              textBlock("As-Is", "(Describe what the current process is. Illustrate with print screen or documents)", "as_is", "as_is"),
              textBlock("To-Be", "(Describe what the expected process flow is. Illustrate with print screen or documents)", "to_be", "to_be"),
              textBlock("Impact Analysis", "End User(s) / Business: (Describe what the potential risk that would be impacted to another flow or function. Illustrate with print screen or documents)", "impact_analysis", "impact"),
              { cols: [
                { view: "datepicker", name: "expected_completion_date", label: "Expected Completion Date", labelPosition: "top", format: "%Y-%m-%d", stringResult: true, placeholder: "YYYY-MM-DD" },
                { view: "combo", name: "priority", label: "Priority Level", labelPosition: "top", options: L.priorities }
              ], margin: 16 },
              textBlock("Benefit", "(Justify the benefits of this project and cost saving, if any. Briefly describe the impact of not doing this request)", "benefit", null, 110),
              { rows: [label("Other attachments", "Additional supporting documents"), attBlock("general")] }
            ]
          )
        }, {}] } }
      ]
    };

    App.mountIf(token, cfg);
    if (token !== App.navToken) return;

    $$("reqForm").setValues({
      title: r ? r.title : "",
      request_type: r ? r.request_type : "new_software",
      requestor_id: r ? r.requestor_id : App.me.id,
      department_id: r ? r.department_id : App.me.department_id || "",
      background: r ? r.background : "", as_is: r ? r.as_is : "", to_be: r ? r.to_be : "", impact_analysis: r ? r.impact_analysis : "",
      expected_completion_date: r ? r.expected_completion_date || "" : "",
      priority: r ? r.priority : "P3",
      benefit: r ? r.benefit : ""
    });
    if (!isNew) refreshAtts();
  }
};
