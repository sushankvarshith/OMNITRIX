# Third-Party Notices - DANER Backend

The DANER automation backend for OMNITRIX incorporates source code and
architectural patterns from the following open-source project:

## J.A.R.V.I.S. (bertrandmbanwi/Jarvis)

- **Repository:** https://github.com/bertrandmbanwi/Jarvis
- **License:** MIT License
- **Pinned commit:** d17d396404515a14b8cc511dba550a107d7a53e2
- **Copyright:** Copyright (c) 2026 bertrandmbanwi

### Files adapted from JARVIS

The following DANER source files are adaptations of JARVIS source code:

| DANER file | JARVIS source | Adaptations |
|------------|---------------|-------------|
| `daner/core/planner.py` | `jarvis/agent/planner.py` | Windows-compatible, simplified for OMNITRIX |
| `daner/core/executor.py` | `jarvis/agent/executor.py` | Removed macOS dependencies, added WebSocket events |
| `daner/core/verifier.py` | `jarvis/agent/qa_agent.py` | Simplified QA verification |
| `daner/core/hardening.py` | `jarvis/core/hardening.py` | Circuit breaker, error classification |
| `daner/security/permissions.py` | `jarvis/core/permissions.py` | Windows tool permissions, OMNITRIX audit DB |
| `daner/security/approvals.py` | `jarvis/core/confirmation.py` | Confirmation scope pattern |
| `daner/providers/base.py` | `jarvis/core/providers/base.py` | Provider-neutral interface |
| `daner/providers/gemini.py` | `jarvis/core/providers/openai_provider.py` | Gemini adapter using function calling |
| `daner/providers/openai.py` | `jarvis/core/providers/openai_provider.py` | OpenAI function calling adapter |
| `daner/providers/ollama.py` | `jarvis/core/ollama.py` | Local Ollama provider |
| `daner/tools/registry.py` | `jarvis/agent/tools_schema.py` | Windows-compatible tool schemas |
| `daner/tools/browser.py` | `jarvis/tools/browser_agent.py` | Playwright automation for Windows |
| `daner/tools/desktop.py` | `jarvis/tools/mac_control.py` | Windows desktop automation (pywinauto, pyautogui) |
| `daner/tools/email.py` | `jarvis/tools/calendar_email.py` | Gmail API adapter |
| `daner/memory/storage.py` | `jarvis/memory/sqlite_store.py` | SQLite memory for OMNITRIX |
| `daner/config.py` | `jarvis/config/settings.py` | OMNITRIX-specific configuration |

### Files newly developed for OMNITRIX DANER integration

| DANER file | Purpose |
|------------|---------|
| `daner/main.py` | FastAPI backend, REST API, WebSocket events |
| `daner/voice/__init__.py` | Voice interface placeholder |

### MIT License (JARVIS)

```
MIT License

Copyright (c) 2026 bertrandmbanwi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Other dependencies

DANER also depends on the following packages (each under their own license):

- FastAPI (MIT)
- uvicorn (BSD)
- google-genai (Apache 2.0)
- openai (MIT)
- playwright (MIT)
- pyautogui (BSD)
- pywinauto (MIT)
- psutil (BSD)
- Pillow (HPND)
- httpx (MIT)
- pydantic (MIT)

### OMNITRIX Platform

The OMNITRIX frontend and Express backend remain under their own license.
DANER is integrated as an optional automation backend and does not modify
the core OMNITRIX identity, visual design, or other AI agents.