/**
 * LinkedIn Instant Industry Badge — options.js
 * Handles resume paste, file upload, save and clear for the options page.
 */

'use strict';

const STORAGE_KEY_RESUME = 'resumeText';

const resumeTextarea = document.getElementById('resume-text');
const charCount      = document.getElementById('char-count');
const fileInput      = document.getElementById('file-input');
const fileName       = document.getElementById('file-name');
const btnSave        = document.getElementById('btn-save');
const btnClear       = document.getElementById('btn-clear');
const saveStatus     = document.getElementById('save-status');

let statusTimer = null;

/* ── Default resume text (pre-seeded from your resume PDF).
   This is used to auto-fill the textarea the first time the
   options page opens so you only need to hit Save once.    ── */
const RESUME_BOOTSTRAP = `Christian Ramirez-Flores
South Bend, IN | github.com/nramichr | linkedin.com/in/flores1212

SKILLS SUMMARY
Programming Languages: Python (Pandas, NumPy), Intermediate SQL (CTEs, View)
Analytics & BI Tools: Tableau, Power BI, QuickSight, Looker, Power Query, Excel, Jupyter Notebooks
Data Handling: Data Wrangling, Profiling, KPI Development, Extract Transform Load (ETL), Workflow Automation, EDA, Data Sourcing
Additional Tools: GitHub, Google Workspace, Slack, SQLite, Kibana, PowerPoint
Spoken Languages: Spanish, English

EXPERIENCE
Health Plus Indiana | Clinical Data Coordinator - Internship   October 2025 - Present
- Process and document sensitive patient information in compliance with HIPAA and FERPA.
- Build Power BI reports to support intake reporting.
- Audit intake records for missing or inconsistent fields.
- Support data-driven workflow improvements.
- Coordinate information across departments.

Amazon | Operations Manager   August 2020 - June 2025
- Conducted in-depth analysis of operational data using spreadsheet analysis.
- Identified insights that led to 70% reduction in shipping errors.
- Leveraged QuickSight and Excel for KPI analysis.
- Developed and maintained weekly reports on project outcomes and error rates.
- Conducted weekly audits to monitor compliance with shipping standards.
- Supervised three Area Managers, overseeing operations for ~150 associates.

PROJECTS
Dry Eye Disease Analysis | Python, MATLAB, Excel, Machine Learning, Feature Engineering   Jan 2026 - Apr 2026
- End-to-end machine learning project to predict Dry Eye Disease using 20,000+ patient records.
- Built and evaluated a Random Forest classification model in Python (scikit-learn), ~70% accuracy.
- Performed data cleaning, feature engineering (BMI calculation), and exploratory data analysis (EDA).
- Analyzed feature importance across lifestyle and health variables.
- Created visualizations using MATLAB, Excel, and Python.

EDUCATION
Ivy Tech Community College — Associate of Science (A.S.) in Informatics   Expected Fall 2026
Indiana University South Bend — Bachelor of Science (B.S.) in Informatics   Expected Fall 2028

CERTIFICATES
Data Analytics Certificate — Correlation One   October 2024 (Honors Graduate)`;

/* ── Load saved resume on open ── */
chrome.storage.local.get(STORAGE_KEY_RESUME, (result) => {
  const saved = result[STORAGE_KEY_RESUME];
  // If no resume saved yet, pre-fill with bootstrap text
  resumeTextarea.value = saved != null ? saved : RESUME_BOOTSTRAP;
  updateCharCount(resumeTextarea.value.length);
});

/* ── Live character count ── */
resumeTextarea.addEventListener('input', () => {
  updateCharCount(resumeTextarea.value.length);
});

function updateCharCount(n) {
  charCount.textContent = n.toLocaleString();
}

/* ── File upload (.txt) ── */
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  fileName.textContent = file.name;
  const reader = new FileReader();
  reader.onload = (e) => {
    resumeTextarea.value = e.target.result;
    updateCharCount(resumeTextarea.value.length);
  };
  reader.readAsText(file);
});

/* ── Save ── */
btnSave.addEventListener('click', saveResume);

function saveResume() {
  const text = resumeTextarea.value.trim();
  chrome.storage.local.set({ [STORAGE_KEY_RESUME]: text }, () => {
    console.log('[IndustryBadge] resume saved,', text.length, 'chars');
    showStatus();
  });
}

function showStatus() {
  saveStatus.classList.add('visible');
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => saveStatus.classList.remove('visible'), 2500);
}

/* ── Clear ── */
btnClear.addEventListener('click', () => {
  resumeTextarea.value = '';
  updateCharCount(0);
  fileInput.value = '';
  fileName.textContent = 'No file chosen';
  chrome.storage.local.remove(STORAGE_KEY_RESUME, () => {
    console.log('[IndustryBadge] resume cleared');
    showStatus();
  });
  saveStatus.textContent = '✓ Cleared';
  setTimeout(() => { saveStatus.textContent = '✓ Saved'; }, 2600);
});
