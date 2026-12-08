# OMNITRIX16 static showcase

The site opens directly on the Omnitrix dial. Try **Command Center → Create an agent**, generate a configuration, save it, then test and activate it in **My Agents**. Open **DANER** and type `workspace status`. Enable the microphone for spoken commands and replies on browsers that support Web Speech; typed commands work without microphone access.

The demo uses the browser's localStorage. Refreshing or signing out preserves the workspace on that browser. Settings lets you export or clear it. Responses and tool actions are simulated: no external model, Gmail account, Python process, or desktop runtime is connected.

## Try the call-receiver example from the presentation

1. In **Agent Studio**, describe a call receiver for a school admissions desk. Generate the configuration and review its greeting, follow-up instructions and allowed tools.
2. Save the agent, then **Test → Activate → Export** from **My Agents**. Download the JSON `.omniagent` from **Packages**.
3. Open the agent workspace from **My Agents** and submit a sample caller transcript. Check the greeting, caller note and task timeline. Refresh: the agent and its history remain in this browser.

This is a transcript simulation, not a phone integration. The connected project at the repository root provides real model-backed text tasks and a permissioned desktop Runtime. Use a package exported by that connected account for real Runtime installation.

## Build and publish

Use Node.js 22.12+ or 24. From `OMNITRIX16`:

```sh
npm ci
npm run build
npm run preview
```

`VITE_STATIC_DEMO=true` is included in the development and production environment files. No secret environment variables are needed. The flag is applied at build time.

For Vercel, Netlify, or Cloudflare Pages, select `OMNITRIX16` as the project root (or `.` if this folder is its own repository), `npm run build` as the build command, and `dist` as the output directory. For GitHub Pages, publish the **contents of `dist`** as the Pages artifact. Hash links such as `./#/studio` work under a repository subpath without rewrites. Use the host’s HTTPS URL for voice access.
