const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

export function sanitizeFileName(name: string, maxLen = 60): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, maxLen) || 'upload';
}

export function normalizeFileMime(file: File): string {
  const raw = (file.type || '').toLowerCase().trim();
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg';
  if (
    raw === 'image/jpeg' ||
    raw === 'image/png' ||
    raw === 'image/webp' ||
    raw === 'image/gif' ||
    raw === 'application/pdf'
  ) {
    return raw;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  return raw;
}

export function validateImageFile(
  file: File,
  options?: { allowGif?: boolean; maxBytes?: number; label?: string }
): string {
  const allowGif = options?.allowGif ?? false;
  const maxBytes = options?.maxBytes ?? 5 * 1024 * 1024;
  const label = options?.label ?? 'Image';

  const mime = normalizeFileMime(file);
  const allowed = allowGif
    ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    : ['image/jpeg', 'image/png', 'image/webp'];

  if (!allowed.includes(mime)) {
    throw new Error(
      allowGif
        ? `${label} must be JPG, JPEG, PNG, WebP, or GIF.`
        : `${label} must be JPG, JPEG, PNG, or WebP.`
    );
  }
  if (file.size <= 0) {
    throw new Error(`${label} file appears to be empty.`);
  }
  if (file.size >= maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`${label} must be smaller than ${mb} MB.`);
  }
  return mime;
}

export function isStorageError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && code.startsWith('storage/')) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('storage/');
}

export function friendlyStorageError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg || 'File upload failed. Please try again.';
}
