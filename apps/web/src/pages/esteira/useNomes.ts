import { useMemo } from 'react';
import { useAuth } from '../../features/auth/AuthProvider';
import type { VinculoDetalhe } from '../../lib/esteiraTypes';
import { useResponsaveis } from './BarraDeFiltros';

/** Nomes conhecidos de usuários (a auditoria e as notas só trazem o id). */
export function useNomes(detalhe: VinculoDetalhe): Map<string, string> {
  const { usuario } = useAuth();
  const responsaveis = useResponsaveis();
  return useMemo(() => {
    const nomes = new Map<string, string>();
    for (const u of responsaveis ?? []) nomes.set(u.id, u.nome);
    for (const h of detalhe.historico) if (h.usuario) nomes.set(h.usuario.id, h.usuario.nome);
    if (detalhe.responsavel) nomes.set(detalhe.responsavel.id, detalhe.responsavel.nome);
    if (usuario) nomes.set(usuario.id, usuario.nome);
    return nomes;
  }, [detalhe, responsaveis, usuario]);
}
