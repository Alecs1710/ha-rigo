// Rigo in a minimal stand-in for the browser: history, dialogs, tab capture and the define guard.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const ORDER = ["dom", "style", "guard", "dialogs", "files", "router"];
const rigoSource = () => ORDER.map((f) => fs.readFileSync(new URL(`../rigo/js/${f}.js`, import.meta.url), "utf8"))
  .join("\n").replace(/^import .*$/gm, "").replace(/^export \{[^}]*\}.*$/gm, "").replace(/^export /gm, "");

class Node {
  constructor(tag = "") { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.parent = null; }
  append(...k) { for (const x of k) { if (x instanceof Node) x.parent = this; this.kids.push(x); } }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; }
  addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }
  setAttribute(k, v) { this.attrs[k] = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  *all() { yield this; for (const k of this.kids) if (k instanceof Node) yield* k.all(); }
}

function browser(path = "/panel") {
  const events = new EventTarget();
  const stack = [{ state: { ha: 1 }, path }];
  let index = 0;
  const reloads = [];
  const kept = {};
  const defined = new Set(["already-there"]);
  const sb = {
    console, Math, Date, Number, String, Object, JSON,
    document: { createElement: (t) => new Node(t) },
    customElements: { get: (n) => defined.has(n), define: (n) => defined.add(n) },
    sessionStorage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } },
    CustomEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } },
    location: { get pathname() { return stack[index].path; }, reload: () => reloads.push(1) },
    addEventListener: (t, f, o) => events.addEventListener(t, f, o),
    removeEventListener: (t, f) => events.removeEventListener(t, f),
    dispatchEvent: (e) => {
      const event = Object.assign(new Event(e.type, { cancelable: true }), { key: e.key, detail: e.detail });
      if (e.defaultPrevented) event.preventDefault();
      return events.dispatchEvent(event);
    },
  };
  const go = (i) => { if (!stack[i]) return; index = i; sb.dispatchEvent({ type: "popstate" }); };
  sb.history = {
    get state() { return stack[index].state; },
    pushState(state, _, p = stack[index].path) { stack.splice(++index, Infinity, { state, path: p }); },
    replaceState(state, _, p = stack[index].path) { stack[index] = { state, path: p }; },
    back() { go(index - 1); }, forward() { go(index + 1); },
  };
  sb.window = sb;
  vm.runInNewContext(rigoSource() + "\nthis.rigo = { el, toast, fab, RIGO_STYLE, defineOnce, createDialogs, createRouter, copyText, saveFile };", sb);
  return { sb, stack: () => stack.map((s) => s.path), at: () => index, reloads, defined };
}

function panel(b, tabs = ["one", "two"]) {
  const root = new Node("shadow");
  let route = { prefix: "/panel", path: "/one" };
  const dialogs = b.sb.rigo.createDialogs({ root, closeIcon: "M0", key: "p" });
  const router = b.sb.rigo.createRouter({ route: () => route, root, defaultPrefix: "/panel", tabs, dialogs, key: "p",
    parent: (path) => (path.startsWith("/one/item/") ? "/one" : path.startsWith("/two/item/") ? "/two" : path.startsWith("/deep/") ? "/two/item/y" : null) });
  b.sb.addEventListener("location-changed", () => { route = { prefix: "/panel", path: b.sb.location.pathname.slice(6) }; });
  b.sb.addEventListener("popstate", () => { route = { prefix: "/panel", path: b.sb.location.pathname.slice(6) }; });
  dialogs.connect();
  router.connect();
  router.captureTabs();
  return { root, dialogs, router, route: () => route };
}

test("navigate pushes a page that Back returns from, and back() replaces a deep link", () => {
  const b = browser("/panel/one");
  const { router, route } = panel(b);
  router.navigate("/one/item/x");
  assert.deepEqual(b.stack(), ["/panel/one", "/panel/one/item/x"]);
  assert.equal(route().path, "/one/item/x");
  router.back();
  assert.equal(b.sb.location.pathname, "/panel/one");
  // A deep link (not pushed by the panel) is replaced by its parent instead of leaving the panel.
  b.sb.history.replaceState({}, "", "/panel/two/item/y");
  b.sb.dispatchEvent({ type: "popstate" });
  router.back();
  assert.equal(b.sb.location.pathname, "/panel/two");
  assert.equal(b.at(), 0);
});

