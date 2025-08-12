import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DB_PATH = path.join(__dirname, 'db.json');

async function loadDB() {
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    const empty = { teachers: [], students: [], parents: [], assignments: [], done: [] };
    await fs.writeFile(DB_PATH, JSON.stringify(empty, null, 2));
    return empty;
  }
}
async function saveDB(db) { await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2)); }

const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const today = () => new Date().toISOString().slice(0,10);

const teacherView = (t) => ({ id: t.id, name: t.name });
const studentView = (s) => ({ id: s.id, name: s.name, class: s.class, code: s.code });
const parentView = (p) => ({ id: p.id, name: p.name, code: p.code, students: p.students });

async function authTeacher(req, res, next){
  const id = req.header('x-teacher-id');
  const token = req.header('x-auth-token');
  const db = await loadDB();
  const t = db.teachers.find(t => t.id === id && t.token === token);
  if (!t) return res.status(401).json({ error: 'Yetkisiz' });
  req.db = db; req.teacher = t; next();
}

app.get('/api/health', (req,res)=> res.json({ ok: true }));

// İlk öğretmen kurulumu
app.post('/api/setup/first-teacher', async (req, res) => {
  const { name, password } = req.body || {};
  if (!name || !password) return res.status(400).json({ error: 'Eksik alan' });
  const db = await loadDB();
  if (db.teachers.length > 0) return res.status(409).json({ error: 'Zaten öğretmen var' });
  const t = { id: uid('TCH'), name, password, token: crypto.randomUUID() };
  db.teachers.push(t);
  await saveDB(db);
  res.json({ ok: true, teacher: teacherView(t), token: t.token });
});

// Demo verisi
app.post('/api/setup/seed-demo', async (req, res) => {
  const db = await loadDB();
  if (db.teachers.length > 0) return res.status(409).json({ error: 'Mevcut veri var' });
  const t = { id: uid('TCH'), name: 'ogretmen', password: '1234', token: crypto.randomUUID() };
  const s1 = { id: uid('STU'), teacher: t.id, name: 'Ayşe Yılmaz', class: '7/A', code: uid('STU') };
  const s2 = { id: uid('STU'), teacher: t.id, name: 'Ali Demir', class: '7/A', code: uid('STU') };
  const p1 = { id: uid('PAR'), teacher: t.id, name: 'Mehmet Yılmaz', contact: 'mehmet@example.com', code: uid('PAR'), students: [s1.id] };
  const p2 = { id: uid('PAR'), teacher: t.id, name: 'Elif Demir', contact: '0532 000 00 00', code: uid('PAR'), students: [s2.id] };
  const a1 = { id: uid('ASG'), teacher: t.id, title: 'Kesirler Alıştırma', subject: 'Matematik', desc: 'Kitap s.34-36, 1-8', assignedAt: today(), due: today(), targets: ['7/A'], archived: false };
  const a2 = { id: uid('ASG'), teacher: t.id, title: 'Okuma Ödevi', subject: 'Türkçe', desc: '“Mavi Yolculuk” metni', assignedAt: today(), due: today(), targets: [s1.id], archived: false };
  db.teachers.push(t); db.students.push(s1, s2); db.parents.push(p1, p2); db.assignments.push(a1, a2);
  await saveDB(db);
  res.json({ ok: true, teacher: teacherView(t), token: t.token });
});

// Girişler
app.post('/api/login/teacher', async (req, res) => {
  const { name, password } = req.body || {};
  const db = await loadDB();
  const t = db.teachers.find(x => x.name.toLowerCase() === (name||'').toLowerCase() && x.password === password);
  if (!t) return res.status(404).json({ error: 'Öğretmen bulunamadı' });
  if (!t.token) { t.token = crypto.randomUUID(); await saveDB(db); }
  res.json({ ok: true, teacher: teacherView(t), token: t.token });
});

app.post('/api/login/student', async (req, res) => {
  const { name, code } = req.body || {};
  const db = await loadDB();
  const s = db.students.find(x => x.name.toLowerCase() === (name||'').toLowerCase() && x.code === code);
  if (!s) return res.status(404).json({ error: 'Öğrenci bulunamadı' });
  res.json({ ok: true, student: studentView(s) });
});

