import { agentCatalog } from '../shared/agentCatalog';
import { generate, generateMissionPlan } from './model';
import { id, list, now, put, get } from './core';
import { getRegistration, runtimeCapabilities, type ArtifactRef, type ExecutionResult } from './delegatorRegistry';

export type MissionStatus = 'CREATED' | 'PLANNING' | 'READY' | 'RUNNING' | 'VERIFYING' | 'COMPLETED' | 'PARTIALLY_COMPLETED' | 'FAILED' | 'CANCELLED';
export type MissionTaskStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'BLOCKED' | 'CANCELLED';
export interface DelegatorTask {
  id: string; agentKey: string; agentName: string; capability: string; input: string; dependencies: string[];
  status: MissionTaskStatus; output?: string; artifacts?: ArtifactRef[]; verification?: ExecutionResult['verification'];
  metadata?: Record<string, unknown>; error?: string; retryable?: boolean; startedAt?: string; completedAt?: string;
}
export interface DelegatorMission {
  id: string; owner: string; objective: string; status: MissionStatus; tasks: DelegatorTask[];
  events: Array<{ id: string; type: string; at: string; taskId?: string; payload?: unknown }>;
  context: { originalRequest: string; constraints: string[]; permissions: string[]; artifacts: ArtifactRef[]; errors: string[]; inheritedOutputs: Array<{ taskId: string; output: string; artifacts?: ArtifactRef[] }> };
  createdAt: string; updatedAt: string; cancelRequested?: boolean;
}
type Subscriber = (event: DelegatorMission['events'][number]) => void;
const subscribers = new Map<string, Set<Subscriber>>();
const running = new Map<string, Promise<void>>();
const aborters = new Map<string, Set<AbortController>>();
const MAX_TASKS = 8;
const MAX_CONCURRENT = 3;
const TASK_TIMEOUT = 180_000;

function save(mission: DelegatorMission) { mission.updatedAt = now(); put('delegator_missions', mission.owner, mission); return mission; }
function emit(mission: DelegatorMission, type: string, taskId?: string, payload?: unknown) {
  const event = { id: id(), type, at: now(), ...(taskId ? { taskId } : {}), ...(payload === undefined ? {} : { payload }) };
  mission.events.push(event); save(mission);
  subscribers.get(mission.id)?.forEach(listener => { try { listener(event); } catch { /* stream disconnected */ } });
}
export function getMission(owner: string, missionId: string) { return get('delegator_missions', missionId, owner) as DelegatorMission; }
export function listMissions(owner: string) { return list('delegator_missions', owner) as DelegatorMission[]; }
export function subscribeMission(missionId: string, listener: Subscriber) {
  const listeners = subscribers.get(missionId) || new Set<Subscriber>(); listeners.add(listener); subscribers.set(missionId, listeners);
  return () => { listeners.delete(listener); if (!listeners.size) subscribers.delete(missionId); };
}

function activeKeys(owner: string) {
  return new Set(list('agents', owner).filter(agent => agent.status === 'ACTIVE').map(agent => agent.builtinKey));
}
export function capabilities(owner: string) {
  return runtimeCapabilities(owner, activeKeys(owner));
}

function deterministicPlan(objective: string, owner: string): DelegatorTask[] {
  const available = capabilities(owner).filter(item => item.availability === 'available');
  const has = (key: string) => available.some(item => item.agentKey === key);
  const make = (agentKey: string, capability: string, input: string, dependencies: string[] = []): DelegatorTask => ({
    id: id(), agentKey, agentName: agentCatalog.find(item => item.key === agentKey)!.name, capability, input, dependencies, status: 'PENDING',
  });
  const low = objective.toLowerCase();
  const needsDocument = /\b(document|report|file|word|markdown|pdf)\b/.test(low) && /\b(create|make|write|generate|use daner)\b/.test(low);
  if (needsDocument && !has('daner')) throw new Error('This mission requires DANER to create the document. Activate DANER, then retry.');
  if (/\b(research|compare|sources|investigate|latest|evidence|website|web site|webpage)\b/.test(low) && has('deep-research')) {
    const research = make('deep-research', 'research.synthesize', objective);
    if (needsDocument) return [research, make('daner', 'document.create', 'Create the requested final document using the verified RESEARCHIX report and source references.', [research.id])];
    return has('codepartner') && /\b(build|prototype|implement|code|app)\b/.test(low)
      ? [research, make('codepartner', 'code.execute', 'Use the verified research above to build the requested working prototype, run its tests, fix failures, and return concrete files and test evidence.', [research.id])]
      : has('daner') ? [research, make('daner', 'assistant.generate', 'Synthesize the verified research into the final actionable response.', [research.id])] : [research];
  }
  if (/\b(build|prototype|implement|code|bug|debug|repository|repo|test)\b/.test(low) && has('codepartner')) {
    const code = make('codepartner', 'code.execute', objective);
    return has('daner') ? [code, make('daner', 'assistant.generate', 'Review the verified coding output, test evidence, limitations, and next steps.', [code.id])] : [code];
  }
  if (/\b(study|explain|lecture|notes|learn|quiz)\b/.test(low) && has('smart-tutor')) return [make('smart-tutor', 'knowledge.explain', objective)];
  if (/\b(call|caller|reception|transcript)\b/.test(low) && has('call-receiver')) return [make('call-receiver', 'call.evaluate', objective)];
  if (has('daner')) return [make('daner', 'assistant.generate', objective)];
  if (available[0]) return [make(available[0].agentKey, available[0].capabilityId, objective)];
  throw Object.assign(new Error('No active executable capability is available.'), { status: 409 });
}

