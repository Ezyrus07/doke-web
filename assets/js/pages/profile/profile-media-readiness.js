(function () {
  'use strict';

  var Doke = window.Doke || (window.Doke = {});
  var DEFAULT_TIMEOUT = 4000;

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function preload(url, timeout) {
    var source = clean(url);
    if (!source) return Promise.resolve({ ok: false, url: '' });

    return new Promise(function (resolve) {
      var settled = false;
      var image = new Image();
      var timer = window.setTimeout(function () { finish(false); }, Number(timeout || DEFAULT_TIMEOUT));

      function finish(ok) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        image.onload = null;
        image.onerror = null;
        resolve({ ok: Boolean(ok), url: source });
      }

      image.onload = function () {
        if (typeof image.decode === 'function') {
          Promise.resolve(image.decode()).then(function () { finish(true); }).catch(function () { finish(true); });
          return;
        }
        finish(true);
      };
      image.onerror = function () { finish(false); };
      image.src = source;
      if (image.complete && image.naturalWidth > 0) finish(true);
    });
  }

  function applyImage(imageNode, fallbackNode, result, alt) {
    if (imageNode) {
      imageNode.hidden = !result.ok;
      if (result.ok) {
        imageNode.src = result.url;
        if (alt != null) imageNode.alt = alt;
      } else {
        imageNode.removeAttribute('src');
        if (alt != null) imageNode.alt = '';
      }
    }
    if (fallbackNode) fallbackNode.hidden = Boolean(result.ok);
  }

  function prepare(profile, timeout) {
    profile = profile || {};
    var avatarUrl = clean(profile.avatarUrl);
    var coverUrl = clean(profile.coverUrl);
    var budget = Number(timeout || DEFAULT_TIMEOUT);
    return {
      avatarUrl: avatarUrl,
      coverUrl: coverUrl,
      timeout: budget,
      task: Promise.all([preload(avatarUrl, budget), preload(coverUrl, budget)])
    };
  }

  function commit(options) {
    options = options || {};
    var prepared = options.prepared;
    if (!prepared || prepared.avatarUrl !== clean(options.avatarUrl) ||
        prepared.coverUrl !== clean(options.coverUrl) || prepared.timeout !== Number(options.timeout || DEFAULT_TIMEOUT)) {
      prepared = prepare(options, options.timeout);
    }
    return prepared.task.then(function (results) {
      applyImage(options.avatarImage, options.avatarFallback, results[0], options.avatarAlt || '');
      applyImage(options.coverImage, options.coverFallback, results[1], options.coverAlt || '');
      return {
        avatarLoaded: results[0].ok,
        coverLoaded: results[1].ok,
        avatarReady: true,
        coverReady: true
      };
    });
  }

  Doke.profileMediaReadiness = {
    preload: preload,
    prepare: prepare,
    commit: commit
  };
})();
