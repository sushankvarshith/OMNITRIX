"""Opt-in real Live test: captures only a generated Chromium tab, with silent synthetic mic.

Run after npm run build, using a developer Playwright installation. No account data
from the running OMNITRIX instance or personal browser profile is used.
"""
import base64
import os
import secrets
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect


def smoke():
    port = 31877
    base = f"http://localhost:{port}"
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, PORT=str(port), APP_URL=base, HOST="127.0.0.1", NODE_ENV="production",
                   DATABASE_PATH=str(Path(temp) / "test.sqlite"), EMBEDDED_WORKER="false")
        proc = subprocess.Popen(["node", "--import", "tsx", "server.ts"], env=env)
        try:
            for _ in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Isolated server exited")
                try:
                    urllib.request.urlopen(base + "/api/v1/health", timeout=1).close()
                    break
                except OSError:
                    time.sleep(.25)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel="chrome", headless=False, args=[
                    "--auto-select-tab-capture-source-by-title=Screenix controlled fixture",
                    "--enable-usermedia-screen-capturing", "--mute-audio"])
                ctx = browser.new_context()
                fixture = ctx.new_page()
                fixture.set_content("<title>Screenix controlled fixture</title><h1 style='font:72px sans-serif'>Project: PEACH ORBIT</h1>")
                page = ctx.new_page()
                page.add_init_script("""const NativeSocket=WebSocket;
                  window.WebSocket=class extends NativeSocket {
                    constructor(...args){super(...args); if(this.url.startsWith('wss://generativelanguage.googleapis.com/')) {
                      window.liveOpens=(window.liveOpens||0)+1;
                      window.dropLive=()=>this.close(4001,'Test reconnect');
                    }}
                  };""")
                page.add_init_script("""navigator.mediaDevices.getUserMedia = async () => {
                  if(window.denyMic) throw new DOMException('Test microphone permission denied','NotAllowedError');
                  const audio = new AudioContext(); const dest=audio.createMediaStreamDestination();
                  window.sayFixture = async b64 => {
                    await audio.resume();
                    const src=audio.createBufferSource();
                    src.buffer=await audio.decodeAudioData(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer);
                    src.connect(dest); src.start();
                  };
                  return dest.stream; };""")
                account = ctx.request.post(base + "/api/v1/auth/register", data={
                    "email":"screenix@example.test", "name":"Screenix Test", "password":secrets.token_hex(16)})
                assert account.ok
                page.goto(base + "/agents/observer")
                page.evaluate("""()=>{window.pick=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
                  navigator.mediaDevices.getDisplayMedia=async()=>{throw new DOMException('Test sharing denied','NotAllowedError')}}""")
                page.get_by_role("button", name="Activate SCREENIX", exact=True).click()
                expect(page.get_by_role("alert").filter(has_text="Test sharing denied")).to_be_visible()
                page.evaluate("()=>{navigator.mediaDevices.getDisplayMedia=window.pick}")
                page.evaluate("window.denyMic = true")
                page.get_by_role("button", name="Activate SCREENIX", exact=True).click()
                expect(page.get_by_role("alert").filter(has_text="Test microphone permission denied")).to_be_visible()
                page.evaluate("window.denyMic = false")
                page.get_by_role("button", name="Activate SCREENIX", exact=True).click()
                try:
                    expect(page.get_by_role("button", name="Pause observation")).to_be_enabled(timeout=18000)
                except AssertionError:
                    raise RuntimeError(page.locator(".sx").inner_text()) from None
                page.get_by_role("button", name="Mute mic", exact=True).click()
                page.get_by_role("button", name="Unmute mic", exact=True).click()
                page.get_by_role("button", name="Pause observation").click()
                page.get_by_role("button", name="Resume observation").click()
                page.bring_to_front()
                page.get_by_role("button", name="Full screen", exact=True).click()
                page.get_by_role("button", name="Exit full screen", exact=True).click()
                page.get_by_role("button", name="Change source").click()
                if os.name == "nt":
                    wav = Path(temp) / "question.wav"
                    subprocess.run(["powershell", "-NoProfile", "-Command",
                        "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer;"
                        "$s.SetOutputToWaveFile($env:SCREENIX_TEST_WAV);"
                        "$s.Speak('What project name is shown on my screen? Say the two words.'); $s.Dispose()"],
                        check=True, env=dict(os.environ, SCREENIX_TEST_WAV=str(wav)))
                    page.evaluate("b64=>window.sayFixture(b64)", base64.b64encode(wav.read_bytes()).decode())
                else:
                    page.get_by_label("Question about the shared screen").fill("What project name is on the screen?")
                    page.get_by_role("button", name="Ask", exact=True).click()
                expect(page.locator(".sx-lines")).to_contain_text("peach", ignore_case=True, timeout=45000)
                page.evaluate("window.dropLive()")
                for _ in range(80):
                    if page.evaluate("window.liveOpens") == 2:
                        break
                    page.wait_for_timeout(200)
                if page.evaluate("window.liveOpens") != 2:
                    raise AssertionError(page.locator(".sx").inner_text())
                expect(page.get_by_role("button", name="Pause observation")).to_be_enabled(timeout=20000)
                assert page.evaluate("window.liveOpens") == 2
                page.get_by_role("button", name="Command Center", exact=True).click()
                fixture.bring_to_front()
                fixture.set_content("<title>Screenix controlled fixture</title><h1 style='font:72px sans-serif'>Project: COBALT MAPLE</h1>")
                page.wait_for_timeout(2200)
                page.bring_to_front()
                page.get_by_role("button", name="SCREENIX", exact=True).click()
                page.get_by_label("Question about the shared screen").fill("What is the new project name now?")
                page.get_by_role("button", name="Ask", exact=True).click()
                expect(page.locator(".sx-lines")).to_contain_text("maple", ignore_case=True, timeout=45000)
                page.get_by_role("button", name="Deactivate SCREENIX").click()
                expect(page.get_by_role("status").filter(has_text="SCREENIX Standby")).to_be_visible()
                page.get_by_role("button", name="Activate SCREENIX", exact=True).click()
                expect(page.get_by_role("button", name="Pause observation")).to_be_enabled(timeout=30000)
                fixture.close()
                expect(page.get_by_role("alert").filter(has_text="Screen sharing ended")).to_be_visible()
                browser.close()
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__ == "__main__":
    smoke()
