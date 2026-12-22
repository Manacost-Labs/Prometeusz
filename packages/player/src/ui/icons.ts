// Material Design Icons (@mdi/js, Apache-2.0): only the paths in use, as inline SVG (no icon font).
export {
  mdiAlertCircleOutline, mdiAlertOutline, mdiArrowLeft, mdiCardsOutline, mdiChevronDown, mdiChevronLeft,
  mdiChevronRight, mdiClose, mdiCogOutline, mdiCrosshairs, mdiFileAlertOutline, mdiFileCancelOutline,
  mdiFileDownloadOutline, mdiFileQuestionOutline, mdiFileUploadOutline, mdiFlagCheckered, mdiFolderOpenOutline,
  mdiFolderZipOutline, mdiFullscreen, mdiFullscreenExit, mdiHeart, mdiHelpCircleOutline, mdiHistory, mdiImageOffOutline, mdiKeyboardOutline,
  mdiLinkVariant, mdiLinkVariantOff, mdiMonitorOff, mdiPause, mdiPlay, mdiReplay, mdiSkipNext, mdiSkipPrevious,
  mdiSkull, mdiStepBackward, mdiStepForward, mdiSwordCross, mdiVolumeHigh, mdiVolumeOff, mdiWifiOff,
} from '@mdi/js';

const SVG = 'http://www.w3.org/2000/svg';

/** A decorative glyph: hidden from screen readers, its control carries the name. */
export function icon(doc: Document, path: string, size: number, className = 'hp-icon'): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  const shape = doc.createElementNS(SVG, 'path');
  shape.setAttribute('d', path);
  shape.setAttribute('fill', 'currentColor');
  svg.append(shape);
  return svg;
}
