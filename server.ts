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
const GIFT_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_GIFT_IMAGE_BYTES - 1,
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
    res.status(401).json({ error: 'Authentication required. Please sign in to upload a profile picture.' });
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
      res.status(403).json({ error: 'Please verify your email address before uploading a profile picture.' });
      return;
    }
    if (!decoded.uid || !GIFT_ID_REGEX.test(decoded.uid)) {
      res.status(401).json({ error: 'Invalid user identity in authentication token.' });
      return;
    }
    // Never trust any client-supplied UID; always derive strictly from the verified token
    res.locals.verifiedUid = decoded.uid;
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

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      giftUploadConfigured: getCloudinaryConfig() !== null,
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
