import { safeUrl } from './format';

export type AttachmentResourceType = 'image' | 'video' | 'raw';
export type AttachmentCategory = 'image' | 'video' | 'voice' | 'document';

export interface UploadedAttachment {
  url: string;
  publicId: string;
  resourceType: AttachmentResourceType;
  fileName: string;
  fileType: string;
  fileExt: string;
  fileSize: number;
  category: AttachmentCategory;
}

export const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_RAW_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_MEDIA_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const ATTACHMENT_ACCEPT = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/ogg',
  'video/x-msvideo',
  'video/x-matroska',
  'video/3gpp',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/mp4',
  'audio/ogg',
  'audio/opus',
  'audio/flac',
  'audio/webm',
  'audio/amr',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/rtf',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
  '.ogv',
  '.avi',
  '.mkv',
  '.3gp',
  '.mp3',
  '.wav',
  '.aac',
  '.m4a',
  '.ogg',
  '.oga',
  '.opus',
  '.flac',
  '.weba',
  '.wma',
  '.amr',
  '.pdf',
  '.txt',
  '.csv',
  '.md',
  '.log',
  '.json',
  '.rtf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.epub',
  '.zip',
  '.rar',
  '.7z',
].join(',');

const BLOCKED_EXTS = new Set([
  'html', 'htm', 'xhtml', 'svg', 'svgz', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'php', 'phtml', 'asp', 'aspx', 'jsp', 'cgi', 'pl', 'py', 'rb', 'sh', 'bash',
  'bat', 'cmd', 'ps1', 'psm1', 'exe', 'dll', 'so', 'dylib', 'msi', 'app', 'deb',
  'rpm', 'dmg', 'pkg', 'jar', 'war', 'class', 'vbs', 'vbe', 'wsf', 'wsh', 'scr',
  'pif', 'com', 'hta', 'swf', 'xml', 'xsl', 'xslt', 'reg', 'lnk', 'inf',
]);

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'm4v', 'webm', 'ogv', 'avi', 'mkv', '3gp']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'aac', 'm4a', 'ogg', 'oga', 'opus', 'flac', 'weba', 'wma', 'amr']);
const DOC_EXTS = new Set([
  'pdf', 'txt', 'csv', 'md', 'log', 'json', 'rtf',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'epub', 'zip', 'rar', '7z',
]);

const INLINE_TEXT_EXTS = new Set(['txt', 'csv', 'md', 'log', 'json']);

export function getFileExtension(fileName?: string, url?: string): string {
  const source = (fileName || '').trim() || (url || '').split('?')[0].split('#')[0];
  const idx = source.lastIndexOf('.');
  if (idx <= 0 || idx === source.length - 1) return '';
  return source.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function validateChatAttachmentClient(file: File): AttachmentCategory {
  const ext = getFileExtension(file.name);
  if (!ext) {
    throw new Error('Please choose a file with a supported extension (e.g. .png, .pdf, .txt, .mp3, .mp4).');
  }
  if (BLOCKED_EXTS.has(ext)) {
    throw new Error(`For security reasons, .${ext} files cannot be uploaded.`);
  }
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }

  if (IMAGE_EXTS.has(ext)) {
    if (file.size > MAX_IMAGE_ATTACHMENT_BYTES) {
      throw new Error('Image attachments must be 10 MB or smaller.');
    }
    return 'image';
  }
  if (AUDIO_EXTS.has(ext) || (ext === 'webm' && (file.type || '').toLowerCase().startsWith('audio/'))) {
    if (file.size > MAX_MEDIA_ATTACHMENT_BYTES) {
      throw new Error('Audio attachments must be 25 MB or smaller.');
    }
    return 'voice';
  }
  if (VIDEO_EXTS.has(ext)) {
    if (file.size > MAX_MEDIA_ATTACHMENT_BYTES) {
      throw new Error('Video attachments must be 25 MB or smaller.');
    }
    return 'video';
  }
  if (DOC_EXTS.has(ext)) {
    if (file.size > MAX_RAW_ATTACHMENT_BYTES) {
      throw new Error('Document and archive attachments must be 10 MB or smaller.');
    }
    return 'document';
  }

  throw new Error(
    `Unsupported file type (.${ext}). Allowed: images, PDF, TXT/Office documents, audio, video, and archives.`
  );
}

export function getFileTypeLabel(fileName?: string, fileType?: string, fallback = 'FILE'): string {
  const ext = getFileExtension(fileName);
  if (ext) return ext.toUpperCase();
  const mime = (fileType || '').toLowerCase();
  if (mime.includes('pdf')) return 'PDF';
  if (mime.startsWith('text/')) return 'TXT';
  if (mime.startsWith('audio/')) return 'AUDIO';
  if (mime.startsWith('video/')) return 'VIDEO';
  if (mime.startsWith('image/')) return 'IMAGE';
  return fallback;
}

export function isPdfAttachment(fileName?: string, fileType?: string, url?: string): boolean {
  const ext = getFileExtension(fileName, url);
  if (ext === 'pdf') return true;
  return (fileType || '').toLowerCase() === 'application/pdf';
}

export function isViewableTextAttachment(fileName?: string, fileType?: string, url?: string): boolean {
  const ext = getFileExtension(fileName, url);
  if (INLINE_TEXT_EXTS.has(ext)) return true;
  const mime = (fileType || '').toLowerCase();
  return mime.startsWith('text/plain') || mime === 'text/csv' || mime === 'text/markdown' || mime === 'application/json';
}

export function buildDownloadUrl(
  rawUrl: string,
  resourceType?: AttachmentResourceType | ''
): string {
  const cleaned = safeUrl(rawUrl);
  if (!cleaned) return '';
  // Cloudinary supports fl_attachment on image and video delivery URLs (not raw).
  const isCloudinaryMedia =
    cleaned.startsWith('https://res.cloudinary.com/') &&
    (resourceType === 'image' ||
      resourceType === 'video' ||
      cleaned.includes('/image/upload/') ||
      cleaned.includes('/video/upload/'));
  if (isCloudinaryMedia && !cleaned.includes('/upload/fl_attachment')) {
    return cleaned
      .replace('/image/upload/', '/image/upload/fl_attachment/')
      .replace('/video/upload/', '/video/upload/fl_attachment/');
  }
  return cleaned;
}

export async function triggerAttachmentDownload(
  rawUrl: string,
  fileName?: string,
  resourceType?: AttachmentResourceType | ''
): Promise<void> {
  const cleaned = safeUrl(rawUrl);
  if (!cleaned) return;
  const preferredName = (fileName || 'attachment').replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_').trim() || 'attachment';

  try {
    const response = await fetch(cleaned, { credentials: 'omit' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = preferredName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  } catch {
    // Fallback to direct HTTPS download URL in a new tab if fetch/CORS is blocked
    const fallbackUrl = buildDownloadUrl(cleaned, resourceType);
    const link = document.createElement('a');
    link.href = fallbackUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.download = preferredName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}
