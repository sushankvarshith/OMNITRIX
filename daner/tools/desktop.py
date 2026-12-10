"""
DANER Desktop Automation - Windows-compatible
Uses pywinauto, pyautogui, psutil, and Windows APIs.
Adapted from JARVIS mac_control.py for Windows (MIT License).
"""
import logging
import os
import re
import shutil
import subprocess
import time
import zipfile
from pathlib import Path
from typing import Any

from daner.config import AUTHORIZED_APPS, DANER_HOME, RESTRICTED_FILE_DIRS

logger = logging.getLogger("daner.tools.desktop")

# Optional Windows imports
try:
    import pyautogui
    HAS_PYAUTOGUI = True
except ImportError:
    HAS_PYAUTOGUI = False
    logger.warning("pyautogui not installed. Desktop automation limited.")

try:
    import psutil
    HAS_PSUTIL = True
except ImportError:
    HAS_PSUTIL = False
    logger.warning("psutil not installed. System info limited.")

try:
    from pywinauto.application import Application
    HAS_PYWINAUTO = True
except ImportError:
    HAS_PYWINAUTO = False
    logger.warning("pywinauto not installed. Window automation limited.")

try:
    from PIL import ImageGrab
    HAS_PIL = True
except ImportError:
    HAS_PIL = False
    logger.warning("Pillow not installed. Screenshots limited.")


def resolve_user_path(file_path: str) -> Path:
    """Resolve ~/..., Desktop/..., Documents/..., Downloads/... cleanly against user home."""
    raw = (file_path or "").strip()
    if raw.startswith("~/") or raw.startswith("~\\"):
        return (Path.home() / raw[2:]).resolve()
    norm = raw.replace("\\", "/")
    first = norm.split("/", 1)[0].lower()
    if not Path(raw).is_absolute() and first in {"desktop", "documents", "downloads"}:
        return (Path.home() / norm).resolve()
    return Path(raw).resolve()


def _is_authorized_path(file_path: str) -> bool:
    """Check if file path is within authorized directories."""
    p = resolve_user_path(file_path)
    for allowed in RESTRICTED_FILE_DIRS:
        try:
            p.relative_to(Path(allowed).resolve())
            return True
        except ValueError:
            continue
    # Also allow the user's home directory and OMNITRIX workspace
    for extra in (Path.home().resolve(), Path(DANER_HOME).resolve()):
        try:
            p.relative_to(extra)
            return True
        except ValueError:
            pass
    return False


def _reject_unauthorized(path: str) -> dict | None:
    if not _is_authorized_path(path):
        return {"success": False, "error": f"Path not in authorized directories: {path}"}
    return None


def _resolve_app(app_name: str) -> str | None:
    """Resolve an app name to an executable using aliases and the authorized apps map."""
    key = app_name.lower().strip()
    aliases = {
        "vs code": "vscode",
        "visual studio code": "vscode",
        "code": "vscode",
        "google chrome": "chrome",
        "microsoft edge": "edge",
        "calc": "calculator",
        "explorer": "file_explorer",
        "file explorer": "file_explorer",
    }
    key = aliases.get(key, key)
    if key in AUTHORIZED_APPS:
        return AUTHORIZED_APPS[key][1]
    return app_name


def _find_chrome_exe() -> str | None:
    """Locate the user's main Google Chrome executable on Windows."""
    candidates = [
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
    ]
    for p in candidates:
        if p.is_file():
            return str(p)
    return shutil.which("chrome") or shutil.which("chrome.exe")


def _normalize_url(url_or_site: str) -> str:
    s = url_or_site.strip()
    shortcuts = {
        "youtube": "https://www.youtube.com",
        "gmail": "https://mail.google.com",
        "whatsapp": "https://web.whatsapp.com",
        "whatsapp web": "https://web.whatsapp.com",
        "github": "https://github.com",
        "google": "https://www.google.com",
        "swiggy": "https://www.swiggy.com",
        "zomato": "https://www.zomato.com",
        "spotify": "https://open.spotify.com",
        "chatgpt": "https://chatgpt.com",
        "irctc": "https://www.irctc.co.in",
        "makemytrip": "https://www.makemytrip.com",
        "redbus": "https://www.redbus.in",
    }
    low = s.lower()
    if low in shortcuts:
        return shortcuts[low]
    if not s.startswith(("http://", "https://")):
        if "." in s and " " not in s:
            return f"https://{s}"
        from urllib.parse import quote_plus
        return f"https://www.google.com/search?q={quote_plus(s)}"
    return s