function validateTasks(tasks: DelegatorTask[], owner: string) {
  if (!tasks.length || tasks.length > MAX_TASKS) throw new Error(`Mission must contain between 1 and ${MAX_TASKS} tasks.`);
  const allowed = new Set(capabilities(owner).filter(item => item.availability === 'available').map(item => `${item.agentKey}:${item.capabilityId}`));
  const ids = new Set(tasks.map(task => task.id));
  for (const task of tasks) {
    if (!allowed.has(`${task.agentKey}:${task.capability}`)) throw new Error(`Unavailable capability requested: ${task.agentKey}/${task.capability}`);
    if (task.dependencies.some(dep => !ids.has(dep) || dep === task.id)) throw new Error('Mission contains an invalid dependency.');
    if (!getRegistration(task.agentKey, task.capability)) throw new Error(`No executable handler registered for ${task.agentKey}/${task.capability}.`);
  }
  const visiting = new Set<string>(), visited = new Set<string>();
  const visit = (taskId: string) => {
    if (visiting.has(taskId)) throw new Error('Mission dependency graph contains a cycle.');
    if (visited.has(taskId)) return;
    visiting.add(taskId); tasks.find(task => task.id === taskId)?.dependencies.forEach(visit); visiting.delete(taskId); visited.add(taskId);
  };
  tasks.forEach(task => visit(task.id));
}

function validateObjectiveCoverage(objective: string, tasks: DelegatorTask[], owner: string) {
  const low = objective.toLowerCase();
  const needsResearch = /\b(research|website|web site|webpage|sources|evidence)\b/.test(low);
  const needsDocument = /\b(document|report|file|word|markdown|pdf)\b/.test(low) && /\b(create|make|write|generate|use daner)\b/.test(low);
  if (needsResearch && !tasks.some(task => task.agentKey === 'deep-research')) throw new Error('This mission requires RESEARCHIX, but RESEARCHIX is not active.');
  if (needsDocument && !tasks.some(task => task.agentKey === 'daner' && task.capability === 'document.create')) {
    if (!activeKeys(owner).has('daner')) throw new Error('This mission requires DANER to create the document. Activate DANER, then retry.');
    throw new Error('The planner omitted the mandatory DANER document stage.');
  }
}

async function planWithGemini(objective: string, owner: string) {
  const available = capabilities(owner).filter(item => item.availability === 'available');
  if (!available.length) throw new Error('No active executable capability is available.');
  const plannerPrompt = `Decompose this user objective into an executable dependency graph.
OBJECTIVE:
${objective}
AVAILABLE CAPABILITIES (use exact agentKey and capabilityId only):
${available.map(item => JSON.stringify({ agentKey: item.agentKey, capabilityId: item.capabilityId, description: item.description, inputSchema: item.inputSchema })).join('\n')}
Return ONLY JSON: {"tasks":[{"agentKey":"...","capabilityId":"...","input":"specific instruction","dependencies":[0]}]}
Use no more than ${MAX_TASKS} tasks. Use dependencies for true prerequisites. Never invent an agent, endpoint, tool, browser session, source, file, test result, or external action.`;
  const result = await generateMissionPlan(plannerPrompt, 30000);
  if (!Array.isArray(result.plan.tasks)) throw new Error('Planner returned no task graph.');
  const ids = result.plan.tasks.map(() => id());
  const tasks = result.plan.tasks.map((raw: any, index: number) => {
    const capability = String(raw.capabilityId || raw.capability || '');
    if (typeof raw.input !== 'string' || !raw.input.trim()) throw new Error('Planner returned an empty task.');
    const dependencies = Array.isArray(raw.dependencies) ? raw.dependencies.map((value: unknown) => {
      if (!Number.isInteger(value) || Number(value) < 0 || Number(value) >= index) throw new Error('Planner returned an invalid dependency.');
      return ids[Number(value)];
    }) : [];
    const definition = agentCatalog.find(item => item.key === raw.agentKey);
    if (!definition) throw new Error('Planner returned an unknown agent.');
    return { id: ids[index], agentKey: raw.agentKey, agentName: definition.name, capability, input: raw.input.trim(), dependencies, status: 'PENDING' as const };
  });
  validateTasks(tasks, owner); validateObjectiveCoverage(objective, tasks, owner); return tasks;
}

