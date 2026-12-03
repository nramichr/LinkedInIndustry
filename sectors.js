/**
 * LinkedIn Instant Industry Badge — sectors.js
 *
 * Broad sectors behind the popup's industry tags. Instead of matching a tag's
 * literal text, a tag such as "Healthcare" matches every LinkedIn industry in
 * that sector (Hospitals and Health Care, Medical Practices, Pharmaceutical
 * Manufacturing, Mental Health Care, Biotechnology Research, …).
 *
 * For TARGET tags only, a job title that clearly belongs to the sector also
 * counts ("Clinical Data Analyst Intern" at a consulting firm). Titles never
 * cause a job to be blocked.
 *
 * Keyword syntax: "word" matches the whole word/phrase; "stem*" matches any
 * word starting with stem ("pharma*" → Pharmaceutical, Pharmacy).
 *
 * Shared by content.js (matching) and popup.js (tag tooltips).
 */
(() => {
  'use strict';

  const SECTORS = [
    {
      name: 'Healthcare',
      tags: ['healthcare', 'health care', 'health', 'hospital', 'hospitals', 'medical',
             'clinical', 'hospitals and health care', 'hospitals and healthcare',
             'hospital and health care'],
      industry: ['health*', 'hospital', 'hospitals', 'medic*', 'clinic*', 'pharma*', 'biotech*',
                 'life science*', 'dental', 'dentist*', 'nursing', 'physician*', 'therap*',
                 'mental health*', 'wellness', 'diagnostic*', 'optometr*', 'chiropract*',
                 'ambulance', 'outpatient', 'elderly', 'residential care', 'family planning'],
      title:    ['health*', 'clinic*', 'medic*', 'patient*', 'hospital', 'hospitals', 'pharma*', 'nurse', 'nurses', 'nursing',
                 'biotech*', 'ehr', 'emr'],
    },
    {
      name: 'Insurance',
      tags: ['insurance', 'insurer', 'insurers'],
      industry: ['insurance', 'reinsurance', 'insurer*', 'actuar*', 'claims', 'pension*'],
      title:    ['insurance', 'actuar*', 'claims', 'underwrit*'],
    },
    {
      name: 'Biotechnology',
      tags: ['biotechnology', 'biotech', 'life sciences', 'pharmaceuticals', 'pharma'],
      industry: ['biotech*', 'pharma*', 'life science*', 'genom*', 'medical equipment',
                 'medical device*', 'diagnostic*'],
      title:    ['biotech*', 'pharma*', 'life science*', 'genom*', 'bioinformatic*',
                 'clinical trial*', 'laborator*'],
    },
    {
      name: 'Government',
      tags: ['government', 'public sector', 'public administration', 'government administration'],
      industry: ['government*', 'public policy', 'public safety', 'public health',
                 'public administration', 'public assistance', 'legislative', 'executive offices',
                 'administration of justice', 'courts of law', 'correctional', 'law enforcement',
                 'armed forces', 'military', 'international affairs', 'health and human services',
                 'housing and community development', 'programs', 'program management'],
      title:    ['government*', 'public policy', 'public health', 'public sector', 'federal',
                 'municipal', 'county'],
    },
    {
      name: 'Software Development',
      tags: ['software development', 'software', 'saas'],
      industry: ['software*', 'saas', 'computer*', 'internet', 'it services', 'it system*',
                 'technology, information'],
      title:    ['software*', 'developer*', 'programmer*'],
    },
    {
      name: 'Information Technology',
      tags: ['information technology', 'it', 'tech', 'technology', 'it services'],
      industry: ['information technology', 'it services', 'it system*', 'technology, information',
                 'internet', 'software*', 'computer*', 'data infrastructure', 'network*',
                 'telecommunication*', 'cyber*'],
      title:    ['information technology', 'help desk', 'cyber*', 'network admin*',
                 'systems admin*'],
    },
    {
      name: 'Financial Services',
      tags: ['financial services', 'finance', 'financial', 'banking', 'fintech'],
      industry: ['financ*', 'bank*', 'investment*', 'capital market*', 'venture capital',
                 'private equity', 'credit*', 'securities', 'funds and trusts', 'accounting',
                 'fintech'],
      title:    ['financ*', 'bank*', 'investment*', 'credit*', 'wealth', 'fintech'],
    },
    {
      name: 'Consulting',
      tags: ['consulting', 'consultancy', 'business consulting', 'management consulting'],
      industry: ['consult*', 'strategic management', 'outsourcing', 'professional services'],
      title:    ['consult*'],
    },
    {
      name: 'Staffing & Recruiting',
      tags: ['staffing and recruiting', 'staffing', 'recruiting'],
      industry: ['staffing', 'recruit*', 'human resources services', 'employment',
                 'executive search', 'temporary help'],
      title:    ['recruit*', 'talent acquisition', 'staffing'],
    },
    {
      name: 'Marketing',
      tags: ['marketing', 'advertising', 'marketing and advertising'],
      industry: ['marketing', 'advertis*', 'public relations', 'market research', 'branding'],
      title:    ['marketing', 'advertis*', 'brand*', 'social media'],
    },
    {
      name: 'Retail',
      tags: ['retail'],
      industry: ['retail*', 'wholesale*', 'online and mail order', 'supermarket*', 'grocer*'],
      title:    ['retail*', 'merchandis*'],
    },
    {
      name: 'Oil & Gas',
      tags: ['oil and gas', 'oil', 'gas'],
      industry: ['oil*', 'petroleum', 'natural gas', 'fossil fuel*', 'gas extraction'],
      title:    ['oil', 'petroleum', 'drilling'],
    },
    {
      name: 'Gambling',
      tags: ['gambling', 'casino', 'casinos', 'betting'],
      industry: ['gambling', 'casino*', 'betting'],
      title:    ['casino*', 'gambling', 'sportsbook*'],
    },
    {
      name: 'Tobacco',
      tags: ['tobacco'],
      industry: ['tobacco'],
      title:    ['tobacco'],
    },
    {
      name: 'Defense',
      tags: ['defense', 'defence', 'military', 'defense and space'],
      industry: ['defense', 'defence', 'armed forces', 'military'],
      title:    ['defense', 'defence', 'military'],
    },
    {
      name: 'Education',
      tags: ['education', 'higher education', 'e-learning'],
      industry: ['education*', 'higher education', 'primary and secondary', 'e-learning',
                 'school*', 'universit*'],
      title:    ['education*', 'teach*', 'tutor*', 'school*', 'curriculum', 'instruction*'],
    },
    {
      name: 'Non-profit',
      tags: ['non-profit', 'nonprofit', 'non profit', 'non-profit organizations'],
      industry: ['non-profit', 'nonprofit', 'civic and social', 'philanthrop*', 'fundrais*',
                 'religious', 'think tank*', 'community services', 'individual and family services'],
      title:    ['nonprofit', 'non-profit', 'philanthrop*', 'fundrais*'],
    },
    {
      name: 'Real Estate',
      tags: ['real estate'],
      industry: ['real estate', 'leasing', 'propert*'],
      title:    ['real estate', 'propert*', 'leasing'],
    },
    {
      name: 'Manufacturing',
      tags: ['manufacturing'],
      industry: ['manufactur*', 'industrial machinery', 'automotive', 'chemical*', 'plastics',
                 'machinery'],
      title:    ['manufactur*'],
    },
    {
      name: 'Logistics',
      tags: ['logistics', 'supply chain', 'transportation'],
      industry: ['logistic*', 'supply chain', 'transportation', 'truck*', 'freight', 'warehous*',
                 'shipping', 'maritime', 'airline*', 'courier*', 'postal', 'rail*'],
      title:    ['logistic*', 'supply chain', 'warehous*', 'freight', 'transportation'],
    },
  ];

  /* ── helpers ─────────────────────────────────────────────── */
  const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Lowercase, "&" → "and", collapse whitespace. */
  const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();

  /** "pharma*" → starts-with-word regex; "claims" → whole word/phrase regex. */
  function compile(list) {
    return (list || []).map(k => {
      const stem = k.endsWith('*');
      const body = escapeRe(norm(stem ? k.slice(0, -1) : k));
      return new RegExp('(?:^|[^a-z0-9])' + body + (stem ? '' : '(?![a-z0-9])'));
    });
  }

  const byTag = new Map();
  for (const s of SECTORS) {
    s.industryRe = compile(s.industry);
    s.titleRe    = compile(s.title);
    byTag.set(norm(s.name), s);
    for (const t of s.tags) byTag.set(norm(t), s);
  }

  /** The sector a popup tag stands for, or null for a custom tag. */
  function forTag(tag) {
    return byTag.get(norm(tag)) || null;
  }

  /** Does `industry` belong to what `tag` means? */
  function industryMatches(tag, industry) {
    if (!tag || !industry) return false;
    const ind = norm(industry);
    const sector = forTag(tag);
    if (sector && sector.industryRe.some(re => re.test(ind))) return true;
    // Literal fallback (custom tags): either text contains the other,
    // also with spaces removed so "healthcare" ~ "health care".
    const t = norm(tag);
    const flat = s => s.replace(/[^a-z0-9]/g, '');
    return ind.includes(t) || t.includes(ind) || flat(ind).includes(flat(t)) || flat(t).includes(flat(ind));
  }

  /** Does the job title clearly belong to what `tag` means? (targets only) */
  function titleMatches(tag, title) {
    if (!tag || !title) return false;
    const ttl = norm(title);
    const sector = forTag(tag);
    if (sector) return sector.titleRe.some(re => re.test(ttl));
    // Custom tag: the tag phrase appears in the title as whole words.
    const t = norm(tag);
    return t.length >= 4 && new RegExp('(?:^|[^a-z0-9])' + escapeRe(t) + '(?![a-z0-9])').test(ttl);
  }

  /** Display name for a tag: its sector name, or the tag itself. */
  function label(tag) {
    const s = forTag(tag);
    return s ? s.name : String(tag || '').replace(/\b\w/g, c => c.toUpperCase());
  }

  /** One-line description of what a tag covers (popup tooltip). */
  function describe(tag) {
    const s = forTag(tag);
    if (!s) return `Matches industries containing "${tag}", and job titles containing it (targets).`;
    const words = list => list.map(k => k.replace('*', '…')).join(', ');
    return `${s.name} sector — industries: ${words(s.industry)}.\n` +
           `As a target, also job titles mentioning: ${words(s.title)}.`;
  }

  const api = { SECTORS, forTag, industryMatches, titleMatches, label, describe };
  if (typeof window !== 'undefined') window.LIIB_SECTORS = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
