const icons = {
  save: '<path d="m4.8 12.3 4.6 4.6 9.9-10.1"/>',
  cancel: '<path d="m6 6 12 12M6 18 18 6"/>',
  edit: '<path fill="currentColor" stroke="none" d="M4 18l1.5-4L17 2.5A1.77 1.77 0 0 1 19.5 5L8 16.5Z"/>' +
    '<path d="M4.5 17.5Q1 21 6 21h14"/>',
  delete: '<path d="M3.5 6.5h17m-11.9 0 .6-2.3A1.6 1.6 0 0 1 10.75 3h2.5a1.6 1.6 0 0 1 1.55 1.2l.6 2.3M5.6 6.5l.85 12a2.6 2.6 0 0 0 2.6 2.5h5.9a2.6 2.6 0 0 0 2.6-2.5l.85-12M10 10.5l.25 6.5M14 10.5l-.25 6.5"/>',
};

export function actionIcon(action) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="${action === 'edit' ? 26 : 22}" height="${action === 'edit' ? 26 : 22}" fill="none"
    stroke="currentColor" stroke-width="${action === 'save' || action === 'cancel' ? 2.3 : 1.75}" stroke-linecap="round" stroke-linejoin="round">${icons[action]}</svg>`;
}
