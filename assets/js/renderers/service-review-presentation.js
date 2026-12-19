(function (root) {
  'use strict';

  var Doke = root.Doke || (root.Doke = {});
  var changeLabels = {
    critical: 'Alteração crítica',
    major: 'Alteração relevante',
    minor: 'Alteração menor'
  };

  function normalize(value) {
    return String(value || '').trim().toLowerCase();
  }

  function describe(review) {
    var firstPublication = normalize(review.source) === 'create'
      || normalize(review.visibilityAction) === 'not_public_until_approved';
    if (firstPublication) {
      return { firstPublication: true, tone: 'major', label: 'Primeira publicação' };
    }
    var changeClass = normalize(review.changeClass);
    var tone = Object.hasOwn(changeLabels, changeClass) ? changeClass : 'major';
    return { firstPublication: false, tone: tone, label: changeLabels[tone] };
  }

  Doke.serviceReviewPresentation = Object.freeze({ describe: describe });
})(window);
