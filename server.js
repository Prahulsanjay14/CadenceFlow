import express from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { parse } from 'csv-parse/sync';
import { fileURLToPath } from 'node:url';

export const stages = ['New', 'Contacted', 'Replied', 'Qualified', 'Closed'];
export const channels = ['Email', 'Call', 'LinkedIn'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = value => typeof value === 'string' ? value.trim() : '';
const account = mongoose.model('Account', new mongoose.Schema({
  email: { type: String, unique: true, required: true }, passwordHash: String
}));
const leadSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 120 },
  email: { type: String, required: true, maxlength: 254 },
  stage: { type: String, enum: stages, default: stages[0] },
  steps: { type: [String], default: () => [...channels] },
  position: { type: Number, default: 0 }
}, { timestamps: true });
leadSchema.index({ owner: 1, email: 1 }, { unique: true });
const Lead = mongoose.model('Lead', leadSchema);

export function leadInput(input) {
  const name = text(input?.name);
  const email = text(input?.email).toLowerCase();
  const stage = text(input?.stage) || stages[0];
  if (!name || name.length > 120 || email.length > 254 || !emailPattern.test(email) || !stages.includes(stage)) {
    throw Object.assign(new Error('Enter a valid name, email and stage.'), { status: 400 });
  }
  return { name, email, stage };
}

