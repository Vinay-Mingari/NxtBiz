import mongoose from 'mongoose';

const timestamps = { timestamps: true };
const idRef = { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' };

export const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['Admin', 'Manager', 'Employee', 'Viewer'], default: 'Employee' },
  refreshTokenHash: String,
  active: { type: Boolean, default: true },
  lastLoginAt: Date,
}, timestamps));

export const Customer = mongoose.model('Customer', new mongoose.Schema({
  name: { type: String, required: true },
  email: String,
  phone: String,
  company: String,
  tags: [String],
  notes: String,
  preferences: mongoose.Schema.Types.Mixed,
  healthScore: { type: Number, default: 75 },
}, timestamps));

export const Email = mongoose.model('Email', new mongoose.Schema({
  subject: { type: String, required: true },
  body: { type: String, required: true },
  sender: String,
  customerId: idRef,
  sentiment: { type: String, enum: ['positive', 'neutral', 'negative'] },
  intent: { type: String, enum: ['general_inquiry', 'schedule_meeting', 'invoice_request', 'support_request', 'sales_opportunity'] },
  urgency: { type: String, enum: ['low', 'medium', 'high', 'critical'] },
  confidence: Number,
  autoResponse: String,
  recommendations: [String],
  processed: { type: Boolean, default: false },
}, timestamps));

export const Meeting = mongoose.model('Meeting', new mongoose.Schema({
  title: { type: String, required: true },
  attendees: [String],
  startTime: Date,
  endTime: Date,
  notes: String,
  status: { type: String, enum: ['scheduled', 'completed', 'cancelled'], default: 'scheduled' },
  customerId: idRef,
}, timestamps));

export const Invoice = mongoose.model('Invoice', new mongoose.Schema({
  customerId: idRef,
  amount: { type: Number, required: true },
  dueDate: Date,
  status: { type: String, enum: ['draft', 'sent', 'paid', 'overdue'], default: 'draft' },
  pdfUrl: String,
  lineItems: [{ description: String, quantity: Number, unitPrice: Number }],
}, timestamps));

export const Report = mongoose.model('Report', new mongoose.Schema({
  type: { type: String, default: 'weekly' },
  title: { type: String, required: true },
  metrics: mongoose.Schema.Types.Mixed,
  recommendations: [String],
  summary: String,
  pdfUrl: String,
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, timestamps));

export const Ticket = mongoose.model('Ticket', new mongoose.Schema({
  customerId: idRef,
  priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
  issue: { type: String, required: true },
  status: { type: String, enum: ['open', 'pending', 'resolved', 'closed'], default: 'open' },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  resolution: String,
}, timestamps));

export const Agent = mongoose.model('Agent', new mongoose.Schema({
  agentId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  status: { type: String, enum: ['idle', 'running', 'completed', 'failed'], default: 'idle' },
  lastExecution: Date,
  logs: [mongoose.Schema.Types.Mixed],
  capabilities: [String],
}, timestamps));

export const AgentExecution = mongoose.model('AgentExecution', new mongoose.Schema({
  agentId: { type: String, required: true },
  eventId: String,
  status: { type: String, enum: ['running', 'completed', 'failed'], default: 'running' },
  input: mongoose.Schema.Types.Mixed,
  output: mongoose.Schema.Types.Mixed,
  logs: [mongoose.Schema.Types.Mixed],
  startedAt: { type: Date, default: Date.now },
  finishedAt: Date,
  error: String,
}, timestamps));

export const Workflow = mongoose.model('Workflow', new mongoose.Schema({
  name: { type: String, required: true },
  trigger: mongoose.Schema.Types.Mixed,
  condition: mongoose.Schema.Types.Mixed,
  action: mongoose.Schema.Types.Mixed,
  steps: [{ type: { type: String, enum: ['trigger', 'condition', 'action'] }, config: mongoose.Schema.Types.Mixed }],
  enabled: { type: Boolean, default: true },
  logs: [mongoose.Schema.Types.Mixed],
}, timestamps));

export const Notification = mongoose.model('Notification', new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type: String,
  title: String,
  message: String,
  read: { type: Boolean, default: false },
  metadata: mongoose.Schema.Types.Mixed,
}, timestamps));

export const Memory = mongoose.model('Memory', new mongoose.Schema({
  scope: String,
  customerId: idRef,
  agentId: String,
  key: String,
  value: mongoose.Schema.Types.Mixed,
  tags: [String],
  source: String,
}, timestamps));

export const CRMActivity = mongoose.model('CRMActivity', new mongoose.Schema({
  customerId: idRef,
  type: String,
  title: { type: String, required: true },
  body: String,
  metadata: mongoose.Schema.Types.Mixed,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, timestamps));
