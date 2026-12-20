import { Download, ExternalLink, FileAudio, FileText, FileVideo } from 'lucide-react';
import type { AttachmentResourceType } from '../utils/attachments';
import {
  getFileTypeLabel,
  isPdfAttachment,
  isViewableTextAttachment,
  triggerAttachmentDownload,
} from '../utils/attachments';
import { formatBytes, safeUrl } from '../utils/format';

interface ChatAttachmentProps {
  type: 'image' | 'video' | 'voice' | 'document';
  mediaUrl: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  resourceType?: AttachmentResourceType | '';
  caption?: string;
  isMine?: boolean;
}

export function ChatAttachment({
  type,
  mediaUrl,
  fileName,
  fileSize = 0,
  fileType,
  resourceType,
  caption,
  isMine = false,
}: ChatAttachmentProps) {
  const url = safeUrl(mediaUrl);
  if (!url) return caption ? <p className="whitespace-pre-wrap break-words">{caption}</p> : null;

  const displayName = fileName || (type === 'image' ? 'Image' : type === 'video' ? 'Video' : type === 'voice' ? 'Audio' : 'Document');
  const extLabel = getFileTypeLabel(fileName, fileType, type.toUpperCase());
  const isPdf = type === 'document' && isPdfAttachment(fileName, fileType, url);
  const canOpenInline = isPdf || (type === 'document' && isViewableTextAttachment(fileName, fileType, url));
  const subtleBtnCls = isMine
    ? 'bg-black/20 hover:bg-black/30 text-white'
    : 'bg-white/8 hover:bg-white/15 text-zinc-200';
  const metaTextCls = isMine ? 'text-white/80' : 'text-zinc-400';

  if (type === 'image') {
    return (
      <div className="space-y-1.5">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open ${displayName}`}
          className="block overflow-hidden rounded-xl"
        >
          <img
            src={url}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="rounded-xl max-h-72 w-auto object-cover hover:opacity-95 transition-opacity"
          />
        </a>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className={`truncate max-w-[180px] ${metaTextCls}`}>{displayName}</span>
          <button
            type="button"
            onClick={() => void triggerAttachmentDownload(url, displayName, resourceType || 'image')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium shrink-0 ${subtleBtnCls}`}
            title="Download image"
          >
            <Download className="w-3 h-3" />
            Save
          </button>
        </div>
        {caption && <p className="whitespace-pre-wrap break-words">{caption}</p>}
      </div>
    );
  }

  if (type === 'video') {
    return (
      <div className="space-y-1.5">
        <video
          src={url}
          controls
          preload="metadata"
          playsInline
          className="rounded-xl max-h-72 w-full bg-black"
        />
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileVideo className="w-3.5 h-3.5 shrink-0 opacity-80" />
            <span className="truncate max-w-[170px] font-medium">{displayName}</span>
            {fileSize > 0 && <span className={`${metaTextCls} shrink-0`}>· {formatBytes(fileSize)}</span>}
          </div>
          <button
            type="button"
            onClick={() => void triggerAttachmentDownload(url, displayName, resourceType || 'video')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium shrink-0 ${subtleBtnCls}`}
            title="Download video"
          >
            <Download className="w-3 h-3" />
            Save
          </button>
        </div>
        {caption && <p className="whitespace-pre-wrap break-words">{caption}</p>}
      </div>
    );
  }

  if (type === 'voice') {
    const showCaption = Boolean(caption && caption !== 'Voice note');
    return (
      <div className="space-y-1.5 min-w-[220px]">
        <audio src={url} controls preload="metadata" className="w-full max-w-[260px] h-9" />
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileAudio className="w-3.5 h-3.5 shrink-0 opacity-80" />
            <span className="truncate max-w-[155px] font-medium">{displayName}</span>
            {fileSize > 0 && <span className={`${metaTextCls} shrink-0`}>· {formatBytes(fileSize)}</span>}
          </div>
          <button
            type="button"
            onClick={() => void triggerAttachmentDownload(url, displayName, resourceType || 'video')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium shrink-0 ${subtleBtnCls}`}
            title="Download audio"
          >
            <Download className="w-3 h-3" />
            Save
          </button>
        </div>
        {showCaption && <p className="whitespace-pre-wrap break-words">{caption}</p>}
      </div>
    );
  }

  // PDF, TXT, Office docs, archives, and other supported documents
  return (
    <div className="space-y-2 min-w-[210px]">
      <div className="flex items-start gap-2.5">
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
            isMine ? 'bg-black/20 text-white' : 'bg-[#FF6A00]/15 text-[#FF6A00]'
          }`}
        >
          <FileText className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium truncate max-w-[200px]">{displayName}</p>
          <p className={`text-[11px] ${metaTextCls}`}>
            {extLabel}
            {fileSize > 0 ? ` · ${formatBytes(fileSize)}` : ''}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {canOpenInline && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium ${subtleBtnCls}`}
          >
            <ExternalLink className="w-3 h-3" />
            {isPdf ? 'Preview PDF' : 'Open'}
          </a>
        )}
        <button
          type="button"
          onClick={() => void triggerAttachmentDownload(url, displayName, resourceType || 'raw')}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium ${subtleBtnCls}`}
        >
          <Download className="w-3 h-3" />
          Download
        </button>
      </div>

      {caption && <p className="whitespace-pre-wrap break-words">{caption}</p>}
    </div>
  );
}
