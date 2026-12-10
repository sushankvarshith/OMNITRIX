# Central Gemini configuration

OMNITRIX now uses the official Google GenAI API with:

- API version: `v1`
- Fast/default model: `gemini-3.5-flash-lite`
- Reasoning/deep-research model: `gemini-3.8-flash`

Both model IDs were returned by the authenticated `ListModels` endpoint and
support `generateContent`. Live checks also confirmed text generation, streaming,
multimodal content, and function calling for the available key. The old
`gemini-flash-lite-latest` alias was not returned by `ListModels` and caused the
404.

The server-side manager in `backend/geminiConfig.ts`:

1. Lists models through the configured API version.
2. Filters to models supporting `generateContent`.
3. Caches discovery for five minutes.
4. Tries the configured model first, then verified fast/reasoning fallbacks.
5. Does not hide authentication/permission failures.
6. Falls back for model-not-found, rate-limit, timeout, and temporary provider
   failures.

Configuration:

```env
GEMINI_API_KEY=...
GEMINI_API_VERSION=v1
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FAST_MODEL=gemini-3.5-flash-lite
GEMINI_REASONING_MODEL=gemini-3.8-flash
```

The authenticated diagnostics endpoint is `GET /api/v1/gemini/status`. It reports
the API version and verified model IDs but never returns the API key.
