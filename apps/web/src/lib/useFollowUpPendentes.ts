import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from './api';

const CINCO_MINUTOS = 5 * 60_000;

/**
 * Pendências de follow-up do menu: vencidas + para hoje, somadas nas operações que o
 * usuário enxerga. Atualiza ao navegar e a cada 5 minutos; em erro mostra 0 (o selo
 * é um aviso, não pode quebrar o menu).
 */
export function useFollowUpPendentes(ativo = true): number {
  const { pathname } = useLocation();
  const [pendentes, setPendentes] = useState(0);

  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    const buscar = () =>
      api
        .get<{ vencidas: number; hoje: number }>('/esteiras/follow-up/resumo')
        .then((r) => vivo && setPendentes(r.vencidas + r.hoje))
        .catch(() => vivo && setPendentes(0));
    void buscar();
    const timer = window.setInterval(() => void buscar(), CINCO_MINUTOS);
    return () => {
      vivo = false;
      window.clearInterval(timer);
    };
  }, [ativo, pathname]);

  return ativo ? pendentes : 0;
}
