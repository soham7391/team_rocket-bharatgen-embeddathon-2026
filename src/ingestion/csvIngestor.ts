import { parse } from 'csv-parse/sync';
import {
  ComplaintRecord,
  SUPPORTED_LANGUAGES,
  SupportedLanguage
} from '../types/complaint.js';
import {
  validateComplaints,
  ValidateOptions,
  ValidationIssue
} from './complaintValidator.js';

export interface CsvIngestionResult {
  valid: boolean;
  complaints: ComplaintRecord[];
  errors: Array<ValidationIssue | { index: number; field: string; code: 'INVALID_CSV_ROW'; message: string }>;
}

const REQUIRED_CSV_COLUMNS = ['complaint_id', 'text', 'language'];

export function ingestComplaintsFromCsv(
  csvContent: string,
  options: ValidateOptions = {}
): CsvIngestionResult {
  if (typeof csvContent !== 'string' || csvContent.trim().length === 0) {
    return {
      valid: false,
      complaints: [],
      errors: [
        {
          index: -1,
          field: 'csv',
          code: 'INVALID_CSV_ROW',
          message: 'CSV content is empty.'
        }
      ]
    };
  }

  let rows: Array<Record<string, string>>;
  try {
    rows = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
      trim: false
    }) as Array<Record<string, string>>;
  } catch (err) {
    return {
      valid: false,
      complaints: [],
      errors: [
        {
          index: -1,
          field: 'csv',
          code: 'INVALID_CSV_ROW',
          message: `Malformed CSV: ${err instanceof Error ? err.message : String(err)}`
        }
      ]
    };
  }

  if (rows.length === 0) {
    return {
      valid: false,
      complaints: [],
      errors: [
        {
          index: -1,
          field: 'csv',
          code: 'INVALID_CSV_ROW',
          message: 'CSV contains no data rows.'
        }
      ]
    };
  }

  const headers = Object.keys(rows[0]);
  const missingColumns = REQUIRED_CSV_COLUMNS.filter((col) => !headers.includes(col));
  if (missingColumns.length > 0) {
    return {
      valid: false,
      complaints: [],
      errors: [
        {
          index: -1,
          field: 'csv_headers',
          code: 'INVALID_CSV_ROW',
          message: `Missing required CSV columns: ${missingColumns.join(', ')}.`
        }
      ]
    };
  }

  const mapped = rows.map((row) => {
    const isSyntheticRaw = row.is_synthetic?.trim().toLowerCase();
    const isSynthetic =
      isSyntheticRaw === 'true'
        ? true
        : isSyntheticRaw === 'false'
          ? false
          : undefined;

    const languageRaw = row.language?.trim();
    const language = (SUPPORTED_LANGUAGES as readonly string[]).includes(languageRaw ?? '')
      ? (languageRaw as SupportedLanguage)
      : languageRaw;

    return {
      complaint_id: row.complaint_id ?? '',
      text: row.text ?? '',
      language,
      source: row.source?.trim() || 'csv_upload',
      is_synthetic: isSynthetic ?? false
    };
  });

  const result = validateComplaints(mapped, options);
  return {
    valid: result.valid,
    complaints: result.complaints,
    errors: result.errors
  };
}
