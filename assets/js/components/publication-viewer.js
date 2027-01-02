(function (root) {
  'use strict';

  // Slots are component markup. Publication data is assigned to the DOM separately.
  function layout(media, sidebar, { legacyDialog = false } = {}) {
    const dialogRole = legacyDialog ? ' role="dialog" aria-modal="true" aria-label="Publicação"' : '';
    return '<article class="before-after-post doke-publication-viewer"' + dialogRole + '>' +
      '<section class="before-after-post__viewer doke-publication-viewer__media" aria-label="Mídia da publicação">' + media + '</section>' +
      '<aside class="before-after-post__sidebar doke-publication-viewer__content" aria-label="Detalhes da publicação">' + sidebar + '</aside>' +
      '</article>';
  }

  root.DokePublicationViewer = Object.freeze({ layout });
})(window);