async function planMission(objective: string, owner: string, onFallback: (error: unknown) => void) {
  try { return await planWithGemini(objective, owner); }
  catch (error) {
    onFallback(error);
    const tasks = deterministicPlan(objective, owner);
    validateObjectiveCoverage(objective, tasks, owner);
    return tasks;
  }
}

export async function createMission(owner: string, objective: string) {
  const clean = objective.trim();
  if (!clean) throw Object.assign(new Error('Mission objective is required.'), { status: 400 });
  const mission: DelegatorMission = {
    id: id(), owner, objective: clean, status: 'PLANNING', tasks: [], events: [],
    context: { originalRequest: clean, constraints: [], permissions: [], artifacts: [], errors: [], inheritedOutputs: [] }, createdAt: now(), updatedAt: now(),
  };
  put('delegator_missions', owner, mission); emit(mission, 'mission.created', undefined, { objective: clean }); emit(mission, 'planning.started');
  try {
    const tasks = await planMission(clean, owner, error => emit(mission, 'planning.fallback', undefined, {
      reason: error instanceof Error ? error.message : 'Gemini planner unavailable',
      mode: 'deterministic-registered-capability-plan',
    })); validateTasks(tasks, owner);
    mission.tasks = tasks; mission.status = 'READY';
    emit(mission, 'plan.validated', undefined, { taskCount: tasks.length, maxConcurrent: MAX_CONCURRENT, handlers: tasks.map(task => `${task.agentKey}/${task.capability}`) });
    void executeMission(mission);
  } catch (error) {
    mission.status = 'FAILED'; mission.context.errors.push(error instanceof Error ? error.message : 'Planning failed');
    emit(mission, 'mission.failed', undefined, { error: mission.context.errors.at(-1) });
  }
  return mission;
}

async function executeTask(mission: DelegatorMission, task: DelegatorTask) {
  if (mission.cancelRequested) { task.status = 'CANCELLED'; emit(mission, 'task.cancelled', task.id); return; }
  const registration = getRegistration(task.agentKey, task.capability);
  if (!registration) { task.status = 'BLOCKED'; task.error = 'No executable handler is registered.'; emit(mission, 'task.blocked', task.id, { error: task.error }); return; }
  task.status = 'RUNNING'; task.startedAt = now(); mission.status = 'RUNNING';
  emit(mission, 'agent.selected', task.id, { agentKey: task.agentKey, capability: task.capability, handler: 'registered-runtime-adapter' }); emit(mission, 'task.started', task.id);
  const previousOutputs = [
    ...mission.context.inheritedOutputs,
    ...task.dependencies.map(dep => mission.tasks.find(item => item.id === dep)).filter((item): item is DelegatorTask => Boolean(item?.output)).map(item => ({ taskId: item.id, output: item.output!, artifacts: item.artifacts })),
  ];
  const controller = new AbortController(); const controllers = aborters.get(mission.id) || new Set<AbortController>();
  controllers.add(controller); aborters.set(mission.id, controllers);
  const timeout = setTimeout(() => controller.abort(), Math.min(TASK_TIMEOUT, registration.timeoutSeconds * 1000));
  try {
    let result: ExecutionResult | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      result = await registration.handler({ missionId: mission.id, taskId: task.id, owner: mission.owner, agentKey: task.agentKey, capabilityId: task.capability, input: task.input, previousOutputs, permissionContext: mission.context.permissions, deadline: Date.now() + TASK_TIMEOUT, signal: controller.signal });
      if (result.status === 'COMPLETED' || result.status === 'BLOCKED' || !result.retryable || attempt === 2) break;
      emit(mission, 'task.retrying', task.id, { attempt: attempt + 1, reason: result.error || 'transient adapter failure' });
    }
    if (!result) throw new Error('Adapter returned no result.');
    task.status = result.status === 'COMPLETED' && result.verification.passed ? 'COMPLETED' : result.status === 'BLOCKED' ? 'BLOCKED' : 'FAILED';
    task.output = result.output; task.artifacts = result.artifacts; task.verification = result.verification; task.metadata = result.metadata; task.error = result.error; task.retryable = result.retryable; task.completedAt = now();
    mission.context.artifacts.push(...result.artifacts); if (result.error) mission.context.errors.push(result.error);
    emit(mission, task.status === 'COMPLETED' ? 'task.completed' : 'task.failed', task.id, { agentKey: task.agentKey, capability: task.capability, outputPreview: result.output.slice(0, 600), artifacts: result.artifacts, verification: result.verification, error: result.error, retryable: result.retryable });
  } catch (error) {
    task.status = 'FAILED'; task.error = error instanceof Error ? error.message : 'Agent execution failed'; task.retryable = true; task.completedAt = now(); emit(mission, 'task.failed', task.id, { error: task.error, retryable: true });
  } finally { clearTimeout(timeout); controllers.delete(controller); if (!controllers.size) aborters.delete(mission.id); }
}

