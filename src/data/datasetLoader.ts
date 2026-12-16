import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { ComplaintRecord, LabeledPair } from '../types/complaint.js';

export interface SyntheticDatasetPayload {
  dataset_notice: string;
  schema_version: string;
  is_synthetic: boolean;
  complaints: ComplaintRecord[];
}

export function loadSyntheticComplaints(
  dataDir = path.resolve(process.cwd(), 'data')
): SyntheticDatasetPayload {
  const filePath = path.join(dataDir, 'synthetic_complaints.json');
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as SyntheticDatasetPayload;
}

export function loadLabeledPairs(
  dataDir = path.resolve(process.cwd(), 'data')
): LabeledPair[] {
  const filePath = path.join(dataDir, 'labeled_pairs.csv');
  const raw = fs.readFileSync(filePath, 'utf-8');
  const rows = parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true
  }) as Array<Record<string, string>>;

  return rows.map((row) => ({
    pair_id: row.pair_id,
    complaint_id_a: row.complaint_id_a,
    complaint_id_b: row.complaint_id_b,
    is_duplicate: row.is_duplicate.toLowerCase() === 'true',
    pair_type: row.pair_type,
    notes: row.notes
  }));
}
