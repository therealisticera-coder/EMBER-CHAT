import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';

const OWNER_EMAIL = 'therealisticera@gmail.com';
const MAX_GIFT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_RAW_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_MEDIA_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const GIFT_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

type AttachmentResourceType = 'image' | 'video' | 'raw';
type AttachmentCategory = 'image' | 'video' | 'voice' | 'document';

const BLOCKED_EXTENSIONS = new Set([
  'html', 'htm', 'xhtml', 'svg', 'svgz', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'php', 'phtml', 'asp', 'aspx', 'jsp', 'cgi', 'pl', 'py', 'rb', 'sh', 'bash',
  'bat', 'cmd', 'ps1', 'psm1', 'exe', 'dll', 'so', 'dylib', 'msi', 'app', 'deb',
  'rpm', 'dmg', 'pkg', 'jar', 'war', 'class', 'vbs', 'vbe', 'wsf', 'wsh', 'scr',
  'pif', 'com', 'hta', 'swf', 'xml', 'xsl', 'xslt', 'reg', 'lnk', 'inf',
]);

const ALLOWED_ATTACHMENTS: Record<
  string,
  { resourceType: AttachmentResourceType; category: AttachmentCategory; mime: string; maxBytes: number }
> = {
  // Images
  jpg: { resourceType: 'image', category: 'image', mime: 'image/jpeg', maxBytes: MAX_IMAGE_ATTACHMENT_BYTES },
  jpeg: { resourceType: 'image', category: 'image', mime: 'image/jpeg', maxBytes: MAX_IMAGE_ATTACHMENT_BYTES },
  png: { resourceType: 'image', category: 'image', mime: 'image/png', maxBytes: MAX_IMAGE_ATTACHMENT_BYTES },
  gif: { resourceType: 'image', category: 'image', mime: 'image/gif', maxBytes: MAX_IMAGE_ATTACHMENT_BYTES },
  webp: { resourceType: 'image', category: 'image', mime: 'image/webp', maxBytes: MAX_IMAGE_ATTACHMENT_BYTES },
  // Video
  mp4: { resourceType: 'video', category: 'video', mime: 'video/mp4', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  mov: { resourceType: 'video', category: 'video', mime: 'video/quicktime', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  m4v: { resourceType: 'video', category: 'video', mime: 'video/x-m4v', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  webm: { resourceType: 'video', category: 'video', mime: 'video/webm', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  ogv: { resourceType: 'video', category: 'video', mime: 'video/ogg', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  avi: { resourceType: 'video', category: 'video', mime: 'video/x-msvideo', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  mkv: { resourceType: 'video', category: 'video', mime: 'video/x-matroska', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  '3gp': { resourceType: 'video', category: 'video', mime: 'video/3gpp', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  // Audio (Cloudinary stores audio under resource_type: 'video')
  mp3: { resourceType: 'video', category: 'voice', mime: 'audio/mpeg', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  wav: { resourceType: 'video', category: 'voice', mime: 'audio/wav', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  aac: { resourceType: 'video', category: 'voice', mime: 'audio/aac', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  m4a: { resourceType: 'video', category: 'voice', mime: 'audio/mp4', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  ogg: { resourceType: 'video', category: 'voice', mime: 'audio/ogg', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  oga: { resourceType: 'video', category: 'voice', mime: 'audio/ogg', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  opus: { resourceType: 'video', category: 'voice', mime: 'audio/opus', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  flac: { resourceType: 'video', category: 'voice', mime: 'audio/flac', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  weba: { resourceType: 'video', category: 'voice', mime: 'audio/webm', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  wma: { resourceType: 'video', category: 'voice', mime: 'audio/x-ms-wma', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  amr: { resourceType: 'video', category: 'voice', mime: 'audio/amr', maxBytes: MAX_MEDIA_ATTACHMENT_BYTES },
  // PDF & Documents
  pdf: { resourceType: 'raw', category: 'document', mime: 'application/pdf', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  txt: { resourceType: 'raw', category: 'document', mime: 'text/plain', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  csv: { resourceType: 'raw', category: 'document', mime: 'text/csv', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  md: { resourceType: 'raw', category: 'document', mime: 'text/markdown', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  log: { resourceType: 'raw', category: 'document', mime: 'text/plain', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  json: { resourceType: 'raw', category: 'document', mime: 'application/json', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  rtf: { resourceType: 'raw', category: 'document', mime: 'application/rtf', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  doc: { resourceType: 'raw', category: 'document', mime: 'application/msword', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  docx: {
    resourceType: 'raw',
    category: 'document',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    maxBytes: MAX_RAW_ATTACHMENT_BYTES,
  },
  xls: { resourceType: 'raw', category: 'document', mime: 'application/vnd.ms-excel', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  xlsx: {
    resourceType: 'raw',
    category: 'document',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    maxBytes: MAX_RAW_ATTACHMENT_BYTES,
  },
  ppt: { resourceType: 'raw', category: 'document', mime: 'application/vnd.ms-powerpoint', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  pptx: {
    resourceType: 'raw',
    category: 'document',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    maxBytes: MAX_RAW_ATTACHMENT_BYTES,
  },
  odt: { resourceType: 'raw', category: 'document', mime: 'application/vnd.oasis.opendocument.text', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  ods: { resourceType: 'raw', category: 'document', mime: 'application/vnd.oasis.opendocument.spreadsheet', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  odp: { resourceType: 'raw', category: 'document', mime: 'application/vnd.oasis.opendocument.presentation', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  epub: { resourceType: 'raw', category: 'document', mime: 'application/epub+zip', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  zip: { resourceType: 'raw', category: 'document', mime: 'application/zip', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  rar: { resourceType: 'raw', category: 'document', mime: 'application/vnd.rar', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
  '7z': { resourceType: 'raw', category: 'document', mime: 'application/x-7z-compressed', maxBytes: MAX_RAW_ATTACHMENT_BYTES },
};

interface FirebaseAppletConfig {
  projectId?: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

if (!firebaseConfig.projectId) {
  throw new Error('Missing projectId in firebase-applet-config.json');
}

// Only verifyIdToken() is used (zero IAM required; compatible with Starter Tier projects).
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

function getCloudinaryConfig(): { cloudName: string; apiKey: string; apiSecret: string } | null {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

function detectImageMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a or GIF89a
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function sanitizeOriginalFileName(rawName: string): string {
  const base = path.basename(rawName || 'attachment');
  // Strip control characters, path separators, and quotes
  const cleaned = base.replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_').trim();
  return (cleaned || 'attachment').slice(0, 180);
}

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchesOleHeader(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  );
}

function matchesZipHeader(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  );
}

function matchesVideoOrAudioMagic(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return false;
  const ascii4 = buffer.subarray(0, 4).toString('ascii');
  const ftyp = buffer.length >= 8 ? buffer.subarray(4, 8).toString('ascii') : '';
  // ISO BMFF (MP4, MOV, M4V, M4A, 3GP)
  if (ext === 'mp4' || ext === 'mov' || ext === 'm4v' || ext === 'm4a' || ext === '3gp') {
    return ftyp === 'ftyp' || ftyp === 'moov' || ftyp === 'wide' || ftyp === 'mdat';
  }
  // WebM / MKV (EBML)
  if (ext === 'webm' || ext === 'weba' || ext === 'mkv') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  // OGG / OGA / OGV / OPUS
  if (ext === 'ogg' || ext === 'oga' || ext === 'ogv' || ext === 'opus') {
    return ascii4 === 'OggS';
  }
  // WAV (RIFF....WAVE)
  if (ext === 'wav') {
    return buffer.length >= 12 && ascii4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE';
  }
  // AVI (RIFF....AVI )
  if (ext === 'avi') {
    return buffer.length >= 12 && ascii4 === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'AVI ';
  }
  // FLAC
  if (ext === 'flac') {
    return ascii4 === 'fLaC';
  }
  // MP3 (ID3 tag or MPEG frame sync)
  if (ext === 'mp3') {
    if (buffer.subarray(0, 3).toString('ascii') === 'ID3') return true;
    return buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  }
  // AAC (ADTS sync or ISO BMFF container)
  if (ext === 'aac') {
    if (buffer[0] === 0xff && (buffer[1] & 0xf0) === 0xf0) return true;
    return ftyp === 'ftyp';
  }
  // WMA (ASF header GUID)
  if (ext === 'wma') {
    return buffer.length >= 4 && buffer[0] === 0x30 && buffer[1] === 0x26 && buffer[2] === 0xb2 && buffer[3] === 0x75;
  }
  // AMR
  if (ext === 'amr') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '#!AMR';
  }
  return false;
}

function isPlainTextBuffer(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 1024);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0x00) return false;
  }
  return true;
}

function validateAttachmentBuffer(
  buffer: Buffer,
  fileName: string,
  clientMime: string
):
  | {
      ok: true;
      ext: string;
      resourceType: AttachmentResourceType;
      category: AttachmentCategory;
      mime: string;
      maxBytes: number;
    }
  | { ok: false; status: number; error: string } {
  const ext = getFileExtension(fileName);
  if (!ext) {
    return {
      ok: false,
      status: 400,
      error: 'Files must include a supported extension (e.g., .png, .pdf, .txt, .mp3, .mp4).',
    };
  }
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 400,
      error: `For security reasons, .${ext} files cannot be uploaded.`,
    };
  }
  const spec = ALLOWED_ATTACHMENTS[ext];
  if (!spec) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported file type (.${ext}). Allowed: images, PDF, TXT/documents, audio, video, and archives.`,
    };
  }
  if (buffer.length === 0) {
    return { ok: false, status: 400, error: 'Selected file is empty.' };
  }
  if (buffer.length > spec.maxBytes) {
    const mb = Math.round(spec.maxBytes / (1024 * 1024));
    return {
      ok: false,
      status: 413,
      error: `This file exceeds the ${mb} MB limit for ${spec.category === 'document' ? 'documents' : spec.category} files.`,
    };
  }

  // Content / magic-byte verification
  if (spec.resourceType === 'image') {
    const detected = detectImageMime(buffer);
    if (!detected) {
      return {
        ok: false,
        status: 400,
        error: 'Invalid image file contents. Only genuine JPG, JPEG, PNG, GIF, or WebP images are allowed.',
      };
    }
    return {
      ok: true,
      ext,
      resourceType: 'image',
      category: 'image',
      mime: detected,
      maxBytes: spec.maxBytes,
    };
  }

  if (spec.resourceType === 'video') {
    if (!matchesVideoOrAudioMagic(buffer, ext)) {
      return {
        ok: false,
        status: 400,
        error: `Invalid or corrupted .${ext} media file.`,
      };
    }
    const lowerMime = (clientMime || '').toLowerCase();
    // Treat recorded audio .webm files as voice/audio attachments
    const category: AttachmentCategory =
      ext === 'webm' && lowerMime.startsWith('audio/') ? 'voice' : spec.category;
    const mime =
      ext === 'webm' && lowerMime.startsWith('audio/') ? 'audio/webm' : spec.mime;
    return {
      ok: true,
      ext,
      resourceType: 'video',
      category,
      mime,
      maxBytes: spec.maxBytes,
    };
  }

  // Raw documents & archives
  if (ext === 'pdf') {
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return { ok: false, status: 400, error: 'Invalid PDF file contents.' };
    }
  } else if (ext === 'rtf') {
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '{\\rtf') {
      return { ok: false, status: 400, error: 'Invalid RTF document.' };
    }
  } else if (ext === 'txt' || ext === 'csv' || ext === 'md' || ext === 'log' || ext === 'json') {
    if (!isPlainTextBuffer(buffer)) {
      return { ok: false, status: 400, error: `Invalid plain-text .${ext} file.` };
    }
  } else if (ext === 'doc' || ext === 'xls' || ext === 'ppt') {
    if (!matchesOleHeader(buffer)) {
      return { ok: false, status: 400, error: `Invalid .${ext} Office document.` };
    }
  } else if (
    ext === 'docx' ||
    ext === 'xlsx' ||
    ext === 'pptx' ||
    ext === 'odt' ||
    ext === 'ods' ||
    ext === 'odp' ||
    ext === 'epub' ||
    ext === 'zip'
  ) {
    if (!matchesZipHeader(buffer)) {
      return { ok: false, status: 400, error: `Invalid .${ext} archive or document.` };
    }
  } else if (ext === 'rar') {
    if (buffer.length < 4 || buffer.subarray(0, 4).toString('ascii') !== 'Rar!') {
      return { ok: false, status: 400, error: 'Invalid RAR archive.' };
    }
  } else if (ext === '7z') {
    if (
      buffer.length < 6 ||
      buffer[0] !== 0x37 ||
      buffer[1] !== 0x7a ||
      buffer[2] !== 0xbc ||
      buffer[3] !== 0xaf ||
      buffer[4] !== 0x27 ||
      buffer[5] !== 0x1c
    ) {
      return { ok: false, status: 400, error: 'Invalid 7z archive.' };
    }
  }

  return {
    ok: true,
    ext,
    resourceType: 'raw',
    category: 'document',
    mime: spec.mime,
    maxBytes: spec.maxBytes,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_GIFT_IMAGE_BYTES - 1,
    files: 1,
    fields: 4,
  },
});

const uploadAttachment = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_ATTACHMENT_BYTES,
    files: 1,
    fields: 4,
  },
});

async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in as the owner admin.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    if (decoded.email_verified !== true || email !== OWNER_EMAIL) {
      res.status(403).json({ error: 'Only the verified owner admin can upload gift images.' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
  }
}

async function requireVerifiedUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in before uploading.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (decoded.email_verified !== true) {
      res.status(403).json({ error: 'Please verify your email address before uploading files.' });
      return;
    }
    if (!decoded.uid || !GIFT_ID_REGEX.test(decoded.uid)) {
      res.status(401).json({ error: 'Invalid user identity in authentication token.' });
      return;
    }
    // Never trust any client-supplied UID; always derive strictly from the verified token
    res.locals.verifiedUid = decoded.uid;
    res.locals.verifiedEmail = typeof decoded.email === 'string' ? decoded.email : '';
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
  }
}

function handleMulterUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('image')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Gift image must be smaller than 5 MB.' });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    res.status(400).json({ error: 'Invalid file upload payload.' });
  });
}

function handleMulterAttachment(req: Request, res: Response, next: NextFunction): void {
  uploadAttachment.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'File must be 25 MB or smaller.' });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    res.status(400).json({ error: 'Invalid file upload payload.' });
  });
}

function uploadBufferToCloudinary(
  buffer: Buffer,
  giftId: string,
  config: { cloudName: string; apiKey: string; apiSecret: string }
): Promise<{ secure_url: string; public_id: string }> {
  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
    secure: true,
  });

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'ember-chat/gifts',
        public_id: giftId,
        overwrite: true,
        invalidate: true,
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
      },
      (error, result) => {
        if (error || !result || !result.secure_url) {
          reject(error || new Error('Cloudinary did not return an image URL.'));
          return;
        }
        resolve({ secure_url: result.secure_url, public_id: result.public_id });
      }
    );
    stream.end(buffer);
  });
}

function uploadProfileBufferToCloudinary(
  buffer: Buffer,
  uid: string,
  config: { cloudName: string; apiKey: string; apiSecret: string }
): Promise<{ secure_url: string; public_id: string }> {
  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
    secure: true,
  });

  const publicId = `avatar_${Date.now()}`;
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `ember-chat/profiles/${uid}`,
        public_id: publicId,
        overwrite: false,
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
      },
      (error, result) => {
        if (error || !result || !result.secure_url) {
          reject(error || new Error('Cloudinary did not return an image URL.'));
          return;
        }
        resolve({ secure_url: result.secure_url, public_id: result.public_id });
      }
    );
    stream.end(buffer);
  });
}

function uploadAttachmentBufferToCloudinary(params: {
  buffer: Buffer;
  folder: string;
  resourceType: AttachmentResourceType;
  ext: string;
  config: { cloudName: string; apiKey: string; apiSecret: string };
}): Promise<{ secure_url: string; public_id: string; resource_type: string; bytes: number }> {
  cloudinary.config({
    cloud_name: params.config.cloudName,
    api_key: params.config.apiKey,
    api_secret: params.config.apiSecret,
    secure: true,
  });

  const nonce = Math.random().toString(36).slice(2, 10);
  // For raw files, keep the extension in public_id so delivery preserves the file extension & type.
  // For image/video, omit the extension so Cloudinary appends the format automatically.
  const publicId =
    params.resourceType === 'raw'
      ? `att_${Date.now()}_${nonce}.${params.ext}`
      : `att_${Date.now()}_${nonce}`;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: params.folder,
        public_id: publicId,
        overwrite: false,
        resource_type: params.resourceType,
        type: 'upload',
      },
      (error, result) => {
        if (error || !result || !result.secure_url) {
          reject(error || new Error('Cloudinary did not return a secure file URL.'));
          return;
        }
        resolve({
          secure_url: result.secure_url,
          public_id: result.public_id,
          resource_type: result.resource_type || params.resourceType,
          bytes: typeof result.bytes === 'number' ? result.bytes : params.buffer.length,
        });
      }
    );
    stream.end(params.buffer);
  });
}

function isParticipantInDmId(chatId: string, uid: string): boolean {
  if (!chatId.startsWith('dm_')) return false;
  const escapedUid = uid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dmRegex = new RegExp(`^dm_(${escapedUid}_[a-zA-Z0-9_-]+|[a-zA-Z0-9_-]+_${escapedUid})$`);
  return dmRegex.test(chatId);
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    const configured = getCloudinaryConfig() !== null;
    res.json({
      ok: true,
      giftUploadConfigured: configured,
      chatAttachmentUploadConfigured: configured,
    });
  });

  app.post(
    '/api/gifts/upload-image',
    requireAdmin,
    handleMulterUpload,
    async (req: Request, res: Response): Promise<void> => {
      const cfg = getCloudinaryConfig();
      if (!cfg) {
        res.status(503).json({
          error:
            'Cloudinary secrets are not available to the server yet (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Restart the server after adding them in Secrets.',
        });
        return;
      }

      const rawGiftId = typeof req.body?.giftId === 'string' ? req.body.giftId.trim() : '';
      if (!GIFT_ID_REGEX.test(rawGiftId)) {
        res.status(400).json({ error: 'Invalid gift ID for image upload.' });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'No image file received.' });
        return;
      }

      if (file.buffer.length >= MAX_GIFT_IMAGE_BYTES) {
        res.status(413).json({ error: 'Gift image must be smaller than 5 MB.' });
        return;
      }

      const detectedMime = detectImageMime(file.buffer);
      if (!detectedMime) {
        res.status(400).json({
          error: 'Unsupported or invalid image file. Only genuine JPG, JPEG, PNG, WebP, or GIF images are allowed.',
        });
        return;
      }

      try {
        const result = await uploadBufferToCloudinary(file.buffer, rawGiftId, cfg);
        if (!result.secure_url.startsWith('https://')) {
          res.status(502).json({ error: 'Image host returned a non-HTTPS URL.' });
          return;
        }
        res.status(200).json({
          imageUrl: result.secure_url,
          publicId: result.public_id,
        });
      } catch (err) {
        const rawErr = err as {
          http_code?: number;
          name?: string;
          message?: string;
          error?: { http_code?: number; name?: string; message?: string };
        };
        const httpCode = rawErr?.http_code ?? rawErr?.error?.http_code ?? 502;
        const errName = rawErr?.name ?? rawErr?.error?.name ?? 'CloudinaryError';
        const rawMessage = rawErr?.message ?? rawErr?.error?.message ?? 'Cloudinary upload failed.';
        // Never include secrets, full credentials, or signature payloads in logs or responses
        const safeMessage = rawMessage
          .replace(cfg.apiSecret, '[REDACTED]')
          .replace(cfg.apiKey, '[REDACTED]')
          .split('String to sign')[0]
          .trim();

        console.error('Cloudinary gift upload error:', {
          http_code: httpCode,
          name: errName,
          message: safeMessage,
        });

        let clientMessage = `Cloudinary rejected the upload (HTTP ${httpCode}: ${safeMessage}).`;
        if (/invalid signature|api_secret mismatch/i.test(safeMessage)) {
          clientMessage =
            'Cloudinary authentication failed: CLOUDINARY_API_SECRET does not match your CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY (HTTP 401). Copy the full API Secret from Cloudinary Console and update AI Studio Secrets, then restart the app.';
        } else if (/unknown api key|must supply api_key/i.test(safeMessage)) {
          clientMessage =
            'Cloudinary authentication failed: CLOUDINARY_API_KEY was not recognized (HTTP 401). Verify your API Key matches the same Cloudinary account.';
        } else if (/invalid cloud_name|disabled|not found/i.test(safeMessage)) {
          clientMessage =
            'Cloudinary rejected CLOUDINARY_CLOUD_NAME. Verify the Cloud Name in your Cloudinary Dashboard matches AI Studio Secrets.';
        }

        res.status(502).json({
          error: clientMessage,
        });
      }
    }
  );

  app.post(
    '/api/profile/upload-image',
    requireVerifiedUser,
    handleMulterUpload,
    async (req: Request, res: Response): Promise<void> => {
      const cfg = getCloudinaryConfig();
      if (!cfg) {
        res.status(503).json({
          error: 'Profile picture upload service is not configured yet. Please try again later.',
        });
        return;
      }

      const verifiedUid = typeof res.locals.verifiedUid === 'string' ? res.locals.verifiedUid : '';
      if (!verifiedUid || !GIFT_ID_REGEX.test(verifiedUid)) {
        res.status(401).json({ error: 'Invalid authenticated user.' });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'No image file received.' });
        return;
      }

      if (file.buffer.length >= MAX_GIFT_IMAGE_BYTES) {
        res.status(413).json({ error: 'Profile picture must be smaller than 5 MB.' });
        return;
      }

      const detectedMime = detectImageMime(file.buffer);
      const allowedProfileMimes = ['image/jpeg', 'image/png', 'image/webp'];
      if (!detectedMime || !allowedProfileMimes.includes(detectedMime)) {
        res.status(400).json({
          error: 'Unsupported or invalid image file. Only genuine JPG, JPEG, PNG, or WebP images are allowed.',
        });
        return;
      }

      try {
        const result = await uploadProfileBufferToCloudinary(file.buffer, verifiedUid, cfg);
        if (!result.secure_url.startsWith('https://')) {
          res.status(502).json({ error: 'Image host returned a non-HTTPS URL.' });
          return;
        }
        res.status(200).json({
          imageUrl: result.secure_url,
          publicId: result.public_id,
        });
      } catch (err) {
        const rawErr = err as {
          http_code?: number;
          name?: string;
          message?: string;
          error?: { http_code?: number; name?: string; message?: string };
        };
        const httpCode = rawErr?.http_code ?? rawErr?.error?.http_code ?? 502;
        const errName = rawErr?.name ?? rawErr?.error?.name ?? 'CloudinaryError';
        const rawMessage = rawErr?.message ?? rawErr?.error?.message ?? 'Cloudinary upload failed.';
        const safeMessage = rawMessage
          .replace(cfg.apiSecret, '[REDACTED]')
          .replace(cfg.apiKey, '[REDACTED]')
          .split('String to sign')[0]
          .trim();

        console.error('Cloudinary profile upload error:', {
          http_code: httpCode,
          name: errName,
          message: safeMessage,
        });

        res.status(502).json({
          error: 'Failed to upload profile picture. Please try again later.',
        });
      }
    }
  );

  app.post(
    '/api/chat/upload-attachment',
    requireVerifiedUser,
    handleMulterAttachment,
    async (req: Request, res: Response): Promise<void> => {
      const cfg = getCloudinaryConfig();
      if (!cfg) {
        res.status(503).json({
          error: 'Attachment upload service is not configured yet. Please try again later.',
        });
        return;
      }

      const verifiedUid = typeof res.locals.verifiedUid === 'string' ? res.locals.verifiedUid : '';
      if (!verifiedUid || !GIFT_ID_REGEX.test(verifiedUid)) {
        res.status(401).json({ error: 'Invalid authenticated user.' });
        return;
      }

      const scope = typeof req.body?.scope === 'string' ? req.body.scope.trim().toLowerCase() : '';
      const contextId = typeof req.body?.contextId === 'string' ? req.body.contextId.trim() : '';
      if ((scope !== 'dm' && scope !== 'group' && scope !== 'channel') || !GIFT_ID_REGEX.test(contextId)) {
        res.status(400).json({ error: 'Invalid chat, group, or channel target for attachment upload.' });
        return;
      }

      if (scope === 'dm' && !isParticipantInDmId(contextId, verifiedUid)) {
        res.status(403).json({ error: 'You are not a participant in this conversation.' });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer) {
        res.status(400).json({ error: 'No attachment file received.' });
        return;
      }

      const safeFileName = sanitizeOriginalFileName(file.originalname);
      const validation = validateAttachmentBuffer(file.buffer, safeFileName, file.mimetype || '');
      if (validation.ok === false) {
        res.status(validation.status).json({ error: validation.error });
        return;
      }

      const folder = `ember-chat/attachments/${scope}/${contextId}/${verifiedUid}`;

      try {
        const result = await uploadAttachmentBufferToCloudinary({
          buffer: file.buffer,
          folder,
          resourceType: validation.resourceType,
          ext: validation.ext,
          config: cfg,
        });

        if (!result.secure_url.startsWith('https://')) {
          res.status(502).json({ error: 'File host returned a non-HTTPS URL.' });
          return;
        }

        res.status(200).json({
          url: result.secure_url,
          publicId: result.public_id,
          resourceType: validation.resourceType,
          fileName: safeFileName,
          fileType: validation.mime,
          fileExt: validation.ext,
          fileSize: file.buffer.length,
          category: validation.category,
        });
      } catch (err) {
        const rawErr = err as {
          http_code?: number;
          name?: string;
          message?: string;
          error?: { http_code?: number; name?: string; message?: string };
        };
        const httpCode = rawErr?.http_code ?? rawErr?.error?.http_code ?? 502;
        const errName = rawErr?.name ?? rawErr?.error?.name ?? 'CloudinaryError';
        const rawMessage = rawErr?.message ?? rawErr?.error?.message ?? 'Cloudinary upload failed.';
        const safeMessage = rawMessage
          .replace(cfg.apiSecret, '[REDACTED]')
          .replace(cfg.apiKey, '[REDACTED]')
          .split('String to sign')[0]
          .trim();

        console.error('Cloudinary chat attachment upload error:', {
          http_code: httpCode,
          name: errName,
          resourceType: validation.resourceType,
          ext: validation.ext,
          message: safeMessage,
        });

        let clientMessage = 'Failed to upload attachment to Cloudinary. Please try again.';
        if (/file size too large/i.test(safeMessage)) {
          clientMessage = 'This file exceeds the allowed Cloudinary size limit.';
        } else if (/invalid extension|not allowed|unsupported/i.test(safeMessage)) {
          clientMessage = `Cloudinary rejected this file format (.${validation.ext}).`;
        } else if (/invalid signature|unknown api key|api_secret/i.test(safeMessage)) {
          clientMessage = 'Attachment upload authentication failed. Please contact the admin.';
        }

        res.status(502).json({ error: clientMessage });
      }
    }
  );

  app.post(
    '/api/chat/cleanup-attachment',
    requireVerifiedUser,
    async (req: Request, res: Response): Promise<void> => {
      const cfg = getCloudinaryConfig();
      if (!cfg) {
        res.status(503).json({ error: 'Media cleanup service is not configured.' });
        return;
      }

      const verifiedUid = typeof res.locals.verifiedUid === 'string' ? res.locals.verifiedUid : '';
      if (!verifiedUid || !GIFT_ID_REGEX.test(verifiedUid)) {
        res.status(401).json({ error: 'Invalid authenticated user.' });
        return;
      }

      const publicId = typeof req.body?.publicId === 'string' ? req.body.publicId.trim() : '';
      const rawResourceType = typeof req.body?.resourceType === 'string' ? req.body.resourceType.trim().toLowerCase() : 'image';
      const resourceType: 'image' | 'video' | 'raw' =
        rawResourceType === 'video' ? 'video' : rawResourceType === 'raw' ? 'raw' : 'image';

      if (!publicId || publicId.length > 300 || !/^ember-chat\/attachments\/(dm|group|channel)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(publicId)) {
        res.status(400).json({ error: 'Invalid attachment reference.' });
        return;
      }

      const parts = publicId.split('/');
      const ownerUid = parts[4] || '';
      const isAdminCaller = res.locals.isAdmin === true ||
        (typeof res.locals.verifiedEmail === 'string' && res.locals.verifiedEmail.toLowerCase() === OWNER_EMAIL.toLowerCase());

      if (ownerUid !== verifiedUid && !isAdminCaller) {
        res.status(403).json({ error: 'You are not authorized to delete this attachment.' });
        return;
      }

      try {
        const result = await cloudinary.uploader.destroy(publicId, {
          resource_type: resourceType,
          invalidate: true,
        });
        res.status(200).json({ ok: true, result: result?.result || 'unknown' });
      } catch (err) {
        const rawErr = err as { message?: string; http_code?: number };
        const safeMessage = (rawErr?.message || 'Cleanup failed')
          .replace(cfg.apiSecret, '[REDACTED]')
          .replace(cfg.apiKey, '[REDACTED]')
          .trim();
        console.error('Cloudinary cleanup error:', {
          http_code: rawErr?.http_code ?? 502,
          resourceType,
          message: safeMessage,
        });
        res.status(502).json({ error: 'Failed to remove attachment from storage.' });
      }
    }
  );

  // Return JSON 404 for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`EMBER CHAT server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
