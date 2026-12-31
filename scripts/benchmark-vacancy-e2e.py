"""Measure local browser load and combined filters against a public snapshot.

Requires Python Playwright and a Chromium executable. No external requests.
"""
import argparse
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import tempfile
from threading import Thread
import time

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def copyfile(self, source, output):
        try:
            super().copyfile(source, output)
        except (BrokenPipeError, ConnectionError):
            pass


def run(site, inventory, sidecar, executable):
    with tempfile.TemporaryDirectory(prefix="vacancy-e2e-") as temp:
        root = Path(temp)
        for path in site.iterdir():
            if path.is_file() and path.suffix in {".mjs", ".html", ".css", ".json"}:
                shutil.copy2(path, root / path.name)
        for name in ("assets", "vendor"):
            shutil.copytree(site / name, root / name)
        (root / "data").mkdir()
        shutil.copy2(inventory / "data/inventory.json", root / "data/inventory.json")
        shutil.copytree(inventory / "data/inventory", root / "data/inventory")
        target = root / "data/vacancy-intelligence"
        target.mkdir()
        raw = (root / "data/inventory.json").read_bytes()
        inv = json.loads(raw)
        manifest = json.loads((sidecar / "manifest.json").read_bytes())
        if "inventoryPartsSha256" not in manifest:
            # Adapt a previously generated v1 fixture only after exact input verification.
            if manifest["inventoryManifestHash"] != hashlib.sha256(raw).hexdigest():
                raise ValueError("Fixture inventory mismatch")
            manifest["generatedAt"] = inv["document"]["generatedAt"]
            manifest["inventoryPartsSha256"] = hashlib.sha256(
                "\n".join(p["hash"] for p in inv["parts"]).encode()).hexdigest()
        for part in manifest["parts"]:
            path = sidecar / (part["hash"] + ".json")
            if hashlib.sha256(path.read_bytes()).hexdigest() != part["hash"]:
                raise ValueError("Invalid fixture part")
            shutil.copy2(path, target / path.name)
        (target / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root)))
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=executable, headless=True)
                page = browser.new_page()
                external = []
                def route(request):
                    if request.request.url.startswith(origin + "/"):
                        request.continue_()
                    else:
                        external.append(request.request.url.split("?")[0]); request.abort()
                page.route("**/*", route)
                page.goto(origin, wait_until="domcontentloaded")
                deadline = time.monotonic() + 120
                while not page.evaluate("() => window.__discoveryReady === true"):
                    if time.monotonic() > deadline:
                        raise TimeoutError("Inventory did not become ready")
                    page.wait_for_timeout(200)
                inventory_ready_ms = page.evaluate("() => performance.now()")
                panel = page.locator('[data-intelligence-view="collected"]')
                page.locator("#collected-tab").click()
                panel.locator("summary").click()
                page.evaluate("performance.mark('enrichment-start')")
                panel.get_by_role("button", name="Load optional vacancy intelligence").click()
                try:
                    panel.locator("select").first.wait_for(timeout=45000)
                except Exception as exc:
                    raise RuntimeError(panel.locator("[role=status]").inner_text()) from exc
                load_ms = page.evaluate("performance.now()-performance.getEntriesByName('enrichment-start')[0].startTime")
                result = page.evaluate("""async () => {
                  const panel = document.querySelector('[data-intelligence-view=collected]');
                  const selects = [...panel.querySelectorAll('select')];
                  const seniority = selects[0], skills = selects[3];
                  const times = [];
                  for (let i=0; i<35; i++) {
                    const start=performance.now();
                    seniority.selectedIndex = i%2 ? 0 : Math.min(1,seniority.options.length-1);
                    seniority.dispatchEvent(new Event('change'));
                    skills.selectedIndex = i%2 ? 0 : Math.min(1,skills.options.length-1);
                    skills.dispatchEvent(new Event('change'));
                    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                    if (i>=5) times.push(performance.now()-start);
                  }
                  times.sort((a,b)=>a-b);
                  return {navigationMs:performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd,
                    filterAndRenderP50Ms:times[14], filterAndRenderP95Ms:times[28],
                    renderedRows:document.querySelectorAll('#collected-job-rows tr').length};
                }""")
                result["enrichmentLoadMs"] = load_ms
                result["inventoryReadyMs"] = inventory_ready_ms
                result["externalRequestsBlocked"] = len(external)
                result["records"] = manifest["records"]
                result["inventoryPartsSha256"] = manifest["inventoryPartsSha256"]
                browser.close()
                return result
        finally:
            server.shutdown(); server.server_close()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for arg in ("site", "inventory", "sidecar"):
        p.add_argument(arg, type=Path)
    p.add_argument("--chromium", required=True)
    a = p.parse_args()
    print(json.dumps(run(a.site, a.inventory, a.sidecar, a.chromium), indent=2))
