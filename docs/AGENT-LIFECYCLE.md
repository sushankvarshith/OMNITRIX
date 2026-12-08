# Agent lifecycle and wheel launch

## Source of truth

`backend/agents.ts` owns transactional activation/pause/archive. Each authenticated account receives five distinct core configurations via an idempotent bootstrap endpoint. Stable `builtinKey` metadata maps wheel destinations to owned UUID records, avoiding name-based matching and duplicate creation. Built-in metadata cannot be supplied through the strict public configuration schema.

The shared `AgentLifecycleProvider` holds server-confirmed records. All buttons use `AgentLifecycleButton`. Mutations update the shared snapshot only on API success, lock duplicate requests, and broadcast a refresh signal to other tabs. Periodic refresh and focus revalidation reconcile external changes; no local status is treated as authority.

## Wheel sequencing

1. Select/alignment changes only the highlighted wheel destination.
2. Confirm freezes the selected destination and locks additional launches.
3. Await authenticated activation response.
4. On failure: show an error, release the lock, and keep the current page.
5. On success: run the existing glow → detach → expand → flash sequence.
6. Open the dedicated agent route. Reduced motion uses the shorter existing sequence.

Launch timers are cleared on unmount, so navigating away or signing out cannot cause a delayed launch. Pointer capture is limited to the ring; capsule buttons retain native clicks and keyboard activation.

## Pause contract

- New task creation and task approval require an active agent.
- Workers and Runtime skip paused-agent queue entries.
- Resuming releases eligible queued work naturally.
- Already-running tasks are not undone by pausing. Users can request cancellation per task.
- Agents are independently enabled; selecting one does not silently disable the others.

## Verification

`npm test` covers idempotent bootstrap/activation, per-user ownership, independent states, worker pause/resume, Runtime queue blocking, direct-DANER bypass rejection, and modified-version test requirements.

Browser acceptance covered wheel activation before flash, correct dedicated-route navigation, pause disabling the task form, and the same state appearing in My Agents.