app.post('/api/login/parent', async (req, res) => {
  const { name, code } = req.body || {};
  const db = await loadDB();
  const p = db.parents.find(x => x.name.toLowerCase() === (name||'').toLowerCase() && x.code === code);
  if (!p) return res.status(404).json({ error: 'Veli bulunamadı' });
  res.json({ ok: true, parent: parentView(p) });
});

// Öğretmen: öğrenciler
app.get('/api/students', authTeacher, async (req, res) => {
  const { db, teacher } = req;
  res.json(db.students.filter(s => s.teacher === teacher.id));
});
app.post('/api/students', authTeacher, async (req, res) => {
  const { name, class: clazz, parentName, parentContact } = req.body || {};
  if (!name || !clazz) return res.status(400).json({ error: 'Ad ve sınıf gerekli' });
  const db = req.db; const teacher = req.teacher;
  const s = { id: uid('STU'), teacher: teacher.id, name, class: clazz, code: uid('STU') };
  db.students.push(s);
  if (parentName) {
    const p = { id: uid('PAR'), teacher: teacher.id, name: parentName, contact: parentContact||'', code: uid('PAR'), students: [s.id] };
    db.parents.push(p);
  }
  await saveDB(db);
  res.json({ ok: true, student: s });
});
app.delete('/api/students/:id', authTeacher, async (req, res) => {
  const db = req.db; const teacher = req.teacher; const { id } = req.params;
  const owned = db.students.find(s => s.id === id && s.teacher === teacher.id);
  if (!owned) return res.status(404).json({ error: 'Bulunamadı' });
  db.students = db.students.filter(s => s.id !== id);
  db.parents.forEach(p => p.students = p.students.filter(sid => sid !== id));
  db.assignments.forEach(a => a.targets = a.targets.filter(t => t !== id));
  db.done = db.done.filter(d => d.student !== id);
  await saveDB(db);
  res.json({ ok: true });
});

// Öğretmen: veliler
app.get('/api/parents', authTeacher, async (req, res) => {
  const { db, teacher } = req;
  res.json(db.parents.filter(p => p.teacher === teacher.id));
});
app.post('/api/parents', authTeacher, async (req, res) => {
  const { name, contact, studentId } = req.body || {};
  if (!name || !studentId) return res.status(400).json({ error: 'Veli adı ve öğrenci gerekli' });
  const db = req.db; const teacher = req.teacher;
  const s = db.students.find(x => x.id === studentId && x.teacher === teacher.id);
  if (!s) return res.status(404).json({ error: 'Öğrenci bulunamadı' });
  const p = { id: uid('PAR'), teacher: teacher.id, name, contact: contact||'', code: uid('PAR'), students: [studentId] };
  db.parents.push(p);
  await saveDB(db);
  res.json({ ok: true, parent: p });
});
app.delete('/api/parents/:id', authTeacher, async (req, res) => {
  const db = req.db; const teacher = req.teacher; const { id } = req.params;
  const owned = db.parents.find(p => p.id === id && p.teacher === teacher.id);
  if (!owned) return res.status(404).json({ error: 'Bulunamadı' });
  db.parents = db.parents.filter(p => p.id !== id);
  await saveDB(db);
  res.json({ ok: true });
});

