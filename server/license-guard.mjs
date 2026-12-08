// Trava de licença do VydoFlow.
//
// A instância só é bloqueada quando existe uma VYDO_LICENSE_KEY configurada.
// Sem chave (por exemplo, a instância do próprio dono em crm.vydocode.com.br),
// o sistema roda livre. A validação acontece pela rede interna do Docker:
//   GET http://vydo-code:3000/api/vydoflow/license
// com Authorization: Bearer <VYDO_LICENSE_KEY>.
//
// Regras de tolerância (para não derrubar cliente por oscilação do site):
// - resposta explícita allowed=false  -> bloqueia na hora;
// - falha de rede/5xx com última validação positiva há menos de 24h -> continua liberado;
// - primeira subida sem nunca ter validado -> libera e tenta de novo (não trava instalação nova);
// - estado bloqueado nunca é "ressuscitado" por falha de rede.
import { getSetting, naUnidade, setSetting, unidadeAtualId } from './db.mjs';

const LICENSE_KEY = String(process.env.VYDO_LICENSE_KEY || '').trim();
const LICENSE_URL = String(
  process.env.VYDO_LICENSE_URL || 'http://vydo-code:3000/api/vydoflow/license',
).trim();
const CACHE_KEY = 'license_cache';
const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const NETWORK_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;
const MIN_RECHECK_GAP_MS = 3000;

export const licenseEnabled = Boolean(LICENSE_KEY);

const publicFields = [
  'status',
  'reason',
  'slug',
  'companyName',
  'paidUntil',
  'graceUntil',
  'inGrace',
  'lastVerifiedAt',
  'checkedAt',
  'firstCheckAt',
];

let state = {
  enabled: licenseEnabled,
  allowed: true,
  status: licenseEnabled ? 'unverified' : 'unlicensed',
  reason: null,
  slug: null,
  companyName: null,
  paidUntil: null,
  graceUntil: null,
  inGrace: false,
  lastVerifiedAt: null,
  checkedAt: null,
  firstCheckAt: null,
  source: 'startup',
  stale: false,
  lastError: null,
};

let lastAttemptMs = 0;
let intervalHandle = null;

function loadCache() {
  if (!licenseEnabled) return;
  try {
    const cached = naUnidade(unidadeAtualId(), () => getSetting(CACHE_KEY, null));
    if (!cached || typeof cached !== 'object') return;
    state = {
      ...state,
      ...Object.fromEntries(
        publicFields
          .filter((key) => cached[key] !== undefined)
          .map((key) => [key, cached[key]]),
      ),
      enabled: true,
      allowed: cached.allowed !== false,
      source: 'cache',
      stale: true,
      lastError: null,
    };
    // Primeira subida com chave: dá 24h de tolerância para o site responder.
    if (!state.firstCheckAt) state.firstCheckAt = new Date().toISOString();
  } catch {
    // Banco ainda subindo ou cache corrompido: segue com o estado inicial.
  }
}

function persist() {
  if (!licenseEnabled) return;
  try {
    naUnidade(unidadeAtualId(), () =>
      setSetting(CACHE_KEY, {
        ...Object.fromEntries(publicFields.map((key) => [key, state[key]])),
        allowed: state.allowed,
      }),
    );
  } catch {
    // Sem persistência o próximo boot revalida; não é motivo para bloquear.
  }
}

function fromIso(value) {
  const ms = Date.parse(String(value || ''));
  return Number.isFinite(ms) ? ms : null;
}

function pickPublic(data) {
  return {
    status: typeof data.status === 'string' ? data.status : state.status,
    reason: typeof data.reason === 'string' ? data.reason : null,
    slug: typeof data.slug === 'string' ? data.slug : null,
    companyName: typeof data.companyName === 'string' ? data.companyName : null,
    paidUntil: typeof data.paidUntil === 'string' ? data.paidUntil : null,
    graceUntil: typeof data.graceUntil === 'string' ? data.graceUntil : null,
    inGrace: Boolean(data.inGrace),
  };
}

function applyNetworkFailure(error) {
  const checkedAt = new Date().toISOString();
  const now = Date.now();
  const lastPositive = fromIso(state.lastVerifiedAt);
  const firstBoot = fromIso(state.firstCheckAt);
  const withinTolerance =
    (lastPositive !== null && now - lastPositive <= NETWORK_TOLERANCE_MS) ||
    // Instalação nova que nunca falou com o site: 24h para a primeira validação.
    (lastPositive === null && firstBoot !== null && now - firstBoot <= NETWORK_TOLERANCE_MS);

  if (state.allowed === false) {
    // Já estava bloqueado por decisão do servidor: falha de rede não reativa.
    state = {
      ...state,
      enabled: true,
      checkedAt,
      source: 'cache',
      stale: true,
      lastError: error,
    };
    persist();
    return;
  }

  if (withinTolerance) {
    state = {
      ...state,
      enabled: true,
      allowed: true,
      checkedAt,
      source: 'cache',
      stale: true,
      lastError: error,
    };
    persist();
    return;
  }

  state = {
    ...state,
    enabled: true,
    allowed: false,
    status: 'unverified',
    reason: 'unreachable',
    checkedAt,
    source: 'cache',
    stale: true,
    lastError: error,
  };
  persist();
}

