import { useEffect, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FILE_EXPORT_ARM_MS, type FrameAskPrompt } from './fileExport.js';
import { useGameLinkBridge } from './gameLink.js';
import { useImageExportBridge } from './imageExport.js';
import { useVideoExportBridge } from './videoExport.js';
import './image-export-prompt.css';

type FrameRef = MutableRefObject<HTMLIFrameElement | null>;

// Text only: the game's image data is never rendered here.
export function ImageExportPrompt({ frameRef }: { frameRef: FrameRef }) {
  const { t } = useTranslation();
  const prompt = useImageExportBridge(frameRef);
  return (
    <FramePromptCard
      prompt={prompt}
      text={t('imageExport.prompt', { filename: prompt?.subject })}
      accept={t('imageExport.save')}
    />
  );
}

// Text only too: the clip is never played by the shell.
export function VideoExportPrompt({ frameRef }: { frameRef: FrameRef }) {
  const { t } = useTranslation();
  const prompt = useVideoExportBridge(frameRef);
  return (
    <FramePromptCard
      prompt={prompt}
      text={t('imageExport.videoPrompt', { filename: prompt?.subject })}
      accept={t('imageExport.save')}
    />
  );
}

// The store's name comes from the shell, never from the game.
export function GameLinkPrompt({ frameRef }: { frameRef: FrameRef }) {
  const { t } = useTranslation();
  const prompt = useGameLinkBridge(frameRef);
  const store = prompt?.subject;
  return (
    <FramePromptCard prompt={prompt} text={t('gameLink.prompt', { store })} accept={t('gameLink.open', { store })} />
  );
}

// Every prompt one game frame can raise.
export function FramePrompts({ frameRef }: { frameRef: FrameRef }) {
  return (
    <>
      <ImageExportPrompt frameRef={frameRef} />
      <VideoExportPrompt frameRef={frameRef} />
      <GameLinkPrompt frameRef={frameRef} />
    </>
  );
}

function FramePromptCard({ prompt, text, accept }: { prompt: FrameAskPrompt | null; text: string; accept: string }) {
  const { t } = useTranslation();
  const [armed, setArmed] = useState(false);
  const subject = prompt?.subject ?? null;

  // Fullscreen shows only its own subtree, so the prompt must live there.
  const [host, setHost] = useState<Element>(() => fullscreenHost());
  useEffect(() => {
    const onChange = () => setHost(fullscreenHost());
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    setArmed(false);
    if (subject === null) return;
    const timer = setTimeout(() => setArmed(true), FILE_EXPORT_ARM_MS);
    return () => clearTimeout(timer);
  }, [subject]);

  if (!prompt) return null;
  // Portaled so no Studio sheet or stacking context can cover it.
  return createPortal(
    <div className="image-export-prompt" role="alertdialog" aria-live="polite" aria-label={accept}>
      <p className="image-export-prompt__text">{text}</p>
      <div className="image-export-prompt__actions">
        <button type="button" className="image-export-prompt__save" disabled={!armed} onClick={prompt.accept}>
          {accept}
        </button>
        <button type="button" className="image-export-prompt__dismiss" onClick={prompt.dismiss}>
          {t('imageExport.notNow')}
        </button>
      </div>
    </div>,
    host,
  );
}

function fullscreenHost(): Element {
  const full = document.fullscreenElement;
  return full && full.tagName !== 'IFRAME' ? full : document.body;
}