test("a dialog adds an entry; Back, Escape and close remove it; moving on reuses it", () => {
  const b = browser("/panel/one");
  const { root, dialogs, router } = panel(b);
  dialogs.open("Hello", "text");
  assert.equal(b.sb.history.state.pDialog, true);
  assert.ok(dialogs.current);
  assert.ok(root.kids.includes(dialogs.current));
  b.sb.history.back();
  assert.equal(dialogs.current, null);
  dialogs.open("Again");
  b.sb.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(dialogs.current, null);
  assert.equal(b.sb.history.state.pDialog, undefined);
  let after = 0;
  dialogs.open("Third");
  dialogs.close(() => { after += 1; });
  assert.equal(after, 1);
  const before = b.at();
  dialogs.open("Then a page");
  router.navigate("/two");
  assert.equal(dialogs.current, null);
  assert.equal(b.at(), before + 1); // the dialog's entry became the page
  assert.equal(b.stack().length, before + 2);
  assert.equal(b.sb.history.state.pDialog, undefined);
});

// What Home Assistant showed before the panel was opened.
const opened = (path = "/panel/one") => {
  const b = browser("/lovelace");
  b.sb.history.pushState({}, "", path);
  return { b, ...panel(b), at: () => b.sb.location.pathname, back: () => b.sb.history.back() };
};

test("Back goes one level out: item, list, out of the panel, whatever was visited on the way", () => {
  const { router, at, back, route } = opened();
  for (const p of ["/two", "/one", "/one/item/a", "/one/item/b", "/one/item/c"]) router.navigate(p);
  assert.equal(at(), "/panel/one/item/c");
  back();
  assert.equal(at(), "/panel/one");
  assert.equal(route().path, "/one");
  back();
  assert.equal(at(), "/lovelace");
});

test("an item opened from another tab goes back to its own list", () => {
  const { router, at, back } = opened();
  router.navigate("/two/item/y");
  back();
  assert.equal(at(), "/panel/two");
  router.navigate("/deep/z"); // two levels down at once
  back();
  assert.equal(at(), "/panel/two/item/y");
  router.navigate("/one/item/a"); // same level, other list
  back();
  assert.equal(at(), "/panel/one");
  back();
  assert.equal(at(), "/lovelace");
});

test("pages opened from a dialog, or left for a page further out, do not come back", () => {
  const { router, dialogs, at, back } = opened();
  router.navigate("/one/item/a");
  dialogs.open("Other");
  router.navigate("/two/item/b");
  back();
  assert.equal(at(), "/panel/two");
  router.navigate("/two/item/b");
  router.navigate("/one");
  back();
  assert.equal(at(), "/lovelace");
});

test("Forward and closing a dialog stay where they are; a deep link goes to its list first", () => {
  const { router, dialogs, at, back, b } = opened("/panel/two/item/y");
  dialogs.open("Hello");
  dialogs.close();
  assert.equal(at(), "/panel/two/item/y");
  dialogs.open("Other");
  router.navigate("/one/item/a");
  back();
  assert.equal(at(), "/panel/one");
  b.sb.history.forward();
  assert.equal(at(), "/panel/one/item/a");
  router.back();
  assert.equal(at(), "/panel/one");
  router.disconnect();
  b.sb.history.forward();
  assert.equal(at(), "/panel/one/item/a");
});

