// Colours of our layer over the scene and of the stat digits (design.md §Э4). The scene itself is coloured by the
// client's textures.
export const PALETTE = {
  statPlain: '#ffffff',
  statBuffed: '#38f424',
  statDamaged: '#ff5a4c',
  statOutline: '#050508',
  acting: '#f1d27e',
  target: '#ff5a4c',
  partner: '#6fb8f2',
  shade: 'rgba(0, 0, 0, 0.5)',
  slotEmpty: '#21160e',
  sceneText: '#f5e7c6',
} as const;

// Material Design Icons (Pictogrammers, @mdi/js 7.4.47, Apache-2.0; THIRD-PARTY-NOTICES.md), 24x24 path data of the
// glyphs §П3 names, as published.
export const ICONS = {
  crosshairs: 'M3.05,13H1V11H3.05C3.5,6.83 6.83,3.5 11,3.05V1H13V3.05C17.17,3.5 20.5,6.83 20.95,11H23V13H20.95C20.5,17.17 17.17,20.5 13,20.95V23H11V20.95C6.83,20.5 3.5,17.17 3.05,13M12,5A7,7 0 0,0 5,12A7,7 0 0,0 12,19A7,7 0 0,0 19,12A7,7 0 0,0 12,5Z',
  sword: 'M6.92,5H5L14,14L15,13.06M19.96,19.12L19.12,19.96C18.73,20.35 18.1,20.35 17.71,19.96L14.59,16.84L11.91,19.5L10.5,18.09L11.92,16.67L3,7.75V3H7.75L16.67,11.92L18.09,10.5L19.5,11.91L16.83,14.58L19.95,17.7C20.35,18.1 20.35,18.73 19.96,19.12Z',
  accountMultiple: 'M16 17V19H2V17S2 13 9 13 16 17 16 17M12.5 7.5A3.5 3.5 0 1 0 9 11A3.5 3.5 0 0 0 12.5 7.5M15.94 13A5.32 5.32 0 0 1 18 17V19H22V17S22 13.37 15.94 13M15 4A3.39 3.39 0 0 0 13.07 4.59A5 5 0 0 1 13.07 10.41A3.39 3.39 0 0 0 15 11A3.5 3.5 0 0 0 15 4Z',
} as const;
