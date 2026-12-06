import { Email, Agent, AgentExecution, Ticket, Notification, CRMActivity, Memory, Workflow } from '../models/index.js';

export function analyzeEmail(subject = '', body = '') {
  const text = `${subject} ${body}`.toLowerCase();
  const negative = ['angry', 'cancel', 'broken', 'refund', 'late', 'complaint', 'urgent', 'bad', 'issue', 'failed'];
  const positive = ['thanks', 'great', 'love', 'happy', 'excellent', 'appreciate', 'renew'];
  let sentiment = 'neutral';
  if (negative.some((word) => text.includes(word))) sentiment = 'negative';
  else if (positive.some((word) => text.includes(word))) sentiment = 'positive';

  let intent = 'general_inquiry';
  if (/meeting|schedule|appointment/.test(text)) intent = 'schedule_meeting';
  else if (/invoice|bill|payment|amount due/.test(text)) intent = 'invoice_request';
  else if (/support|broken|issue|help|problem|failed/.test(text)) intent = 'support_request';
  else if (/buy|purchase|sales|quote|renew|demo/.test(text)) intent = 'sales_opportunity';

  const urgency = /urgent|asap|immediately/.test(text) ? 'critical'
    : negative.some((word) => text.includes(word)) ? 'high'
      : intent !== 'general_inquiry' ? 'medium' : 'low';
  const recommendations = urgency === 'critical' || urgency === 'high'
    ? ['Escalate to the assigned operations team', 'Create a follow-up task']
    : ['Respond within the standard service window'];

  return {
    sentiment,
    intent,
    urgency,
    confidence: sentiment === 'neutral' && intent === 'general_inquiry' ? 0.72 : 0.88,
    autoResponse: urgency === 'critical'
      ? 'We have escalated this message and will respond immediately.'
      : 'Thank you for contacting NxtBiz. We are reviewing your message.',
    recommendations,
  };
}

export async function runOrchestration({ emailId, sender, subject, body, customerId, eventId, userId, io }) {
  const context = { emailId, sender, subject, body, customerId, eventId: eventId || `evt-${Date.now()}` };
  const plannedAgents = ['intent-agent', 'task-planner-agent'];
  const analysis = analyzeEmail(subject, body);

  for (const agentId of plannedAgents) {
    await executeAgent(agentId, context, analysis);
  }
  const domainAgents = analysis.intent === 'schedule_meeting' ? ['meeting-agent']
    : analysis.intent === 'invoice_request' ? ['invoice-agent']
      : analysis.intent === 'support_request' ? ['customer-support-agent']
        : analysis.intent === 'sales_opportunity' ? ['email-agent'] : [];
  for (const agentId of [...domainAgents, 'crm-agent', 'chief-of-staff-agent']) {
    await executeAgent(agentId, context, analysis);
  }
  if (emailId) await Email.findByIdAndUpdate(emailId, { processed: true, ...analysis });
  if (customerId) {
    await CRMActivity.create({ customerId, type: 'email', title: 'Email processed by NxtBiz', body: subject, metadata: analysis });
  }
  io?.emit('agent_completed', { eventId: context.eventId, analysis });
  await Notification.create({ userId, type: 'agent_completed', title: 'Agent orchestration complete', message: `Processed email: ${subject}`, metadata: analysis });
  return analysis;
}

async function executeAgent(agentId, context, analysis) {
  const agent = await Agent.findOneAndUpdate({ agentId }, { status: 'running', lastExecution: new Date(), $push: { logs: { status: 'running', at: new Date() } } }, { new: true });
  const execution = await AgentExecution.create({ agentId, eventId: context.eventId, status: 'running', input: context, startedAt: new Date(), logs: [{ status: 'running' }] });
  try {
    const output = await runAgentCapability(agentId, context, analysis);
    await Agent.findOneAndUpdate({ agentId }, { status: 'completed', $push: { logs: { status: 'completed', at: new Date() } } });
    await AgentExecution.findByIdAndUpdate(execution._id, { status: 'completed', output, logs: [{ status: 'completed' }], finishedAt: new Date() });
  } catch (error) {
    await Agent.findOneAndUpdate({ agentId }, { status: 'failed', $push: { logs: { status: 'failed', error: error.message, at: new Date() } } });
    await AgentExecution.findByIdAndUpdate(execution._id, { status: 'failed', error: error.message, finishedAt: new Date() });
    throw error;
  }
}

async function runAgentCapability(agentId, context, analysis) {
  if (agentId === 'customer-support-agent' && context.customerId) {
    await Ticket.create({ customerId: context.customerId, priority: analysis.urgency === 'critical' ? 'critical' : 'high', issue: context.subject });
  }
  if (agentId === 'crm-agent' && context.customerId) {
    await Memory.create({ scope: 'customer', customerId: context.customerId, agentId, key: 'last-email-intent', value: analysis.intent, tags: [analysis.sentiment, analysis.urgency], source: 'email' });
  }
  return { agentId, status: 'completed', intent: analysis.intent, urgency: analysis.urgency };
}

export async function executeWorkflow(workflowId, payload = {}, userId) {
  const workflow = await Workflow.findById(workflowId);
  if (!workflow) throw new Error('Workflow not found');
  const condition = workflow.condition;
  let matches = true;
  if (typeof condition === 'string' && condition.trim()) {
    matches = JSON.stringify(payload).toLowerCase().includes(condition.toLowerCase());
  } else if (condition && typeof condition === 'object') {
    matches = Object.entries(condition).every(([key, expected]) => {
      const actual = payload[key];
      if (Array.isArray(expected)) return expected.includes(actual);
      return String(actual).toLowerCase() === String(expected).toLowerCase();
    });
  }
  if (!matches) {
    workflow.logs.push({ status: 'skipped', payload, at: new Date() });
    await workflow.save();
    return workflow;
  }
  const action = JSON.stringify(workflow.action || '').toLowerCase();
  if (action.includes('ticket') && payload.customerId) {
    await Ticket.create({ customerId: payload.customerId, priority: payload.priority || 'medium', issue: payload.issue || workflow.name });
  }
  if (action.includes('notify')) {
    await Notification.create({ userId, type: 'workflow_executed', title: workflow.name, message: 'Workflow action executed', metadata: payload });
  }
  workflow.logs.push({ status: 'completed', payload, at: new Date() });
  await workflow.save();
  return workflow;
}
