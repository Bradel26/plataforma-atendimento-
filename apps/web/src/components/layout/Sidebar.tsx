import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Tooltip } from '../ui/Tooltip';
import { useAuth } from '../../features/auth/AuthProvider';
import { useBranding } from '../../features/branding/BrandingProvider';
import { useFollowUpPendentes } from '../../lib/useFollowUpPendentes';
import { NAV, itemDaRota } from './nav';

const CHAVE_COLAPSO = 'plataforma:sidebar-colapsada';
/** Abaixo desta largura de janela (px) o menu recolhe sozinho, se a pessoa nunca escolheu. */
const LARGURA_AUTO_COLAPSO = 1600;

function preferenciaSalva(): string | null {
  try {
    return localStorage.getItem(CHAVE_COLAPSO);
  } catch {
    return null;
  }
}

/**
 * Menu lateral.
 *
 * Tres comportamentos, um componente:
 * - >=768px (`md`): fica no fluxo, ao lado do conteudo. Pode ser recolhida
 *   pra so icone+tooltip — nunca por padrao, so quando a pessoa pede (e a
 *   escolha fica salva).
 * - <768px: vira um drawer posicionado por cima do conteudo, fechado por
 *   padrao — uma sidebar fixa não deveria comer a largura inteira de um
 *   celular o tempo todo. Abre pelo botao no Topbar (`aberta`/`aoFechar` vem
 *   de la, porque o botao que abre mora fora deste componente).
 */