async function executeMission(mission: DelegatorMission) {
  if (running.has(mission.id)) return running.get(mission.id);
  const execution = (async () => {
    try {
      while (mission.tasks.some(task => task.status === 'PENDING')) {
        if (mission.cancelRequested) { mission.tasks.filter(task => task.status === 'PENDING').forEach(task => { task.status = 'CANCELLED'; }); break; }
        const blocked = mission.tasks.filter(task => task.status === 'PENDING' && task.dependencies.some(dep => ['FAILED', 'BLOCKED', 'CANCELLED'].includes(mission.tasks.find(item => item.id === dep)?.status || '')));
        blocked.forEach(task => { task.status = 'BLOCKED'; task.error = 'Dependency did not complete.'; emit(mission, 'task.blocked', task.id, { error: task.error }); });
        const ready = mission.tasks.filter(task => task.status === 'PENDING' && task.dependencies.every(dep => mission.tasks.find(item => item.id === dep)?.status === 'COMPLETED')).slice(0, MAX_CONCURRENT);
        if (!ready.length) { if (mission.tasks.some(task => task.status === 'PENDING')) await new Promise(resolve => setTimeout(resolve, 20)); else break; }
        else await Promise.all(ready.map(task => executeTask(mission, task)));
      }
      mission.status = mission.cancelRequested ? 'CANCELLED' : mission.tasks.every(task => task.status === 'COMPLETED') ? 'VERIFYING' : 'PARTIALLY_COMPLETED';
      emit(mission, 'verification.started');
      const completed = mission.tasks.filter(task => task.status === 'COMPLETED');
      const valid = completed.length > 0 && completed.every(task => task.verification?.passed && Boolean(task.output?.trim()));
      mission.status = valid && completed.length === mission.tasks.length ? 'COMPLETED' : mission.status === 'CANCELLED' ? 'CANCELLED' : 'PARTIALLY_COMPLETED';
      emit(mission, 'verification.completed', undefined, { valid, completedTasks: completed.length, totalTasks: mission.tasks.length, artifacts: mission.context.artifacts });
      emit(mission, mission.status === 'COMPLETED' ? 'mission.completed' : 'mission.finished', undefined, { status: mission.status });
    } catch (error) { mission.status = 'FAILED'; emit(mission, 'mission.failed', undefined, { error: error instanceof Error ? error.message : 'Mission execution failed' }); }
    finally { save(mission); running.delete(mission.id); aborters.delete(mission.id); }
  })();
  running.set(mission.id, execution); return execution;
}
export function cancelMission(owner: string, missionId: string) {
  const mission = getMission(owner, missionId);
  if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'].includes(mission.status)) return mission;
  mission.cancelRequested = true;
  aborters.get(mission.id)?.forEach(controller => controller.abort());
  emit(mission, 'mission.cancel_requested'); return mission;
}

export async function continueMission(owner: string, missionId: string, instruction: string) {
  const previous = getMission(owner, missionId);
  const followUp = instruction.trim();
  if (!followUp) throw Object.assign(new Error('A continuation instruction is required.'), { status: 400 });
  const completed = previous.tasks.filter(task => task.status === 'COMPLETED').map(task => ({
    taskId: task.id, agentKey: task.agentKey, output: task.output?.slice(0, 12000), artifacts: task.artifacts,
  }));
  const mission = await createMission(owner, followUp);
  mission.context.artifacts = [...previous.context.artifacts];
  mission.context.permissions = [...previous.context.permissions];
  mission.context.inheritedOutputs = completed.filter(item => Boolean(item.output)).map(item => ({ taskId: `${previous.id}:${item.taskId}`, output: item.output!, artifacts: item.artifacts }));
  save(mission);
  emit(mission, 'mission.context.imported', undefined, { previousMissionId: previous.id, completedTasks: completed.length });
  return mission;
}

export async function retryMission(owner: string, missionId: string) {
  const previous = getMission(owner, missionId);
  const failed = previous.tasks.filter(task => task.status === 'FAILED' || task.status === 'BLOCKED');
  if (!failed.length) throw Object.assign(new Error('This mission has no failed task to retry.'), { status: 409 });
  return continueMission(owner, missionId, `Retry the failed stages of this mission and verify the result. Failed stages: ${failed.map(task => task.input).join('\n')}`);
}
