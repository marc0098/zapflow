import React from 'react';
import { ExternalLink, Globe, Mail, MessageCircle } from 'lucide-react';
import { ZapFlowLogo } from './ZapFlowLogo';

export interface CanalContato {
  id: string;
  tag: string;
  titulo: string;
  texto: string;
  acao: string;
  link: string;
}

const CANAIS_CONTATO: CanalContato[] = [
  {
    id: 'whatsapp',
    tag: 'WA',
    titulo: 'WhatsApp para contato',
    texto: 'Atendimento direto com a equipe Vydo code no número (38) 99827-4483.',
    acao: 'Chamar no WhatsApp',
    link: 'https://wa.me/5538998274483',
  },
  {
    id: 'site',
    tag: 'WEB',
    titulo: 'Site oficial · vydocode.com.br',
    texto: 'Conheça nossos sistemas, sites e soluções da Vydo code.',
    acao: 'Acessar site',
    link: 'https://vydocode.com.br',
  },
  {
    id: 'instagram',
    tag: 'IG',
    titulo: 'Instagram · @marcelo.vydo',
    texto: 'Bastidores, novidades e atualizações do VydoFlow no Instagram.',
    acao: 'Seguir no Instagram',
    link: 'https://instagram.com/marcelo.vydo',
  },
  {
    id: 'tiktok',
    tag: 'TT',
    titulo: 'TikTok · @vydocode',
    texto: 'Conteúdos rápidos, demonstrações e dicas da Vydo code no TikTok.',
    acao: 'Seguir no TikTok',
    link: 'https://www.tiktok.com/@vydocode',
  },
  {
    id: 'email',
    tag: 'MAIL',
    titulo: 'E-mail · marcelovictor0098@gmail.com',
    texto: 'Canal direto para suporte comercial, propostas e dúvidas técnicas.',
    acao: 'Enviar e-mail',
    link: 'mailto:marcelovictor0098@gmail.com',
  },
];

export const PedagioModule: React.FC = () => {
  return (
    <div className="miolo">
      <section className="pedagio-stage">
        <div className="pedagio-dots" aria-hidden="true" />

        <div className="pedagio-inner">
          <div className="pedagio-hero-art">
            <div className="pedagio-avatar-wrap">
              <ZapFlowLogo size={54} title="VydoFlow · Vydo code" />
            </div>
          </div>

          <div className="pedagio-card">
            <span className="pedagio-kicker">Vydo code · Suporte oficial</span>
            <h1 className="pedagio-title">VydoFlow · Contato &amp; Suporte</h1>
            <p className="pedagio-sub">
              Canais oficiais da <strong>Vydo code</strong> para atendimento comercial, suporte e redes sociais.
            </p>

            <a className="pedagio-dedica" href="https://wa.me/5538998274483" target="_blank" rel="noreferrer">
              <span className="pedagio-dedica-icon" aria-hidden="true">
                <MessageCircle size={16} />
              </span>
              <span>
                <strong>Falar direto pelo WhatsApp: (38) 99827-4483</strong>
                <small>Atendimento comercial e suporte técnico da Vydo code.</small>
              </span>
            </a>

            <div className="pedagio-checklist-head">
              <span>Canais oficiais</span>
              <strong>Vydo code</strong>
            </div>

            <div className="pedagio-list">
              {CANAIS_CONTATO.map((item) => (
                <div key={item.id} className="pedagio-row">
                  <div className="pedagio-row-left">
                    <span className="pedagio-tag">{item.tag}</span>
                    <div className="pedagio-row-copy">
                      <strong>{item.titulo}</strong>
                      <p>{item.texto}</p>
                    </div>
                  </div>

                  <a
                    href={item.link}
                    target={item.id === 'email' ? undefined : '_blank'}
                    rel={item.id === 'email' ? undefined : 'noreferrer'}
                    className="btn btn-acao pedagio-btn"
                  >
                    <span>{item.acao}</span>
                    {item.id === 'site' ? <Globe size={13} /> : item.id === 'email' ? <Mail size={13} /> : <ExternalLink size={13} />}
                  </a>
                </div>
              ))}
            </div>

            <p className="pedagio-terms">
              Ao usar o VydoFlow você concorda com os{' '}
              <a href="/termos-de-uso.html" target="_blank" rel="noreferrer">Termos de Uso</a>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
