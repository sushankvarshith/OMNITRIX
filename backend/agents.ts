import { agentCatalog, catalogEntry } from '../shared/agentCatalog';
import { audit, configSchema, get, id, list, now, put, transaction } from './core';

export function bootstrapAgents(owner: string) {
  return transaction(() => {
    const existing = list('agents', owner);
    for (const definition of agentCatalog) {
      if (existing.some(agent => agent.builtinKey === definition.key)) continue;
      const config = configSchema.parse({ name: definition.name, description: definition.description, instructions: definition.instructions, tools: [...definition.tools], mode: 'cloud' });
      const agent = { id: id(), builtinKey: definition.key, config, status: 'PAUSED', version: 1, createdAt: now() };
      put('agents', owner, agent);
      put('versions', owner, { id: id(), agentId: agent.id, number: 1, config, createdAt: now() });
    }
    return list('agents', owner);
  });
}
export function changeAgentStatus(owner: string, agentId: string, action: 'activate' | 'pause' | 'archive') {
  return transaction(() => {
    const agent = get('agents', agentId, owner);
    if (action === 'activate') {
      configSchema.parse(agent.config);
      // Built-in version 1 is a shipped configuration, not a fabricated provider test.
      const shippedConfiguration = agent.version === 1 && catalogEntry(agent.builtinKey);
      if (!shippedConfiguration && agent.testedVersion !== agent.version)
        throw Object.assign(new Error('Test this version before activating.'), { status: 409 });
    }
    const status = action === 'activate' ? 'ACTIVE' : action === 'pause' ? 'PAUSED' : 'ARCHIVED';
    if (agent.status === status) return agent;
    agent.status = status;
    agent.updatedAt = now();
    put('agents', owner, agent);
    audit(owner, `agent.${action}`, agent.id);
    return agent;
  });
}
export function activeAgentForTask(owner: string, agentId: string) {
  const agent = get('agents', agentId, owner);
  if (agent.status !== 'ACTIVE') throw Object.assign(new Error('This agent is paused or inactive. Activate it before starting work.'), { status: 409 });
  return agent;
}
