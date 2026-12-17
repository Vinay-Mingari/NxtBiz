import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'react-hot-toast';
import { io } from 'socket.io-client';
import {
  LayoutDashboard, Users, Building2, Mail, CalendarDays, ReceiptText, Ticket, CircleDollarSign,
  FileBarChart, Workflow, Bot, Search, Bell, Moon, Sun, LogOut,
} from 'lucide-react';
import axios from 'axios';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const apiBaseUrl = import.meta.env.VITE_API_URL
  || (import.meta.env.PROD ? `${window.location.origin}/api` : 'http://localhost:5000/api');
const apiOrigin = new URL(apiBaseUrl, window.location.origin).origin;
const api = axios.create({ baseURL: apiBaseUrl, withCredentials: true });
let refreshInProgress;

function refreshAccessToken() {
  refreshInProgress ||= api.post('/auth/refresh')
    .then(({ data }) => {
      api.defaults.headers.common.Authorization = `Bearer ${data.accessToken}`;
      return data.accessToken;
    })
    .finally(() => { refreshInProgress = undefined; });
  return refreshInProgress;
}

api.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  const isAuthRequest = /\/auth\/(login|register|refresh|logout)$/.test(request?.url || '');
  if (error.response?.status !== 401 || !request || request._retry || isAuthRequest) throw error;
  request._retry = true;
  const token = await refreshAccessToken();
  request.headers.Authorization = `Bearer ${token}`;
  return api(request);
});

function useAuth() {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('nxtbiz-user') || 'null'));
  const [token, setToken] = useState(null);
  const [restoring, setRestoring] = useState(Boolean(user));
  useEffect(() => {
    if (!restoring || !user) return;
    let active = true;
    refreshAccessToken().then((accessToken) => {
      if (!active) return;
      setToken(accessToken);
    }).catch(() => {
      if (!active) return;
      setUser(null);
      localStorage.removeItem('nxtbiz-user');
    }).finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [restoring, user]);
  const save = (payload) => {
    setUser(payload.user);
    setToken(payload.accessToken);
    localStorage.setItem('nxtbiz-user', JSON.stringify(payload.user));
    api.defaults.headers.common.Authorization = `Bearer ${payload.accessToken}`;
  };
  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    setUser(null); setToken(null);
    delete api.defaults.headers.common.Authorization;
    localStorage.removeItem('nxtbiz-user');
  };
  return { user, token, restoring, save, logout };
}

function AuthPage({ mode, auth }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const submit = async (event) => {
    event.preventDefault();
    try {
      const { data } = await api.post(`/auth/${mode}`, form);
      auth.save(data); toast.success(mode === 'login' ? 'Welcome to NxtBiz' : 'Account created');
      navigate('/');
    } catch (error) { toast.error(error.response?.data?.message || 'Authentication failed'); }
  };
  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand-mark">NX</div>
        <h1>{mode === 'login' ? 'Welcome to NxtBiz' : 'Create your account'}</h1>
        {mode === 'register' && <input placeholder="Name" value={form.name} minLength={2} required onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        <input type="password" placeholder="Password" value={form.password} minLength={mode === 'register' ? 12 : 1} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <button className="primary" type="submit">{mode === 'login' ? 'Sign in' : 'Register'}</button>
        <button type="button" className="link" onClick={() => navigate(mode === 'login' ? '/register' : '/login')}>{mode === 'login' ? 'Create account' : 'Sign in instead'}</button>
      </form>
    </main>
  );
}

const navItems = [
  ['/', 'Dashboard', LayoutDashboard], ['/users', 'Users', Users], ['/customers', 'Customers', Building2],
  ['/emails', 'Emails', Mail], ['/meetings', 'Meetings', CalendarDays], ['/invoices', 'Invoices', ReceiptText],
  ['/collections', 'Collections', CircleDollarSign], ['/tickets', 'Tickets', Ticket], ['/reports', 'Reports', FileBarChart], ['/crm', 'CRM Timeline', Users],
  ['/workflows', 'Workflows', Workflow], ['/ai-control', 'AI Control', Bot], ['/settings', 'Memory & Settings', Search],
];

