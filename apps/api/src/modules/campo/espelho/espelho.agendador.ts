import { env } from '../../../env';
import { prismaSemIsolamento } from '../../../lib/prisma';
import { redis } from '../../../lib/redis';
import { comOrganizacao, semOrganizacao } from '../../../lib/tenant';
import { registrarErro } from '../../../lib/redacao';
import { criarClienteSiteAntigo } from './cliente';
import { rodarEspelho, type ResumoEspelho } from './espelho.service';

const MEIA_HORA = 30 * 60 * 1000;

/**
 * A rodada entre 03:00 e 03:29 (horário de São Paulo) regrava todos os cartões: o site dela às vezes
 * muda a ficha sem mudar a data de alteração, e só a data faz a rodada comum regravar. Rodadas de
 * meia em meia hora caem uma vez nessa janela.
 */
export function ehRegravacaoDiaria(agora: Date): boolean {
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(agora);
  const hora = Number(partes.find((p) => p.type === 'hour')?.value);
  const minuto = Number(partes.find((p) => p.type === 'minute')?.value);
  return hora === 3 && minuto < 30;
}

/**
 * As variáveis do site de prospecção e a organização dona dos dados dele. Sem
 * elas o espelho não existe; os dados do site nunca entram em outra organização.
 */
export function configDoEspelho(): { organizacaoId: string; url: string; usuario: string; senha: string } | null {
  const { ESPELHO_ORGANIZACAO_ID: organizacaoId, SITE_ANTIGO_URL: url, SITE_ANTIGO_USUARIO: usuario, SITE_ANTIGO_SENHA: senha } = env;
  return organizacaoId && url && usuario && senha ? { organizacaoId, url, usuario, senha } : null;
}

/** Uma rodada por organização de cada vez (agendador e "Rodar agora"). */
export function travaDoEspelho(organizacaoId: string): string {
  return `org:${organizacaoId}:espelho-site:rodando`;
}

/**
 * Espelho do site de prospecção, de meia em meia hora (spec 2026-12-09).
 * Só roda com as variáveis do site e só na organização ESPELHO_ORGANIZACAO_ID,
 * se estiver ativa e já tiver cartões Starlink. Não filtra
 * por usuarios_operacoes (mesma lição de a1fc4fb: aquela tabela guarda só
 * exceções).
 */
export function agendarEspelhoSiteAntigo() {
  if (!configDoEspelho()) return;
  setTimeout(() => void rodarEspelhoDasOrganizacoes(), 180_000).unref();
  setInterval(() => void rodarEspelhoDasOrganizacoes(), MEIA_HORA).unref();
}

export class EspelhoIndisponivel extends Error {
  constructor(public readonly codigo: 'ESPELHO_SEM_CONFIG' | 'ESPELHO_OUTRA_ORGANIZACAO' | 'ESPELHO_SEM_TRAVA' | 'ESPELHO_RODANDO' | 'ESPELHO_SEM_ADMIN') {
    super(codigo);
    this.name = 'EspelhoIndisponivel';
  }
}

/**
 * Uma rodada numa organização: com a trava, no contexto do ADMIN ativo mais
 * antigo (as políticas de visibilidade exigem usuário e o admin vê a carteira
 * toda). Simula enquanto ESPELHO_GRAVAR=false.
 */
export async function rodarEspelhoDaOrganizacao(organizacaoId: string, regravarTudo = false): Promise<ResumoEspelho> {
  const config = configDoEspelho();
  if (!config) throw new EspelhoIndisponivel('ESPELHO_SEM_CONFIG');
  if (organizacaoId !== config.organizacaoId) throw new EspelhoIndisponivel('ESPELHO_OUTRA_ORGANIZACAO');
  const admin = await semOrganizacao('espelho do site de prospecção: usuário técnico', () =>
    prismaSemIsolamento.user.findFirst({
      where: { organizacaoId, perfil: 'ADMIN', ativo: true },
      orderBy: { criadoEm: 'asc' },
      select: { id: true, perfil: true },
    }),
  );
  if (!admin) throw new EspelhoIndisponivel('ESPELHO_SEM_ADMIN');
  const trava = travaDoEspelho(organizacaoId);
  const dono = await redis.set(trava, String(process.pid), 'EX', MEIA_HORA / 1000, 'NX').catch(() => {
    throw new EspelhoIndisponivel('ESPELHO_SEM_TRAVA');
  });
  if (!dono) throw new EspelhoIndisponivel('ESPELHO_RODANDO');
  try {
    return await comOrganizacao(organizacaoId, () => rodarEspelho(criarClienteSiteAntigo(config), { gravar: env.ESPELHO_GRAVAR, ...(regravarTudo ? { regravarTudo } : {}) }), {
      id: admin.id,
      perfil: admin.perfil,
    });
  } finally {
    await redis.del(trava).catch(() => undefined);
  }
}

/** Uma conferência do agendador. Erros ficam no log e na `EspelhoExecucao`. */
export async function rodarEspelhoDasOrganizacoes(): Promise<void> {
  const config = configDoEspelho();
  if (!config) return;
  try {
    const organizacoes = await semOrganizacao('espelho do site de prospecção: organizações com Starlink', () =>
      prismaSemIsolamento.organizacao.findMany({ where: { id: config.organizacaoId, ativa: true, credenciamentos: { some: { operacao: 'STARLINK' } } }, select: { id: true } }),
    );
    const regravarTudo = ehRegravacaoDiaria(new Date());
    for (const org of organizacoes) {
      try {
        const r = await rodarEspelhoDaOrganizacao(org.id, regravarTudo);
        console.log(
          `[espelho-site] ${org.id}${r.simulacao ? ' (simulação)' : ''}${regravarTudo ? ' (regravação diária)' : ''}: ${r.empresasDela} empresa(s), ${r.criados} criado(s), ${r.atualizados} atualizado(s), ${r.arquivados} arquivado(s), ${r.contatosNovos} contato(s), ${r.ambiguos} para revisar`,
        );
      } catch (err) {
        if (err instanceof EspelhoIndisponivel && err.codigo === 'ESPELHO_RODANDO') continue;
        registrarErro(`[espelho-site] falhou (${org.id}):`, err);
      }
    }
  } catch (err) {
    registrarErro('[espelho-site] falhou:', err);
  }
}