_chrome_session: dict[str, Any] = {
    "last_site": None,
    "last_url": None,
    "opened_at": 0.0,
}


def _find_chrome_window(title_hint: str | None = None) -> tuple[int, str] | None:
    """Find an open Google Chrome window handle via ctypes user32.EnumWindows."""
    try:
        import ctypes
        import ctypes.wintypes as wt

        user32 = ctypes.windll.user32
        matches: list[tuple[int, str]] = []
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)

        def _enum(hwnd: int, _lparam: int) -> bool:
            if user32.IsWindowVisible(hwnd):
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    buf = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buf, length + 1)
                    title = buf.value or ""
                    if "google chrome" in title.lower():
                        matches.append((hwnd, title))
            return True

        user32.EnumWindows(WNDENUMPROC(_enum), 0)
        if not matches:
            return None
        if title_hint:
            hint = title_hint.lower()
            for hwnd, title in matches:
                if hint in title.lower():
                    return hwnd, title
        return matches[0]
    except Exception as e:
        logger.debug("_find_chrome_window failed: %s", e)
        return None


def _focus_chrome_window(title_hint: str | None = None) -> tuple[bool, str]:
    """Bring an existing Chrome window reliably to the true Windows foreground."""
    found = _find_chrome_window(title_hint)
    if not found:
        return False, ""
    hwnd, title = found
    try:
        import ctypes
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        else:
            user32.ShowWindow(hwnd, 5)  # SW_SHOW
        fg = user32.GetForegroundWindow()
        cur_tid = kernel32.GetCurrentThreadId()
        fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
        attached = False
        if fg_tid and fg_tid != cur_tid:
            attached = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
        try:
            user32.BringWindowToTop(hwnd)
            if not user32.SetForegroundWindow(hwnd):
                _press_vk(0x12)  # VK_MENU unlock nudge
                user32.SetForegroundWindow(hwnd)
            if user32.GetForegroundWindow() != hwnd:
                # Topmost toggle reliably raises window above other browsers on Windows 11
                user32.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0003)  # HWND_TOPMOST | SWP_NOSIZE | SWP_NOMOVE
                user32.SetWindowPos(hwnd, -2, 0, 0, 0, 0, 0x0003)  # HWND_NOTOPMOST | SWP_NOSIZE | SWP_NOMOVE
                user32.SetForegroundWindow(hwnd)
        finally:
            if attached:
                user32.AttachThreadInput(cur_tid, fg_tid, False)
        time.sleep(0.15)
        return True, title
    except Exception as e:
        logger.debug("_focus_chrome_window failed: %s", e)
        return False, title


def _paste_text(text: str) -> None:
    """Paste text into focused field instantly using clipboard (supports Unicode/URLs)."""
    try:
        import pyperclip
        pyperclip.copy(text)
        pyautogui.hotkey("ctrl", "v")
    except Exception:
        pyautogui.write(text, interval=0.01)


def _launch_visible(target: str, args: str = "") -> None:
    """Launch a visible GUI application or URL in the foreground on Windows."""
    import ctypes
    ret = ctypes.windll.shell32.ShellExecuteW(None, "open", target, args or None, None, 1)  # SW_SHOWNORMAL=1
    if ret <= 32:
        cmd = [target, args] if args else [target]
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 1
        subprocess.Popen(cmd, startupinfo=si, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)


