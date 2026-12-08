import React, { useState } from 'react';
import { Clock, Lock, MessageCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import { ZapFlowLogo } from './ZapFlowLogo';

export interface LicenseStatus {
  enabled: boolean;
  allowed: boolean;
  status: string;
  reason: string | null;
  slug: string | null;
  companyName: string | null;
  paidUntil: string | null;
  graceUntil: string | null;
  inGrace: boolean;
  lastVerifiedAt: string | null;
  checkedAt: string | null;
  source: string;
  stale: boolean;
  lastError: string | null;
}

const WHATSAPP_NUMBER = '5538998274483';

function dataCurta(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function tituloDoMotivo(status: LicenseStatus): string {
  if (status.reason === 'suspended') return 'Acesso suspenso';
  if (status.reason === 'canceled') return 'Licença cancelada';
  if (status.reason === 'expired') return 'Mensalidade vencida';
  if (status.reason === 'pending') return 'Licença aguardando ativação';
  if (status.reason === 'invalid_key' || status.status === 'invalid') return 'Chave de licença inválida';
  if (status.reason === 'unreachable') return 'Não foi possível validar a licença';
  return 'Acesso bloqueado';
}

function textoDoMotivo(status: LicenseStatus): string {
  const empresa = status.companyName ? ` de ${status.companyName}` : '';
  if (status.reason === 'suspended') {
    return `O acesso${empresa} está suspenso. Fale com a Vydo Code para regularizar e liberar o painel de novo.`;
  }
  if (status.reason === 'canceled') {
    return `A licença${empresa} foi cancelada. Os dados continuam guardados; fale com a Vydo Code para reativar.`;
  }
  if (status.reason === 'expired') {
    const limite = dataCurta(status.graceUntil);
    return `A mensalidade${empresa} venceu${limite ? ` e a carência terminou em ${limite}` : ''}. Regularize para voltar a usar o atendimento, a IA e as automações.`;
  }
  if (status.reason === 'pending') {
    return `A licença${empresa} ainda não foi ativada. Fale com a Vydo Code para concluir a implantação.`;
  }
  if (status.reason === 'invalid_key' || status.status === 'invalid') {
    return 'A chave VYDO_LICENSE_KEY configurada neste servidor não confere. Fale com a Vydo Code para receber a chave correta.';
  }
  if (status.reason === 'unreachable') {
    return 'O servidor de licenças ficou indisponível por mais tempo do que a tolerância. Assim que a conexão voltar, o acesso é liberado sozinho.';
  }
  return 'O acesso a este painel está bloqueado. Fale com a Vydo Code para mais informações.';
}

interface LicenseGateProps {
  status: LicenseStatus;
  onChange?: (status: LicenseStatus) => void;
}

export const LicenseGate: React.FC<LicenseGateProps> = ({ status, onChange }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const recheck = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/license/recheck', { method: 'POST' });
      const json = (await res.json().catch(() => null)) as LicenseStatus | null;
      if (!res.ok || !json || typeof json.allowed !== 'boolean') {
        throw new Error('Não foi possível verificar agora.');
      }
      onChange?.(json);
      if (json.allowed) window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível verificar agora.');
    } finally {
      setBusy(false);
    }
  };

  const vencimento = dataCurta(status.paidUntil);
  const carencia = dataCurta(status.graceUntil);
  const whatsappHref = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    `Olá! Preciso regularizar a licença do VydoFlow${status.companyName ? ` da ${status.companyName}` : ''}${status.slug ? ` (${status.slug})` : ''}.`,
  )}`;

  return (
    <div className="auth-gate" role="main" aria-label="Licença do VydoFlow">
      <div className="auth-dots" aria-hidden="true" />
      <div className="auth-card licenca-card">
        <div className="auth-brand">
          <div className="auth-logo-box">
            <ZapFlowLogo size={34} />
          </div>
          <div>
            <strong>VydoFlow · Vydo code</strong>
            <span>Licença da instância</span>
          </div>
          <span className="auth-sec-pill" title="Seus dados continuam salvos nesta instância">
            <ShieldAlert size={13} /> Acesso pausado
          </span>
        </div>

        <div className="licenca-head">
          <span className="licenca-icone" aria-hidden="true">
            <Lock size={22} />
          </span>
          <div>
            <h1>{tituloDoMotivo(status)}</h1>
            <p>{textoDoMotivo(status)}</p>
          </div>
        </div>

        {(vencimento || carencia || status.inGrace) && (
          <div className="licenca-datas">
            {vencimento && (
              <span>
                <Clock size={13} /> Pago até <b>{vencimento}</b>
              </span>
            )}
            {carencia && (
              <span>
                <Clock size={13} /> Carência até <b>{carencia}</b>
              </span>
            )}
            {status.inGrace && <span className="licenca-aviso">Dentro da carência</span>}
          </div>
        )}

        <p className="licenca-dados">
          Nada foi apagado: contatos, conversas, pedidos e configurações continuam salvos nesta
          instância. O painel, a API e as automações voltam assim que a licença for regularizada.
        </p>

        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <div className="licenca-acoes">
          <a className="btn btn-acao" href={whatsappHref} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={14} /> Falar com a Vydo Code
          </a>
          <button className="btn btn-quieto" type="button" onClick={recheck} disabled={busy}>
            <RefreshCw size={14} /> {busy ? 'Verificando…' : 'Verificar de novo'}
          </button>
        </div>

        <footer className="auth-footer">
          <span>
            Instância <b>{status.slug || '—'}</b>
          </span>
          <a href="https://vydocode.com.br/vydoflow" target="_blank" rel="noopener noreferrer">
            vydocode.com.br
          </a>
        </footer>
      </div>
    </div>
  );
};
