import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  User, Customer, Email, CRMActivity, Meeting, Invoice, Ticket, Report,
  Agent, AgentExecution, Workflow, Memory, Notification,
} from '../models/index.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { analyzeEmail, runOrchestration, executeWorkflow } from '../services/automation.js';
import { createInvoicePdf, createReportPdf, pdfDir } from '../services/pdf.js';
import { enqueueOrchestration, queueIsAvailable } from '../services/queue.js';
import { calculateBusinessHealth } from '../services/health.js';
import mongoose from 'mongoose';

export function createApiRouter(io) {
  const router = Router();
  router.use(authenticate);
  router.use((req, res, next) => {
    const readOnlyMethod = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const notificationRead = req.method === 'PUT' && /^\/notifications\/[a-f\d]{24}$/i.test(req.path);
    if (req.auth.role === 'Viewer' && !readOnlyMethod && !notificationRead) {
      return res.status(403).json({ message: 'Viewer accounts are read-only' });
    }
    next();
  });

  router.get('/users', authorize('Admin', 'Manager'), async (_req, res) => res.json(await User.find().select('-passwordHash -refreshTokenHash')));
  router.post('/users', authorize('Admin'), async (req, res, next) => {
    try {
      const data = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(12), role: z.enum(['Admin', 'Manager', 'Employee', 'Viewer']) }).parse(req.body);
      const user = await User.create({ ...data, passwordHash: await bcrypt.hash(data.password, 12) });
      res.status(201).json({ id: user._id, name: user.name, email: user.email, role: user.role });
    } catch (error) { next(error); }
  });
  router.put('/users/:id', authorize('Admin', 'Manager'), async (req, res) => {
    const data = z.object({
      name: z.string().min(2).optional(),
      role: z.enum(['Admin', 'Manager', 'Employee', 'Viewer']).optional(),
      active: z.boolean().optional(),
    }).strict().parse(req.body);
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (req.auth.role === 'Manager' && (target.role === 'Admin' || data.role === 'Admin')) {
      return res.status(403).json({ message: 'Managers cannot modify administrator accounts or grant the Admin role' });
    }
    if (target._id.toString() === req.auth.sub && data.active === false) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    Object.assign(target, data);
    await target.save();
    res.json({ id: target._id, name: target.name, email: target.email, role: target.role, active: target.active });
  });
  router.delete('/users/:id', authorize('Admin'), async (req, res) => {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target._id.toString() === req.auth.sub) return res.status(400).json({ message: 'You cannot delete your own account' });
    if (target.role === 'Admin' && await User.countDocuments({ role: 'Admin', active: true }) <= 1) {
      return res.status(409).json({ message: 'The last active administrator cannot be deleted' });
    }
    await target.deleteOne();
    res.status(204).end();
  });

  router.get('/dashboard', async (_req, res) => {
    const [customers, emails, meetings, invoices, tickets, activities, customerScores, paid, resolvedTickets, paidInvoices] = await Promise.all([
      Customer.countDocuments(),
      Email.countDocuments(),
      Meeting.countDocuments(),
      Invoice.countDocuments(),
      Ticket.countDocuments(),
      CRMActivity.countDocuments(),
      Customer.aggregate([{ $group: { _id: null, average: { $avg: '$healthScore' } } }]),
      Invoice.aggregate([{ $match: { status: 'paid' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      Ticket.countDocuments({ status: { $in: ['resolved', 'closed'] } }),
      Invoice.countDocuments({ status: 'paid' }),
    ]);
    const openTickets = await Ticket.countDocuments({ status: { $in: ['open', 'pending'] } });
    const recentMeetings = await Meeting.countDocuments({ startTime: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } });
    const customerSatisfaction = customerScores[0]?.average ?? 75;
    const responseTime = await Email.countDocuments({ urgency: { $in: ['critical', 'high'] } }).then((urgent) => Math.max(45, 100 - urgent * 3));
    const invoiceCollection = invoices ? Math.round((paidInvoices / invoices) * 100) : 75;
    const ticketResolution = tickets ? Math.round((resolvedTickets / tickets) * 100) : 75;
    const leadConversion = customers ? Math.round((paidInvoices / customers) * 100) : 75;
    const meetingMomentum = Math.min(100, recentMeetings * 10);
    const health = calculateBusinessHealth({
      customerSatisfaction,
      responseTime,
      invoiceCollection,
      ticketResolution,
      leadConversion,
      meetingMomentum,
    });
    res.json({ customers, emails, meetings, invoices, tickets, activities, openTickets, revenue: paid[0]?.total || 0, health });
  });

  router.get('/customers', async (_req, res) => res.json(await Customer.find().sort('-updatedAt')));
  router.get('/collections', async (_req, res) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [invoices, tickets] = await Promise.all([
      Invoice.find({ status: { $in: ['sent', 'overdue'] }, dueDate: { $lt: new Date() } })
        .populate('customerId', 'name email company').sort('dueDate'),
      Ticket.find({ status: { $in: ['open', 'pending'] } }).select('customerId priority status'),
    ]);
    const ticketSignals = new Map();
    for (const ticket of tickets) {
      const customerId = ticket.customerId?.toString();
      if (!customerId) continue;
      const current = ticketSignals.get(customerId) || { openTickets: 0, criticalTickets: 0 };
      current.openTickets += 1;
      if (ticket.priority === 'critical') current.criticalTickets += 1;
      ticketSignals.set(customerId, current);
    }
    const accounts = new Map();
    for (const invoice of invoices) {
      const customer = invoice.customerId;
      if (!customer) continue;
      const id = customer._id.toString();
      const daysOverdue = Math.max(1, Math.floor((today - new Date(invoice.dueDate)) / 86400000));
      const account = accounts.get(id) || {
        customer: { id, name: customer.name, company: customer.company, email: customer.email },
        overdueBalance: 0, overdueInvoices: 0, oldestDaysOverdue: 0, reasons: [], nextAction: '',
      };
      account.overdueBalance += invoice.amount;
      account.overdueInvoices += 1;
      account.oldestDaysOverdue = Math.max(account.oldestDaysOverdue, daysOverdue);
      accounts.set(id, account);
    }
    const rows = [...accounts.values()].map((account) => {
      const signals = ticketSignals.get(account.customer.id) || { openTickets: 0, criticalTickets: 0 };
      const reasons = [];
      reasons.push(`Invoice ${account.oldestDaysOverdue} days overdue`);
      if (account.overdueBalance >= 5000) reasons.push('High outstanding balance');
      if (signals.openTickets) reasons.push(`${signals.openTickets} open support ticket${signals.openTickets === 1 ? '' : 's'}`);
      if (signals.criticalTickets) reasons.push(`${signals.criticalTickets} critical support ticket${signals.criticalTickets === 1 ? '' : 's'} needs resolution before collection follow-up`);
      const risk = signals.criticalTickets || account.oldestDaysOverdue >= 30 || account.overdueBalance >= 5000 ? 'high'
        : account.oldestDaysOverdue >= 14 || signals.openTickets ? 'medium' : 'low';
      const nextAction = signals.criticalTickets ? 'Resolve the critical support issue, then contact the customer'
        : account.oldestDaysOverdue >= 30 ? 'Contact the customer today and agree a payment date'
          : signals.openTickets ? 'Check the open support issue before sending a payment reminder'
            : 'Send a courteous payment reminder';
      return { ...account, ...signals, reasons, risk, nextAction };
    }).sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.risk] - { high: 0, medium: 1, low: 2 }[b.risk]
      || b.overdueBalance - a.overdueBalance || b.oldestDaysOverdue - a.oldestDaysOverdue));
    res.json({ asOf: today, totals: {
      accounts: rows.length,
      overdueBalance: rows.reduce((sum, row) => sum + row.overdueBalance, 0),
      highRisk: rows.filter((row) => row.risk === 'high').length,
    }, accounts: rows });
  });
  router.get('/customers/:id', async (req, res) => {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    const [emails, meetings, invoices, tickets, activities] = await Promise.all([
      Email.find({ customerId: customer._id }), Meeting.find({ customerId: customer._id }),
      Invoice.find({ customerId: customer._id }), Ticket.find({ customerId: customer._id }),
      CRMActivity.find({ customerId: customer._id }).sort('-createdAt'),
    ]);
    res.json({ customer, emails, meetings, invoices, tickets, activities });
  });
  router.post('/customers', async (req, res, next) => {
    try { res.status(201).json(await Customer.create(z.object({ name: z.string().min(1), email: z.string().email().optional().or(z.literal('')), phone: z.string().optional(), company: z.string().optional(), tags: z.array(z.string()).optional(), notes: z.string().optional(), preferences: z.any().optional() }).parse(req.body))); }
    catch (error) { next(error); }
  });
  router.put('/customers/:id', async (req, res) => {
    const customer = await Customer.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    res.json(customer);
  });
  router.delete('/customers/:id', authorize('Admin', 'Manager'), async (req, res) => {
    await Customer.findByIdAndDelete(req.params.id); res.status(204).end();
  });

  router.post('/emails/process', async (req, res, next) => {
    try {
      const data = z.object({ subject: z.string().min(1), body: z.string().min(1), sender: z.string().optional(), customerId: z.string().optional() }).parse(req.body);
      const analysis = analyzeEmail(data.subject, data.body);
      const email = await Email.create({ ...data, ...analysis });
      io.emit('new_email', { id: email._id, subject: email.subject, sentiment: email.sentiment });
      if (queueIsAvailable()) {
        try {
          const job = await enqueueOrchestration({
            emailId: email._id,
            ...data,
            eventId: `evt-${email._id}`,
            userId: req.auth.sub,
          });
          return res.status(201).json({ email, orchestration: { queued: true, jobId: job.id } });
        } catch (error) {
          console.warn(`NxtBiz orchestration queue unavailable; falling back synchronously: ${error.message}`);
        }
      }
      const orchestration = await runOrchestration({ emailId: email._id, ...data, eventId: `evt-${email._id}`, userId: req.auth.sub, io });
      res.status(201).json({ email, orchestration });
    } catch (error) { next(error); }
  });
  router.get('/emails', async (_req, res) => res.json(await Email.find().populate('customerId').sort('-createdAt')));
  router.get('/emails/:id', async (req, res) => res.json(await Email.findById(req.params.id)));

  router.get('/crm', async (_req, res) => res.json(await CRMActivity.find().populate('customerId').populate('createdBy', 'name').sort('-createdAt')));
  router.post('/crm/note', async (req, res) => res.status(201).json(await CRMActivity.create({ ...req.body, type: 'note', createdBy: req.auth.sub })));
  router.post('/crm/activity', async (req, res) => res.status(201).json(await CRMActivity.create({ ...req.body, createdBy: req.auth.sub })));

  router.get('/meetings', async (_req, res) => res.json(await Meeting.find().populate('customerId').sort('-startTime')));
  router.post('/meetings', async (req, res) => {
    const meeting = await Meeting.create(req.body); io.emit('meeting_created', { id: meeting._id, title: meeting.title }); res.status(201).json(meeting);
  });
  router.put('/meetings/:id', async (req, res) => res.json(await Meeting.findByIdAndUpdate(req.params.id, req.body, { new: true })));
  router.delete('/meetings/:id', async (req, res) => { await Meeting.findByIdAndDelete(req.params.id); res.status(204).end(); });

  router.get('/invoices', async (_req, res) => res.json(await Invoice.find().populate('customerId').sort('-createdAt')));
  router.post('/invoices', async (req, res) => {
    const invoice = await Invoice.create(req.body);
    const customer = await Customer.findById(invoice.customerId);
    invoice.pdfUrl = await createInvoicePdf(invoice, customer);
    await invoice.save();
    io.emit('invoice_created', { id: invoice._id, amount: invoice.amount });
    res.status(201).json(invoice);
  });
  router.get('/invoices/:id', async (req, res) => res.json(await Invoice.findById(req.params.id).populate('customerId')));
  router.get('/invoices/:id/download', async (req, res) => {
    const invoice = await Invoice.findById(req.params.id).populate('customerId');
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
    const filename = invoice.pdfUrl?.split('/').pop();
    if (!filename) return res.status(404).json({ message: 'Invoice PDF not found' });
    res.download(`${pdfDir}/${filename}`);
  });
  router.put('/invoices/:id', async (req, res) => res.json(await Invoice.findByIdAndUpdate(req.params.id, req.body, { new: true })));
  router.delete('/invoices/:id', async (req, res) => { await Invoice.findByIdAndDelete(req.params.id); res.status(204).end(); });

  router.get('/tickets', async (_req, res) => res.json(await Ticket.find().populate('customerId assignedTo').sort('-createdAt')));
  router.post('/tickets', async (req, res) => {
    const ticket = await Ticket.create(req.body); io.emit('new_ticket', { id: ticket._id, issue: ticket.issue }); res.status(201).json(ticket);
  });
  router.put('/tickets/:id', async (req, res) => res.json(await Ticket.findByIdAndUpdate(req.params.id, req.body, { new: true })));
  router.delete('/tickets/:id', async (req, res) => { await Ticket.findByIdAndDelete(req.params.id); res.status(204).end(); });

  router.post('/reports/generate', async (req, res) => {
    const report = await Report.create({
      type: req.body.type || 'weekly', title: req.body.title || 'NxtBiz Weekly Report',
      summary: req.body.summary || 'Operational summary of customer, revenue, meeting, and ticket performance.',
      metrics: req.body.metrics || { customers: await Customer.countDocuments(), openTickets: await Ticket.countDocuments({ status: 'open' }), revenue: 0 },
      recommendations: req.body.recommendations || ['Review unresolved tickets', 'Follow up with high-risk customers'],
      generatedBy: req.auth.sub,
    });
    report.pdfUrl = await createReportPdf(report); await report.save(); res.status(201).json(report);
  });
  router.get('/reports', async (_req, res) => res.json(await Report.find().sort('-createdAt')));
  router.get('/reports/:id', async (req, res) => res.json(await Report.findById(req.params.id)));

  router.get('/agents', async (_req, res) => res.json(await Agent.find().sort('agentId')));
  router.get('/agents/executions', async (_req, res) => res.json(await AgentExecution.find().sort('-startedAt').limit(100)));
  router.post('/agents/run', authorize('Admin', 'Manager'), async (req, res) => {
    if (queueIsAvailable()) {
      try {
        const job = await enqueueOrchestration({ ...req.body, eventId: `manual-${Date.now()}`, userId: req.auth.sub });
        return res.json({ queued: true, jobId: job.id });
      } catch (error) {
        console.warn(`NxtBiz orchestration queue unavailable; falling back synchronously: ${error.message}`);
      }
    }
    const result = await runOrchestration({ ...req.body, eventId: `manual-${Date.now()}`, userId: req.auth.sub, io });
    res.json({ queued: false, result });
  });

  router.get('/workflows', async (_req, res) => res.json(await Workflow.find().sort('-updatedAt')));
  router.post('/workflows', authorize('Admin', 'Manager'), async (req, res) => res.status(201).json(await Workflow.create(req.body)));
  router.get('/workflows/:id', async (req, res) => res.json(await Workflow.findById(req.params.id)));
  router.put('/workflows/:id', authorize('Admin', 'Manager'), async (req, res) => res.json(await Workflow.findByIdAndUpdate(req.params.id, req.body, { new: true })));
  router.delete('/workflows/:id', authorize('Admin', 'Manager'), async (req, res) => { await Workflow.findByIdAndDelete(req.params.id); res.status(204).end(); });
  router.post('/workflows/:id/execute', authorize('Admin', 'Manager'), async (req, res, next) => {
    try {
      const workflow = await executeWorkflow(req.params.id, req.body, req.auth.sub);
      io.emit('workflow_executed', { id: workflow._id, name: workflow.name });
      res.json(workflow);
    } catch (error) { next(error); }
  });

  router.get('/memory/search', async (req, res) => {
    const query = req.query.q ? { $or: [{ key: new RegExp(req.query.q, 'i') }, { source: new RegExp(req.query.q, 'i') }] } : {};
    res.json(await Memory.find(query).sort('-updatedAt').limit(100));
  });
  router.get('/settings', authorize('Admin', 'Manager'), async (_req, res) => {
    res.json({
      environment: process.env.NODE_ENV || 'development',
      database: {
        configured: Boolean(process.env.MONGODB_URI),
        connected: mongoose.connection.readyState === 1,
      },
      redis: {
        configured: Boolean(process.env.REDIS_URL),
        queueAvailable: queueIsAvailable(),
      },
      queue: {
        name: 'agent-orchestration',
        concurrency: 4,
        attempts: 3,
      },
      pdfStorage: '/pdfs',
    });
  });
  router.get('/notifications', async (req, res) => {
    res.json(await Notification.find({ userId: req.auth.sub }).sort('-createdAt').limit(100));
  });
  router.put('/notifications/:id', async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.auth.sub },
      { read: req.body.read !== false },
      { new: true },
    );
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json(notification);
  });

  return router;
}
