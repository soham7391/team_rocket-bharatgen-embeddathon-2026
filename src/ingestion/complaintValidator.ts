import { z } from 'zod';
import {
  ComplaintRecord,
  PipelineComplaint,
  SUPPORTED_LANGUAGES
} from '../types/complaint.js';

export const DEFAULT_MAX_TEXT_LENGTH = 5000;

export interface ValidationIssue {
  index: number;
  complaint_id?: string;
  field: string;
  code:
    | 'INVALID_TYPE'
    | 'MISSING_TEXT'
    | 'EMPTY_TEXT'
    | 'TEXT_TOO_LONG'
    | 'MISSING_ID'
    | 'DUPLICATE_ID'
    | 'INVALID_LANGUAGE'
    | 'MISSING_LANGUAGE'
    | 'INVALID_SOURCE'
    | 'INVALID_SYNTHETIC_FLAG';
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  complaints: ComplaintRecord[];
  errors: ValidationIssue[];
}

export interface ValidateOptions {
  maxTextLength?: number;
}

const complaintObjectSchema = z.object({
  complaint_id: z.string(),
  text: z.string(),
  normalized_text: z.string().optional(),
  language: z.enum(SUPPORTED_LANGUAGES),
  source: z.string(),
  is_synthetic: z.boolean(),
  metadata: z.record(z.unknown()).optional()
});

export function validateComplaints(
  input: unknown,
  options: ValidateOptions = {}
): ValidationResult {
  const maxTextLength = options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH;
  const errors: ValidationIssue[] = [];
  const validComplaints: ComplaintRecord[] = [];
  const seenIds = new Set<string>();

  if (!Array.isArray(input)) {
    return {
      valid: false,
      complaints: [],
      errors: [
        {
          index: -1,
          field: 'root',
          code: 'INVALID_TYPE',
          message: 'Expected an array of complaint records.'
        }
      ]
    };
  }

  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      errors.push({
        index: i,
        field: 'record',
        code: 'INVALID_TYPE',
        message: 'Complaint record must be a non-null JSON object.'
      });
      continue;
    }

    const rec = raw as Record<string, unknown>;
    const rowErrors: ValidationIssue[] = [];

    // Validate complaint_id
    if (typeof rec.complaint_id !== 'string' || rec.complaint_id.trim().length === 0) {
      rowErrors.push({
        index: i,
        field: 'complaint_id',
        code: typeof rec.complaint_id !== 'string' && rec.complaint_id !== undefined ? 'INVALID_TYPE' : 'MISSING_ID',
        message: 'complaint_id must be a non-empty string.'
      });
    } else {
      const normalizedId = rec.complaint_id.trim();
      if (seenIds.has(normalizedId)) {
        rowErrors.push({
          index: i,
          complaint_id: normalizedId,
          field: 'complaint_id',
          code: 'DUPLICATE_ID',
          message: `Duplicate complaint_id detected: "${normalizedId}".`
        });
      } else {
        seenIds.add(normalizedId);
      }
    }

    // Validate text
    if (rec.text === undefined || rec.text === null) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'text',
        code: 'MISSING_TEXT',
        message: 'Complaint text is required.'
      });
    } else if (typeof rec.text !== 'string') {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'text',
        code: 'INVALID_TYPE',
        message: 'Complaint text must be a string.'
      });
    } else if (rec.text.trim().length === 0) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'text',
        code: 'EMPTY_TEXT',
        message: 'Complaint text cannot be empty or whitespace-only.'
      });
    } else if (rec.text.length > maxTextLength) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'text',
        code: 'TEXT_TOO_LONG',
        message: `Complaint text exceeds maximum length of ${maxTextLength} characters.`
      });
    }

    // Validate language
    if (rec.language === undefined || rec.language === null || rec.language === '') {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'language',
        code: 'MISSING_LANGUAGE',
        message: 'Language metadata is required.'
      });
    } else if (
      typeof rec.language !== 'string' ||
      !(SUPPORTED_LANGUAGES as readonly string[]).includes(rec.language)
    ) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'language',
        code: 'INVALID_LANGUAGE',
        message: `Unsupported language "${String(rec.language)}". Supported: ${SUPPORTED_LANGUAGES.join(', ')}.`
      });
    }

    // Validate source
    if (typeof rec.source !== 'string' || rec.source.trim().length === 0) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'source',
        code: 'INVALID_SOURCE',
        message: 'source must be a non-empty string.'
      });
    }

    // Validate is_synthetic
    if (typeof rec.is_synthetic !== 'boolean') {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'is_synthetic',
        code: 'INVALID_SYNTHETIC_FLAG',
        message: 'is_synthetic must be a boolean.'
      });
    }

    // Validate metadata if provided
    if (
      rec.metadata !== undefined &&
      (typeof rec.metadata !== 'object' || rec.metadata === null || Array.isArray(rec.metadata))
    ) {
      rowErrors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'metadata',
        code: 'INVALID_TYPE',
        message: 'metadata must be a plain object when provided.'
      });
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    const parsed = complaintObjectSchema.safeParse({
      ...rec,
      complaint_id: (rec.complaint_id as string).trim(),
      source: (rec.source as string).trim()
    });

    if (!parsed.success) {
      errors.push({
        index: i,
        complaint_id: typeof rec.complaint_id === 'string' ? rec.complaint_id : undefined,
        field: 'record',
        code: 'INVALID_TYPE',
        message: parsed.error.issues.map((iss) => iss.message).join('; ')
      });
      continue;
    }

    seenIds.add(parsed.data.complaint_id);
    validComplaints.push(parsed.data);
  }

  return {
    valid: errors.length === 0,
    complaints: validComplaints,
    errors
  };
}

/**
 * Strips metadata/ground-truth labels before entering the deduplication pipeline.
 */
export function toPipelineComplaints(records: ComplaintRecord[]): PipelineComplaint[] {
  return records.map((r) => ({
    complaint_id: r.complaint_id,
    text: r.text,
    normalized_text: r.normalized_text,
    language: r.language,
    source: r.source,
    is_synthetic: r.is_synthetic
  }));
}
