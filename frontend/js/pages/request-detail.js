/* Halaman detail request (dibuka lewat link berbasis unique_slug) */
App.pages.detail = function (token, slug) {
  API.get("/api/requests/" + slug).then(function (d) {
    if (token !== App.navToken) return;
    render(d);
  }, function (e) {
    App.mountIf(token, UI.message(e.status === 404 ? "Request not found." : e.message, "#/requests", "Back to list"));
  });

  /* ---------- HTML isi request (dipakai juga untuk snapshot revisi) ---------- */
  function section(title, text, atts) {
    return "<h4>" + UI.esc(title) + "</h4>" +
      (text && text.trim() ? '<div class="txt">' + UI.esc(text) + "</div>" : '<div class="empty">Not provided</div>') +
      UI.attachmentLinks(atts);
  }
  function contentHtml(c, atts) {
    var by = function (f) { return atts.filter(function (a) { return a.field === f; }); };
    var meta = [
      ["Requestor", c.requestor_name], ["Department", c.department_name || "-"],
      ["Type", UI.TYPE[c.request_type] || c.request_type], ["Expected completion", UI.date(c.expected_completion_date)]
    ].map(function (m) { return "<div><label>" + m[0] + "</label>" + UI.esc(m[1]) + "</div>"; }).join("");
    meta += "<div><label>Priority</label>" + UI.priorityBadge(c.priority) + "</div>";
    if (c.extra) meta += c.extra;
    return '<div class="doc"><div class="meta">' + meta + "</div>" +
      section("Background", c.background, []) +
      section("As-Is", c.as_is, by("as_is")) +
      section("To-Be", c.to_be, by("to_be")) +
      section("Impact Analysis", c.impact_analysis, by("impact")) +
      section("Benefit", c.benefit, []) +
      (by("general").length ? "<h4>Other attachments</h4>" + UI.attachmentLinks(by("general")) : "") + "</div>";
  }

  function render(d) {
    var r = d.request, P = d.perms;
    var url = location.origin + location.pathname + "#/r/" + r.unique_slug;

    /* ---------- header ---------- */
    var headHtml = function () {
      return '<div class="dh-no">' + UI.esc(r.request_no) + '</div><div class="dh-title">' + UI.esc(r.title) + '</div><div class="dh-meta">' +
        UI.statusBadge(r.status) + UI.priorityBadge(r.priority) +
        (r.published_at ? '<span class="badge b-rev">Rev ' + r.revision + "</span>" : "") +
        (r.published_at && P.has_unpublished ? '<span class="badge b-warn">Unpublished changes</span>' : "") +
        r.tags.map(UI.chip).join("") + "</div>" +
        '<div class="dh-link">Link: <code>' + UI.esc(url) + '</code><span class="copy-link">Copy</span></div>';
    };

    var next = r.published_at ? r.revision + 1 : 0;
    var actions = [
      { view: "button", value: "← List", width: 100, click: function () { location.hash = "#/requests"; } },
      {}
    ];
    if (P.can_edit) actions.push({ view: "button", value: "Edit", width: 90, click: function () { location.hash = "#/r/" + r.unique_slug + "/edit"; } });
    if (P.can_publish) actions.push({
      view: "button", id: "btnPublish", width: 170, css: "webix_primary", disabled: r.published_at && !P.has_unpublished,
      value: r.published_at ? "Re-publish (Rev " + next + ")" : "Publish",
      tooltip: r.published_at && !P.has_unpublished ? "No new changes to publish" : "",
      click: publish
    });
    if (P.can_delete) actions.push({ view: "button", value: "Delete", width: 90, css: "webix_danger", click: remove });
    actions.push({ width: 8 });

    /* ---------- kolom kiri: tab ---------- */
    var liveContent = Object.assign({}, r, {
      extra: "<div><label>Created</label>" + UI.esc(r.created_by_name) + " · " + UI.datetime(r.created_at) + "</div>" +
        "<div><label>Last modified</label>" + UI.esc(r.modified_by_name || r.created_by_name) + " · " + UI.datetime(r.modified_at) + "</div>"
    });

    var revisionGrid = {
      view: "datatable", id: "revGrid", select: "row", css: "webix_data_border webix_header_border", rowHeight: 38,
      columns: [
        { id: "revision", header: "Revision", width: 90, template: function (o) { return "Rev " + o.revision + (o.revision === r.revision ? " (latest)" : ""); }, adjust: true },
        { id: "created_at", header: "Published on", width: 180, template: function (o) { return UI.datetime(o.created_at); } },
        { id: "created_by_name", header: "By", fillspace: true },
        { id: "open", header: "", width: 120, template: '<span class="att-link">View content</span>' }
      ],
      data: d.revisions.map(function (v) { return Object.assign({ id: v.revision }, v); }),
      on: { onItemClick: function (id) { openRevision(id.row); } }
    };

    var activityTab = { rows: [
      { view: "template", id: "actTpl", scroll: "y", borderless: true, template: "" },
      { view: "form", id: "cmtForm", borderless: true, padding: 12, elements: [
        { view: "textarea", name: "message", placeholder: "Write a comment…", height: 70 },
        { cols: [{}, { view: "button", value: "Post comment", width: 160, css: "webix_primary", click: sendComment }] }
      ] }
    ] };

    var tabs = { view: "tabview", css: "page-body", cells: [
      { header: "Details", body: { view: "scrollview", scroll: "y", body: {
        view: "template", id: "docTpl", autoheight: true, borderless: true, template: contentHtml(liveContent, d.attachments),
        onClick: { "att-link": UI.attachmentClick }
      } } },
      { header: "Revisions (" + d.revisions.length + ")", body: d.revisions.length ? revisionGrid : UI.message("No revisions yet. The first revision (Rev 0) is created when the request is published.") },
      { header: "Activity", body: activityTab }
    ] };

    /* ---------- kolom kanan: pengelolaan ---------- */
    var L = App.lookups;
    var statusOpts = L.statuses.filter(function (s) { return s.id !== "draft"; });
    var disabledWork = !P.can_work;
    var manage = { width: 340, css: "page-body", rows: [
      { template: '<div class="side-title">Management</div>' + (!r.published_at ? '<div class="form-hint" style="padding:6px 16px">Status, progress, assignee and tags can be set once the request is published.</div>' : ""), borderless: true, autoheight: true },
      { view: "form", id: "workForm", borderless: true, scroll: "y", padding: 16, margin: 10, elements: [
        { view: "combo", name: "status", label: "Status", labelPosition: "top", options: r.published_at ? statusOpts : L.statuses, disabled: disabledWork || !r.published_at },
        { view: "slider", name: "progress", label: "Progress", labelPosition: "top", min: 0, max: 100, step: 5, title: "#value#%", disabled: disabledWork },
        { view: "combo", name: "assign_to", label: "Assign to", labelPosition: "top", options: L.users, placeholder: "No assignee yet", disabled: !P.can_assign },
        UI.checks("Tags", "tag_", L.tags, disabledWork),
        { view: "textarea", name: "notes", label: "Notes", labelPosition: "top", height: 130, disabled: disabledWork },
        { view: "button", value: "Save management", css: "webix_primary", hidden: disabledWork, click: saveWork }
      ] }
    ] };

    App.mountIf(token, { rows: [
      { view: "toolbar", css: "page-bar", height: 54, paddingX: 8, cols: actions },
      { view: "template", id: "headTpl", css: "detail-head", height: 128, borderless: true, template: headHtml(),
        onClick: { "copy-link": function () { UI.copy(url); } } },
      { cols: [tabs, manage] }
    ] });
    if (token !== App.navToken) return;

    $$("workForm").setValues({
      status: r.status, progress: r.progress, assign_to: r.assign_to || "", notes: r.notes || ""
    });
    $$("workForm").setValues(UI.checkValues("tag_", L.tags, r.tag_ids), true);
    renderActivity(d.activity);

    /* ---------- aksi ---------- */
    function reload() { App.pages.detail(++App.navToken, slug); }

    function publish() {
      var msg = r.published_at
        ? "Re-publish this request? Revision " + next + " will be created and earlier revisions are kept."
        : "Publish this request as revision 0?";
      UI.confirm(msg, "Publish").then(function () {
        return API.post("/api/requests/" + r.unique_slug + "/publish", { lock_version: r.lock_version }).then(function (res) {
          UI.toast("Published as revision " + res.revision);
          reload();
        });
      }, function () {}).catch(UI.fail);
    }

    function remove() {
      UI.confirm('Delete request "' + r.title + '"?', "Delete", true).then(function () {
        return API.del("/api/requests/" + r.unique_slug).then(function () {
          UI.toast("Request deleted");
          location.hash = "#/requests";
        });
      }, function () {}).catch(UI.fail);
    }

    function saveWork() {
      var v = $$("workForm").getValues();
      var body = {
        status: v.status, progress: Number(v.progress), notes: v.notes || "",
        tag_ids: UI.pickChecked(v, "tag_", L.tags)
      };
      if (P.can_assign) body.assign_to = v.assign_to ? Number(v.assign_to) : null;
      API.put("/api/requests/" + r.unique_slug + "/work", body).then(function () {
        UI.toast("Management saved");
        reload();
      }, UI.fail);
    }

    function sendComment() {
      var msg = ($$("cmtForm").getValues().message || "").trim();
      if (!msg) return;
      API.post("/api/requests/" + r.unique_slug + "/comments", { message: msg }).then(function () {
        reload();
      }, UI.fail);
    }

    function renderActivity(rows) {
      var html = rows.length ? rows.map(function (a) {
        return '<div class="act ' + a.kind + '"><span class="who">' + UI.esc(a.user_name) + '</span><span class="when">' + UI.datetime(a.created_at) +
          '</span><div class="msg">' + UI.esc(a.message) + "</div></div>";
      }).join("") : '<div class="form-hint" style="padding:18px">No activity yet.</div>';
      $$("actTpl").setHTML(html);
    }

    function openRevision(rev) {
      API.get("/api/requests/" + r.unique_slug + "/revisions/" + rev).then(function (v) {
        var s = v.snapshot;
        var c = {
          title: s.title, request_type: s.request_type, requestor_name: s.requestor && s.requestor.name,
          department_name: s.department && s.department.name, expected_completion_date: s.expected_completion_date,
          priority: s.priority, background: s.background, as_is: s.as_is, to_be: s.to_be,
          impact_analysis: s.impact_analysis, benefit: s.benefit,
          extra: "<div><label>Published</label>" + UI.esc(v.created_by_name) + " · " + UI.datetime(v.created_at) + "</div>"
        };
        var w = Math.min(960, window.innerWidth - 60);
        UI.modal({
          id: "revWin", title: (s.request_no || r.request_no) + " · Rev " + v.revision + " — " + s.title + " (read-only)", width: w, height: window.innerHeight - 70, resize: true,
          body: { view: "scrollview", scroll: "y", body: {
            view: "template", autoheight: true, borderless: true, template: contentHtml(c, s.attachments || []),
            onClick: { "att-link": UI.attachmentClick }
          } }
        }).show();
      }, UI.fail);
    }
  }
};
