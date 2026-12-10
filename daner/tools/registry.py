"""
DANER Tool Registry - Adapted from JARVIS (MIT License)
Windows-compatible tool schemas and registry for OMNITRIX platform.
Each tool declares: id, description, input schema, output schema, platform,
required permissions, risk level, timeout, idempotency, verification method.
"""
import logging
from typing import Any

from daner.security.permissions import get_tool_permission, is_side_effect_free

logger = logging.getLogger("daner.tools.registry")

# Tool metadata: id -> {description, input_schema, output_schema, platform,
#                      permissions, risk_level, timeout, idempotent, verifies}
TOOL_METADATA: dict[str, dict] = {
    # Browser automation
    "browser.open_url": {
        "description": "Open a URL in the automated browser.",
        "input_schema": {"type": "object", "properties": {"url": {"type": "string"}}, "required": ["url"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "page_title": {"type": "string"}, "url": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.open_url"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "page_load",
    },
    "browser.navigate": {
        "description": "Navigate to a specific page or path.",
        "input_schema": {"type": "object", "properties": {"url": {"type": "string"}}, "required": ["url"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "url": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.navigate"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "url_change",
    },
    "browser.click": {
        "description": "Click an element identified by accessible name, role, or visible text.",
        "input_schema": {"type": "object", "properties": {"selector": {"type": "string"}, "selector_type": {"type": "string", "enum": ["accessible_name", "role", "visible_text", "css", "xpath"]}, "frame": {"type": "string"}}, "required": ["selector", "selector_type"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "element": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.click"],
        "risk_level": "medium", "timeout": 15, "idempotent": False, "verifies": "element_interaction",
    },
    "browser.type": {
        "description": "Type text into a focused input field.",
        "input_schema": {"type": "object", "properties": {"selector": {"type": "string"}, "text": {"type": "string"}, "clear_first": {"type": "boolean"}}, "required": ["selector", "text"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "characters_typed": {"type": "integer"}}},
        "platform": ["windows", "web"], "permissions": ["browser.type"],
        "risk_level": "high", "timeout": 15, "idempotent": False, "verifies": "input_value",
    },
    "browser.read_page": {
        "description": "Read visible text content from the current page.",
        "input_schema": {"type": "object", "properties": {"max_chars": {"type": "integer", "default": 10000}}},
        "output_schema": {"type": "object", "properties": {"content": {"type": "string"}, "url": {"type": "string"}, "title": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.read_page"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "content_retrieved",
    },
    "browser.screenshot": {
        "description": "Take a screenshot of the current browser view.",
        "input_schema": {"type": "object", "properties": {"full_page": {"type": "boolean", "default": False}}},
        "output_schema": {"type": "object", "properties": {"screenshot_base64": {"type": "string"}, "path": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.screenshot"],
        "risk_level": "medium", "timeout": 15, "idempotent": True, "verifies": "image_captured",
    },
    "browser.switch_tab": {
        "description": "Switch to a browser tab by index or title.",
        "input_schema": {"type": "object", "properties": {"identifier": {"type": "string"}, "by": {"type": "string", "enum": ["index", "title"], "default": "index"}}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "tab_title": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.switch_tab"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "tab_switch",
    },
    "browser.close": {
        "description": "Close the browser instance.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows", "web"], "permissions": ["browser.close"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "browser_closed",
    },
    "browser.fill_form": {
        "description": "Fill form fields on a page.",
        "input_schema": {"type": "object", "properties": {"fields": {"type": "object"}, "submit": {"type": "boolean", "default": False}}, "required": ["fields"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "fields_filled": {"type": "integer"}}},
        "platform": ["windows", "web"], "permissions": ["browser.fill_form"],
        "risk_level": "high", "timeout": 30, "idempotent": False, "verifies": "form_completion",
    },
    "browser.scroll": {
        "description": "Scroll the page down or up.",
        "input_schema": {"type": "object", "properties": {"direction": {"type": "string", "enum": ["down", "up"]}, "amount": {"type": "integer", "default": 5}}, "required": ["direction"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows", "web"], "permissions": ["browser.scroll"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "scroll_position",
    },
    "browser.upload_file": {
        "description": "Upload a user-approved file to a file input.",
        "input_schema": {"type": "object", "properties": {"selector": {"type": "string"}, "file_path": {"type": "string"}}, "required": ["selector", "file_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "filename": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.upload_file"],
        "risk_level": "high", "timeout": 30, "idempotent": False, "verifies": "file_uploaded",
    },
    "browser.download": {
        "description": "Download a file from a URL.",
        "input_schema": {"type": "object", "properties": {"url": {"type": "string"}, "save_path": {"type": "string"}}, "required": ["url"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "saved_path": {"type": "string"}, "size_bytes": {"type": "integer"}}},
        "platform": ["windows", "web"], "permissions": ["browser.download"],
        "risk_level": "high", "timeout": 60, "idempotent": True, "verifies": "file_downloaded",
    },
    "browser.list_tabs": {
        "description": "List all open browser tabs.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"tabs": {"type": "array"}}},
        "platform": ["windows", "web"], "permissions": ["browser.list_tabs"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "tabs_listed",
    },
    "browser.close_tab": {
        "description": "Close a specific browser tab by index or title.",
        "input_schema": {"type": "object", "properties": {"identifier": {"type": "string"}, "by": {"type": "string", "enum": ["index", "title"], "default": "index"}}, "required": ["identifier"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows", "web"], "permissions": ["browser.close_tab"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "tab_closed",
    },
    "browser.search_web": {
        "description": "Search Google, DuckDuckGo, YouTube, or GitHub and return page content.",
        "input_schema": {"type": "object", "properties": {"query": {"type": "string"}, "engine": {"type": "string", "enum": ["duckduckgo", "google", "youtube", "github"], "default": "duckduckgo"}}, "required": ["query"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "url": {"type": "string"}, "content": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.search_web"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "search_completed",
    },
    "browser.extract_links": {
        "description": "Extract links from the current browser page.",
        "input_schema": {"type": "object", "properties": {"max_links": {"type": "integer", "default": 40}}},
        "output_schema": {"type": "object", "properties": {"links": {"type": "array"}}},
        "platform": ["windows", "web"], "permissions": ["browser.extract_links"],
        "risk_level": "low", "timeout": 15, "idempotent": True, "verifies": "links_extracted",
    },
    "browser.execute_js": {
        "description": "Execute JavaScript in the page context.",
        "input_schema": {"type": "object", "properties": {"script": {"type": "string"}}, "required": ["script"]},
        "output_schema": {"type": "object", "properties": {"result": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["browser.execute_js"],
        "risk_level": "high", "timeout": 15, "idempotent": True, "verifies": "script_executed",
    },

    # Desktop automation (Windows)
    "desktop.open_in_chrome": {
        "description": "Open a URL or site name (YouTube, Gmail, WhatsApp, GitHub, Swiggy, Google, etc.) in main Google Chrome (reuses existing matching window if open).",
        "input_schema": {"type": "object", "properties": {"url": {"type": "string"}, "new_tab": {"type": "boolean", "default": False}}, "required": ["url"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "url": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.open_in_chrome"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "url_opened",
    },
    "desktop.chrome_search": {
        "description": "Search inside the currently open Chrome tab (e.g. YouTube or Google) without opening a duplicate tab.",
        "input_schema": {"type": "object", "properties": {"query": {"type": "string"}, "site": {"type": "string"}}, "required": ["query"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "same_tab": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.chrome_search"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "search_executed",
    },
    "desktop.chrome_navigate_same_tab": {
        "description": "Navigate the currently focused Chrome tab to a URL without opening a second tab.",
        "input_schema": {"type": "object", "properties": {"url": {"type": "string"}}, "required": ["url"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.chrome_navigate_same_tab"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "navigated",
    },
    "desktop.chrome_action": {
        "description": "Control the active Chrome window/tab (back, forward, refresh, close_tab, new_tab, next_tab, prev_tab, scroll_down, scroll_up, fullscreen, play_pause).",
        "input_schema": {"type": "object", "properties": {"action": {"type": "string", "enum": ["back", "forward", "refresh", "close_tab", "new_tab", "next_tab", "prev_tab", "scroll_down", "scroll_up", "fullscreen", "play_pause"]}}, "required": ["action"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.chrome_action"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "chrome_controlled",
    },
    "desktop.play_youtube": {
        "description": "Search YouTube and open the top matching video directly in the user's main Google Chrome browser.",
        "input_schema": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "video_url": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.play_youtube"],
        "risk_level": "low", "timeout": 15, "idempotent": True, "verifies": "youtube_opened",
    },
    "desktop.open_app": {
        "description": "Open a Windows application by name.",
        "input_schema": {"type": "object", "properties": {"app_name": {"type": "string"}}, "required": ["app_name"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "app_name": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.open_app"],
        "risk_level": "medium", "timeout": 15, "idempotent": True, "verifies": "process_started",
    },
    "desktop.close_app": {
        "description": "Close a running Windows application.",
        "input_schema": {"type": "object", "properties": {"app_name": {"type": "string"}}, "required": ["app_name"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "app_name": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.close_app"],
        "risk_level": "high", "timeout": 15, "idempotent": True, "verifies": "process_terminated",
    },
    "desktop.list_apps": {
        "description": "List running Windows applications.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"applications": {"type": "array", "items": {"type": "string"}}}},
        "platform": ["windows"], "permissions": ["desktop.list_apps"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "list_retrieved",
    },
    "desktop.get_system_info": {
        "description": "Get Windows system information (CPU, memory, disk, battery).",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"info": {"type": "object"}}},
        "platform": ["windows"], "permissions": ["desktop.get_system_info"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "info_retrieved",
    },
    "desktop.set_volume": {
        "description": "Set system audio volume (0-100).",
        "input_schema": {"type": "object", "properties": {"level": {"type": "integer", "minimum": 0, "maximum": 100}}, "required": ["level"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "level": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["desktop.set_volume"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "volume_changed",
    },
    "desktop.set_brightness": {
        "description": "Set screen brightness (0-100).",
        "input_schema": {"type": "object", "properties": {"level": {"type": "integer", "minimum": 0, "maximum": 100}}, "required": ["level"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "level": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["desktop.set_brightness"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "brightness_changed",
    },
    "desktop.media_control": {
        "description": "Control media playback (play_pause, next, previous, stop, mute).",
        "input_schema": {"type": "object", "properties": {"action": {"type": "string", "enum": ["play_pause", "next", "previous", "stop", "mute"]}}, "required": ["action"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.media_control"],
        "risk_level": "low", "timeout": 5, "idempotent": False, "verifies": "media_controlled",
    },
    "desktop.power_action": {
        "description": "Lock, shut down, or restart the computer (requires confirmation).",
        "input_schema": {"type": "object", "properties": {"action": {"type": "string", "enum": ["lock", "shutdown", "restart"]}, "confirmed": {"type": "boolean"}}, "required": ["action"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.power_action"],
        "risk_level": "critical", "timeout": 10, "idempotent": False, "verifies": "power_action",
    },
    "desktop.bluetooth": {
        "description": "Open Windows Bluetooth settings to enable or disable Bluetooth.",
        "input_schema": {"type": "object", "properties": {"enable": {"type": "boolean", "default": True}}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.bluetooth"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "bluetooth_settings",
    },
    "desktop.type_text": {
        "description": "Type or paste complete text, including multiline content, into the currently focused desktop window such as Notepad, Word, a browser field, or another app.",
        "input_schema": {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.type_text"],
        "risk_level": "high", "timeout": 15, "idempotent": False, "verifies": "text_typed",
    },
    "desktop.visible_write_file": {
        "description": "Open a visible Notepad or Word window and type complete multiline content slowly while the user watches. Leave it open for review unless save is explicitly requested.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "content": {"type": "string"}, "editor": {"type": "string", "enum": ["auto", "notepad", "word"], "default": "auto"}, "save": {"type": "boolean", "default": False}}, "required": ["file_path", "content"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}, "bytes_written": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["desktop.visible_write_file"],
        "risk_level": "high", "timeout": 30, "idempotent": False, "verifies": "file_written visibly",
    },
    "desktop.hotkey": {
        "description": "Press a keyboard shortcut (e.g. ['ctrl', 'c']).",
        "input_schema": {"type": "object", "properties": {"keys": {"type": "array", "items": {"type": "string"}}}, "required": ["keys"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.hotkey"],
        "risk_level": "high", "timeout": 10, "idempotent": False, "verifies": "hotkey_pressed",
    },
    "desktop.click": {
        "description": "Click the mouse at optional (x, y) coordinates.",
        "input_schema": {"type": "object", "properties": {"x": {"type": "integer"}, "y": {"type": "integer"}, "button": {"type": "string", "default": "left"}, "clicks": {"type": "integer", "default": 1}}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["desktop.click"],
        "risk_level": "high", "timeout": 10, "idempotent": False, "verifies": "mouse_clicked",
    },
    "desktop.create_folder": {
        "description": "Create a folder in an authorized directory.",
        "input_schema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.create_folder"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "folder_exists",
    },
    "desktop.open_file": {
        "description": "Open a file with its default application.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "file_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.open_file"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "file_opened",
    },
    "desktop.read_file": {
        "description": "Read a text file from an authorized location.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "max_chars": {"type": "integer", "default": 100000}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"content": {"type": "string"}, "size_bytes": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["desktop.read_file"],
        "risk_level": "low", "timeout": 15, "idempotent": True, "verifies": "content_retrieved",
    },
    "desktop.write_file": {
        "description": "Write or replace complete text content in an authorized file. Use this to create, save, or update documents instead of only opening an editor.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "content": {"type": "string"}}, "required": ["file_path", "content"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "bytes_written": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["desktop.write_file"],
        "risk_level": "high", "timeout": 15, "idempotent": False, "verifies": "file_written",
    },
    "desktop.delete_file": {
        "description": "Delete a file (requires confirmation).",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "confirmed": {"type": "boolean"}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "file_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.delete_file"],
        "risk_level": "high", "timeout": 10, "idempotent": True, "verifies": "file_deleted",
    },
    "desktop.take_screenshot": {
        "description": "Take a screenshot of the desktop or active window.",
        "input_schema": {"type": "object", "properties": {"full_screen": {"type": "boolean", "default": True}}},
        "output_schema": {"type": "object", "properties": {"screenshot_base64": {"type": "string"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.take_screenshot"],
        "risk_level": "medium", "timeout": 15, "idempotent": True, "verifies": "image_captured",
    },
    "desktop.switch_window": {
        "description": "Switch to a different application window.",
        "input_schema": {"type": "object", "properties": {"window_title": {"type": "string"}}, "required": ["window_title"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "window": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["desktop.switch_window"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "window_focused",
    },

    # File operations
    "files.list_directory": {
        "description": "List files in an authorized directory.",
        "input_schema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]},
        "output_schema": {"type": "object", "properties": {"files": {"type": "array", "items": {"type": "string"}}}},
        "platform": ["windows"], "permissions": ["files.list_directory"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "directory_listed",
    },
    "files.read_file": {
        "description": "Read a text file.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "max_chars": {"type": "integer", "default": 100000}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"content": {"type": "string"}, "size_bytes": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["files.read_file"],
        "risk_level": "low", "timeout": 15, "idempotent": True, "verifies": "content_retrieved",
    },
    "files.write_file": {
        "description": "Write or replace complete text content in an authorized file. Use this to create, save, or update documents.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "content": {"type": "string"}}, "required": ["file_path", "content"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "bytes_written": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["files.write_file"],
        "risk_level": "high", "timeout": 15, "idempotent": False, "verifies": "file_written",
    },
    "files.search_files": {
        "description": "Search for files by name pattern.",
        "input_schema": {"type": "object", "properties": {"pattern": {"type": "string"}, "path": {"type": "string"}}, "required": ["pattern"]},
        "output_schema": {"type": "object", "properties": {"matches": {"type": "array", "items": {"type": "string"}}}},
        "platform": ["windows"], "permissions": ["files.search_files"],
        "risk_level": "low", "timeout": 15, "idempotent": True, "verifies": "search_completed",
    },
    "files.create_directory": {
        "description": "Create a directory.",
        "input_schema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.create_directory"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "directory_created",
    },
    "files.rename": {
        "description": "Rename a file or folder.",
        "input_schema": {"type": "object", "properties": {"source_path": {"type": "string"}, "new_name": {"type": "string"}}, "required": ["source_path", "new_name"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "new_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.rename"],
        "risk_level": "medium", "timeout": 10, "idempotent": False, "verifies": "file_renamed",
    },
    "files.copy": {
        "description": "Copy a file or folder to a destination.",
        "input_schema": {"type": "object", "properties": {"source_path": {"type": "string"}, "destination_path": {"type": "string"}}, "required": ["source_path", "destination_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "destination": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.copy"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "file_copied",
    },
    "files.move": {
        "description": "Move a file or folder to a destination.",
        "input_schema": {"type": "object", "properties": {"source_path": {"type": "string"}, "destination_path": {"type": "string"}}, "required": ["source_path", "destination_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "destination": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.move"],
        "risk_level": "medium", "timeout": 30, "idempotent": False, "verifies": "file_moved",
    },
    "files.organize_by_type": {
        "description": "Organize files in a directory into subfolders by file type.",
        "input_schema": {"type": "object", "properties": {"directory": {"type": "string"}}, "required": ["directory"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "moved_count": {"type": "integer"}}},
        "platform": ["windows"], "permissions": ["files.organize_by_type"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "directory_organized",
    },
    "files.compress_zip": {
        "description": "Compress a file or folder into a ZIP archive.",
        "input_schema": {"type": "object", "properties": {"source_path": {"type": "string"}, "output_zip": {"type": "string"}}, "required": ["source_path", "output_zip"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "zip_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.compress_zip"],
        "risk_level": "medium", "timeout": 60, "idempotent": True, "verifies": "zip_created",
    },
    "files.extract_zip": {
        "description": "Extract a ZIP archive into a target directory.",
        "input_schema": {"type": "object", "properties": {"zip_path": {"type": "string"}, "extract_to": {"type": "string"}}, "required": ["zip_path", "extract_to"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "extracted_to": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["files.extract_zip"],
        "risk_level": "medium", "timeout": 60, "idempotent": True, "verifies": "zip_extracted",
    },
    "files.find_duplicates": {
        "description": "Find duplicate files in a directory by content hash.",
        "input_schema": {"type": "object", "properties": {"directory": {"type": "string"}}, "required": ["directory"]},
        "output_schema": {"type": "object", "properties": {"duplicates": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["files.find_duplicates"],
        "risk_level": "low", "timeout": 30, "idempotent": True, "verifies": "duplicates_found",
    },
    "files.search_content": {
        "description": "Search inside text/code files for a keyword.",
        "input_schema": {"type": "object", "properties": {"directory": {"type": "string"}, "query": {"type": "string"}, "extensions": {"type": "array", "items": {"type": "string"}}}, "required": ["directory", "query"]},
        "output_schema": {"type": "object", "properties": {"matches": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["files.search_content"],
        "risk_level": "low", "timeout": 30, "idempotent": True, "verifies": "content_searched",
    },

    # Shell / Developer automation
    "shell.run": {
        "description": "Execute a shell command (git, pip, npm, python, java, tests) after confirmation.",
        "input_schema": {"type": "object", "properties": {"command": {"type": "string"}, "cwd": {"type": "string"}, "timeout": {"type": "integer", "default": 60}, "confirmed": {"type": "boolean"}}, "required": ["command"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "exit_code": {"type": "integer"}, "stdout": {"type": "string"}, "stderr": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["shell.run"],
        "risk_level": "high", "timeout": 120, "idempotent": False, "verifies": "command_completed",
    },

    # Office & PDF automation
    "office.create_word_doc": {
        "description": "Create a Word (.docx) document with title and sections.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "title": {"type": "string"}, "sections": {"type": "array", "items": {"type": "object", "properties": {"heading": {"type": "string"}, "body": {"type": "string"}}}}}, "required": ["file_path", "title", "sections"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.create_word_doc"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "doc_created",
    },
    "office.create_presentation": {
        "description": "Create a PowerPoint (.pptx) presentation.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "title": {"type": "string"}, "slides": {"type": "array", "items": {"type": "object", "properties": {"title": {"type": "string"}, "bullets": {"type": "array", "items": {"type": "string"}}}}}}, "required": ["file_path", "title", "slides"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.create_presentation"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "presentation_created",
    },
    "office.create_spreadsheet": {
        "description": "Create an Excel (.xlsx) spreadsheet from rows.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}}, "sheet_name": {"type": "string"}}, "required": ["file_path", "rows"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.create_spreadsheet"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "spreadsheet_created",
    },
    "office.read_pdf": {
        "description": "Extract text from a PDF file.",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "max_pages": {"type": "integer", "default": 20}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "text": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.read_pdf"],
        "risk_level": "low", "timeout": 30, "idempotent": True, "verifies": "pdf_read",
    },
    "office.merge_pdfs": {
        "description": "Merge multiple PDF files into one.",
        "input_schema": {"type": "object", "properties": {"input_paths": {"type": "array", "items": {"type": "string"}}, "output_path": {"type": "string"}}, "required": ["input_paths", "output_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "output_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.merge_pdfs"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "pdfs_merged",
    },
    "office.convert_docx_to_pdf": {
        "description": "Convert a Word (.docx) document to PDF.",
        "input_schema": {"type": "object", "properties": {"input_path": {"type": "string"}, "output_path": {"type": "string"}}, "required": ["input_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "output_path": {"type": "string"}}},
        "platform": ["windows"], "permissions": ["office.convert_docx_to_pdf"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "pdf_converted",
    },
    "office.print_document": {
        "description": "Send a document to the default Windows printer (requires confirmation).",
        "input_schema": {"type": "object", "properties": {"file_path": {"type": "string"}, "confirmed": {"type": "boolean"}}, "required": ["file_path"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["office.print_document"],
        "risk_level": "high", "timeout": 15, "idempotent": False, "verifies": "document_printed",
    },

    # Personal productivity & weather
    "productivity.add_task": {
        "description": "Add a task to the personal task list.",
        "input_schema": {"type": "object", "properties": {"title": {"type": "string"}, "due_date": {"type": "string"}}, "required": ["title"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["productivity.add_task"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "task_added",
    },
    "productivity.list_tasks": {
        "description": "List pending or completed tasks.",
        "input_schema": {"type": "object", "properties": {"status": {"type": "string", "default": "pending"}}},
        "output_schema": {"type": "object", "properties": {"tasks": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["productivity.list_tasks"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "tasks_listed",
    },
    "productivity.add_reminder": {
        "description": "Create a reminder for a specific time.",
        "input_schema": {"type": "object", "properties": {"title": {"type": "string"}, "remind_at": {"type": "string"}}, "required": ["title", "remind_at"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["productivity.add_reminder"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "reminder_added",
    },
    "productivity.set_timer": {
        "description": "Set a live countdown alarm/timer in seconds that beeps and pops up a Windows notification.",
        "input_schema": {"type": "object", "properties": {"seconds": {"type": "integer"}, "label": {"type": "string"}}, "required": ["seconds"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["productivity.set_timer"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "timer_started",
    },
    "productivity.list_reminders": {
        "description": "List saved reminders.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"reminders": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["productivity.list_reminders"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "reminders_listed",
    },
    "productivity.create_note": {
        "description": "Save a study or project note.",
        "input_schema": {"type": "object", "properties": {"title": {"type": "string"}, "content": {"type": "string"}}, "required": ["title", "content"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["productivity.create_note"],
        "risk_level": "low", "timeout": 10, "idempotent": False, "verifies": "note_saved",
    },
    "productivity.list_notes": {
        "description": "List saved notes.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"notes": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["productivity.list_notes"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "notes_listed",
    },
    "productivity.calendar_create": {
        "description": "Schedule a calendar event or meeting.",
        "input_schema": {"type": "object", "properties": {"summary": {"type": "string"}, "start_iso": {"type": "string"}, "end_iso": {"type": "string"}, "description": {"type": "string"}}, "required": ["summary", "start_iso", "end_iso"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["productivity.calendar_create"],
        "risk_level": "medium", "timeout": 10, "idempotent": False, "verifies": "event_created",
    },
    "productivity.calendar_list": {
        "description": "List upcoming calendar events.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"events": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["productivity.calendar_list"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "events_listed",
    },
    "productivity.get_weather": {
        "description": "Get current weather for a city.",
        "input_schema": {"type": "object", "properties": {"city": {"type": "string", "default": "Nellore"}}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "temp_c": {"type": "string"}, "condition": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["productivity.get_weather"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "weather_fetched",
    },

    # Email (Gmail)
    "email.connect": {
        "description": "Connect the user's Gmail account via browser OAuth2 sign-in or IMAP App Password.",
        "input_schema": {"type": "object", "properties": {"user_id": {"type": "string"}}},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "message": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["email.connect"],
        "risk_level": "medium", "timeout": 120, "idempotent": True, "verifies": "gmail_connected",
    },
    "email.read": {
        "description": "Read recent emails from Gmail.",
        "input_schema": {"type": "object", "properties": {"count": {"type": "integer", "default": 10}, "query": {"type": "string"}}},
        "output_schema": {"type": "object", "properties": {"emails": {"type": "array"}}},
        "platform": ["windows", "web"], "permissions": ["email.read"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "emails_retrieved",
    },
    "email.search": {
        "description": "Search Gmail by query.",
        "input_schema": {"type": "object", "properties": {"query": {"type": "string"}, "count": {"type": "integer", "default": 10}}, "required": ["query"]},
        "output_schema": {"type": "object", "properties": {"emails": {"type": "array"}}},
        "platform": ["windows", "web"], "permissions": ["email.search"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "search_completed",
    },
    "email.send": {
        "description": "Send an email via Gmail API (requires confirmation).",
        "input_schema": {"type": "object", "properties": {"to": {"type": "string"}, "subject": {"type": "string"}, "body": {"type": "string"}, "cc": {"type": "string"}, "bcc": {"type": "string"}, "attachments": {"type": "array", "items": {"type": "string"}}, "confirmed": {"type": "boolean"}}, "required": ["to", "subject", "body"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "message_id": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["email.send"],
        "risk_level": "high", "timeout": 30, "idempotent": False, "verifies": "email_sent",
    },
    "email.draft": {
        "description": "Draft an email without sending.",
        "input_schema": {"type": "object", "properties": {"to": {"type": "string"}, "subject": {"type": "string"}, "body": {"type": "string"}, "attachments": {"type": "array", "items": {"type": "string"}}}, "required": ["to", "subject", "body"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "draft_id": {"type": "string"}}},
        "platform": ["windows", "web"], "permissions": ["email.draft"],
        "risk_level": "medium", "timeout": 15, "idempotent": True, "verifies": "draft_created",
    },
    "email.download_attachments": {
        "description": "Download attachments from a Gmail message to an authorized folder.",
        "input_schema": {"type": "object", "properties": {"message_id": {"type": "string"}, "save_dir": {"type": "string"}}, "required": ["message_id"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}, "files": {"type": "array"}}},
        "platform": ["windows", "web"], "permissions": ["email.download_attachments"],
        "risk_level": "medium", "timeout": 30, "idempotent": True, "verifies": "attachments_downloaded",
    },
    "email.organize": {
        "description": "Add or remove Gmail labels on a message.",
        "input_schema": {"type": "object", "properties": {"message_id": {"type": "string"}, "add_labels": {"type": "array", "items": {"type": "string"}}, "remove_labels": {"type": "array", "items": {"type": "string"}}}, "required": ["message_id"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows", "web"], "permissions": ["email.organize"],
        "risk_level": "medium", "timeout": 15, "idempotent": True, "verifies": "labels_updated",
    },

    # Memory
    "memory.get_facts": {
        "description": "Get known facts about the user.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"facts": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["memory.get_facts"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "facts_retrieved",
    },
    "memory.search_facts": {
        "description": "Search user facts by keyword.",
        "input_schema": {"type": "object", "properties": {"query": {"type": "string"}, "category": {"type": "string"}}, "required": ["query"]},
        "output_schema": {"type": "object", "properties": {"facts": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["memory.search_facts"],
        "risk_level": "low", "timeout": 10, "idempotent": True, "verifies": "search_completed",
    },
    "memory.add_fact": {
        "description": "Add a fact about the user.",
        "input_schema": {"type": "object", "properties": {"category": {"type": "string"}, "subject": {"type": "string"}, "value": {"type": "string"}}, "required": ["category", "subject", "value"]},
        "output_schema": {"type": "object", "properties": {"success": {"type": "boolean"}}},
        "platform": ["windows"], "permissions": ["memory.add_fact"],
        "risk_level": "medium", "timeout": 10, "idempotent": True, "verifies": "fact_stored",
    },

    # System introspection
    "planner.get_status": {
        "description": "Get the current task plan status.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"status": {"type": "string"}, "steps": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["planner.get_status"],
        "risk_level": "low", "timeout": 5, "idempotent": True, "verifies": "status_retrieved",
    },
    "system.health": {
        "description": "Get DANER system health status.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"status": {"type": "string"}, "tools": {"type": "array"}, "providers": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["system.health"],
        "risk_level": "low", "timeout": 5, "idempotent": True, "verifies": "health_checked",
    },
    "system.tools": {
        "description": "List all available tools and their status.",
        "input_schema": {"type": "object", "properties": {}},
        "output_schema": {"type": "object", "properties": {"tools": {"type": "array"}}},
        "platform": ["windows"], "permissions": ["system.tools"],
        "risk_level": "low", "timeout": 5, "idempotent": True, "verifies": "tools_listed",
    },
}


def get_tool_metadata(tool_id: str) -> dict | None:
    return TOOL_METADATA.get(tool_id)


def list_all_tools() -> list[dict]:
    """Return all tool metadata for the frontend tool discovery."""
    return [
        {
            "tool_id": tid,
            "description": meta["description"],
            "input_schema": meta["input_schema"],
            "output_schema": meta["output_schema"],
            "execution_location": "local" if "windows" in meta["platform"] else "cloud",
            "required_permissions": meta["permissions"],
            "risk_level": meta["risk_level"],
            "timeout_seconds": meta["timeout"],
            "idempotent": meta["idempotent"],
            "verification_method": meta["verifies"],
        }
        for tid, meta in TOOL_METADATA.items()
    ]


def get_side_effect_free_tools() -> list[str]:
    return [tid for tid in TOOL_METADATA if is_side_effect_free(tid)]