function Shell({ auth, children }) {
  const [dark, setDark] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [socketState, setSocketState] = useState('Connecting');
  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => get('/notifications'),
  });
  const markRead = useMutation({
    mutationFn: (id) => api.put(`/notifications/${id}`, { read: true }).then((response) => response.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unreadCount = notifications.filter((notification) => !notification.read).length;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    const socketUrl = import.meta.env.VITE_SOCKET_URL
      || (import.meta.env.PROD ? window.location.origin : 'http://localhost:5000');
    const socket = io(socketUrl, {
      withCredentials: true,
      auth: { token: auth.token },
    });
    socket.on('connect', () => setSocketState('Live'));
    socket.on('disconnect', () => setSocketState('Offline'));
    ['new_email', 'new_ticket', 'invoice_created', 'meeting_created', 'agent_completed', 'workflow_executed'].forEach((event) => {
      socket.on(event, () => {
        toast(event.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()));
        qc.invalidateQueries();
      });
    });
    return () => socket.disconnect();
  }, [auth.token, qc]);

  const logout = async () => { await auth.logout(); navigate('/login'); };
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">NX</span><strong>NxtBiz</strong></div>
        <nav>{navItems.filter(([path]) => {
          if (path === '/users') return ['Admin', 'Manager'].includes(auth.user?.role);
          if (path === '/workflows' || path === '/ai-control') return ['Admin', 'Manager'].includes(auth.user?.role);
          return true;
        }).map(([path, label, Icon]) => (
          <button key={path} className={location.pathname === path ? 'active' : ''} onClick={() => navigate(path)}><Icon size={18} /><span>{label}</span></button>
        ))}</nav>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div><span className="live-dot" /> {socketState}</div>
          <div className="top-actions">
            <button onClick={() => setDark(!dark)}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <div className="notification-anchor">
              <button aria-label="Notifications" onClick={() => setNotificationsOpen(!notificationsOpen)}>
                <Bell size={18} />{unreadCount > 0 && <span className="alert-count">{unreadCount}</span>}
              </button>
              {notificationsOpen && <div className="notification-panel">
                <strong>Notifications</strong>
                {notifications.length === 0 && <p className="empty">No notifications</p>}
                {notifications.map((notification) => <button
                  type="button"
                  className={`notification-row${notification.read ? '' : ' unread'}`}
                  key={notification._id}
                  onClick={() => markRead.mutate(notification._id)}
                ><span><strong>{notification.title}</strong><small>{notification.message}</small></span>{!notification.read && <i />}</button>)}
              </div>}
            </div>
            <span>{auth.user?.name}<small>{auth.user?.role}</small></span><button onClick={logout}><LogOut size={18} /></button>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

const get = (url) => api.get(url).then((r) => r.data);
const post = (url, body) => api.post(url, body).then((r) => r.data);

function PageHeader({ title, action }) {
  return <div className="page-header"><div><p>OPERATIONS</p><h1>{title}</h1></div>{action}</div>;
}
function Loading() { return <div className="state">Loading...</div>; }
function ErrorState({ error }) { return <div className="state error">{error?.message || 'Unable to load data'}</div>; }

function Dashboard() {
  const { data, isLoading, error } = useQuery({ queryKey: ['dashboard'], queryFn: () => get('/dashboard') });
  if (isLoading) return <Loading />; if (error) return <ErrorState error={error} />;
  const cards = [['Customers', data.customers], ['Revenue', `$${data.revenue}`], ['Open tickets', data.openTickets], ['Business health', `${data.health.score}%`]];
  const factorData = Object.entries(data.health.factors).map(([name, value]) => ({
    name: name.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()).trim(),
    value,
  }));
  return <>
    <PageHeader title="Executive Dashboard" />
    <div className="metric-grid">{cards.map(([label, value]) => <section className="metric-card" key={label}><span>{label}</span><strong>{value}</strong></section>)}</div>
    <section className="panel chart-panel"><h2>Business health factors</h2><div className="chart-wrap">
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={factorData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-18} textAnchor="end" />
          <YAxis domain={[0, 100]} />
          <Tooltip />
          <Bar dataKey="value" fill="#2854c5" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div></section>
  </>;
}

