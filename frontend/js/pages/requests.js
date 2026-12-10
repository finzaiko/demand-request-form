/* Halaman daftar request */
App.pages.list = function (token) {
  var L = App.lookups;
  var withAll = function (label, arr) { return [{ id: "all", value: label }].concat(arr); };
  var val = function (id) { var v = $$(id).getValue(); return v === "all" ? "" : v; };

  function load() {
    var p = {
      q: $$("fq").getValue().trim(), status: val("fStatus"), priority: val("fPriority"),
      department_id: val("fDept"), assign_to: val("fAssignee"), tag_id: val("fTag")
    };
    var scope = $$("fScope").getValue();
    if (scope === "mine") p.mine = 1;
    if (scope === "assigned") p.assigned_to_me = 1;
    return API.get("/api/requests", p).then(function (r) {
      var g = $$("reqGrid");
      if (!g) return;
      g.clearAll();
      g.parse(r.data);
      if (r.data.length) g.hideOverlay(); else g.showOverlay("No matching requests");
      $$("reqCount").setHTML('<div class="page-sub" style="text-align:right;padding-right:12px">' + r.total + " request(s)</div>");
    }, UI.fail);
  }

  var reset = function () {
    ["fStatus", "fPriority", "fDept", "fAssignee", "fTag"].forEach(function (id) { $$(id).blockEvent(); $$(id).setValue("all"); $$(id).unblockEvent(); });
    $$("fScope").blockEvent(); $$("fScope").setValue("all"); $$("fScope").unblockEvent();
    $$("fq").blockEvent(); $$("fq").setValue(""); $$("fq").unblockEvent();
    load();
  };

  var combo = function (id, label, opts, width) {
    return { view: "richselect", id: id, value: "all", options: withAll(label, opts), minWidth: 100, gravity: width || 1, on: { onChange: load } };
  };

  var buttons = [{ id: "reqCount", view: "template", borderless: true, width: 140, template: "", css: "page-body" }];
  if (App.can("request.create"))
    buttons.push({ view: "button", value: "New request", width: 140, css: "webix_primary", click: function () { location.hash = "#/requests/new"; } });

  var cfg = {
    rows: [
      UI.pageBar("Requests", buttons),
      { view: "toolbar", css: "filter-bar", height: 52, paddingX: 12, cols: [
        { view: "search", id: "fq", placeholder: "Search number / title / background…", minWidth: 150, gravity: 2, on: { onTimedKeyPress: load } },
        { view: "richselect", id: "fScope", value: "all", minWidth: 120, gravity: 1.3, on: { onChange: load },
          options: [{ id: "all", value: "All requests I can see" }, { id: "mine", value: "Created by me" }, { id: "assigned", value: "Assigned to me" }] },
        combo("fStatus", "All statuses", L.statuses),
        combo("fPriority", "All priorities", L.priorities),
        combo("fDept", "All departments", L.departments, 1.2),
        combo("fAssignee", "All assignees", L.users, 1.1),
        combo("fTag", "All tags", L.tags),
        { view: "button", value: "Reset", width: 80, click: reset }
      ] },
      {
        view: "datatable", id: "reqGrid", css: "webix_data_border webix_header_border",
        select: "row", rowHeight: 40, headerRowHeight: 38, scrollX: true, pager: "reqPager",
        columns: [
          { id: "request_no", header: "No.", width: 120, sort: "string", template: function (o) { return '<span class="req-no">' + UI.esc(o.request_no) + "</span>"; } },
          { id: "title", header: "Title", fillspace: true, minWidth: 260, sort: "string", template: function (o) {
            return '<span class="row-title">' + UI.esc(o.title) + "</span>" +
              (o.published_at && o.has_unpublished ? ' <span class="badge b-warn" title="Unpublished changes">unpublished changes</span>' : "");
          } },
          { id: "request_type", header: "Type", width: 120, sort: "string", template: function (o) { return UI.esc(UI.TYPE[o.request_type] || o.request_type); } },
          { id: "requestor_name", header: "Requestor", width: 140, sort: "string" },
          { id: "department_name", header: "Department", width: 150, sort: "string" },
          { id: "priority", header: "Priority", width: 110, sort: "string", template: function (o) { return UI.priorityBadge(o.priority); } },
          { id: "status", header: "Status", width: 110, sort: "string", template: function (o) { return UI.statusBadge(o.status); } },
          { id: "progress", header: "Progress", width: 120, sort: "int", template: function (o) {
            return '<span class="bar"><i style="width:' + o.progress + '%"></i></span>' + o.progress + "%";
          } },
          { id: "assignee_name", header: "Assignee", width: 140, sort: "string", template: function (o) { return UI.esc(o.assignee_name || "-"); } },
          { id: "expected_completion_date", header: "Target date", width: 120, sort: "string", template: function (o) { return UI.date(o.expected_completion_date); } },
          { id: "revision", header: "Rev", width: 60, sort: "int", template: function (o) { return o.published_at ? o.revision : "-"; } },
          { id: "tag_names", header: "Tags", width: 180, template: function (o) { return UI.esc(o.tag_names); } },
          { id: "modified_at", header: "Modified", width: 150, sort: "string", template: function (o) { return UI.datetime(o.modified_at); } }
        ],
        on: {
          onItemClick: function (id) { location.hash = "#/r/" + this.getItem(id.row).unique_slug; }
        }
      },
      { view: "pager", id: "reqPager", size: 15, group: 5, height: 44, css: "filter-bar",
        template: "{common.first()}{common.prev()}{common.pages()}{common.next()}{common.last()}" }
    ]
  };

  App.mountIf(token, cfg);
  if (token !== App.navToken) return;
  webix.extend($$("reqGrid"), webix.OverlayBox);
  load();
};
