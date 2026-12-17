# Rigo

Rigo gives Home Assistant integrations a shared layout for sidebar panels.
In Italian, *rigo* means a musical staff. Each plugin writes its own pages
on the same lines. Rigo handles the controls, navigation and panel registration.

## What belongs in Rigo

Anything two or more plugins need belongs in Rigo. That includes layout,
navigation and history, dialogs, toasts, panel registration, file export and
import, clipboard access, styling and theming, and translations.

Plugins use the shared implementation. When a plugin solves a shared problem
its own way, move that solution into Rigo and have the plugins use it.
Make changes only in this repository. Plugins update by syncing a tagged release.

## Vendor or update a release

Each integration ships its own copy. From the ha-rigo repository, pin a tag
and sync it to a sibling integration with the domain `example`.

```sh
git fetch --tags
git switch --detach v2.0.0
python tools/sync.py ../example example
```

Sync replaces the JavaScript under `custom_components/example/frontend/rigo/js/`,
puts the manifest beside that directory and copies `rigo/py/rigo.py` to
`custom_components/example/rigo.py`. In `frontend/panel.js`, import the
entry point with the same version as the tag, omitting the leading v.

```js
import {
  el, loadHaElements, toast, fab, RIGO_STYLE, defineOnce,
  createDialogs, createRouter, copyText, saveFile
} from "./rigo/js/index.js?v=2.0.0";
```

`index.js` re-exports all browser modules. Each internal import carries the
version too, so different integrations can load different releases on one page.

```sh
python tools/verify.py ../example example --tag v2.0.0
git switch main
```

Verify compares the manifest with the tag, checks each SHA-256 digest after
normalizing CRLF to LF and checks the import in `frontend/*.js`. Commit the
copy and panel import together in the integration. For updates repeat these
steps with the new tag and import version.

CI checks each entry in `consumers.json` against its pinned tag. The list starts
empty. Once an integration ships Rigo, add an entry like
`{"repo":"owner/example","domain":"example","tag":"v1.0.0"}` and update its
pin when the integration updates.

## Browser modules

These examples use the imports above. Here `panel` is the panel element,
`root` is its shadow root and icon variables hold SVG path strings.

### dom.js

Load Home Assistant's editor controls before using them. Build elements with
attributes, properties (a leading dot), listeners and children. Put the floating
button in a tab subpage's fab slot. Toast durations are in milliseconds.

```js
await loadHaElements();
const form = el("ha-form", { ".hass": panel.hass });
const save = fab("Save", saveIcon, () => toast(panel, "Saved", 3000));
subpage.append(form, save);
```

### style.js

Add the theme-aware button and dialog styles before your panel styles.

```js
root.append(el("style", { text: RIGO_STYLE }));
```

### guard.js

Register the element once. A duplicate definition after an update triggers
at most one reload in 30 seconds.

```js
defineOnce("example-panel", ExamplePanel);
```

### dialogs.js

Choose a unique history key per panel. Call `connect()` when the panel connects
and `disconnect()` when it leaves. Back, Escape and clicking outside close the dialog.

```js
const dialogs = createDialogs({ root, closeIcon, key: "example" });
dialogs.connect();
dialogs.open("Details", el("button", { text: "Done", onclick: () => dialogs.close() }));
```

### router.js

Read the latest route supplied by Home Assistant. Capture tab clicks once.
`parent` says which page is one level out, or `null` for a top page. Back (the
browser's, the phone's and `router.back()`) goes there: from an item to its list, and
from a top page to wherever the user was before the panel. Pages of the same level
replace each other, so Back never walks through the tabs or items visited before.
Call `connect()` when the panel connects and `disconnect()` when it leaves.

```js
const router = createRouter({
  route: () => panel.route, root, defaultPrefix: "/example",
  parent: (path) => (path.startsWith("/items/") ? "/items" : null),
  tabs: ["items", "settings"], dialogs, key: "example"
});
router.captureTabs();
router.connect();
router.navigate("/items/1");
router.back();
```

### files.js

Copy text with a fallback for browsers without clipboard access, or download a file.

```js
const text = JSON.stringify({ enabled: true });
if (!await copyText(text, root)) saveFile("settings.json", text);
```

## Python module

In the integration's setup function, register the frontend folder and sidebar
panel. Rigo serves the static path once. It uses `file_digest(path)` to version
script URLs. Set `handle_safe_area=True` if the panel handles screen insets
itself. The option takes effect on Home Assistant versions that support it.

```python
from pathlib import Path
from .rigo import async_register_panel, async_add_extra_module, register_ws_commands

folder = Path(__file__).parent / "frontend"
await async_register_panel(
    hass, folder=folder, static_url="/example_static", module="panel.js",
    url_path="example", element="example-panel", title="Example",
    icon="mdi:view-dashboard", handle_safe_area=True,
)
```

Optionally load another script on every page and register decorated websocket handlers.

```python
await async_add_extra_module(hass, folder=folder, static_url="/example_static", name="card.js")
register_ws_commands(hass, list_items, save_item)
```

## Release Rigo

On main, run `python tools/release.py X.Y.Z` to update internal imports and
regenerate `rigo/MANIFEST.json`. Run both suites, commit the changes, tag
the commit `vX.Y.Z` and push main and the tag.

```sh
node --test tests/
python -m unittest discover -s tests
```