def desktop_open_in_chrome(url: str, new_tab: bool = False, **kwargs) -> dict:
    """Open a URL or site shortcut visibly in main Google Chrome."""
    target = _normalize_url(url)
    low = url.lower().strip()
    _chrome_session["last_site"] = low if low in {"youtube", "gmail", "whatsapp", "github", "google", "swiggy", "zomato", "spotify", "chatgpt", "irctc"} else None
    _chrome_session["last_url"] = target

    if not new_tab and _chrome_session["last_site"]:
        focused, win_title = _focus_chrome_window(_chrome_session["last_site"])
        if focused and _chrome_session["last_site"] in win_title.lower():
            return {"success": True, "url": target, "browser": "chrome", "reused_existing": True}

    try:
        chrome = _find_chrome_exe()
        if chrome:
            _launch_visible(chrome, target)
            _chrome_session["opened_at"] = time.time()
            # ShellExecute can launch Chrome successfully while leaving the
            # caller's window in the foreground. Re-acquire the actual Chrome
            # HWND after startup so "open YouTube/Gmail" is visible now.
            hint = _chrome_session["last_site"]
            focused, title = (False, "")
            for _ in range(12):
                time.sleep(0.15)
                focused, title = _focus_chrome_window(hint)
                if focused:
                    break
            return {"success": True, "url": target, "browser": "chrome", "reused_existing": False, "focused": focused, "window": title}
        os.startfile(target)
        _chrome_session["opened_at"] = time.time()
        return {"success": True, "url": target, "browser": "default", "reused_existing": False, "focused": False}
    except Exception as e:
        logger.error("desktop_open_in_chrome failed: %s", e)
        return {"success": False, "error": str(e), "url": target}


def _cache_youtube_results_async(query: str) -> None:
    """Populate working memory with top YouTube watch URLs in background (0ms search latency)."""
    import threading
    from urllib.parse import quote_plus

    def _worker():
        try:
            import httpx
            from daner.memory.working import working_memory

            url = f"https://www.youtube.com/results?search_query={quote_plus(query)}"
            resp = httpx.get(
                url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
                timeout=3.5,
                follow_redirects=True,
            )
            ids: list[str] = []
            for m in re.finditer(r'"videoId":"([a-zA-Z0-9_-]{11})"', resp.text):
                vid = m.group(1)
                if vid not in ids:
                    ids.append(vid)
                if len(ids) >= 5:
                    break
            if ids:
                items = [
                    {"title": f"{query} #{i + 1}", "url": f"https://www.youtube.com/watch?v={vid}"}
                    for i, vid in enumerate(ids)
                ]
                working_memory.set_search_results(items, query=query, site="youtube")
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


def desktop_chrome_search(query: str, site: str | None = None, **kwargs) -> dict:
    """Search inside the currently open Chrome tab (e.g., YouTube or Google) without opening duplicate tabs."""
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui required for active Chrome search."}

    hint = site or _chrome_session.get("last_site")
    focused, win_title = _focus_chrome_window(hint)
    if not focused and (time.time() - float(_chrome_session.get("opened_at") or 0.0)) < 3.5:
        for _ in range(9):
            time.sleep(0.2)
            focused, win_title = _focus_chrome_window(hint)
            if focused:
                break
    if not focused:
        # Chrome isn't open yet: open directly once
        from urllib.parse import quote_plus
        is_yt = site == "youtube" or hint == "youtube"
        if is_yt:
            _cache_youtube_results_async(query)
        url = (
            f"https://www.youtube.com/results?search_query={quote_plus(query)}"
            if is_yt
            else f"https://www.google.com/search?q={quote_plus(query)}"
        )
        return desktop_open_in_chrome(url)

    try:
        on_youtube = "youtube" in win_title.lower() or site == "youtube" or hint == "youtube"
        if on_youtube:
            _cache_youtube_results_async(query)
        if on_youtube and "youtube" in win_title.lower():
            # Use YouTube's built-in '/' shortcut to search inside the exact same YouTube tab
            pyautogui.press("escape")
            time.sleep(0.08)
            pyautogui.press("/")
            time.sleep(0.15)
            pyautogui.hotkey("ctrl", "a")
            _paste_text(query)
            pyautogui.press("enter")
            _chrome_session["last_site"] = "youtube"
            return {"success": True, "query": query, "site": "youtube", "same_tab": True}

        # Navigate same active Chrome tab via Ctrl+L
        from urllib.parse import quote_plus
        target_url = (
            f"https://www.youtube.com/results?search_query={quote_plus(query)}"
            if on_youtube
            else f"https://www.google.com/search?q={quote_plus(query)}"
        )
        pyautogui.hotkey("ctrl", "l")
        time.sleep(0.12)
        _paste_text(target_url)
        pyautogui.press("enter")
        return {"success": True, "query": query, "url": target_url, "same_tab": True}
    except Exception as e:
        logger.error("desktop_chrome_search failed: %s", e)
        return {"success": False, "error": str(e)}


