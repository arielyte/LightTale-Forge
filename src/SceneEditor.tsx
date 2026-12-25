import { useLayoutEffect, useRef, type RefObject } from 'react';
import { CheckCheck, Feather, X } from 'lucide-react';
import { manuscriptLimits, sceneStatuses, type SceneFields } from '../shared/manuscript';
import { wordCount, type Card, type Status } from './model';
import './scene-editor.css';

type Props = {
  inlineEditor?: RefObject<HTMLDivElement | null>;
  scene: Card;
  saveState: string;
  saved: boolean;
  retry?: () => void;
  recoveryMessage?: string;
  recoveryError?: boolean;
  onChange: (patch: Partial<SceneFields>) => void;
  onClose: () => void;
};

const editorChart = (
  <svg className="editor-chart" viewBox="0 0 320 100" fill="none" stroke="currentColor" aria-hidden="true">
    {Array.from({ length: 13 }, (_, i) => <path key={i} transform={`translate(${i * 9} ${i * -3})`}
      d="M0 150Q10 79 86 87T149 33T211 -24" />)}
    <path strokeDasharray="3 5" d="M10 40Q81 0 125 44T287 39" />
    <circle cx="125" cy="44" r="4" fill="currentColor" />
  </svg>
);

type WritingField = HTMLInputElement | HTMLTextAreaElement;

// Transfer ranges only at the dialog boundary. Autosave never touches the caret.
function copySelection(from: WritingField, to: WritingField) {
  to.setSelectionRange(from.selectionStart, from.selectionEnd, from.selectionDirection ?? 'none');
}

// The inline field is keyed by card and survives the dialog. Keep only view
// coordinates, never draft text. Different column widths wrap at different lines.
const positions = new WeakMap<HTMLTextAreaElement, { inline: number; expanded: number; width: number }>();

function transferScroll(from: HTMLTextAreaElement, to: HTMLTextAreaElement) {
  const extent = from.scrollHeight - from.clientHeight;
  if (extent > 0) to.scrollTop = from.scrollTop / extent * (to.scrollHeight - to.clientHeight);
}

// Native modal dialogs make the rest of the document inert and contain keyboard focus.
// All fields are controlled by the same book state as the sidebar; there is no draft copy.
export default function SceneEditor({ inlineEditor, scene, saveState, saved, retry, recoveryMessage, recoveryError, onChange, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const launcher = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const text = textRef.current!;
    const title = titleRef.current!;
    const inlineText = inlineEditor?.current?.querySelector('textarea');
    const inlineTitle = inlineEditor?.current?.querySelector<HTMLInputElement>('#card-title');
    const viewport = saved && window.visualViewport;
    const fitKeyboard = () => {
      if (viewport && viewport.scale === 1) {
        dialog.style.maxHeight = viewport.height + 'px';
        dialog.style.bottom = Math.max(0, window.innerHeight - viewport.height) + 'px';
      }
    };
    if (viewport) {
      fitKeyboard();
      viewport.addEventListener('resize', fitKeyboard);
    }
    dialog.showModal();
    text.focus();
    if (inlineTitle && inlineText) {
      copySelection(inlineTitle, title);
      copySelection(inlineText, text);
      const last = positions.get(inlineText);
      if (last && last.inline === inlineText.scrollTop && last.width === text.clientWidth) {
        text.scrollTop = last.expanded;
      } else {
        transferScroll(inlineText, text);
      }
    }
    return () => {
      if (inlineTitle && inlineText) {
        copySelection(title, inlineTitle);
        copySelection(text, inlineText);
        transferScroll(text, inlineText);
        positions.set(inlineText, { inline: inlineText.scrollTop, expanded: text.scrollTop, width: text.clientWidth });
      }
      if (viewport) viewport.removeEventListener('resize', fitKeyboard);
      dialog.close();
      document.body.style.overflow = previousOverflow;
      launcher?.focus({ preventScroll: true });
    };
  }, [inlineEditor, saved]);

  function close() {
    const dialog = dialogRef.current!;
    if (!saved) return onClose();
    if (dialog.classList.contains('leaving')) return;
    dialog.classList.add('leaving');
    const exit = dialog.getAnimations().find(animation =>
      animation instanceof CSSAnimation && animation.animationName === 'manuscript-out');
    if (!exit) return onClose();
    const finish = () => { if (dialog.open) onClose(); };
    exit.finished.then(finish, finish);
  }

  return (
    <dialog
      ref={dialogRef}
      className="scene-editor"
      aria-label="Expanded scene editor"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={event => event.stopPropagation()}
      onKeyUp={event => event.stopPropagation()}
    >
      <header className="scene-editor-header">
        {saved && editorChart}
        <Feather size={20} className="scene-editor-mark" aria-hidden="true" />
        <input
          ref={titleRef}
          className="scene-editor-title"
          aria-label="Scene title"
          value={scene.title}
          maxLength={saved ? manuscriptLimits.title : undefined}
          placeholder="Untitled scene"
          onChange={event => onChange({ title: event.target.value })}
        />
        <select aria-label="Writing status" value={scene.status} onChange={event => onChange({ status: event.target.value as Status })}>
          {sceneStatuses.map(status => <option key={status}>{status}</option>)}
        </select>
        <button className="icon-button scene-editor-close" aria-label="Close editor" title="Close editor (Escape)" onClick={close}>
          <X size={21} />
        </button>
      </header>
      <div className="scene-editor-page">
        <textarea
          ref={textRef}
          className="scene-editor-text"
          aria-label="Scene text"
          value={scene.text}
          maxLength={saved ? manuscriptLimits.text : undefined}
          placeholder="Every story begins with a sentence…"
          onChange={event => onChange({ text: event.target.value })}
        />
      </div>
      <footer className="scene-editor-footer">
        <span>{wordCount(scene.text).toLocaleString()} words</span>
        <span className={saveState === 'Could not save' || saveState === 'Save failed' ? 'editor-save-error' : ''} role="status">
          {(saveState === 'Saved locally' || saveState === 'Saved') && <CheckCheck size={13} />}{saveState}
        </span>
        {recoveryMessage && <span className={recoveryError ? 'editor-save-error' : undefined} aria-live="polite">{recoveryMessage}</span>}
        {retry && <button className="subtle-button" onClick={retry}>Retry saves</button>}
      </footer>
    </dialog>
  );
}
