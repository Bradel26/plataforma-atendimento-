import { prismaSemIsolamento } from '../../../lib/prisma';
import { redis } from '../../../lib/redis';
import { comOrganizacao, semOrganizacao } from '../../../lib/tenant';
import { registrarErro } from '../../../lib/redacao';
import { fontesDaProspeccao } from './prospeccao.service';
import { horaDaVarredura } from './varredura';
import { rodarVarredura } from './varredura.service';

const MEIA_HORA = 30 * 60 * 1000;

/**
 * Varredura diária da Prospecção, a partir das 06:00 de Brasília.
 *
 * Confere de meia em meia hora; roda uma vez por dia em cada organização que
 * tem gente na esteira Starlink. Um reinício da API não repete a rodada (a data
 * da última fica no banco) e a trava no Redis impede duas instâncias juntas.
 * Sem a chave do Google Maps não faz nada.
 */
export function agendarVarreduraProspeccao() {
  const rodar = async () => {
    if (!fontesDaProspeccao().maps) return;
    try {
      const organizacoes = await semOrganizacao('varredura da prospecção: organizações com a esteira Starlink', () =>
        prismaSemIsolamento.organizacao.findMany({
          where: { ativa: true, usuarios: { some: { operacoesEsteira: { some: { operacao: 'STARLINK' } } } } },
          select: { id: true },
        }),
      );
      for (const org of organizacoes) {
        await comOrganizacao(org.id, async () => {
          const estado = await prismaSemIsolamento.prospeccaoVarredura.findUnique({
            where: { organizacaoId: org.id },
            select: { ultimaEm: true },
          });
          const agora = new Date();
          if (!horaDaVarredura(agora, estado?.ultimaEm ?? null)) return;
          const dia = agora.toISOString().slice(0, 10);
          const dono = await redis
            .set(`org:${org.id}:prospeccao-varredura:${dia}`, String(process.pid), 'EX', 3 * 3600, 'NX')
            .catch(() => 'sem-lock');
          if (!dono) return;
          const r = await rodarVarredura();
          console.log(`[varredura-prospeccao] ${org.id}: ${r.novos} novo(s) em ${r.buscas} cidade(s), termo "${r.termo}"`);
        }).catch((err) => registrarErro(`[varredura-prospeccao] falhou (${org.id}):`, err));
      }
    } catch (err) {
      registrarErro('[varredura-prospeccao] falhou:', err);
    }
  };

  setTimeout(() => void rodar(), 120_000).unref();
  setInterval(() => void rodar(), MEIA_HORA).unref();
}