export async function checkLicense({ force = false } = {}) {
  if (!licenseEnabled) {
    state = {
      ...state,
      enabled: false,
      allowed: true,
      status: 'unlicensed',
      reason: null,
      checkedAt: new Date().toISOString(),
      source: 'unlicensed',
      stale: false,
      lastError: null,
    };
    return getLicenseStatus();
  }

  const now = Date.now();
  if (!force && now - lastAttemptMs < MIN_RECHECK_GAP_MS) {
    return getLicenseStatus();
  }
  lastAttemptMs = now;
  if (!state.firstCheckAt) state.firstCheckAt = new Date(now).toISOString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(LICENSE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${LICENSE_KEY}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (response.status === 401 || response.status === 403) {
      state = {
        ...state,
        enabled: true,
        allowed: false,
        status: 'invalid',
        reason: 'invalid_key',
        checkedAt: new Date().toISOString(),
        source: 'server',
        stale: false,
        lastError: null,
      };
      persist();
      return getLicenseStatus();
    }

    if (!response.ok) {
      applyNetworkFailure(`HTTP ${response.status}`);
      return getLicenseStatus();
    }

    const data = await response.json();
    if (!data || typeof data.allowed !== 'boolean') {
      applyNetworkFailure('Resposta de licença inválida');
      return getLicenseStatus();
    }

    const checkedAt = new Date().toISOString();
    const server = pickPublic(data);

    if (data.allowed) {
      state = {
        ...state,
        enabled: true,
        allowed: true,
        ...server,
        reason: null,
        lastVerifiedAt: checkedAt,
        checkedAt,
        source: 'server',
        stale: false,
        lastError: null,
      };
    } else {
      state = {
        ...state,
        enabled: true,
        allowed: false,
        ...server,
        reason: server.reason || 'blocked',
        checkedAt,
        source: 'server',
        stale: false,
        lastError: null,
      };
    }
    persist();
    return getLicenseStatus();
  } catch (error) {
    applyNetworkFailure(
      error?.name === 'AbortError'
        ? 'Tempo esgotado ao validar licença'
        : 'Servidor de licença indisponível',
    );
    return getLicenseStatus();
  } finally {
    clearTimeout(timeout);
  }
}

export function getLicenseStatus() {
  return {
    enabled: state.enabled,
    allowed: state.allowed,
    status: state.status,
    reason: state.reason,
    slug: state.slug,
    companyName: state.companyName,
    paidUntil: state.paidUntil,
    graceUntil: state.graceUntil,
    inGrace: state.inGrace,
    lastVerifiedAt: state.lastVerifiedAt,
    checkedAt: state.checkedAt,
    source: state.source,
    stale: state.stale,
    lastError: state.lastError,
  };
}

export function isLicenseAllowed() {
  return !licenseEnabled || state.allowed !== false;
}

export function licenseGuardMiddleware(req, res, next) {
  if (isLicenseAllowed()) return next();

  const path = String(req.path || '').toLowerCase();
  const isApi = path.startsWith('/api/');
  if (!isApi && path !== '/mcp') return next();

  if (
    path === '/api/health' ||
    path === '/api/license/status' ||
    path === '/api/license/recheck' ||
    path.startsWith('/api/auth/')
  ) {
    return next();
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.status(402).json({
    error: 'Licença suspensa ou vencida.',
    license: getLicenseStatus(),
  });
}

export function registerLicenseRoutes(app) {
  app.get('/api/license/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getLicenseStatus());
  });

  app.post('/api/license/recheck', async (_req, res) => {
    await checkLicense({ force: true });
    res.setHeader('Cache-Control', 'no-store');
    res.json(getLicenseStatus());
  });
}

export function startLicenseGuard() {
  loadCache();
  if (!licenseEnabled) return;
  void checkLicense({ force: true });
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    void checkLicense();
  }, CHECK_INTERVAL_MS);
  intervalHandle.unref?.();
}

// Chamado no boot antes de startLicenseGuard para aproveitar o cache persistido.
loadCache();
