const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
require("dotenv").config();
const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;

const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').trim();
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || 'Oakkwood%15').trim();
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'oakk-wood-admin-secret';
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_SETTINGS = {
  admissionsOpen: true,
  sessionLabel: '2026-2027',
  schoolTimings: 'Mon – Sat: 8:00 AM – 2:30 PM'
};

if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI environment variable is not set.');
  process.exit(1);
}

// ---- Connect to MongoDB ----
mongoose.connect(MONGODB_URI, {
  serverSelectionTimeoutMS: 10000,
  connectTimeoutMS: 10000,
})
  .then(() => console.log('Connected to MongoDB successfully'))
  .catch(err => {
    console.error('MongoDB connection error:', err.message);
    console.warn('Server will continue running — admissions API may be unavailable until MongoDB is reachable.');
  });

mongoose.connection.on('error', err => {
  console.error('MongoDB runtime error:', err.message);
});

mongoose.connection.on('disconnected', () => {
  console.warn('MongoDB disconnected. Attempting to reconnect...');
});

// ---- Admission Schema ----
const admissionSchema = new mongoose.Schema({
  inquiryType:    { type: String, default: 'admission', enum: ['admission', 'contact'] },
  studentName:    { type: String, default: '', trim: true },
  dateOfBirth:    { type: String, default: '' },
  gender:         { type: String, default: '', enum: ['male', 'female', 'other', ''] },
  classApplied:   { type: String, default: '' },
  previousSchool: { type: String, default: '' },
  parentName:     { type: String, required: true, trim: true },
  parentPhone:    { type: String, required: true },
  parentEmail:    { type: String, required: true, lowercase: true, trim: true },
  address:        { type: String, default: '' },
  message:        { type: String, default: '' },
  applicationId:  { type: String, unique: true },
  status:         { type: String, default: 'pending', enum: ['pending', 'reviewed', 'accepted', 'rejected'] },
  submittedAt:    { type: Date, default: Date.now }
});

admissionSchema.pre('save', function (next) {
  if (!this.applicationId) {
    const year = new Date().getFullYear();
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    this.applicationId = `OWS-${year}-${rand}`;
  }
  next();
});

const Admission = mongoose.model('Admission', admissionSchema);

const settingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'site' },
  admissionsOpen: { type: Boolean, default: true },
  sessionLabel: { type: String, default: '2026-2027', trim: true },
  schoolTimings: { type: String, default: 'Mon – Sat: 8:00 AM – 2:30 PM', trim: true },
  updatedAt: { type: Date, default: Date.now }
});

const Settings = mongoose.model('Settings', settingsSchema);

async function getSettingsDoc() {
  if (mongoose.connection.readyState !== 1) {
    return { ...DEFAULT_SETTINGS };
  }

  let doc = await Settings.findOne({ key: 'site' });
  if (!doc) {
    doc = await Settings.create({ key: 'site', ...DEFAULT_SETTINGS });
  }
  return doc;
}