def desktop_chrome_navigate_same_tab(url: str, **kwargs) -> dict:
    """Navigate the already-open Chrome tab to a new URL without opening a second tab."""
    target = _normalize_url(url)
    if HAS_PYAUTOGUI:
        focused, _ = _focus_chrome_window()
        if focused:
            try:
                pyautogui.hotkey("ctrl", "l")
                time.sleep(0.1)
                _paste_text(target)
                pyautogui.press("enter")
                _chrome_session["last_url"] = target
                return {"success": True, "url": target, "same_tab": True}
            except Exception as e:
                logger.debug("desktop_chrome_navigate_same_tab failed: %s", e)
    return desktop_open_in_chrome(target)


def desktop_chrome_action(action: str, **kwargs) -> dict:
    """Perform an action inside the active Chrome window (back, forward, refresh, close_tab, next_tab, prev_tab, scroll_down, scroll_up, fullscreen, play_pause)."""
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui required for Chrome controls."}
    focused, win_title = _focus_chrome_window(_chrome_session.get("last_site"))
    if not focused:
        return {"success": False, "error": "No active Google Chrome window found."}
    act = action.lower().strip()
    try:
        if act == "back":
            pyautogui.hotkey("alt", "left")
        elif act == "forward":
            pyautogui.hotkey("alt", "right")
        elif act == "refresh":
            pyautogui.press("f5")
        elif act == "close_tab":
            pyautogui.hotkey("ctrl", "w")
        elif act == "new_tab":
            pyautogui.hotkey("ctrl", "t")
        elif act == "next_tab":
            pyautogui.hotkey("ctrl", "tab")
        elif act == "prev_tab":
            pyautogui.hotkey("ctrl", "shift", "tab")
        elif act == "scroll_down":
            pyautogui.scroll(-500)
        elif act == "scroll_up":
            pyautogui.scroll(500)
        elif act == "fullscreen":
            pyautogui.press("f")
        elif act == "play_pause":
            pyautogui.press("k")
        else:
            return {"success": False, "error": f"Unknown Chrome action: {action}"}
        return {"success": True, "action": act, "window": win_title}
    except Exception as e:
        return {"success": False, "error": str(e)}


def desktop_play_youtube(query: str, **kwargs) -> dict:
    """Search YouTube and play the top matching video in the SAME Chrome tab if YouTube is open."""
    from urllib.parse import quote_plus
    q = query.strip()
    search_url = f"https://www.youtube.com/results?search_query={quote_plus(q)}"
    target_url = search_url
    try:
        import httpx
        resp = httpx.get(
            search_url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            timeout=5.0,
            follow_redirects=True,
        )
        m = re.search(r'"videoId":"([a-zA-Z0-9_-]{11})"', resp.text)
        if m:
            target_url = f"https://www.youtube.com/watch?v={m.group(1)}"
    except Exception:
        pass

    _chrome_session["last_site"] = "youtube"
    _chrome_session["last_url"] = target_url
    focused, win_title = _focus_chrome_window("youtube")
    if not focused and (time.time() - float(_chrome_session.get("opened_at") or 0.0)) < 3.5:
        for _ in range(9):
            time.sleep(0.2)
            focused, win_title = _focus_chrome_window("youtube")
            if focused:
                break
    if focused and "youtube" in win_title.lower():
        opened = desktop_chrome_navigate_same_tab(target_url)
    else:
        opened = desktop_open_in_chrome(target_url, new_tab=True)
    return {**opened, "query": q, "video_url": target_url}


