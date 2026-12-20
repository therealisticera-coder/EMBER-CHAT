import { auth } from '../firebase/config';
import { validateImageFile } from '../utils/storageUpload';

export async function uploadProfileImage(
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  validateImageFile(file, {
    allowGif: false,
    maxBytes: 5 * 1024 * 1024,
    label: 'Profile picture',
  });

  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to upload a profile picture.');
  }

  const idToken = await user.getIdToken();
  const formData = new FormData();
  // Never send a UID from the browser — the backend derives it strictly from the verified ID token.
  formData.append('image', file);

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/profile/upload-image');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);

    xhr.upload.onprogress = (evt) => {
      if (onProgress && evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data: { imageUrl?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // non-JSON response (e.g. static hosting fallback)
      }

      if (xhr.status >= 200 && xhr.status < 300 && data.imageUrl && data.imageUrl.startsWith('https://')) {
        onProgress?.(100);
        resolve(data.imageUrl);
        return;
      }

      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      if (xhr.status === 404) {
        reject(
          new Error(
            'Profile picture upload backend route (/api/profile/upload-image) is unavailable on this host.'
          )
        );
        return;
      }
      reject(new Error(`Profile picture upload failed (HTTP ${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading profile picture. Please try again.'));
    };

    xhr.send(formData);
  });
}
