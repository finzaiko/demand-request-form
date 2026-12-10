/* Bootstrap, login, layout utama, dan router hash */
var App = {
  me: null,
  lookups: null,
  pages: {},
  navToken: 0
};

App.can = function (perm) {
  return !!App.me && App.me.permissions.indexOf(perm) >= 0;
};

App.loadLookups = function () {
  return API.get("/api/lookups").then(function (l) { App.lookups = l; return l; });
};

App.boot = function () {
  API.onUnauthorized = function () {
    if (!App.me) return;
    UI.toast("Session expired, please sign in again", "error");
    App.showLogin();
  };
  API.get("/api/auth/me")
    .then(function (r) { App.me = r.user; return App.loadLookups(); })
    .then(function () { App.showMain(); })
    .catch(function () { App.showLogin(); });
};

App.destroyRoots = function () {
  ["mainRoot", "loginRoot"].forEach(function (id) { if ($$(id)) $$(id).destructor(); });
  ["previewWin", "revWin", "masterWin", "pwdWin"].forEach(function (id) { if ($$(id)) $$(id).close(); });
};

/* ---------------- Login ---------------- */
App.showLogin = function () {
  App.me = null;
  window.onhashchange = null;
  App.destroyRoots();

  function submit() {
    var f = $$("loginForm"), v = f.getValues();
    if (!v.username || !v.password) return UI.toast("Enter your username and password", "error");
    f.disable();
    API.post("/api/auth/login", { username: v.username, password: v.password })
      .then(function (r) { App.me = r.user; return App.loadLookups(); })
      .then(function () { App.showMain(); })
      .catch(function (e) { f.enable(); UI.toast(e.message, "error"); $$("loginForm").focus("password"); });
  }

  webix.ui({
    id: "loginRoot", css: "login-bg",
    rows: [{}, { cols: [{}, {
      view: "form", id: "loginForm", width: 380, css: "login-card", padding: 28,
      elements: [
        { template: '<div class="login-title">Demand Request Form</div><div class="login-sub">Sign in to submit and track requests</div>', borderless: true, autoheight: true },
        { view: "text", name: "username", label: "Username", labelPosition: "top", attributes: { autocomplete: "username" } },
        { view: "text", type: "password", name: "password", label: "Password", labelPosition: "top", attributes: { autocomplete: "current-password" } },
        { height: 8 },
        { view: "button", value: "Sign in", css: "webix_primary", height: 42, hotkey: "enter", click: submit }
      ]
    }, {}] }, {}]
  });
  $$("loginForm").focus("username");
};

/* ---------------- Layout utama ---------------- */
App.navItems = function () {
  var items = [{ id: "requests", value: "Requests", hash: "#/requests" }];
  if (App.can("request.create")) items.push({ id: "new", value: "New Request", hash: "#/requests/new" });
  var master = [];
  if (App.can("user.manage")) master.push({ id: "users", value: "Users", hash: "#/users" });
  if (App.can("role.manage")) master.push({ id: "roles", value: "Roles & Rules", hash: "#/roles" });
  if (App.can("master.manage")) {
    master.push({ id: "departments", value: "Departments", hash: "#/departments" });
    master.push({ id: "tags", value: "Tags", hash: "#/tags" });
  }
  if (master.length) {
    items.push({ id: "sep", value: "Master data", $css: "nav-sep" });
    items = items.concat(master);
  }
  return items;
};