function CrudPage({ title, endpoint, fields, detailLink }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery({ queryKey: [endpoint], queryFn: () => get(`/${endpoint}`) });
  const [form, setForm] = useState(() => Object.fromEntries(fields.map(([key]) => [key, ''])));
  const [open, setOpen] = useState(false);
  const mutation = useMutation({ mutationFn: (body) => post(`/${endpoint}`, body), onSuccess: () => { qc.invalidateQueries({ queryKey: [endpoint] }); setOpen(false); toast.success(`${title} created`); }, onError: (error) => toast.error(error.response?.data?.message || `Unable to create ${title.toLowerCase()}`) });
  const submit = (event) => { event.preventDefault(); mutation.mutate(form); };
  if (isLoading) return <Loading />; if (error) return <ErrorState error={error} />;
  return <>
    <PageHeader title={title} action={<button className="primary" onClick={() => setOpen(!open)}>Add {title.replace(/s$/, '')}</button>} />
    {open && <form className="inline-form" onSubmit={submit}>{fields.map(([key, label]) => <input key={key} placeholder={label} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />)}<button className="primary">Save</button></form>}
    <section className="panel table-wrap"><table><thead><tr>{fields.slice(0, 5).map(([, label]) => <th key={label}>{label}</th>)}<th>Status</th></tr></thead><tbody>{data.map((row) => <tr key={row._id}>{fields.slice(0, 5).map(([key]) => <td key={key}>{detailLink && key === 'name' ? <button className="table-link" onClick={() => detailLink(row._id)}>{row[key] || '-'}</button> : String(row[key] ?? '-')}</td>)}<td><span className={`badge ${row.status || 'active'}`}>{row.status || 'Active'}</span></td></tr>)}</tbody></table>{data.length === 0 && <div className="empty">No {title.toLowerCase()} found</div>}</section>
  </>;
}

