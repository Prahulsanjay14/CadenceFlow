import React, { useEffect, useState } from 'https://esm.sh/react@19.1.1';
import { createRoot } from 'https://esm.sh/react-dom@19.1.1/client?deps=react@19.1.1';

const h = React.createElement;
const stages = ['New', 'Contacted', 'Replied', 'Qualified', 'Closed'];
const button = (label, click, disabled = false) => h('button', { type: 'button', onClick: click, disabled }, label);
const label = (caption, field) => h('label', null, caption, field);
const input = (name, type = 'text', value = '') => h('input', { name, type, defaultValue: value, required: true });
const stageSelect = stage => h('select', { name: 'stage', defaultValue: stage }, stages.map(item => h('option', { key: item }, item)));
const formData = event => Object.fromEntries(new FormData(event.currentTarget));

function App() {
  const [token, setToken] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0 });
  const [metrics, setMetrics] = useState(null);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);

  async function api(path, method = 'GET', body) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/' + path, { method, headers, body: body && JSON.stringify(body) });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) {
      if (token && response.status === 401) setToken('');
      throw new Error(result.error);
    }
    return result;
  }

  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setSearch(query); }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!token) return;
    let current = true;
    Promise.all([api('leads?' + new URLSearchParams({ q: search, page })), api('metrics')])
      .then(([leads, stats]) => {
        if (!current) return;
        if (page > 1 && leads.items.length === 0) setPage(page - 1);
        else setData(leads);
        setMetrics(stats);
      })
      .catch(error => { if (current) setMessage(error.message); });
    return () => { current = false; };
  }, [token, search, page, revision]);

  async function action(work) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try { await work(); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); refresh(value => value + 1); }
  }

  function auth(event) {
    event.preventDefault();
    const values = formData(event);
    const register = event.nativeEvent.submitter?.value === 'register';
    action(async () => {
      if (register) await api('register', 'POST', values);
      setToken((await api('login', 'POST', values)).token);
    });
  }

  function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { name, email, stage, steps } = formData(event);
    action(async () => {
      if (editing) {
        await api('leads/' + editing._id, 'PUT', { name, email, stage });
        if (steps !== editing.steps.join(', ')) {
          await api('leads/' + editing._id + '/sequence', 'PUT', {
            version: editing.__v, steps: steps.split(',').map(step => step.trim()).filter(Boolean)
          });
        }
        setEditing(null);
      } else {
        await api('leads', 'POST', { name, email, stage });
        form.reset();
        setQuery('');
        setPage(1);
      }
    });
  }

  const editor = item => h('form', { onSubmit: save },
    label('Name', input('name', 'text', item?.name)),
    label('Email', input('email', 'email', item?.email)),
    label('Stage', stageSelect(item?.stage || stages[0])),
    item && label('Sequence channels (comma separated)', h('input', { name: 'steps', defaultValue: item.steps.join(', ') })),
    h('button', { disabled: busy }, item ? 'Save changes' : 'Add lead'),
    item && button('Cancel', () => setEditing(null)));

  return h(React.Fragment, null,
    h('header', null, h('h1', null, 'CadenceFlow'), token && button('Sign out', () => { setToken(''); setMessage(''); setEditing(null); setData({ items: [], total: 0 }); setMetrics(null); setQuery(''); setPage(1); })),
    h('p', { role: 'alert' }, message),
    !token ? h('section', null, h('h2', null, 'Lead workspace'), h('form', { onSubmit: auth },
      label('Email', input('email', 'email')), label('Password', input('password', 'password')),
      h('button', { disabled: busy }, 'Sign in'), h('button', { value: 'register', disabled: busy }, 'Create account'))) :
      h(React.Fragment, null,
        h('section', { className: 'metrics', 'aria-label': 'Pipeline metrics' },
          stages.map(stage => h('div', { key: stage }, stage, h('strong', null, metrics?.counts[stage] ?? '…'))),
          h('div', null, 'Reply rate', h('strong', null, metrics ? Math.round(metrics.replyRate * 100) + '%' : '…'))),
        h('section', null, h('h2', null, 'Add a lead'), editor(null)),
        h('section', null, h('h2', null, 'Import CSV'), h('p', null, 'Headers: name, email, stage. Stage is optional.'),
          label('CSV file', h('input', { type: 'file', accept: '.csv,text/csv', disabled: busy, onChange: event => {
            const picker = event.currentTarget;
            const file = picker.files[0];
            if (!file) return;
            action(async () => {
              const result = await api('import', 'POST', { csv: await file.text() });
              setMessage([result.added + ' added, ' + result.duplicates + ' duplicates skipped.', ...result.errors.map(issue => 'Row ' + issue.row + ': ' + issue.error)].join('\n'));
              picker.value = '';
            });
          } }))),
        h('section', null, h('h2', null, 'Leads'),
          label('Search by name or email', h('input', { type: 'search', value: query, onChange: event => setQuery(event.target.value) }))),
        data.items.map(item => h('article', { key: item._id },
          h('h3', null, item.name),
          h('p', null, item.email, ' · ', item.stage),
          h('p', null, item.steps[item.position] ? 'Next step: ' + item.steps[item.position] : 'Sequence complete'),
          h('div', { className: 'row' },
            button('Advance step', () => action(() => api('leads/' + item._id + '/advance', 'POST', { position: item.position, version: item.__v })), busy || item.position >= item.steps.length),
            button('Edit', () => setEditing(item), busy),
            button('Delete', () => { if (confirm('Delete this lead?')) action(() => api('leads/' + item._id, 'DELETE')); }, busy)))),
        h('nav', { 'aria-label': 'Lead pages' }, button('Previous', () => setPage(page - 1), page === 1), h('span', null, 'Page ', page, ' · ', data.total, ' leads'), button('Next', () => setPage(page + 1), page * 10 >= data.total)),
        editing && h('dialog', { ref: dialog => { if (dialog && !dialog.open) dialog.showModal(); }, onCancel: () => setEditing(null) },
          h('h2', null, 'Edit lead'), message && h('p', { role: 'alert' }, message), editor(editing))));
}

createRoot(document.getElementById('root')).render(h(App));
