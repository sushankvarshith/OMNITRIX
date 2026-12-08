export const staticDemo = import.meta.env.VITE_STATIC_DEMO === 'true';

export function workspacePath() {
  return staticDemo ? window.location.hash.slice(1) || '/' : window.location.pathname;
}

export function workspaceUrl(path: string) {
  return staticDemo ? `#${path}` : path;
}