def desktop_open_app(app_name: str, **kwargs) -> dict:
    exe = _resolve_app(app_name)
    if not exe:
        return {"success": False, "error": f"App '{app_name}' not in authorized list."}
    try:
        if exe.lower() == "chrome.exe":
            chrome = _find_chrome_exe()
            if chrome:
                _launch_visible(chrome)
                return {"success": True, "app_name": app_name}
        if exe.lower() == "code.exe":
            code_path = shutil.which("code") or shutil.which("code.cmd")
            if code_path:
                _launch_visible(code_path)
                return {"success": True, "app_name": app_name}
        _launch_visible(exe)
        return {"success": True, "app_name": app_name}
    except Exception as e:
        logger.error("desktop_open_app failed: %s", e)
        return {"success": False, "error": str(e), "app_name": app_name}


def desktop_close_app(app_name: str, **kwargs) -> dict:
    if not HAS_PSUTIL:
        return {"success": False, "error": "psutil required for app termination."}
    try:
        for proc in psutil.process_iter(["name"]):
            if proc.info["name"] and app_name.lower() in proc.info["name"].lower():
                proc.terminate()
        return {"success": True, "app_name": app_name}
    except Exception as e:
        logger.error("desktop_close_app failed: %s", e)
        return {"success": False, "error": str(e), "app_name": app_name}


def desktop_list_apps(**kwargs) -> dict:
    if not HAS_PSUTIL:
        return {"applications": [], "error": "psutil not installed."}
    try:
        apps = []
        for proc in psutil.process_iter(["name"]):
            name = proc.info["name"]
            if name and name not in apps:
                apps.append(name)
        return {"applications": sorted(apps)[:50]}
    except Exception as e:
        logger.error("desktop_list_apps failed: %s", e)
        return {"applications": [], "error": str(e)}


def desktop_get_system_info(**kwargs) -> dict:
    if not HAS_PSUTIL:
        return {"info": {}, "error": "psutil not installed."}
    try:
        import psutil
        mem = psutil.virtual_memory()
        disk = psutil.disk_usage("C:\\")
        cpu = psutil.cpu_percent(interval=0.1)
        batt = psutil.sensors_battery()
        info = {
            "cpu_percent": cpu,
            "memory_total_gb": round(mem.total / (1024**3), 2),
            "memory_available_gb": round(mem.available / (1024**3), 2),
            "disk_total_gb": round(disk.total / (1024**3), 2),
            "disk_free_gb": round(disk.free / (1024**3), 2),
            "battery_percent": batt.percent if batt else None,
            "battery_charging": batt.power_plugged if batt else None,
            "gpu": _get_gpu_info(),
        }
        return {"info": info}
    except Exception as e:
        logger.error("desktop_get_system_info failed: %s", e)
        return {"info": {}, "error": str(e)}


def _get_gpu_info() -> dict | None:
    """Query NVIDIA GPU usage via nvidia-smi when available."""
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=1.5,
        )
        if res.returncode == 0 and res.stdout.strip():
            parts = [p.strip() for p in res.stdout.strip().splitlines()[0].split(",")]
            if len(parts) >= 4:
                return {
                    "name": parts[0],
                    "utilization_percent": float(parts[1]),
                    "memory_used_mb": float(parts[2]),
                    "memory_total_mb": float(parts[3]),
                }
    except Exception:
        pass
    return None


def _press_vk(vk_code: int) -> None:
    """Send a Windows virtual-key press via user32.keybd_event."""
    import ctypes
    user32 = ctypes.windll.user32
    user32.keybd_event(vk_code, 0, 0, 0)
    user32.keybd_event(vk_code, 0, 2, 0)  # KEYEVENTF_KEYUP


def desktop_set_volume(level: int, **kwargs) -> dict:
    level = max(0, min(100, int(level)))
    # Try pycaw first for exact master volume level
    try:
        from ctypes import cast, POINTER
        from comtypes import CLSCTX_ALL
        from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume

        devices = AudioUtilities.GetSpeakers()
        interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
        volume = cast(interface, POINTER(IAudioEndpointVolume))
        volume.SetMasterVolumeLevelScalar(level / 100.0, None)
        return {"success": True, "level": level, "method": "pycaw"}
    except Exception:
        pass

    # Fallback: step Windows volume using VK_VOLUME_DOWN / VK_VOLUME_UP (50 steps from 0)
    try:
        for _ in range(50):
            _press_vk(0xAE)  # VK_VOLUME_DOWN
        for _ in range(round(level / 2)):
            _press_vk(0xAF)  # VK_VOLUME_UP
        return {"success": True, "level": level, "method": "vk_steps"}
    except Exception as e:
        return {"success": False, "error": str(e), "level": level}


