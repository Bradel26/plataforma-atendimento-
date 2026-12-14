import { prismaSemIsolamento } from '../../../lib/prisma';
import { redis } from '../../../lib/redis';
import { comOrganizacao, semOrganizacao } from '../../../lib/tenant';
import { registrarErro } from '../../../lib/redacao';
import { horaDaVarredura } from './varredura';
import { fontesDaVarredura, rodarVarredura, travaDaVarredura } from './varredura.service';

const MEIA_HORA = 30 * 60 * 1000;

/**
 * Varredura diária da Prospecção, a partir das 06:00 de Brasília.
 *
 * Confere de meia em meia hora; roda uma vez por dia em cada organização ativa
 * que tem fonte (a base da Receita importada ou a chave do Google Maps): sem
 * fonte não faz nada. Não filtra por usuarios_operacoes: aquela tabela guarda
 * só exceções de acesso (sem linha = EDIÇÃO), e o filtro deixava de fora a
 * organização em que ninguém tem exceção na Starlink.
 * Um reinício da API não repete a rodada (a data da última fica no banco,
 * também quando falha) e a trava no Redis, a mesma do "Rodar agora", impede
 * duas rodadas juntas.
 */
export function agendarVarreduraProspeccao() {
  setTimeout(() => void rodarVarredurasDoDia(), 120_000).unref();
  setInterval(() => void rodarVarredurasDoDia(), MEIA_HORA).unref();
}

/** Uma conferência do agendador. `agora` fixo só nos testes. */
export async function rodarVarredurasDoDia(agora?: Date): Promise<void> {
  const hora = () => agora ?? new Date();
  try {
    const organizacoes = await semOrganizacao('varredura da prospecção: organizações ativas', () =>
      prismaSemIsolamento.organizacao.findMany({ where: { ativa: true }, select: { id: true } }),
    );
    for (const org of organizacoes) {
      await comOrganizacao(org.id, async () => {
        const ultimaEm = async () =>
          (await prismaSemIsolamento.prospeccaoVarredura.findUnique({ where: { organizacaoId: org.id }, select: { ultimaEm: true } }))
            ?.ultimaEm ?? null;
        if (!horaDaVarredura(hora(), await ultimaEm())) return;
        const fontes = await fontesDaVarredura();
        if (!fontes.maps && !fontes.receita) return;
        // Mesma trava do "Rodar agora". Sem Redis não roda: duas instâncias gastariam a cota em dobro.
        const trava = travaDaVarredura(org.id);
        const dono = await redis.set(trava, String(process.pid), 'EX', 600, 'NX').catch(() => null);
        if (!dono) return;
        try {
          // Outra instância pode ter terminado a do dia entre a conferência e a trava.
          if (!horaDaVarredura(hora(), await ultimaEm())) return;
          const r = await rodarVarredura();
          console.log(`[varredura-prospeccao] ${org.id}: ${r.novos} novo(s) em ${r.buscas} cidade(s), termo "${r.termo}"`);
        } catch (err) {
          // Falhou: dá o dia por feito, senão repetiria (e gastaria) a cada meia hora.
          await prismaSemIsolamento.prospeccaoVarredura
            .update({ where: { organizacaoId: org.id }, data: { ultimaEm: new Date() } })
            .catch(() => undefined);
          throw err;
        } finally {
          await redis.del(trava).catch(() => undefined);
        }
      }).catch((err) => registrarErro(`[varredura-prospeccao] falhou (${org.id}):`, err));
    }
  } catch (err) {
    registrarErro('[varredura-prospeccao] falhou:', err);
  }
}