function Customers() {
  const navigate = useNavigate();
  return <CrudPage title="Customers" endpoint="customers" fields={[['name','Name'],['email','Email'],['phone','Phone'],['company','Company'],['tags','Tags']]} detailLink={(id) => navigate(`/customers/${id}`)} />;
}
function CustomerDetail() {
  const { id } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ['customer', id], queryFn: () => get(`/customers/${id}`) });
  if (isLoading) return <Loading />; if (error) return <ErrorState error={error} />;
  return <><PageHeader title={data.customer.name} /><div className="detail-grid"><section className="panel"><h2>Customer 360</h2><p>{data.customer.company}</p><p>{data.customer.email}</p><p>{data.customer.phone}</p></section><section className="panel"><h2>Timeline</h2>{data.activities.map((item) => <div className="timeline-item" key={item._id}><strong>{item.title}</strong><p>{item.body}</p></div>)}</section></div></>;
}
function Emails() {
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery({ queryKey: ['emails'], queryFn: () => get('/emails') });
  const [form, setForm] = useState({ subject: '', body: '', sender: '' });
  const mutation = useMutation({ mutationFn: () => post('/emails/process', form), onSuccess: () => { qc.invalidateQueries({ queryKey: ['emails'] }); toast.success('Email processed'); setForm({ subject: '', body: '', sender: '' }); } });
  if (isLoading) return <Loading />; if (error) return <ErrorState error={error} />;
  return <><PageHeader title="Email Intelligence" /><form className="panel email-form" onSubmit={(e) => { e.preventEvent?.(); e.preventDefault(); mutation.mutate(); }}><input placeholder="Sender" value={form.sender} onChange={(e) => setForm({...form,sender:e.target.value})}/><input placeholder="Subject" value={form.subject} onChange={(e) => setForm({...form,subject:e.target.value})}/><textarea placeholder="Email body" value={form.body} onChange={(e) => setForm({...form,body:e.target.value})}/><button className="primary">Process email</button></form><div className="card-list">{data.map((email) => <section className="panel" key={email._id}><div><strong>{email.subject}</strong><p>{email.sender}</p></div><div><span className={`badge ${email.sentiment}`}>{email.sentiment}</span><span className={`badge ${email.urgency}`}>{email.urgency}</span></div></section>)}</div></>;
}
function Meetings() { return <CrudPage title="Meetings" endpoint="meetings" fields={[['title','Title'],['startTime','Start'],['endTime','End'],['status','Status'],['notes','Notes']]}/>; }
function Invoices() { return <CrudPage title="Invoices" endpoint="invoices" fields={[['amount','Amount'],['dueDate','Due date'],['status','Status'],['pdfUrl','PDF'],['lineItems','Line items']]}/>; }
function Collections() {
  const { data, isLoading, error } = useQuery({ queryKey: ['collections'], queryFn: () => get('/collections') });
  if (isLoading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  return <>
    <PageHeader title="Collections & Customer Risk" />
    <p className="page-intro">Prioritize overdue accounts while checking for support issues that could make a payment reminder the wrong next step.</p>
    <div className="metric-grid">
      <section className="metric-card"><span>Accounts overdue</span><strong>{data.totals.accounts}</strong></section>
      <section className="metric-card"><span>Overdue balance</span><strong>{money.format(data.totals.overdueBalance)}</strong></section>
      <section className="metric-card"><span>High risk</span><strong>{data.totals.highRisk}</strong></section>
      <section className="metric-card"><span>Review date</span><strong>{new Date(data.asOf).toLocaleDateString()}</strong></section>
    </div>
    <section className="panel table-wrap">
      <table><thead><tr><th>Customer</th><th>Balance</th><th>Invoices</th><th>Oldest overdue</th><th>Risk</th><th>Why it needs attention</th><th>Suggested next step</th></tr></thead>
        <tbody>{data.accounts.map((account) => <tr key={account.customer.id}>
          <td><strong>{account.customer.company || account.customer.name}</strong><small className="table-subtext">{account.customer.email || account.customer.name}</small></td>
          <td>{money.format(account.overdueBalance)}</td><td>{account.overdueInvoices}</td><td>{account.oldestDaysOverdue} days</td>
          <td><span className={`badge ${account.risk}`}>{account.risk}</span></td>
          <td>{account.reasons.map((reason) => <span className="reason-chip" key={reason}>{reason}</span>)}</td>
          <td>{account.nextAction}</td>
        </tr>)}</tbody>
      </table>
      {data.accounts.length === 0 && <div className="empty">No overdue invoices. Accounts with a due date in the past and a sent or overdue status will appear here.</div>}
    </section>
  </>;
}
function Tickets() { return <CrudPage title="Tickets" endpoint="tickets" fields={[['issue','Issue'],['priority','Priority'],['status','Status'],['resolution','Resolution'],['customerId','Customer']]}/>; }
function Reports() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ['reports'], queryFn: () => get('/reports') });
  const mutation = useMutation({ mutationFn: () => post('/reports/generate', { title: 'NxtBiz Executive Report', type: 'executive' }), onSuccess: () => qc.invalidateQueries({queryKey:['reports']}) });
  return <><PageHeader title="Reports" action={<button className="primary" onClick={() => mutation.mutate()}>Generate report</button>} /><section className="panel table-wrap">{isLoading ? <Loading/> : <table><thead><tr><th>Title</th><th>Type</th><th>Summary</th><th>PDF</th></tr></thead><tbody>{data.map((r)=><tr key={r._id}><td>{r.title}</td><td>{r.type}</td><td>{r.summary}</td><td>{r.pdfUrl ? <a href={`${apiOrigin}${r.pdfUrl}`} target="_blank" rel="noreferrer">Download</a> : '-'}</td></tr>)}</tbody></table>}</section></>;
}
function CRM() {
  const { data = [], isLoading } = useQuery({queryKey:['crm'],queryFn:()=>get('/crm')});
  return <><PageHeader title="CRM Timeline"/><section className="panel">{isLoading?<Loading/>:data.map((item)=><div className="timeline-item" key={item._id}><strong>{item.title}</strong><p>{item.body}</p></div>)}</section></>;
}
function Workflows() { return <CrudPage title="Workflows" endpoint="workflows" fields={[['name','Name'],['trigger','Trigger'],['condition','Condition'],['action','Action'],['enabled','Enabled']]}/>; }
function AIControl() {
  const { data: agents=[] } = useQuery({queryKey:['agents'],queryFn:()=>get('/agents')});
  const { data: executions=[] } = useQuery({queryKey:['executions'],queryFn:()=>get('/agents/executions')});
  const mutation = useMutation({mutationFn:()=>post('/agents/run',{subject:'Operations review',body:'Please coordinate the current operational follow-up'})});
  return <><PageHeader title="AI Control Center" action={<button className="primary" onClick={()=>mutation.mutate()}>Run orchestration</button>} /><div className="detail-grid"><section className="panel"><h2>Agents</h2>{agents.map((a)=><div className="agent-row" key={a.agentId}><Bot size={18}/><strong>{a.name}</strong><span className="badge">{a.status}</span></div>)}</section><section className="panel"><h2>Recent executions</h2>{executions.map((e)=><div className="timeline-item" key={e._id}><strong>{e.agentId}</strong><p>{e.status}</p></div>)}</section></div></>;
}
function Settings() {
  const [query,setQuery]=useState('');
  const {data=[]}=useQuery({queryKey:['memory',query],queryFn:()=>get(`/memory/search${query?`?q=${encodeURIComponent(query)}`:''}`)});
  const {data:settings,isLoading:settingsLoading}=useQuery({queryKey:['settings'],queryFn:()=>get('/settings')});
  return <><PageHeader title="Memory & Settings"/><div className="detail-grid">
    <section className="panel"><h2>Runtime settings</h2>{settingsLoading ? <Loading/> : settings && <div className="runtime-grid">
      <div><span>Environment</span><strong>{settings.environment}</strong></div>
      <div><span>Database</span><strong>{settings.database.connected ? 'Connected' : 'Disconnected'}</strong></div>
      <div><span>Redis</span><strong>{settings.redis.configured ? 'Configured' : 'Fallback mode'}</strong></div>
      <div><span>Queue</span><strong>{settings.redis.queueAvailable ? 'Active' : 'Synchronous'}</strong></div>
      <div><span>Queue concurrency</span><strong>{settings.queue.concurrency}</strong></div>
      <div><span>Retry attempts</span><strong>{settings.queue.attempts}</strong></div>
      <div><span>PDF storage</span><strong>{settings.pdfStorage}</strong></div>
    </div>}</section>
    <section className="panel"><h2>Memory search</h2><div className="search-row"><Search/><input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search customer and agent memory"/></div><div className="card-list">{data.map((m)=><div className="memory-row" key={m._id}><strong>{m.key}</strong><span>{m.source}</span></div>)}</div></section>
  </div></>;
}
function UsersPage() { return <CrudPage title="Users" endpoint="users" fields={[['name','Name'],['email','Email'],['role','Role'],['active','Active']]}/>; }