export function createApp(secret) {
  if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET to at least 32 characters.');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));
  const serve = name => (_req, res) => res.sendFile(fileURLToPath(new URL(name, import.meta.url)));
  app.get('/', serve('index.html'));
  app.get('/app.js', serve('app.js'));
  app.get('/api/health', (_req, res) => res.json({ ready: mongoose.connection.readyState === 1 }));
  app.post('/api/register', async (req, res) => {
    const email = text(req.body?.email).toLowerCase();
    const password = req.body?.password;
    if (email.length > 254 || !emailPattern.test(email) || typeof password !== 'string' || password.length < 10 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Use a valid email and a password of at least 10 characters and at most 72 bytes.' });
    }
    await account.create({ email, passwordHash: await bcrypt.hash(password, 12) });
    res.status(201).json({ email });
  });
  app.post('/api/login', async (req, res) => {
    const email = text(req.body?.email).toLowerCase();
    const password = req.body?.password;
    const user = email.length <= 254 && await account.findOne({ email });
    if (!user || typeof password !== 'string' || Buffer.byteLength(password) > 72 || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    res.json({ token: jwt.sign({}, secret, { algorithm: 'HS256', subject: String(user.id), expiresIn: '2h' }) });
  });
  app.use('/api', (req, res, next) => {
    try {
      const token = req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
      const claims = jwt.verify(token, secret, { algorithms: ['HS256'] });
      if (!mongoose.isObjectIdOrHexString(claims.sub)) throw new Error();
      req.owner = new mongoose.Types.ObjectId(claims.sub);
    } catch {
      return res.status(401).json({ error: 'Please sign in.' });
    }
    next();
  });
  app.get('/api/me', async (req, res) => {
    const user = await account.findById(req.owner).select('email');
    res.json({ email: user?.email });
  });
  app.get('/api/leads', async (req, res) => {
    const page = Math.min(10000, Math.max(1, parseInt(req.query.page, 10) || 1));
    const term = text(req.query.q).slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = { owner: req.owner };
    if (term) filter.$or = ['name', 'email'].map(field => ({ [field]: { $regex: term, $options: 'i' } }));
    const [items, total] = await Promise.all([Lead.find(filter).sort({ _id: -1 }).skip((page - 1) * 10).limit(10), Lead.countDocuments(filter)]);
    res.json({ items, total, page });
  });
  app.get('/api/metrics', async (req, res) => {
    const groups = await Lead.aggregate([{ $match: { owner: req.owner } }, { $group: { _id: '$stage', count: { $sum: 1 } } }]);
    const counts = Object.fromEntries(stages.map(stage => [stage, 0]));
    for (const row of groups) counts[row._id] = row.count;
    const reached = counts.Contacted + counts.Replied + counts.Qualified + counts.Closed;
    res.json({ counts, replyRate: reached ? (reached - counts.Contacted) / reached : 0 });
  });
  app.post('/api/leads', async (req, res) => res.status(201).json(await Lead.create({ ...leadInput(req.body), owner: req.owner })));
  app.post('/api/import', async (req, res) => {
    if (typeof req.body?.csv !== 'string') return res.status(400).json({ error: 'Provide CSV text.' });
    let rows;
    try { rows = parse(req.body.csv, { columns: true, bom: true, skip_empty_lines: true, max_record_size: 2048 }); }
    catch { return res.status(400).json({ error: 'Invalid CSV.' }); }
    if (rows.length > 300) return res.status(400).json({ error: 'Import at most 300 rows at a time.' });
    let added = 0;
    let duplicates = 0;
    const errors = [];
    for (const [index, row] of rows.entries()) {
      try { await Lead.create({ ...leadInput(row), owner: req.owner }); added++; }
      catch (error) {
        if (error.code === 11000) duplicates++;
        else if (error.status === 400) errors.push({ row: index + 2, error: error.message });
        else throw error;
      }
    }
    res.json({ added, duplicates, errors });
  });
  app.param('id', (req, res, next, id) => {
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ error: 'Invalid lead ID.' });
    req.leadFilter = { _id: id, owner: req.owner };
    next();
  });
  const sendLead = (res, lead) => lead ? res.json(lead) : res.status(404).json({ error: 'Lead not found.' });
  app.get('/api/leads/:id', async (req, res) => sendLead(res, await Lead.findOne(req.leadFilter)));
  app.put('/api/leads/:id', async (req, res) => sendLead(res, await Lead.findOneAndUpdate(req.leadFilter, { $set: leadInput(req.body) }, { new: true, runValidators: true })));
  app.delete('/api/leads/:id', async (req, res) => {
    if (!(await Lead.findOneAndDelete(req.leadFilter))) return sendLead(res, null);
    res.sendStatus(204);
  });
  app.put('/api/leads/:id/sequence', async (req, res) => {
    const steps = req.body?.steps;
    const version = req.body?.version;
    if (!Array.isArray(steps) || steps.length > 12 || steps.some(step => !channels.includes(step)) || !Number.isSafeInteger(version) || version < 0) {
      return res.status(400).json({ error: 'Provide valid channels and the current version.' });
    }
    const lead = await Lead.findOneAndUpdate({ ...req.leadFilter, __v: version }, { $set: { steps, position: 0 }, $inc: { __v: 1 } }, { new: true });
    return lead ? res.json(lead) : res.status(409).json({ error: 'Sequence changed or lead is unavailable. Refresh and retry.' });
  });
  app.post('/api/leads/:id/advance', async (req, res) => {
    const { position, version } = req.body ?? {};
    if (![position, version].every(number => Number.isSafeInteger(number) && number >= 0) || position >= 12) {
      return res.status(400).json({ error: 'Provide the current position and version.' });
    }
    const lead = await Lead.findOneAndUpdate(
      { ...req.leadFilter, position, __v: version, ['steps.' + position]: { $exists: true } },
      { $inc: { position: 1, __v: 1 } }, { new: true }
    );
    return lead ? res.json(lead) : res.status(409).json({ error: 'Sequence changed, completed or unavailable. Refresh and retry.' });
  });
  app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));
  app.use((error, _req, res, _next) => {
    if (error.code === 11000) return res.status(409).json({ error: 'This email already exists.' });
    if (error.status === 400 || error.status === 413) return res.status(error.status).json({ error: 'Invalid or oversized request.' });
    console.error(error.message);
    res.status(500).json({ error: 'Unexpected server error.' });
  });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const app = createApp(process.env.JWT_SECRET);
  await mongoose.connect(process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/cadenceflow');
  await Promise.all([account.init(), Lead.init()]);
  app.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1');
}
