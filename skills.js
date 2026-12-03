/**
 * LinkedIn Instant Industry Badge — skills.js
 * SKILLS dictionary for resume match scoring.
 *
 * Format: { "Canonical Name": ["pattern1", "alias2", ...] }
 * Patterns are matched case-insensitively with word boundaries.
 * Short patterns (1-2 chars) are matched with stricter context rules.
 *
 * Tailored to: Christian Ramirez-Flores
 * Resume skills: Python (Pandas, NumPy, scikit-learn), SQL, Tableau, Power BI,
 *   QuickSight, Looker, Excel, Power Query, GitHub, Kibana, ETL, KPI, EDA,
 *   HIPAA, FERPA, Data Wrangling, Machine Learning, Random Forest, Feature Engineering,
 *   MATLAB, Jupyter, Informatics, Healthcare/Clinical domain.
 */

window.LIIB_SKILLS = {

  /* ══════════════════════════════════════════════════════════
     PROGRAMMING & QUERY LANGUAGES
  ══════════════════════════════════════════════════════════ */
  'Python': [
    'python',
  ],
  'Pandas': [
    'pandas', 'pd.dataframe', 'pd.read',
  ],
  'NumPy': [
    'numpy', 'np.array',
  ],
  'scikit-learn': [
    'scikit-learn', 'scikit learn', 'sklearn', 'scikit',
  ],
  'MATLAB': [
    'matlab',
  ],
  'SQL': [
    'sql', 'mysql', 'postgresql', 'mssql', 't-sql', 'pl/sql', 'sqlite',
    'structured query language', 'cte', 'common table expression', 'sql view',
  ],
  'R': [
    'r',   // short — word-boundary strict matching
  ],

  /* ══════════════════════════════════════════════════════════
     BI & ANALYTICS TOOLS
  ══════════════════════════════════════════════════════════ */
  'Excel': [
    'excel', 'ms excel', 'microsoft excel', 'spreadsheet', 'spreadsheets',
  ],
  'Power BI': [
    'power bi', 'powerbi', 'power-bi', 'microsoft power bi',
  ],
  'Power Query': [
    'power query', 'powerquery', 'm query',
  ],
  'Tableau': [
    'tableau', 'tableau desktop', 'tableau server', 'tableau public',
  ],
  'QuickSight': [
    'quicksight', 'amazon quicksight', 'aws quicksight',
  ],
  'Looker': [
    'looker', 'looker studio', 'google looker',
  ],
  'Kibana': [
    'kibana', 'elastic kibana',
  ],
  'Jupyter': [
    'jupyter', 'jupyter notebook', 'jupyter lab', 'ipynb',
  ],

  /* ══════════════════════════════════════════════════════════
     DATA SKILLS
  ══════════════════════════════════════════════════════════ */
  'ETL': [
    'etl', 'extract transform load', 'data pipeline', 'data integration',
    'data ingestion', 'data flow', 'elt',
  ],
  'Data Wrangling': [
    'data wrangling', 'data cleaning', 'data cleansing', 'data munging',
    'data preparation', 'data quality', 'data validation', 'data profiling',
    'data sourcing',
  ],
  'EDA': [
    'eda', 'exploratory data analysis', 'exploratory analysis',
  ],
  'KPI Development': [
    'kpi', 'kpis', 'key performance indicator', 'key performance indicators',
    'performance metrics', 'performance measurement', 'metrics development',
    'kpi development', 'kpi analysis',
  ],
  'Data Visualization': [
    'data visualization', 'data visualisation', 'data viz', 'dashboards',
    'dashboard development', 'dashboard design', 'reporting dashboard',
    'business intelligence reporting',
  ],
  'Statistics': [
    'statistics', 'statistical analysis', 'statistical modeling',
    'biostatistics', 'descriptive statistics', 'inferential statistics',
    'hypothesis testing', 'regression',
  ],
  'Workflow Automation': [
    'workflow automation', 'process automation', 'automation', 'rpa',
  ],

  /* ══════════════════════════════════════════════════════════
     MACHINE LEARNING & AI
  ══════════════════════════════════════════════════════════ */
  'Machine Learning': [
    'machine learning', 'ml', 'predictive modeling', 'predictive analytics',
    'predictive model', 'model development', 'model training',
  ],
  'Random Forest': [
    'random forest', 'random forests', 'gradient boosting',
    'decision tree', 'ensemble model', 'classification model',
  ],
  'Feature Engineering': [
    'feature engineering', 'feature selection', 'feature extraction',
    'dimensionality reduction',
  ],

  /* ══════════════════════════════════════════════════════════
     HEALTHCARE & INFORMATICS DOMAIN
  ══════════════════════════════════════════════════════════ */
  'HIPAA': [
    'hipaa', 'hipaa compliance', 'phi', 'protected health information',
    'health data privacy', 'data privacy',
  ],
  'FERPA': [
    'ferpa', 'family educational rights and privacy',
  ],
  'Health Informatics': [
    'health informatics', 'healthcare informatics', 'clinical informatics',
    'medical informatics', 'informatics',
  ],
  'EHR': [
    'ehr', 'electronic health record', 'electronic health records',
    'emr', 'electronic medical record', 'electronic medical records',
  ],
  'Clinical Data': [
    'clinical data', 'clinical research', 'clinical study', 'clinical trials',
    'patient data', 'patient records', 'intake records', 'intake data',
  ],
  'HIPAA Compliance': [
    'hipaa compliance', 'hipaa compliant', 'regulatory compliance',
    'compliance reporting', 'audit',
  ],
  'Epic': [
    'epic', 'epic systems', 'epic ehr', 'epic emr',
  ],
  'Cerner': [
    'cerner', 'oracle cerner', 'cerner powerchart',
  ],
  'REDCap': [
    'redcap', 'red cap',
  ],
  'HL7 / FHIR': [
    'hl7', 'fhir', 'hl7 fhir', 'fast healthcare interoperability',
  ],
  'ICD-10': [
    'icd-10', 'icd10', 'icd-10-cm', 'icd codes', 'icd-9',
  ],
  'CPT Codes': [
    'cpt', 'cpt codes', 'current procedural terminology',
  ],

  /* ══════════════════════════════════════════════════════════
     OPERATIONS & REPORTING
  ══════════════════════════════════════════════════════════ */
  'Operational Analysis': [
    'operational analysis', 'operations analysis', 'operational data',
    'operational metrics', 'process improvement', 'continuous improvement',
  ],
  'Reporting': [
    'reporting', 'report development', 'report generation',
    'weekly reports', 'monthly reports', 'ad-hoc reporting',
  ],
  'Auditing': [
    'auditing', 'audit', 'compliance audit', 'data audit',
  ],

  /* ══════════════════════════════════════════════════════════
     TOOLS & PLATFORMS
  ══════════════════════════════════════════════════════════ */
  'GitHub': [
    'github', 'git', 'version control', 'source control', 'gitlab',
  ],
  'Google Workspace': [
    'google workspace', 'g suite', 'google sheets', 'google docs',
    'google slides', 'google drive',
  ],
  'OneDrive / SharePoint': [
    'onedrive', 'one drive', 'sharepoint', 'share point', 'microsoft 365',
  ],
  'Slack': [
    'slack',
  ],
  'PowerPoint': [
    'powerpoint', 'power point', 'microsoft powerpoint', 'presentations',
  ],
  'AWS': [
    'aws', 'amazon web services', 'amazon s3', 's3', 'aws glue', 'aws lambda',
  ],

  /* ══════════════════════════════════════════════════════════
     PROJECT & COLLABORATION
  ══════════════════════════════════════════════════════════ */
  'Agile / Scrum': [
    'agile', 'scrum', 'kanban', 'sprint', 'agile methodology',
  ],
  'Jira': [
    'jira', 'atlassian jira', 'confluence',
  ],
  'Project Management': [
    'project management', 'pmp', 'project manager', 'program management',
    'program manager',
  ],
  'Cross-functional Collaboration': [
    'cross-functional', 'cross functional', 'stakeholder', 'stakeholders',
    'stakeholder management', 'stakeholder engagement',
  ],
  'Team Leadership': [
    'team leadership', 'people management', 'supervise', 'supervised',
    'team management', 'lead a team', 'leading a team',
  ],

  /* ══════════════════════════════════════════════════════════
     SOFT & PROFESSIONAL SKILLS
  ══════════════════════════════════════════════════════════ */
  'Communication': [
    'communication', 'written communication', 'verbal communication',
    'presentation skills', 'presenting',
  ],
  'Bilingual (Spanish)': [
    'spanish', 'bilingual', 'bilingual spanish', 'spanish speaker',
    'spanish-speaking',
  ],
  'Detail-Oriented': [
    'detail-oriented', 'attention to detail', 'detail oriented',
  ],
  'Problem Solving': [
    'problem solving', 'problem-solving', 'analytical thinking',
    'critical thinking',
  ],
  'Systems Analysis': [
    'systems analysis', 'systems design', 'systems analysis and design',
    'business analysis', 'business analyst', 'requirements gathering',
  ],

};