function publicSettings(doc) {
  return {
    admissionsOpen: Boolean(doc.admissionsOpen),
    sessionLabel: doc.sessionLabel || DEFAULT_SETTINGS.sessionLabel,
    schoolTimings: doc.schoolTimings || DEFAULT_SETTINGS.schoolTimings
  };
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) {
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function createToken() {
  const payload = Buffer.from(JSON.stringify({
    user: ADMIN_USERNAME,
    exp: Date.now() + TOKEN_TTL_MS
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, signature] = token.split('.');
  const expected = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return false;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!verifyToken(token)) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Please log in again.' });
  }
  next();
}

function dbReady(res) {
  if (mongoose.connection.readyState === 1) return true;
  res.status(503).json({
    success: false,
    message: 'Database is not connected. Please try again shortly or contact the school directly at 7409293125.'
  });
  return false;
}

// ---- Middleware ----
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ---- Public settings ----
app.get('/settings', async (req, res) => {
  try {
    const doc = await getSettingsDoc();
    res.json({ success: true, ...publicSettings(doc) });
  } catch (err) {
    res.json({ success: true, ...DEFAULT_SETTINGS });
  }
});

// ---- Admin auth ----
app.post('/admin/login', (req, res) => {
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';

  if (!safeEqual(username, ADMIN_USERNAME) || !safeEqual(password, ADMIN_PASSWORD)) {
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  }

  res.json({
    success: true,
    token: createToken(),
    expiresIn: TOKEN_TTL_MS
  });
});

app.put('/admin/settings', requireAdmin, async (req, res) => {
  if (!dbReady(res)) return;

  try {
    const updates = { updatedAt: new Date() };

    if (typeof req.body.admissionsOpen === 'boolean') {
      updates.admissionsOpen = req.body.admissionsOpen;
    }

    if (typeof req.body.sessionLabel === 'string') {
      const sessionLabel = req.body.sessionLabel.trim();
      if (sessionLabel.length < 4 || sessionLabel.length > 32) {
        return res.status(400).json({ success: false, message: 'Session must be between 4 and 32 characters.' });
      }
      updates.sessionLabel = sessionLabel;
    }

    if (typeof req.body.schoolTimings === 'string') {
      const schoolTimings = req.body.schoolTimings.trim();
      if (schoolTimings.length < 4 || schoolTimings.length > 64) {
        return res.status(400).json({ success: false, message: 'School timings must be between 4 and 64 characters.' });
      }
      updates.schoolTimings = schoolTimings;
    }

    const doc = await Settings.findOneAndUpdate(
      { key: 'site' },
      { $set: updates, $setOnInsert: { key: 'site' } },
      { new: true, upsert: true }
    );

    res.json({ success: true, ...publicSettings(doc) });
  } catch (err) {
    console.error('Error updating settings:', err.message);
    res.status(500).json({ success: false, message: 'Could not save settings.' });
  }
});

app.patch('/admissions/:id/status', requireAdmin, async (req, res) => {
  if (!dbReady(res)) return;

  const allowed = ['pending', 'reviewed', 'accepted', 'rejected'];
  const status = req.body.status;
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status.' });
  }

  try {
    const admission = await Admission.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!admission) {
      return res.status(404).json({ success: false, message: 'Application not found.' });
    }
    res.json({ success: true, data: admission });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /admissions — Submit admission or contact inquiry
app.post('/admissions', async (req, res) => {
  if (!dbReady(res)) return;

  try {
    const settings = await getSettingsDoc();
    const inquiryType = settings.admissionsOpen ? 'admission' : 'contact';

    const {
      studentName, dateOfBirth, gender, classApplied, previousSchool,
      parentName, parentPhone, parentEmail, address, message
    } = req.body;

    const errors = [];
    if (!parentName || parentName.trim().length < 2) {
      errors.push(inquiryType === 'contact' ? 'Name is required (min 2 chars)' : 'Parent name is required (min 2 chars)');
    }
    if (!parentPhone || !/^\d{10,}$/.test(parentPhone)) errors.push('Valid phone number is required (min 10 digits)');
    if (!parentEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) errors.push('Valid email address is required');

    if (inquiryType === 'admission') {
      if (!studentName || studentName.trim().length < 2) errors.push('Student name is required (min 2 chars)');
      if (!dateOfBirth) errors.push('Date of birth is required');
      if (!gender || !['male', 'female', 'other'].includes(gender)) errors.push('Valid gender is required');
      if (!classApplied) errors.push('Class applied is required');
      if (!address || address.trim().length < 10) errors.push('Full address is required (min 10 chars)');
    } else if (!message || message.trim().length < 10) {
      errors.push('Message is required (min 10 chars)');
    }

    if (errors.length > 0) {
      return res.status(400).json({ success: false, errors });
    }

    const admission = new Admission({
      inquiryType,
      studentName: inquiryType === 'admission' ? studentName.trim() : parentName.trim(),
      dateOfBirth: inquiryType === 'admission' ? dateOfBirth : '',
      gender: inquiryType === 'admission' ? gender : '',
      classApplied: inquiryType === 'admission' ? classApplied : 'contact',
      previousSchool: previousSchool || '',
      parentName: parentName.trim(),
      parentPhone,
      parentEmail,
      address: inquiryType === 'admission' ? address.trim() : '',
      message: message || ''
    });

    await admission.save();

    console.log(`New ${inquiryType}: ${admission.applicationId} — ${admission.parentName}`);

    res.status(201).json({
      success: true,
      message: inquiryType === 'admission'
        ? 'Application submitted successfully'
        : 'Message sent successfully',
      applicationId: admission.applicationId,
      inquiryType
    });

  } catch (err) {
    console.error('Error saving admission:', err.message);
    res.status(500).json({
      success: false,
      message: 'Server error. Please try again later.'
    });
  }
});

app.get('/admissions/stats', requireAdmin, async (req, res) => {
  try {
    const total = await Admission.countDocuments();
    const pending = await Admission.countDocuments({ status: 'pending' });
    const accepted = await Admission.countDocuments({ status: 'accepted' });
    res.json({ success: true, total, pending, accepted });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/admissions', requireAdmin, async (req, res) => {
  try {
    const admissions = await Admission.find().sort({ submittedAt: -1 });
    res.json({
      success: true,
      count: admissions.length,
      data: admissions
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Oakk Wood School Backend',
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Oakk Wood School server running on port ${PORT}`);
});
