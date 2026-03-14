const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
require("dotenv").config();
const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;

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

// Handle connection errors after initial connect
mongoose.connection.on('error', err => {
  console.error('MongoDB runtime error:', err.message);
});

mongoose.connection.on('disconnected', () => {
  console.warn('MongoDB disconnected. Attempting to reconnect...');
});

// ---- Admission Schema ----
const admissionSchema = new mongoose.Schema({
  studentName:    { type: String, required: true, trim: true },
  dateOfBirth:    { type: String, required: true },
  gender:         { type: String, required: true, enum: ['male', 'female', 'other'] },
  classApplied:   { type: String, required: true },
  previousSchool: { type: String, default: '' },
  parentName:     { type: String, required: true, trim: true },
  parentPhone:    { type: String, required: true },
  parentEmail:    { type: String, required: true, lowercase: true, trim: true },
  address:        { type: String, required: true },
  message:        { type: String, default: '' },
  applicationId:  { type: String, unique: true },
  status:         { type: String, default: 'pending', enum: ['pending', 'reviewed', 'accepted', 'rejected'] },
  submittedAt:    { type: Date, default: Date.now }
});

// Auto-generate application ID before saving
admissionSchema.pre('save', function (next) {
  if (!this.applicationId) {
    const year = new Date().getFullYear();
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    this.applicationId = `OWS-${year}-${rand}`;
  }
  next();
});

const Admission = mongoose.model('Admission', admissionSchema);

// ---- Middleware ----
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from public/
app.use(express.static(path.join(__dirname, 'public')));

// ---- API Routes ----

// POST /admissions — Submit new admission
app.post('/admissions', async (req, res) => {
  // Check if MongoDB is connected
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: 'Database is not connected. Please try again shortly or contact the school directly at 7409293125.'
    });
  }

  try {
    const {
      studentName, dateOfBirth, gender, classApplied, previousSchool,
      parentName, parentPhone, parentEmail, address, message
    } = req.body;

    // Basic validation
    const errors = [];
    if (!studentName || studentName.trim().length < 2) errors.push('Student name is required (min 2 chars)');
    if (!dateOfBirth) errors.push('Date of birth is required');
    if (!gender || !['male', 'female', 'other'].includes(gender)) errors.push('Valid gender is required');
    if (!classApplied) errors.push('Class applied is required');
    if (!parentName || parentName.trim().length < 2) errors.push('Parent name is required (min 2 chars)');
    if (!parentPhone || !/^\d{10,}$/.test(parentPhone)) errors.push('Valid phone number is required (min 10 digits)');
    if (!parentEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) errors.push('Valid email address is required');
    if (!address || address.trim().length < 10) errors.push('Full address is required (min 10 chars)');

    if (errors.length > 0) {
      return res.status(400).json({ success: false, errors });
    }

    const admission = new Admission({
      studentName: studentName.trim(),
      dateOfBirth,
      gender,
      classApplied,
      previousSchool: previousSchool || '',
      parentName: parentName.trim(),
      parentPhone,
      parentEmail,
      address: address.trim(),
      message: message || ''
    });

    await admission.save();

    console.log(`New admission: ${admission.applicationId} — ${admission.studentName} (${admission.classApplied})`);

    res.status(201).json({
      success: true,
      message: 'Application submitted successfully',
      applicationId: admission.applicationId
    });

  } catch (err) {
    console.error('Error saving admission:', err.message);
    res.status(500).json({
      success: false,
      message: 'Server error. Please try again later.'
    });
  }
});

// GET /admissions/stats — Basic stats
app.get('/admissions/stats', async (req, res) => {
  try {
    const total = await Admission.countDocuments();
    const pending = await Admission.countDocuments({ status: 'pending' });
    res.json({ success: true, total, pending });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
//get all admissions
app.get('/admissions', async (req, res) => {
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

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Oakk Wood School Backend',
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

// All other routes → serve the frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ---- Start Server ----
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Oakk Wood School server running on port ${PORT}`);
});
