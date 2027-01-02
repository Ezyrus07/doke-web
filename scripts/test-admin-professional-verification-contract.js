const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'assets/js/pages/admin.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'assets/js/services/professional-identity-verification-service.js'), 'utf8');
assert(html.includes('data-admin-verifications'), 'Admin precisa renderizar a fila de verificações.');
assert(html.includes('data-admin-verification-dialog'), 'Admin precisa de diálogo de rejeição.');
assert(html.includes('professional-identity-verifications-repository.js'), 'Admin precisa carregar o repository de verificações.');
assert(html.includes('professional-identity-verification-service.js'), 'Admin precisa carregar o service de verificações.');
assert(admin.includes("service.approve(verificationId)"), 'Aprovação deve delegar ao service canônico.');
assert(admin.includes("service.reject(verificationId, reason)"), 'Rejeição deve delegar ao service canônico.');
assert(admin.includes("service.startReview(verificationId)"), 'Início da análise deve delegar ao service canônico.');
assert(service.includes('function listForReview'), 'Service deve expor fila administrativa autorizada.');
// A promoção é do servidor; a tela só aceita a aprovação quando ele confirma o papel.
assert(service.includes("data.status !== 'verified' || data.role !== 'professional'"), 'Aprovação sem papel confirmado pelo servidor deve falhar.');
console.log(JSON.stringify({ adminQueue: true, reviewerActions: true, professionalActivation: true }, null, 2));
