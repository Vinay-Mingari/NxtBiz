import bcrypt from 'bcryptjs';
import { User, Customer, Invoice, Ticket, Workflow, Agent } from '../models/index.js';

export async function seedDatabase() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL || (process.env.NODE_ENV === 'production' ? '' : 'admin@nxtbiz.local');
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'NxtBizLocalAdmin2026!');
  if (!adminEmail || !adminPassword) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD before seeding production');
  }
  if (process.env.NODE_ENV === 'production' && adminPassword.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters in production');
  }
  const existingAdmin = await User.findOne({ email: adminEmail });
  if (!existingAdmin) {
    await User.create({
      name: 'NxtBiz Admin',
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 12),
      role: 'Admin',
    });
  }

  const demoCustomer = await Customer.findOneAndUpdate(
    { email: 'ops@acme.example' },
    {
      name: 'Acme Operations',
      email: 'ops@acme.example',
      phone: '+1 555 0100',
      company: 'Acme Inc.',
      tags: ['priority', 'retail'],
      notes: 'Seed customer for NxtBiz operations.',
    },
    { upsert: true, new: true },
  );

  if (process.env.NODE_ENV !== 'production') {
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() - 18);
    await Invoice.findOneAndUpdate(
      { customerId: demoCustomer._id, lineItems: { $elemMatch: { description: 'Demo overdue receivable' } } },
      { customerId: demoCustomer._id, amount: 6800, dueDate, status: 'overdue', lineItems: [{ description: 'Demo overdue receivable', quantity: 1, unitPrice: 6800 }] },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    await Ticket.findOneAndUpdate(
      { customerId: demoCustomer._id, issue: 'Demo: delivery status needs follow-up' },
      { customerId: demoCustomer._id, issue: 'Demo: delivery status needs follow-up', priority: 'medium', status: 'open' },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  await Workflow.findOneAndUpdate(
    { name: 'Negative Email Escalation' },
    {
      name: 'Negative Email Escalation',
      trigger: { event: 'email_processed' },
      condition: { sentiment: 'negative' },
      action: { createTicket: true, notify: true },
      steps: [
        { type: 'trigger', config: { event: 'email_processed' } },
        { type: 'condition', config: { sentiment: 'negative' } },
        { type: 'action', config: { createTicket: true, notify: true } },
      ],
      enabled: true,
    },
    { upsert: true, new: true },
  );

  const agents = [
    ['intent-agent', 'Intent Agent', ['email-intent']],
    ['task-planner-agent', 'Task Planner Agent', ['routing']],
    ['email-agent', 'Email Agent', ['sales-response']],
    ['crm-agent', 'CRM Agent', ['customer-context']],
    ['meeting-agent', 'Meeting Agent', ['scheduling']],
    ['invoice-agent', 'Invoice Agent', ['billing']],
    ['customer-support-agent', 'Customer Support Agent', ['ticketing']],
    ['chief-of-staff-agent', 'Chief of Staff Agent', ['summary']],
  ];
  for (const [agentId, name, capabilities] of agents) {
    await Agent.findOneAndUpdate(
      { agentId },
      { agentId, name, capabilities, status: 'idle' },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  return {
    adminEmail,
  };
}