// Öğretmen: ödevler
app.get('/api/assignments', authTeacher, async (req, res) => {
  const { db, teacher } = req;
  res.json(db.assignments.filter(a => a.teacher === teacher.id));
});
app.post('/api/assignments', authTeacher, async (req, res) => {
  const { title, due, targets, subject, desc } = req.body || {};
  if (!title || !targets || !Array.isArray(targets) || targets.length===0) return res.status(400).json({ error: 'Başlık ve hedef gerekli' });
  const db = req.db; const teacher = req.teacher;
  const a = { id: uid('ASG'), teacher: teacher.id, title, subject: subject||'', desc: desc||'', assignedAt: today(), due: due||today(), targets, archived: false };
  db.assignments.push(a);
  await saveDB(db);
  res.json({ ok: true, assignment: a });
});
app.delete('/api/assignments/:id', authTeacher, async (req, res) => {
  const db = req.db; const teacher = req.teacher; const { id } = req.params;
  const owned = db.assignments.find(a => a.id === id && a.teacher === teacher.id);
  if (!owned) return res.status(404).json({ error: 'Bulunamadı' });
  db.assignments = db.assignments.filter(a => a.id !== id);
  db.done = db.done.filter(d => d.asg !== id);
  await saveDB(db);
  res.json({ ok: true });
});
app.patch('/api/assignments/:id/archive', authTeacher, async (req, res) => {
  const db = req.db; const teacher = req.teacher; const { id } = req.params; const { archived } = req.body || {};
  const a = db.assignments.find(a => a.id === id && a.teacher === teacher.id);
  if (!a) return res.status(404).json({ error: 'Bulunamadı' });
  a.archived = !!archived; await saveDB(db);
  res.json({ ok: true, assignment: a });
});

// Öğrenci: ödev listesi ve tamamla
app.get('/api/assignments/for-student/:studentId', async (req, res) => {
  const { studentId } = req.params; const db = await loadDB();
  const stu = db.students.find(s => s.id === studentId);
  if (!stu) return res.status(404).json({ error: 'Öğrenci bulunamadı' });
  const items = db.assignments.filter(a => a.teacher === stu.teacher && !a.archived && (a.targets.includes(stu.id) || a.targets.includes(stu.class)));
  const withDone = items.map(a => ({ ...a, done: db.done.some(d => d.asg === a.id && d.student === stu.id) }));
  res.json(withDone.sort((a,b)=> a.due.localeCompare(b.due)));
});
app.post('/api/assignments/:id/toggle-done', async (req, res) => {
  let body='';
  req.on('data', chunk => body += chunk);
  req.on('end', async () => {
    try{
      const { id } = req.params; const { studentId } = JSON.parse(body||'{}');
      const db = await loadDB();
      const stu = db.students.find(s => s.id === studentId);
      const a = db.assignments.find(x => x.id === id);
      if (!stu || !a) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      const i = db.done.findIndex(d => d.asg === id && d.student === studentId);
      if (i > -1) db.done.splice(i,1); else db.done.push({ asg: id, student: studentId, at: new Date().toISOString() });
      await saveDB(db);
      res.json({ ok: true });
    }catch(e){ res.status(400).json({ error: 'Hatalı istek' }); }
  });
});

// Veli: çocuklarının ödevleri
app.get('/api/assignments/for-parent/:parentId', async (req, res) => {
  const { parentId } = req.params; const db = await loadDB();
  const p = db.parents.find(p => p.id === parentId);
  if (!p) return res.status(404).json({ error: 'Veli bulunamadı' });
  const kids = p.students.map(id => db.students.find(s => s.id === id)).filter(Boolean);
  const bag = [];
  for (const stu of kids) {
    const list = db.assignments.filter(a => a.teacher === stu.teacher && !a.archived && (a.targets.includes(stu.id) || a.targets.includes(stu.class)));
    list.forEach(a => bag.push({ ...a, student: studentView(stu), done: db.done.some(d => d.asg === a.id && d.student === stu.id) }));
  }
  bag.sort((a,b)=> a.due.localeCompare(b.due));
  res.json(bag);
});

// Dışa/İçe aktar (öğretmen)
app.get('/api/export', authTeacher, async (req,res) => {
  const db = await loadDB();
  res.setHeader('Content-Disposition', 'attachment; filename="odev-takip-veri.json"');
  res.json(db);
});
app.post('/api/import', authTeacher, async (req,res) => {
  const incoming = req.body;
  if (!incoming || !incoming.teachers) return res.status(400).json({ error: 'Hatalı JSON' });
  await saveDB(incoming);
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`▶ Ödev Takip sunucu hazır: http://localhost:${PORT}`));