export function Sidebar({ aberta, aoFechar }: { aberta: boolean; aoFechar: () => void }) {
  const { temModulo, temEsteira, operacoes } = useAuth();
  const { branding } = useBranding();
  const { pathname } = useLocation();
  // Sem preferencia salva, o menu acompanha a largura da janela: abaixo de
  // LARGURA_AUTO_COLAPSO ele recolhe sozinho (escala do Windows a 125%/150% deixa
  // a janela com 1536/1280 px e o conteudo ficava espremido). Quem clicou em
  // Recolher/Expandir manda: a escolha explicita vale sempre.
  const [colapsada, setColapsada] = useState(() => {
    const salva = preferenciaSalva();
    if (salva !== null) return salva === '1';
    return typeof window !== 'undefined' && window.innerWidth < LARGURA_AUTO_COLAPSO;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const consulta = window.matchMedia(`(max-width: ${LARGURA_AUTO_COLAPSO - 1}px)`);
    const aoMudar = (e: MediaQueryListEvent) => {
      if (preferenciaSalva() === null) setColapsada(e.matches);
    };
    consulta.addEventListener('change', aoMudar);
    return () => consulta.removeEventListener('change', aoMudar);
  }, []);
  const navRef = useRef<HTMLElement>(null);
  const pendenciasDeFollowUp = useFollowUpPendentes(temEsteira);

  const itens = NAV.filter((item) => temModulo(item.rota.slice(1))).filter(
    (item) => (item.rota !== '/esteira' || temEsteira) && (item.rota !== '/campo' || Boolean(operacoes.STARLINK)),
  );
  /**
   * O item ativo vem do proprio menu, nao do `isActive` do NavLink.
   *
   * O NavLink compara com o `to` dele, entao em `/contatos/abc` nenhum link
   * casaria e o menu apareceria inteiro apagado — a pessoa esta no CRM e o
   * menu diria que ela nao esta em lugar nenhum.
   */
  const ativo = itemDaRota(pathname)?.rota;

  const alternarColapso = () => {
    setColapsada((atual) => {
      const proximo = !atual;
      try {
        localStorage.setItem(CHAVE_COLAPSO, proximo ? '1' : '0');
      } catch {
        // Preferencia de UI, nao dado — se o navegador bloquear localStorage, so nao lembra da proxima vez.
      }
      return proximo;
    });
  };

  // Fecha o drawer mobile ao trocar de rota — sem isto, navegar por um link
  // deixaria o menu aberto tampando a tela que acabou de abrir.
  useEffect(() => {
    if (aberta) aoFechar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Esc fecha o drawer mobile; o foco vai pro primeiro link ao abrir.
  useEffect(() => {
    if (!aberta) return;
    navRef.current?.querySelector<HTMLElement>('a')?.focus();
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [aberta, aoFechar]);

  const link = (item: (typeof itens)[number]) => {
    const estaAtivo = item.rota === ativo;
    const Icone = item.icone;
    const pendencias = item.rota === '/esteira' ? pendenciasDeFollowUp : 0;
    const textoPendencias = `${pendencias} ${pendencias === 1 ? 'pendência' : 'pendências'} de follow-up`;
    const conteudo = (
      <Link
        key={item.rota}
        to={item.rota}
        aria-current={estaAtivo ? 'page' : undefined}
        aria-label={colapsada ? (pendencias > 0 ? `${item.label}, ${textoPendencias}` : item.label) : undefined}
        className={`item-menu group anel-de-foco relative flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm transition ${
          estaAtivo ? 'font-semibold texto-sobre-cor-fixa' : 'text-slate-400 hover:bg-[rgb(255_255_255/0.06)] hover:text-[#F1F5F9]'
        } ${colapsada ? 'md:justify-center md:px-0' : ''}`}
        style={
          estaAtivo
            ? { backgroundColor: 'color-mix(in srgb, var(--brand-primary) 22%, transparent)' }
            : undefined
        }
      >
        {/* Pastilha do icone: cheia na cor da marca quando ativo, acende no hover.
            Cores fixas (rgb/hex), nao white/slate: o menu e escuro nos dois temas,
            e essas escalas invertem no tema escuro — o item sumia no hover. */}
        <span
          data-anim={item.animacao}
          className={`icone-menu flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            estaAtivo ? 'texto-sobre-cor-fixa shadow-[0_4px_12px_-4px_var(--brand-primary)]' : 'bg-[rgb(255_255_255/0.05)] group-hover:bg-[rgb(255_255_255/0.12)]'
          }`}
          style={estaAtivo ? { backgroundColor: 'var(--brand-primary)' } : undefined}
        >
          <Icone className="h-[18px] w-[18px]" />
        </span>
        {/*
          So esconde a partir de `md` — no drawer mobile o rotulo sempre
          aparece, colapso e conceito exclusivo do modo em fluxo. O link
          continua com nome acessivel de sobra: `aria-label` quando
          recolhido, texto visivel quando nao.
        */}
        <span className={`truncate ${colapsada ? 'md:sr-only' : ''}`}>{item.label}</span>
        {pendencias > 0 && (
          <span
            aria-label={textoPendencias}
            title="Follow-up vencido ou para hoje"
            className={`ml-auto shrink-0 rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 texto-sobre-cor-fixa ${
              colapsada ? 'md:absolute md:right-1 md:top-0 md:ml-0' : ''
            }`}
          >
            {pendencias > 99 ? '99+' : pendencias}
          </span>
        )}
      </Link>
    );
    return colapsada ? (
      <Tooltip key={item.rota} texto={item.label}>
        {conteudo}
      </Tooltip>
    ) : (
      conteudo
    );
  };

  return (
    <>
      {/* Backdrop do drawer mobile — so existe abaixo de `md`, onde a sidebar
          sai do fluxo e vira overlay. `black`, nao `slate-900`: a escala
          slate inverte no tema escuro e um overlay tem que escurecer nos
          dois temas. */}
      {aberta && (
        <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={aoFechar} aria-hidden="true" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col text-slate-300 transition-transform duration-150 md:static md:z-auto md:translate-x-0 ${
          aberta ? 'translate-x-0' : '-translate-x-full'
        } ${colapsada ? 'md:w-16' : ''}`}
        style={{ backgroundColor: 'var(--brand-secondary)' }}
      >
        <div className={`mb-3 flex h-16 items-center gap-2.5 border-b border-white/10 px-5 ${colapsada ? 'md:justify-center md:px-0' : ''}`}>
          {branding.logoUrl ? (
            <img src={branding.logoUrl} alt="" className="h-8 w-8 shrink-0 rounded object-contain" />
          ) : (
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold texto-sobre-cor-fixa"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {branding.appName.charAt(0).toUpperCase()}
            </span>
          )}
          {/*
            So esconde a partir de `md`, e so quando recolhida: no drawer
            mobile o nome sempre aparece, colapso e conceito exclusivo do
            modo em fluxo.
          */}
          <span className={`truncate text-sm font-semibold texto-sobre-cor-fixa ${colapsada ? 'md:hidden' : ''}`}>
            {branding.appName}
          </span>
        </div>

        <nav ref={navRef} className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {itens.map(link)}
        </nav>

        {/* So existe no modo em fluxo (>=768px) — no drawer mobile recolher
            nao faz sentido, o botao que fecha e o de fora (Topbar) ou o Esc. */}
        <button
          type="button"
          onClick={alternarColapso}
          aria-expanded={!colapsada}
          aria-label={colapsada ? 'Expandir menu' : 'Recolher menu'}
          className="anel-de-foco hidden items-center justify-center gap-2 border-t border-white/10 py-3 text-[13px] text-slate-400 hover:bg-white/5 hover:text-slate-200 md:flex"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition ${colapsada ? 'rotate-180' : ''}`}>
            <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />
          </svg>
          {!colapsada && 'Recolher'}
        </button>
      </aside>
    </>
  );
}