test("tab clicks switch pages in place; modified clicks and other links are left alone", () => {
  const b = browser("/panel/one");
  const { root } = panel(b);
  const click = (href, extra = {}) => {
    const e = { button: 0, defaultPrevented: false, ...extra, composedPath: () => [{ tagName: "HA-TAB", getAttribute: () => null }, { tagName: "A", getAttribute: () => href }],
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    root.on.click.forEach((f) => f(e));
    return e;
  };
  assert.ok(click("/panel/two").defaultPrevented);
  assert.deepEqual(b.stack(), ["/panel/two"]);
  assert.equal(click("/panel/two", { ctrlKey: true }).defaultPrevented, false);
  assert.equal(click("/config").defaultPrevented, false);
  assert.equal(click("/panel/three").defaultPrevented, false); // not a tab
  click("/panel/two"); // the tab it is on: nothing new
  assert.equal(b.stack().length, 1);
});

test("defineOnce defines, and reloads an open page once when a newer version arrives", () => {
  const b = browser();
  assert.equal(b.sb.rigo.defineOnce("new-panel", class {}), true);
  assert.ok(b.defined.has("new-panel"));
  assert.equal(b.sb.rigo.defineOnce("already-there", class {}), false);
  assert.equal(b.reloads.length, 1);
  b.sb.rigo.defineOnce("already-there", class {});
  assert.equal(b.reloads.length, 1);
});

test("el sets properties, attributes, listeners and skips empty children; fab and toast", () => {
  const b = browser();
  const { el, fab, toast } = b.sb.rigo;
  let clicked = 0;
  const e = el("x-y", { ".value": 5, class: "c", text: "t", title: "hi", hidden: true, off: false, onclick: () => { clicked += 1; } }, null, ["a", false], undefined);
  assert.equal(e.value, 5);
  assert.equal(e.className, "c");
  assert.equal(e.attrs.title, "hi");
  assert.equal(e.attrs.hidden, "");
  assert.equal(e.attrs.off, undefined);
  assert.deepEqual(e.kids, ["a"]);
  e.on.click[0]();
  assert.equal(clicked, 1);
  assert.equal(fab("New", "M1", () => {}).attrs.slot, "fab");
  const seen = [];
  toast({ dispatchEvent: (ev) => seen.push(ev) }, "Saved");
  assert.equal(seen[0].detail.message, "Saved");
  assert.ok(seen[0].composed);
});

test("a dialog tells when it goes away, leaves Escape to an open list, and has a translated close button", () => {
  const b = browser("/panel/one");
  const root = new Node("shadow");
  let gone = 0;
  const dialogs = b.sb.rigo.createDialogs({ root, closeIcon: "M0", key: "p", closeLabel: () => "Cerrar", onDismiss: () => { gone += 1; } });
  dialogs.connect();
  const first = dialogs.open("One");
  assert.equal([...first.all()].find((n) => n.tag === "ha-icon-button").label, "Cerrar");
  assert.equal(gone, 0);
  dialogs.open("Two"); // takes the place of the first
  assert.equal(gone, 1);
  assert.equal(b.at(), 1);
  const open = dialogs.current;
  b.sb.dispatchEvent({ type: "keydown", key: "Escape", defaultPrevented: true });
  assert.equal(dialogs.current, open);
  b.sb.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(dialogs.current, null);
  assert.equal(gone, 2);
  dialogs.dismiss(); // nothing is open: nothing to tell
  assert.equal(gone, 2);
});

test("a dialog that onDismiss opens has its own entry", () => {
  const b = browser("/panel/one");
  const root = new Node("shadow");
  let next = true;
  const dialogs = b.sb.rigo.createDialogs({ root, closeIcon: "M0", key: "p", onDismiss: () => { if (next) { next = false; dialogs.open("Next"); } } });
  dialogs.connect();
  dialogs.open("First");
  b.sb.history.back();
  assert.ok(dialogs.current);
  assert.ok(dialogs.owns());
  dialogs.close();
  assert.equal(dialogs.current, null);
  assert.equal(b.at(), 0);
});

test("copyText uses the clipboard, and a text field where there is none", async () => {
  const b = browser();
  const root = new Node("shadow");
  const copied = [];
  b.sb.navigator = { clipboard: { writeText: async (text) => { copied.push(text); } } };
  assert.equal(await b.sb.rigo.copyText("one", root), true);
  assert.deepEqual(copied, ["one"]);
  for (const navigator of [{}, { clipboard: { writeText: async () => { throw new Error("not allowed"); } } }]) {
    b.sb.navigator = navigator;
    let field;
    Node.prototype.select = function () { field = this; };
    b.sb.document.execCommand = (command) => command === "copy" && root.kids.includes(field);
    assert.equal(await b.sb.rigo.copyText("two", root), true);
    assert.equal(field.value, "two");
    assert.equal(root.kids.length, 0);
    b.sb.document.execCommand = () => { throw new Error("no"); };
    assert.equal(await b.sb.rigo.copyText("three", root), false);
    assert.equal(root.kids.length, 0);
  }
});

test("saveFile offers the text under its name and frees it later", () => {
  const b = browser();
  const links = [], freed = [], later = [];
  Node.prototype.click = function () { links.push(this.attrs); };
  Object.assign(b.sb, { Blob: class { constructor(parts, o) { Object.assign(this, { text: parts.join(""), ...o }); } },
    URL: { createObjectURL: (blob) => "blob:" + blob.type + blob.text, revokeObjectURL: (url) => freed.push(url) }, setTimeout: (f) => later.push(f) });
  b.sb.rigo.saveFile("a.json", "{}");
  assert.equal(links[0].download, "a.json");
  assert.equal(links[0].href, "blob:application/json{}");
  assert.equal(freed.length, 0);
  later[0]();
  assert.equal(freed[0], "blob:application/json{}");
});
