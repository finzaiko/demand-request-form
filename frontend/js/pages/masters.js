/* Master pages: departments, tags, users, roles */
(function () {
  var opsCol = { id: "ops", header: "", width: 90, template: '<span class="webix_icon wxi-pencil ops-edit" title="Edit"></span><span class="webix_icon wxi-trash ops-del" title="Delete"></span>' };

  /** Rangka halaman master: judul + tombol tambah + tabel. */
  function listPage(o) {
    return { rows: [
      UI.pageBar(o.title, [{ view: "button", value: o.addLabel, width: 160, css: "webix_primary", click: function () { o.edit(null); } }]),
      { view: "datatable", id: "masterGrid", css: "webix_data_border webix_header_border", rowHeight: 40, select: "row",
        columns: o.columns.concat(o.noDelete ? [{ id: "ops", header: "", width: 50, template: '<span class="webix_icon wxi-pencil ops-edit" title="Edit"></span>' }] : [opsCol]),
        data: o.rows,
        onClick: {
          "ops-edit": function (e, id) { o.edit(this.getItem(id.row)); return false; },
          "ops-del": function (e, id) {
            var item = this.getItem(id.row);
            UI.confirm("Delete " + o.noun + ' "' + (item.name || item.username) + '"?', "Delete", true).then(function () {
              return API.del(o.api + "/" + item.id).then(function () { UI.toast("Deleted"); o.reload(); });
            }, function () {}).catch(UI.fail);
            return false;
          }
        },
        on: { onItemDblClick: function (id) { o.edit(this.getItem(id.row)); } } }
    ] };
  }

  /** Window form generik. fields = elemen webix, values = data awal, save(values) -> Promise */
  function formWindow(title, fields, values, save, width) {
    UI.modal({
      id: "masterWin", title: title, width: width || 460,
      body: { view: "form", id: "masterForm", padding: 20, elements: fields.concat([
        { cols: [{}, { view: "button", value: "Cancel", width: 90, click: function () { $$("masterWin").close(); } },
          { view: "button", value: "Save", width: 110, css: "webix_primary", click: function () {
            save($$("masterForm").getValues()).then(function () { $$("masterWin").close(); }, UI.fail);
          } }] }
      ]) }
    }).show();
    $$("masterForm").setValues(values || {});
  }

  function refreshLookups() { return App.loadLookups().catch(function () {}); }

  /* ---------- Departments ---------- */
  App.pages.departments = function (token) {
    function reload() { App.pages.departments(++App.navToken); }
    API.get("/api/departments").then(function (rows) {
      App.mountIf(token, listPage({
        title: "Department Master", addLabel: "Add department", noun: "department", api: "/api/departments", rows: rows, reload: reload,
        columns: [{ id: "code", header: "Code", width: 120 }, { id: "name", header: "Name", fillspace: true }],
        edit: function (item) {
          formWindow(item ? "Edit department" : "Add department", [
            { view: "text", name: "code", label: "Code", labelPosition: "top", attributes: { maxlength: 20 } },
            { view: "text", name: "name", label: "Name", labelPosition: "top" }
          ], item, function (v) {
            var body = { code: (v.code || "").trim(), name: (v.name || "").trim() };
            if (!body.code || !body.name) { UI.toast("Code and name are required", "error"); return Promise.reject(new Error("Code and name are required")); }
            return (item ? API.put("/api/departments/" + item.id, body) : API.post("/api/departments", body))
              .then(function () { UI.toast("Saved"); reload(); return refreshLookups(); });
          });
        }
      }));
    }, UI.fail);
  };

  /* ---------- Tags ---------- */
  App.pages.tags = function (token) {
    function reload() { App.pages.tags(++App.navToken); }
    API.get("/api/tags").then(function (rows) {
      App.mountIf(token, listPage({
        title: "Tag Master", addLabel: "Add tag", noun: "tag", api: "/api/tags", rows: rows, reload: reload,
        columns: [
          { id: "name", header: "Name", fillspace: true },
          { id: "color", header: "Color", width: 150, template: function (o) { return '<span class="swatch" style="background:' + UI.esc(o.color) + '"></span>' + UI.esc(o.color); } }
        ],
        edit: function (item) {
          formWindow(item ? "Edit tag" : "Add tag", [
            { view: "text", name: "name", label: "Name", labelPosition: "top", attributes: { maxlength: 60 } },
            { view: "colorpicker", name: "color", label: "Color", labelPosition: "top" }
          ], item || { color: "#64748b" }, function (v) {
            var body = { name: (v.name || "").trim(), color: v.color || "#64748b" };
            if (!body.name) { UI.toast("Name is required", "error"); return Promise.reject(new Error("Name is required")); }
            return (item ? API.put("/api/tags/" + item.id, body) : API.post("/api/tags", body))
              .then(function () { UI.toast("Saved"); reload(); return refreshLookups(); });
          });
        }
      }));
    }, UI.fail);
  };

  /* ---------- Users ---------- */
  App.pages.users = function (token) {
    function reload() { App.pages.users(++App.navToken); }
    Promise.all([API.get("/api/users"), API.get("/api/roles")]).then(function (res) {
      var rows = res[0], roles = res[1];
      App.mountIf(token, listPage({
        title: "User Master", addLabel: "Add user", noun: "user", api: "/api/users", rows: rows, reload: reload, noDelete: true,
        columns: [
          { id: "username", header: "Username", width: 150 },
          { id: "full_name", header: "Full name", fillspace: true },
          { id: "department_name", header: "Department", width: 190, template: function (o) { return UI.esc(o.department_name || "-"); } },
          { id: "role_names", header: "Role", width: 200 },
          { id: "is_active", header: "Status", width: 100, template: function (o) { return o.is_active ? '<span class="badge s-done">Active</span>' : '<span class="badge s-cancelled">Inactive</span>'; } }
        ],
        edit: function (item) {
          formWindow(item ? "Edit user" : "Add user", [
            { view: "text", name: "username", label: "Username", labelPosition: "top", attributes: { maxlength: 50, autocomplete: "off" } },
            { view: "text", name: "full_name", label: "Full name", labelPosition: "top" },
            { view: "text", name: "email", label: "Email (optional)", labelPosition: "top" },
            { view: "text", type: "password", name: "password", label: item ? "New password (leave blank to keep current)" : "Password (min. 6 characters)", labelPosition: "top", attributes: { autocomplete: "new-password" } },
            { view: "combo", name: "department_id", label: "Department", labelPosition: "top", options: App.lookups.departments, placeholder: "Select department" },
            UI.checks("Role", "role_", roles.map(function (r) { return { id: r.id, value: r.name }; })),
            { view: "checkbox", name: "is_active", labelRight: "Active user", labelWidth: 0 }
          ], Object.assign(
            item ? Object.assign({}, item, { department_id: item.department_id || "", password: "", is_active: item.is_active ? 1 : 0 })
                 : { is_active: 1, department_id: "" },
            UI.checkValues("role_", roles.map(function (r) { return { id: r.id }; }), item ? item.role_ids : [])),
          function (v) {
            var body = {
              username: (v.username || "").trim(), full_name: (v.full_name || "").trim(), email: (v.email || "").trim() || null,
              password: v.password || null, department_id: v.department_id ? Number(v.department_id) : null,
              is_active: !!Number(v.is_active), role_ids: UI.pickChecked(v, "role_", roles)
            };
            if (!body.username || !body.full_name) { UI.toast("Username and full name are required", "error"); return Promise.reject(new Error("Username and full name are required")); }
            return (item ? API.put("/api/users/" + item.id, body) : API.post("/api/users", body))
              .then(function () { UI.toast("Saved"); reload(); return refreshLookups(); });
          });
        }
      }));
    }, UI.fail);
  };

  /* ---------- Roles & rules ---------- */
  App.pages.roles = function (token) {
    function reload() { App.pages.roles(++App.navToken); }
    Promise.all([API.get("/api/roles"), API.get("/api/permissions")]).then(function (res) {
      var rows = res[0], perms = res[1];
      App.mountIf(token, listPage({
        title: "Roles & Rules", addLabel: "Add role", noun: "role", api: "/api/roles", rows: rows, reload: reload,
        columns: [
          { id: "name", header: "Role", width: 170 },
          { id: "code", header: "Code", width: 120 },
          { id: "permission_codes", header: "Permissions (rules)", fillspace: true },
          { id: "user_count", header: "User", width: 70 }
        ],
        edit: function (item) {
          var sys = item && item.is_system;
          var permBoxes = perms.map(function (p) {
            return { view: "checkbox", name: "perm_" + p.id, labelRight: p.name + " (" + p.code + ")", labelWidth: 0, disabled: sys };
          });
          var values = { code: "", name: "", description: "" };
          if (item) { values.code = item.code; values.name = item.name; values.description = item.description; }
          perms.forEach(function (p) { values["perm_" + p.id] = item && item.permission_ids.indexOf(p.id) >= 0 ? 1 : 0; });
          formWindow(item ? "Edit role" : "Add role", [
            { view: "text", name: "name", label: "Role name", labelPosition: "top" },
            { view: "text", name: "code", label: "Code (lowercase letters, digits, _ . -)", labelPosition: "top", disabled: sys },
            { view: "text", name: "description", label: "Description", labelPosition: "top" },
            { template: '<div class="fl-title">Permission</div>' + (sys ? '<div class="fl-sub">System role: permissions cannot be changed.</div>' : ""), borderless: true, autoheight: true }
          ].concat(permBoxes), values, function (v) {
            var body = {
              code: (v.code || "").trim(), name: (v.name || "").trim(), description: v.description || "",
              permission_ids: perms.filter(function (p) { return Number(v["perm_" + p.id]); }).map(function (p) { return p.id; })
            };
            if (!body.code || !body.name) { UI.toast("Name and code are required", "error"); return Promise.reject(new Error("Name and code are required")); }
            return (item ? API.put("/api/roles/" + item.id, body) : API.post("/api/roles", body))
              .then(function () { UI.toast("Saved"); reload(); });
          }, 520);
        }
      }));
    }, UI.fail);
  };
})();