def desktop_set_brightness(level: int, **kwargs) -> dict:
    level = max(0, min(100, int(level)))
    try:
        import screen_brightness_control as sbc
        sbc.set_brightness(level)
        return {"success": True, "level": level, "method": "sbc"}
    except Exception:
        pass

    try:
        ps_cmd = f"(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, {level})"
        proc = subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], capture_output=True, text=True, timeout=5)
        if proc.returncode == 0:
            return {"success": True, "level": level, "method": "wmi"}
        return {"success": False, "error": proc.stderr.strip() or "Brightness control unsupported on this display.", "level": level}
    except Exception as e:
        return {"success": False, "error": str(e), "level": level}


def desktop_media_control(action: str, **kwargs) -> dict:
    vk_map = {
        "play_pause": 0xB3,  # VK_MEDIA_PLAY_PAUSE
        "pause": 0xB3,
        "play": 0xB3,
        "next": 0xB0,        # VK_MEDIA_NEXT_TRACK
        "previous": 0xB1,    # VK_MEDIA_PREV_TRACK
        "stop": 0xB2,        # VK_MEDIA_STOP
        "mute": 0xAD,        # VK_VOLUME_MUTE
    }
    key = action.lower().strip()
    if key not in vk_map:
        return {"success": False, "error": f"Unknown media action '{action}'. Use: {list(vk_map.keys())}"}
    try:
        _press_vk(vk_map[key])
        return {"success": True, "action": key}
    except Exception as e:
        return {"success": False, "error": str(e), "action": key}


def desktop_power_action(action: str, confirmed: bool = False, **kwargs) -> dict:
    if not confirmed:
        return {"success": False, "error": "Power action requires confirmed=true after user approval."}
    act = action.lower().strip()
    try:
        if act == "lock":
            import ctypes
            ctypes.windll.user32.LockWorkStation()
            return {"success": True, "action": "lock"}
        if act == "shutdown":
            subprocess.Popen(["shutdown", "/s", "/t", "5"])
            return {"success": True, "action": "shutdown"}
        if act == "restart":
            subprocess.Popen(["shutdown", "/r", "/t", "5"])
            return {"success": True, "action": "restart"}
        return {"success": False, "error": f"Unsupported power action: {action}"}
    except Exception as e:
        return {"success": False, "error": str(e), "action": act}


def desktop_bluetooth(enable: bool = True, **kwargs) -> dict:
    try:
        os.startfile("ms-settings:bluetooth")
        return {"success": True, "opened_settings": True, "requested_enable": enable}
    except Exception as e:
        return {"success": False, "error": str(e)}


