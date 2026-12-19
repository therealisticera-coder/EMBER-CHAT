import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../firebase/config';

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

export function validateProofFile(file: File, maxBytes = 10 * 1024 * 1024): string {
  const mime = normalizeFileMime(file);
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
  if (!allowed.includes(mime)) {
    throw new Error('Payment proof must be an image (JPG, PNG, WebP, GIF) or PDF.');
  }
  if (file.size <= 0) {
    throw new Error('Payment proof file appears to be empty.');
  }
  if (file.size >= maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`Payment proof file must be smaller than ${mb} MB.`);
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
  const code =
    err && typeof err === 'object' && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found' || msg.includes('storage/bucket-not-found')) {
    return 'Firebase Storage is not set up for this project yet. Open Firebase Console → Build → Storage → Get started, confirm the bucket name matches your app config, and publish storage.rules.';
  }
  if (code === 'storage/unauthorized' || msg.includes('storage/unauthorized')) {
    return 'Upload blocked by Firebase Storage security rules. Confirm you are signed in with a verified email (and owner account for gifts) and that storage.rules is published in Firebase Console → Storage → Rules.';
  }
  if (code === 'storage/retry-limit-exceeded' || msg.includes('storage/retry-limit-exceeded')) {
    return 'Upload timed out. Check your connection and verify Firebase Storage is enabled in Firebase Console → Build → Storage.';
  }
  if (code === 'storage/canceled' || msg.includes('storage/canceled')) {
    return 'Upload was canceled.';
  }
  if (code === 'storage/quota-exceeded' || msg.includes('storage/quota-exceeded')) {
    return 'Firebase Storage quota has been exceeded.';
  }
  if (code === 'storage/invalid-checksum' || msg.includes('storage/invalid-checksum')) {
    return 'Uploaded file became corrupted in transit. Please try again.';
  }
  if (code === 'storage/unknown' || msg.includes('storage/unknown')) {
    return 'Firebase Storage rejected the upload. Verify Cloud Storage is enabled in Firebase Console → Build → Storage and that storage.rules is published.';
  }
  return msg || 'Image upload failed. Please try again.';
}

export function uploadWithProgress(
  path: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const storageRef = ref(storage, path);
    const task = uploadBytesResumable(storageRef, file, { contentType });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          onProgress(pct);
        }
      },
      (err) => {
        reject(new Error(friendlyStorageError(err)));
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          onProgress?.(100);
          resolve(url);
        } catch (err) {
          reject(new Error(friendlyStorageError(err)));
        }
      }
    );
  });
}
