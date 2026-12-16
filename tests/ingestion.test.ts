import { describe, expect, it } from 'vitest';
import { loadLabeledPairs, loadSyntheticComplaints } from '../src/data/datasetLoader.js';
import {
  toPipelineComplaints,
  validateComplaints
} from '../src/ingestion/complaintValidator.js';
import { ingestComplaintsFromCsv } from '../src/ingestion/csvIngestor.js';

describe('Complaint Ingestion & Validation', () => {
  it('validates a well-formed complaint batch and strips ground-truth metadata for pipeline use', () => {
    const input = [
      {
        complaint_id: 'TEST-1',
        text: 'Water supply has stopped in Ward 5.',
        language: 'en',
        source: 'manual_entry',
        is_synthetic: true,
        metadata: {
          department: 'water_supply',
          synthetic_issue_group: 'GRP-99'
        }
      }
    ];

    const res = validateComplaints(input);
    expect(res.valid).toBe(true);
    expect(res.complaints).toHaveLength(1);

    const sanitized = toPipelineComplaints(res.complaints);
    expect(sanitized[0]).not.toHaveProperty('metadata');
    expect(sanitized[0].text).toBe('Water supply has stopped in Ward 5.');
  });

  it('rejects missing text, empty text, duplicate IDs, unsupported types, long text, and invalid language', () => {
    const input = [
      { complaint_id: 'ID-1', language: 'en', source: 'portal', is_synthetic: true },
      { complaint_id: 'ID-2', text: '   ', language: 'en', source: 'portal', is_synthetic: true },
      { complaint_id: 'ID-1', text: 'Duplicate id', language: 'en', source: 'portal', is_synthetic: true },
      { complaint_id: 'ID-3', text: 12345, language: 'xx-invalid', source: 'portal', is_synthetic: 'yes' },
      { complaint_id: 'ID-4', text: 'A'.repeat(100), language: 'en', source: 'portal', is_synthetic: true },
      { complaint_id: 'ID-5', text: 'Missing language', source: 'portal', is_synthetic: true }
    ];

    const res = validateComplaints(input, { maxTextLength: 50 });
    expect(res.valid).toBe(false);
    const codes = res.errors.map((e) => e.code);
    expect(codes).toContain('MISSING_TEXT');
    expect(codes).toContain('EMPTY_TEXT');
    expect(codes).toContain('DUPLICATE_ID');
    expect(codes).toContain('INVALID_TYPE');
    expect(codes).toContain('INVALID_LANGUAGE');
    expect(codes).toContain('INVALID_SYNTHETIC_FLAG');
    expect(codes).toContain('TEXT_TOO_LONG');
    expect(codes).toContain('MISSING_LANGUAGE');
  });

  it('ingests valid CSV rows and rejects malformed CSV or missing required columns', () => {
    const validCsv = [
      'complaint_id,text,language,source,is_synthetic',
      'CSV-1,"Bijli ka bill zyada aaya hai",hi-Latn,csv_upload,true',
      'CSV-2,"No water supply today",en,csv_upload,false'
    ].join('\n');

    const ok = ingestComplaintsFromCsv(validCsv);
    expect(ok.valid).toBe(true);
    expect(ok.complaints).toHaveLength(2);
    expect(ok.complaints[0].is_synthetic).toBe(true);

    const badColumnsCsv = 'id,body\n1,hello';
    const bad = ingestComplaintsFromCsv(badColumnsCsv);
    expect(bad.valid).toBe(false);
    expect(bad.errors[0].code).toBe('INVALID_CSV_ROW');
  });

  it('loads synthetic_complaints.json and labeled_pairs.csv with full referential integrity', () => {
    const dataset = loadSyntheticComplaints();
    const pairs = loadLabeledPairs();

    expect(dataset.is_synthetic).toBe(true);
    expect(dataset.complaints.length).toBe(36);

    const validation = validateComplaints(dataset.complaints);
    expect(validation.valid).toBe(true);

    const ids = new Set(dataset.complaints.map((c) => c.complaint_id));
    const groups = new Set(
      dataset.complaints.map((c) => c.metadata?.synthetic_issue_group)
    );
    expect(groups.size).toBe(12);

    expect(pairs.length).toBe(38);
    for (const pair of pairs) {
      expect(ids.has(pair.complaint_id_a)).toBe(true);
      expect(ids.has(pair.complaint_id_b)).toBe(true);
    }
  });
});