function Protected({ auth, children }) {
  if (auth.restoring) return <Loading />;
  return auth.token ? <Shell auth={auth}>{children}</Shell> : <Navigate to="/login" replace />;
}

function App() {
  const auth = useAuth();
  return <BrowserRouter><Toaster position="top-right"/><Routes>
    <Route path="/login" element={<AuthPage mode="login" auth={auth}/>}/>
    <Route path="/register" element={<AuthPage mode="register" auth={auth}/>}/>
    <Route path="*" element={<Protected auth={auth}><Routes>
      <Route path="/" element={<Dashboard/>}/><Route path="/users" element={<UsersPage/>}/><Route path="/customers" element={<Customers/>}/><Route path="/customers/:id" element={<CustomerDetail/>}/><Route path="/emails" element={<Emails/>}/><Route path="/meetings" element={<Meetings/>}/><Route path="/invoices" element={<Invoices/>}/><Route path="/collections" element={<Collections/>}/><Route path="/tickets" element={<Tickets/>}/><Route path="/reports" element={<Reports/>}/><Route path="/crm" element={<CRM/>}/><Route path="/workflows" element={<Workflows/>}/><Route path="/ai-control" element={<AIControl/>}/><Route path="/settings" element={<Settings/>}/>
    </Routes></Protected>}/>
  </Routes></BrowserRouter>;
}
export default App;
