/**
 * Trava de licença do VydoFlow.
 *
 * 1. Instância sem VYDO_LICENSE_KEY continua livre (ex.: crm.vydocode.com.br).
 * 2. Com chave válida e licença ativa, o painel e a API funcionam.
 * 3. Suspensão no servidor de licença bloqueia a API com 402 (dados intactos).
 * 4. Falha de rede/queda do servidor de licença não derruba cliente ativo
 *    (tolerância de 24h da última validação positiva).
 * 5. Mensagem recebida com licença bloqueada é salva, mas não dispara regra/IA.
 *
 *   node scripts/test-licenca.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { startTestServer } from './lib/servidor-de-teste.mjs';

const CHAVE = `vf_live_${'ab'.repeat(24)}`;
const PAID_UNTIL = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
const GRACE_UNTIL = new Date(Date.now() + 13 * 24 * 60 * 60 * 1000).toISOString();

function licencaAtiva() {
  return {
    allowed: true,
    status: 'active',
    slug: 'clinica-silva',
    companyName: 'Clínica Silva',
    paidUntil: PAID_UNTIL,
    graceUntil: GRACE_UNTIL,
    inGrace: false,
    reason: null,
  };
}

function licencaSuspensa() {
  return {
    allowed: false,
    status: 'suspended',
    slug: 'clinica-silva',
    companyName: 'Clínica Silva',
    paidUntil: PAID_UNTIL,
    graceUntil: null,
    inGrace: false,
    reason: 'suspended',
  };
}

// Servidor de licença falso: imita o GET /api/vydoflow/license do site.
async function startFakeLicenseServer() {
  let resposta = licencaAtiva();
  const server = http.createServer((req, res) => {
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer vf_live_')) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Licença inválida.' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(resposta));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/api/vydoflow/license`,
    set(next) {
      resposta = next;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function esperarLicenca(api, filtro, timeoutMs = 8000) {
  const limite = Date.now() + timeoutMs;
  let ultimo = null;
  while (Date.now() < limite) {
    ultimo = (await api('/api/license/status')).json;
    if (filtro(ultimo)) return ultimo;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Licença não chegou ao estado esperado: ${JSON.stringify(ultimo)}`);
}

// ── 1. Sem chave: tudo liberado ──────────────────────────────────────────
{
  const { api, stop } = await startTestServer({ env: { VYDO_LICENSE_KEY: '' } });
  try {
    const st = (await api('/api/license/status')).json;
    assert.equal(st.enabled, false, 'sem chave a trava fica desligada');
    assert.equal(st.allowed, true);
    const auth = (await api('/api/auth/status')).json;
    assert.equal(auth.license.enabled, false, 'o painel sabe que não há licença');
    assert.equal((await api('/api/bootstrap')).status, 200, 'sem chave a API não é bloqueada');
  } finally {
    stop();
  }
  console.log('ok 1: instância sem VYDO_LICENSE_KEY continua livre');
}

// ── 2–4. Com chave: ativa, suspensa e tolerância de rede ────────────────
{
  const fake = await startFakeLicenseServer();
  const { api, stop } = await startTestServer({
    env: { VYDO_LICENSE_KEY: CHAVE, VYDO_LICENSE_URL: fake.url },
  });
  try {
    const ativa = await esperarLicenca(api, (st) => st.source === 'server');
    assert.equal(ativa.allowed, true, 'licença ativa libera');
    assert.equal(ativa.companyName, 'Clínica Silva');
    const auth = (await api('/api/auth/status')).json;
    assert.equal(auth.license.enabled, true, 'o painel recebe o estado da licença');
    assert.equal(auth.license.allowed, true);
    assert.equal((await api('/api/bootstrap')).status, 200, 'licença ativa não atrapalha a API');
    console.log('ok 2: licença ativa libera o painel e a API');

    // Suspensão aplicada no site.
    fake.set(licencaSuspensa());
    const suspensa = (await api('/api/license/recheck', { method: 'POST' })).json;
    assert.equal(suspensa.allowed, false);
    assert.equal(suspensa.reason, 'suspended');

    const bloqueada = await api('/api/bootstrap');
    assert.equal(bloqueada.status, 402, 'API bloqueada com 402 quando suspensa');
    assert.match(bloqueada.text, /Licença suspensa ou vencida/);
    assert.equal((await api('/api/health')).status, 200, 'health continua de pé');
    assert.equal((await api('/api/license/status')).status, 200, 'status da licença continua acessível');
    assert.equal((await api('/api/auth/status')).status, 200, 'login/status continuam acessíveis');
    console.log('ok 3: suspensão bloqueia a API (402) sem derrubar health/login');

    // Volta a pagar: libera de novo.
    fake.set(licencaAtiva());
    const reativada = (await api('/api/license/recheck', { method: 'POST' })).json;
    assert.equal(reativada.allowed, true, 'reativação libera na hora');
    assert.equal((await api('/api/bootstrap')).status, 200);
    console.log('ok 3b: reativação volta a liberar o painel');

    // Servidor de licença fora do ar: cliente ativo não é derrubado (24h).
    await fake.close();
    const tolerada = (await api('/api/license/recheck', { method: 'POST' })).json;
    assert.equal(tolerada.allowed, true, 'falha de rede não bloqueia cliente ativo');
    assert.equal(tolerada.stale, true);
    assert.ok(tolerada.lastError, 'o erro fica registrado para diagnóstico');
    assert.equal((await api('/api/bootstrap')).status, 200);
    console.log('ok 4: queda do servidor de licença mantém cliente ativo (tolerância)');
  } finally {
    stop();
  }
}

// ── 5. Mensagem recebida com licença bloqueada: salva, mas sem automação ─
{
  process.env.NODE_ENV = 'test';
  process.env.ZAPFLOW_TEST_MEMORY = '1';
  process.env.VYDO_LICENSE_KEY = CHAVE;
  process.env.VYDO_LICENSE_URL = 'http://127.0.0.1:9/api/vydoflow/license';

  const { setSetting } = await import('../server/db.mjs');
  const { handleInboundMessage } = await import('../server/inbound.mjs');
  const { checkLicense } = await import('../server/license-guard.mjs');

  const respostas = [];
  const send = async (texto) => {
    respostas.push(texto);
    return { ok: true };
  };

  // Sem IA no teste (senão agenda resposta em segundo plano).
  setSetting('auto_reply_rules', { aiFallback: false });

  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(licencaSuspensa()), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  try {
    await checkLicense({ force: true });

    const bloqueada = await handleInboundMessage({
      phone: '5538999990001',
      name: 'Cliente Teste',
      text: 'Oi, tudo bem?',
      waId: 'wamid.teste.bloqueada',
      send,
    });
    assert.equal(bloqueada.licenseBlocked, true, 'mensagem com licença suspensa não dispara automação');
    assert.equal(respostas.length, 0, 'nada é respondido automaticamente');

    const { db } = await import('../server/db.mjs');
    const contato = db.prepare('SELECT id FROM contacts WHERE phone = ?').get('5538999990001');
    assert.ok(contato, 'o contato continua sendo salvo (dado do cliente preservado)');
    const mensagens = db
      .prepare("SELECT COUNT(*) AS c FROM messages WHERE contact_id = ? AND sender = 'client'")
      .get(contato.id);
    assert.equal(Number(mensagens.c), 1, 'a mensagem recebida fica salva');
    console.log('ok 5: licença bloqueada salva a mensagem, mas não responde nem roda IA');

    // Licença de volta: a automação volta na hora.
    globalThis.fetch = async () =>
      new Response(JSON.stringify(licencaAtiva()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    await checkLicense({ force: true });

    const liberada = await handleInboundMessage({
      phone: '5538999990002',
      name: 'Outro Cliente',
      text: 'Oi, quero saber o preço',
      waId: 'wamid.teste.liberada',
      send,
    });
    assert.notEqual(liberada.licenseBlocked, true);
    assert.ok(respostas.length > 0, 'com licença ativa a resposta automática volta');
    console.log('ok 6: licença regularizada retoma as respostas automáticas');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
}

console.log('\nLicença: todos os cenários passaram.');