App.showMain = function () {
  App.destroyRoots();
  var items = App.navItems();
  var hashOf = {};
  items.forEach(function (i) { hashOf[i.id] = i.hash; });

  webix.ui({
    id: "mainRoot", type: "clean",
    rows: [
      { css: "app-header", height: 52, cols: [
        { view: "template", borderless: true, css: "app-brand", template: "Demand Request Form", width: 280 },
        {},
        { view: "template", borderless: true, css: "app-user", width: 300,
          template: UI.esc(App.me.full_name) + " &nbsp;·&nbsp; " + UI.esc(App.me.roles.join(", ")) },
        { view: "button", value: "Change password", width: 160, css: "hdr-btn webix_transparent", click: App.changePassword },
        { view: "button", value: "Sign out", width: 90, css: "hdr-btn webix_transparent", click: App.logout },
        { width: 10 }
      ] },
      { cols: [
        { view: "list", id: "nav", css: "app-nav", width: 210, select: true, scroll: false, data: items,
          type: { height: 42 }, template: "#value#",
          on: {
            onBeforeSelect: function (id) { return id !== "sep"; },
            onAfterSelect: function (id) { if (hashOf[id]) location.hash = hashOf[id]; }
          } },
        { id: "content", type: "clean", rows: [{ id: "page", template: "" }] }
      ] }
    ]
  });

  window.onhashchange = App.route;
  if (!location.hash || location.hash === "#" || location.hash === "#/") location.hash = "#/requests";
  else App.route();
};

App.logout = function () {
  API.post("/api/auth/logout").then(function () {
    location.hash = "";
    App.showLogin();
  }, UI.fail);
};

App.changePassword = function () {
  UI.modal({
    id: "pwdWin", title: "Change password", width: 400,
    body: { view: "form", id: "pwdForm", padding: 20, elements: [
      { view: "text", type: "password", name: "old_password", label: "Current password", labelPosition: "top" },
      { view: "text", type: "password", name: "new_password", label: "New password (min. 6 characters)", labelPosition: "top" },
      { view: "text", type: "password", name: "confirm", label: "Repeat new password", labelPosition: "top" },
      { view: "button", value: "Save", css: "webix_primary", click: function () {
        var v = $$("pwdForm").getValues();
        if (!v.old_password || !v.new_password) return UI.toast("Please fill in all fields", "error");
        if (v.new_password !== v.confirm) return UI.toast("Password confirmation does not match", "error");
        API.post("/api/auth/change-password", { old_password: v.old_password, new_password: v.new_password })
          .then(function () { $$("pwdWin").close(); UI.toast("Password updated"); }, UI.fail);
      } }
    ] }
  }).show();
};

/* ---------------- Router ---------------- */
/** Ganti isi area konten. */
App.mount = function (cfg) {
  var holder = $$("content");
  if (!holder) return;
  var old = holder.getChildViews()[0];
  if (old) holder.removeView(old);
  cfg.id = "page";
  holder.addView(cfg);
};
/** Hanya mount jika navigasi belum berpindah (cegah respons lama menimpa halaman baru). */
App.mountIf = function (token, cfg) {
  if (token === App.navToken) App.mount(cfg);
};

App.setNav = function (id) {
  var nav = $$("nav");
  if (!nav) return;
  nav.blockEvent();
  if (nav.exists(id)) nav.select(id); else nav.unselectAll();
  nav.unblockEvent();
};

App.route = function () {
  if (!App.me) return;
  var parts = (location.hash || "").replace(/^#\/?/, "").split("/");
  var token = ++App.navToken;
  var a = parts[0], b = parts[1], c = parts[2];
  var P = App.pages;

  App.mount(UI.loading());

  if (a === "requests" && b === "new") { App.setNav("new"); return P.form(token, null); }
  if (a === "r" && b && c === "edit") { App.setNav(""); return P.form(token, b); }
  if (a === "r" && b) { App.setNav(""); return P.detail(token, b); }
  if (a === "users" && App.can("user.manage")) { App.setNav("users"); return P.users(token); }
  if (a === "roles" && App.can("role.manage")) { App.setNav("roles"); return P.roles(token); }
  if (a === "departments" && App.can("master.manage")) { App.setNav("departments"); return P.departments(token); }
  if (a === "tags" && App.can("master.manage")) { App.setNav("tags"); return P.tags(token); }
  App.setNav("requests");
  return P.list(token);
};
