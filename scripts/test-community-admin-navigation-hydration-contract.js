'use strict';
const fs = require('fs');
const assert = require('assert');
const router = fs.readFileSync('assets/js/core/stable-shell-router.js', 'utf8');
const community = fs.readFileSync('assets/js/pages/comunidade.js', 'utf8');
for (const route of ['/comunidade.html', '/admin.html']) {
  assert(router.includes(`'${route}'`), `${route} must be registered`);
}
const directBlock = router.slice(router.indexOf('var INTERNAL_DIRECT_HYDRATION_ROUTES'), router.indexOf('function shouldCommitHydrationRouteDirect'));
assert(!directBlock.includes("'/comunidade.html'"), "community must use structural skeleton commit");
assert(directBlock.includes("'/admin.html'"), 'admin must use direct internal commit');
const hydration = fs.readFileSync('assets/js/core/page-hydration.js', 'utf8');
assert(hydration.includes("'/comunidade.html': Object.freeze({"), 'community must register shared hydration contract');
assert(hydration.includes("skeleton: '[data-community-hydration-skeleton]'"), 'community must register structural skeleton');
assert(community.includes('communitySkeleton.hidden = !loading'), 'community skeleton must follow loading state');
assert(!community.includes('createVisualHydration'), 'listing must not delay skeleton using a separate timer');
console.log('community/admin navigation hydration contract: ok');
