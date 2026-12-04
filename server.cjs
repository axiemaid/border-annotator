const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3076;
const INBOX = '/Users/axiemaid/.openclaw/corner-align/inbox';
const DATA_DIR = path.join(__dirname, 'data');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// List available images
app.get('/api/images', (req, res) => {
  const files = fs.readdirSync(INBOX)
    .filter(f => f.endsWith('.jpg') || f.endsWith('.png') || f.endsWith('.jpeg'))
    .filter(f => !f.includes('corner-') && !f.includes('detection') && !f.includes('aligned'));
  res.json({ images: files });
});

// Serve a specific image
app.get('/api/image/:name', (req, res) => {
  const file = path.join(INBOX, req.params.name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
  res.sendFile(file);
});

// Save annotations
app.post('/api/save', (req, res) => {
  const { image_name, annotations, image_dimensions } = req.body;
  if (!image_name) return res.status(400).json({ error: 'image_name required' });
  const out = { image_name, image_dimensions, annotations, saved_at: new Date().toISOString() };
  const fname = image_name.replace(/\.[^.]+$/, '') + '.json';
  fs.writeFileSync(path.join(DATA_DIR, fname), JSON.stringify(out, null, 2));
  res.json({ saved: true, file: fname });
});

// Load annotations
app.get('/api/load/:name', (req, res) => {
  const fname = req.params.name.replace(/\.[^.]+$/, '') + '.json';
  const fpath = path.join(DATA_DIR, fname);
  if (!fs.existsSync(fpath)) return res.json({ found: false });
  res.json({ found: true, ...JSON.parse(fs.readFileSync(fpath, 'utf8')) });
});

app.listen(PORT, () => {
  console.log(`Border annotator: http://localhost:${PORT}`);
});
