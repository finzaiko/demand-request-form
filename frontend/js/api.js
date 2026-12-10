/* Wrapper tipis di atas webix.ajax: JSON in/out, error -> Error(message) */
var API = (function () {
  function qs(params) {
    var out = [];
    for (var k in params) {
      var v = params[k];
      if (v === undefined || v === null || v === "") continue;
      out.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    }
    return out.length ? "?" + out.join("&") : "";
  }

  function fail(xhr) {
    var status = (xhr && xhr.status) || 0;
    var message = "Something went wrong. Please try again.";
    try {
      var j = JSON.parse(xhr.responseText);
      if (j && j.error) message = j.error;
    } catch (e) {
      if (status === 413) message = "File is too large (maximum 5MB)";
      else if (status === 0) message = "Cannot connect to the server";
    }
    var err = new Error(message);
    err.status = status;
    if (status === 401 && API.onUnauthorized) API.onUnauthorized();
    throw err;
  }

  function send(method, url, data) {
    var ajax = webix.ajax().headers({ "Content-Type": "application/json" });
    var p;
    if (method === "GET") p = ajax.get(url + qs(data));
    else if (method === "DELETE") p = ajax.del(url);
    else if (method === "PUT") p = ajax.put(url, JSON.stringify(data || {}));
    else p = ajax.post(url, JSON.stringify(data || {}));
    return p.then(function (res) { return res.json(); }, fail);
  }

  return {
    get: function (url, params) { return send("GET", url, params); },
    post: function (url, data) { return send("POST", url, data); },
    put: function (url, data) { return send("PUT", url, data); },
    del: function (url) { return send("DELETE", url); },
    onUnauthorized: null
  };
})();
