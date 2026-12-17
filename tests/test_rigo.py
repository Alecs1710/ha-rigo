"""async_register_panel with stand-ins for Home Assistant: a path is served once, and again if that failed."""

import asyncio
import pathlib
import sys
import types
import unittest
from unittest.mock import AsyncMock, MagicMock

RIGO = pathlib.Path(__file__).parents[1] / "rigo"
parts = types.SimpleNamespace(frontend=MagicMock(), panel_custom=MagicMock(spec=["async_register_panel", "CONF_HANDLE_SAFE_AREA"]), websocket_api=MagicMock())
for name, module in {
    "homeassistant": MagicMock(), "homeassistant.components": parts,
    "homeassistant.components.http": types.SimpleNamespace(StaticPathConfig=lambda url, path, cache_headers: url),
    "homeassistant.core": types.SimpleNamespace(HomeAssistant=object),
}.items():
    sys.modules[name] = module
sys.path.insert(0, str(RIGO / "py"))
sys.dont_write_bytecode = True
import rigo  # noqa: E402


class Test(unittest.TestCase):
    def setUp(self):
        self.panel = parts.panel_custom.async_register_panel = AsyncMock()
        self.hass = MagicMock(data={})
        self.serve = self.hass.http.async_register_static_paths = AsyncMock()

        async def run(work, *args):
            return work(*args)

        self.hass.async_add_executor_job = run

    def register(self, **more):
        return asyncio.run(rigo.async_register_panel(self.hass, folder=RIGO / "js", static_url="/x", module="index.js",
                                                          url_path="x", element="x-panel", title="X", icon="mdi:x", **more))

    def test_again(self):
        self.register()
        self.register()
        self.serve.assert_awaited_once_with(["/x"])
        self.assertEqual(self.panel.await_count, 2)

    def test_after_a_failure(self):
        self.serve.side_effect = [RuntimeError, None]
        with self.assertRaises(RuntimeError):
            self.register()
        self.panel.assert_not_awaited()
        self.register()
        self.assertEqual(self.serve.await_count, 2)
        self.panel.assert_awaited_once()

    def test_safe_area(self):
        self.register()
        self.assertNotIn("handle_safe_area", self.panel.await_args.kwargs)
        self.register(handle_safe_area=True)
        self.assertIs(self.panel.await_args.kwargs["handle_safe_area"], True)


if __name__ == "__main__":
    unittest.main()
