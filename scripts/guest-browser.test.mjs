import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

async function waitFor(probe) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const result = await probe();
      if (result) return result;
    } catch {
      // Chromium or its document may still be starting.
    }
    await delay(250);
  }
  throw new Error("Browser condition did not become ready");
}

test("mobile guest can navigate from Agent Control to the live marketplace", async (t) => {
  const origin = new URL(process.env.TRUSTPAY_BROWSER_ORIGIN ?? "http://127.0.0.1:3000");
  assert.equal(origin.hostname, "127.0.0.1");
  const profile = await mkdtemp(join(tmpdir(), "trustpay-browser-"));
  const browser = spawn(process.env.CHROMIUM ?? "chromium", [
    "--headless", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });
  t.after(async () => {
    if (browser.exitCode === null) {
      const exited = new Promise((resolve) => browser.once("exit", resolve));
      browser.kill();
      await exited;
    }
    await rm(profile, { recursive: true, force: true });
  });

  const port = await waitFor(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find(({ type }) => type === "page").webSocketDebuggerUrl);
  t.after(() => socket.close());
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  function command(method, params) {
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.removeEventListener("message", listener);
        reject(new Error(`Chromium timed out running ${method}`));
      }, 5000);
      function listener(event) {
        const response = JSON.parse(event.data);
        if (response.id !== requestId) return;
        clearTimeout(timer);
        socket.removeEventListener("message", listener);
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      }
      socket.addEventListener("message", listener);
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await command("Runtime.evaluate", { expression, returnByValue: true });
    return response.result.value;
  }

  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await command("Page.navigate", { url: new URL("/agents", origin).href });
  await waitFor(() => evaluate("document.body?.innerText.includes('Guest demonstration')"));
  assert.ok(await evaluate("document.body.innerText.includes('Agent Control Center')"));
  await evaluate(`Array.from(document.querySelectorAll("main a")).find((link) => link.textContent === "Browse catalog").click()`);
  await waitFor(() => evaluate("location.pathname === '/marketplace' && !!document.querySelector('main h1')"));
  assert.match(await evaluate("document.querySelector('main h1').textContent"), /marketplace/i);
});
