import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from './api';

const CINCO_MINUTOS = 5 * 60_000;
/** Ao navegar, so busca de novo se a ultima busca tem mais que isto. */
const INTERVALO_MINIMO_AO_NAVEGAR = 60_000;
const EVENTO = 'esteira:follow-up-mudou';

/** Avisa o selo do menu que um contato/proxima acao mudou (atualiza na hora, sem esperar a navegacao). */
export function avisarFollowUpMudou(): void {
  window.dispatchEvent(new Event(EVENTO));
}

/** Navegacao so dispara busca se a ultima tem mais de um minuto (o selo nao recarrega a cada clique). */
export function deveBuscarAoNavegar(ultimaBusca: number | null, agora: number): boolean {
  return ultimaBusca === null || agora - ultimaBusca >= INTERVALO_MINIMO_AO_NAVEGAR;
}

/**
 * Pendencias de follow-up do menu: vencidas + para hoje, somadas nas operacoes que o
 * usuario enxerga. Atualiza ao registrar contato (evento), ao navegar (no maximo uma
 * vez por minuto) e a cada 5 minutos; em erro mostra 0 (o selo e um aviso, nao pode
 * quebrar o menu).
 */
export function useFollowUpPendentes(ativo = true): number {
  const { pathname } = useLocation();
  const [pendentes, setPendentes] = useState(0);
  const ultimaBusca = useRef<number | null>(null);
  const vivo = useRef(true);

  const buscar = useRef(() => {
    ultimaBusca.current = Date.now();
    void api
      .get<{ vencidas: number; hoje: number }>('/esteiras/follow-up/resumo')
      .then((r) => vivo.current && setPendentes(r.vencidas + r.hoje))
      .catch(() => vivo.current && setPendentes(0));
  }).current;

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ativo) return;
    const timer = window.setInterval(buscar, CINCO_MINUTOS);
    window.addEventListener(EVENTO, buscar);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(EVENTO, buscar);
    };
  }, [ativo, buscar]);

  useEffect(() => {
    if (ativo && deveBuscarAoNavegar(ultimaBusca.current, Date.now())) buscar();
  }, [ativo, pathname, buscar]);

  return ativo ? pendentes : 0;
}