def desktop_type_text(text: str, interval: float = 0.01, **kwargs) -> dict:
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui required for keyboard typing."}
    try:
        # pyautogui.write handles ordinary keyboard characters but not newline
        # consistently on Windows. Type line-by-line so generated documents can
        # be inserted into Notepad, Word, browsers, and other focused apps.
        lines = str(text).splitlines()
        for index, line in enumerate(lines):
            if line:
                pyautogui.write(line, interval=interval)
            if index < len(lines) - 1:
                pyautogui.press("enter")
        return {"success": True, "characters_typed": len(text)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def desktop_visible_write_file(file_path: str, content: str, editor: str = "auto", save: bool = False, **kwargs) -> dict:
    """Open a visible editor, type content slowly, and optionally save it."""
    err = _reject_unauthorized(file_path)
    if err:
        return err
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui is required for visible document typing."}
    target = resolve_user_path(file_path)
    requested_editor = (editor or "auto").lower()
    use_word = requested_editor in {"word", "winword"} or (
        requested_editor == "auto" and target.suffix.lower() == ".docx"
    )
    if use_word and target.suffix.lower() != ".docx":
        return {"success": False, "error": "Word visible typing requires a .docx destination."}
    if not use_word and target.suffix.lower() not in {".txt", ".md", ".rtf"}:
        return {"success": False, "error": "Visible typing supports .txt, .md, .rtf, or .docx with Word."}
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        # Launch a real visible editor so the user can observe every keystroke.
        app = "winword.exe" if use_word else "notepad.exe"
        try:
            subprocess.Popen([app, str(target)] if save else [app])
        except FileNotFoundError:
            return {"success": False, "error": f"{app} is not installed or is not available on PATH."}
        time.sleep(2.5 if use_word else 1.5)
        pyautogui.hotkey("ctrl", "a")
        lines = str(content).splitlines()
        for index, line in enumerate(lines):
            if line:
                pyautogui.write(line, interval=0.035)
            if index < len(lines) - 1:
                pyautogui.press("enter")
        if not save:
            return {"success": True, "visible": True, "editor": "word" if use_word else "notepad", "content_typed": True, "saved": False, "message": "Content typed and left open for the user to review and save."}
        pyautogui.hotkey("ctrl", "s")
        time.sleep(1.0)
        if not target.exists():
            # New files show a Save As dialog after Ctrl+S.
            pyautogui.write(str(target), interval=0.003)
            pyautogui.press("enter")
            time.sleep(1.2)
            if target.exists():
                # Handle a possible overwrite confirmation without guessing
                # that the save succeeded.
                pyautogui.press("left")
                pyautogui.press("enter")
                time.sleep(0.5)
        if not target.exists() or target.stat().st_size == 0:
            return {"success": False, "error": f"The editor did not create a non-empty saved file: {target}"}
        marker = str(content).splitlines()[0].encode("utf-8")
        if use_word:
            with zipfile.ZipFile(target) as package:
                saved_bytes = package.read("word/document.xml")
            content_verified = marker in saved_bytes
        else:
            content_verified = marker in target.read_bytes()
        if not content_verified:
            return {"success": False, "error": f"The editor saved {target}, but the letter content could not be verified."}
        return {"success": True, "path": str(target), "bytes_written": target.stat().st_size, "visible": True, "editor": "word" if use_word else "notepad", "content_verified": True}
    except Exception as e:
        logger.error("desktop_visible_write_file failed: %s", e)
        return {"success": False, "error": str(e), "path": str(target)}


def desktop_hotkey(keys: list[str], **kwargs) -> dict:
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui required for hotkeys."}
    try:
        pyautogui.hotkey(*keys)
        return {"success": True, "keys": keys}
    except Exception as e:
        return {"success": False, "error": str(e)}


def desktop_click(x: int | None = None, y: int | None = None, button: str = "left", clicks: int = 1, **kwargs) -> dict:
    if not HAS_PYAUTOGUI:
        return {"success": False, "error": "pyautogui required for mouse clicks."}
    try:
        if x is not None and y is not None:
            pyautogui.click(x=x, y=y, clicks=clicks, button=button)
        else:
            pyautogui.click(clicks=clicks, button=button)
        return {"success": True, "x": x, "y": y, "button": button}
    except Exception as e:
        return {"success": False, "error": str(e)}


def desktop_create_folder(path: str, **kwargs) -> dict:
    if not _is_authorized_path(path):
        return {"success": False, "error": f"Path not in authorized directories: {path}"}
    try:
        resolved = resolve_user_path(path)
        resolved.mkdir(parents=True, exist_ok=True)
        return {"success": True, "path": str(resolved)}
    except Exception as e:
        logger.error("desktop_create_folder failed: %s", e)
        return {"success": False, "error": str(e), "path": path}


def desktop_open_file(file_path: str, **kwargs) -> dict:
    if not _is_authorized_path(file_path):
        return {"success": False, "error": f"Path not authorized: {file_path}"}
    try:
        resolved = resolve_user_path(file_path)
        os.startfile(str(resolved))
        return {"success": True, "file_path": str(resolved)}
    except Exception as e:
        logger.error("desktop_open_file failed: %s", e)
        return {"success": False, "error": str(e), "file_path": file_path}


def desktop_read_file(file_path: str, max_chars: int = 100000, **kwargs) -> dict:
    if not _is_authorized_path(file_path):
        return {"content": "", "error": f"Path not authorized: {file_path}"}
    try:
        p = resolve_user_path(file_path)
        if not p.exists():
            return {"content": "", "error": f"File not found: {file_path}"}
        content = p.read_text(encoding="utf-8", errors="replace")[:max_chars]
        return {"content": content, "size_bytes": p.stat().st_size}
    except Exception as e:
        logger.error("desktop_read_file failed: %s", e)
        return {"content": "", "error": str(e), "size_bytes": 0}


def desktop_write_file(file_path: str, content: str, **kwargs) -> dict:
    if not _is_authorized_path(file_path):
        return {"success": False, "error": f"Path not authorized: {file_path}"}
    try:
        p = resolve_user_path(file_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        return {"success": True, "path": str(p), "bytes_written": len(content.encode("utf-8"))}
    except Exception as e:
        logger.error("desktop_write_file failed: %s", e)
        return {"success": False, "error": str(e), "bytes_written": 0}


def desktop_delete_file(file_path: str, confirmed: bool = False, **kwargs) -> dict:
    if not confirmed:
        return {"success": False, "error": "File deletion requires confirmed=true."}
    if not _is_authorized_path(file_path):
        return {"success": False, "error": f"Path not authorized: {file_path}"}
    try:
        p = resolve_user_path(file_path)
        if p.exists():
            p.unlink()
        return {"success": True, "file_path": str(p)}
    except Exception as e:
        logger.error("desktop_delete_file failed: %s", e)
        return {"success": False, "error": str(e), "file_path": file_path}


def desktop_take_screenshot(full_screen: bool = True, **kwargs) -> dict:
    if not HAS_PIL:
        return {"success": False, "error": "Pillow required for screenshots."}
    try:
        import base64
        import io
        img = ImageGrab.grab(all_screens=full_screen)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
        path = str(Path.home() / "Desktop" / f"daner_screenshot_{os.getpid()}.png")
        img.save(path)
        return {"screenshot_base64": b64, "path": path}
    except Exception as e:
        logger.error("desktop_take_screenshot failed: %s", e)
        return {"success": False, "error": str(e)}


def desktop_switch_window(window_title: str, **kwargs) -> dict:
    if not HAS_PYWINAUTO:
        return {"success": False, "error": "pywinauto required for window switching."}
    try:
        app = Application().connect(title_re=window_title)
        window = app.window(title_re=window_title)
        window.set_focus()
        return {"success": True, "window": window_title}
    except Exception as e:
        logger.error("desktop_switch_window failed: %s", e)
        return {"success": False, "error": str(e), "window": window_title}


DESKTOP_TOOLS = {
    "desktop.open_in_chrome": desktop_open_in_chrome,
    "desktop.chrome_search": desktop_chrome_search,
    "desktop.chrome_navigate_same_tab": desktop_chrome_navigate_same_tab,
    "desktop.chrome_action": desktop_chrome_action,
    "desktop.play_youtube": desktop_play_youtube,
    "desktop.open_app": desktop_open_app,
    "desktop.close_app": desktop_close_app,
    "desktop.list_apps": desktop_list_apps,
    "desktop.get_system_info": desktop_get_system_info,
    "desktop.set_volume": desktop_set_volume,
    "desktop.set_brightness": desktop_set_brightness,
    "desktop.media_control": desktop_media_control,
    "desktop.power_action": desktop_power_action,
    "desktop.bluetooth": desktop_bluetooth,
    "desktop.type_text": desktop_type_text,
    "desktop.visible_write_file": desktop_visible_write_file,
    "desktop.hotkey": desktop_hotkey,
    "desktop.click": desktop_click,
    "desktop.create_folder": desktop_create_folder,
    "desktop.open_file": desktop_open_file,
    "desktop.read_file": desktop_read_file,
    "desktop.write_file": desktop_write_file,
    "desktop.delete_file": desktop_delete_file,
    "desktop.take_screenshot": desktop_take_screenshot,
    "desktop.switch_window": desktop_switch_window,
}
