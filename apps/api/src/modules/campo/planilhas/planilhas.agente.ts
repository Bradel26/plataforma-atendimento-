/**
 * Entrada da sincronização com as planilhas da pasta de rede (manual 13):
 * configuração, chave do agente, trava por organização e o contexto em que a
 * rodada grava (a organização configurada, como o ADMIN ativo mais antigo —
 * o mesmo usuário técnico do espelho do site).
 */
import { timingSafeEqual, createHash } from 'node:crypto';
import { env } from '../../../env';
import { prismaSemIsolamento } from '../../../lib/prisma';
import { redis } from '../../../lib/redis';
import { comOrganizacao, semOrganizacao } from '../../../lib/tenant';
import { sincronizarPlanilha, type ResumoPlanilha, type TipoPlanilha } from './sincronizacao.service';

/** Uma rodada ocupa no máximo isto; a trava expira sozinha se o processo cair. */
const TRAVA_SEGUNDOS = 15 * 60;

/** Organização dona dos dados das planilhas (a das planilhas ou, sem ela, a do espelho). */
export function organizacaoDasPlanilhas(): string | null {
  return env.PLANILHAS_ORGANIZACAO_ID ?? env.ESPELHO_ORGANIZACAO_ID ?? null;
}

/** Compara a chave enviada com a configurada em tempo constante (pelos hashes: tamanhos iguais). */
export function chaveDoAgenteConfere(enviada: string | undefined): boolean {
  const esperada = env.PLANILHAS_TOKEN;
  if (!esperada || !enviada) return false;
  const a = createHash('sha256').update(enviada).digest();
  const b = createHash('sha256').update(esperada).digest();
  return timingSafeEqual(a, b);
}

export class PlanilhasIndisponiveis extends Error {
  constructor(public readonly codigo: 'PLANILHAS_SEM_CONFIG' | 'PLANILHAS_OUTRA_ORGANIZACAO' | 'PLANILHAS_SEM_TRAVA' | 'PLANILHAS_RODANDO' | 'PLANILHAS_SEM_ADMIN') {
    super(codigo);
    this.name = 'PlanilhasIndisponiveis';
  }
}

export const ERROS_DAS_PLANILHAS: Record<PlanilhasIndisponiveis['codigo'], [number, string]> = {
  PLANILHAS_SEM_CONFIG: [503, 'A sincronização das planilhas não está configurada.'],
  PLANILHAS_OUTRA_ORGANIZACAO: [403, 'As planilhas da pasta de rede não pertencem a esta organização.'],
  PLANILHAS_SEM_TRAVA: [503, 'Não foi possível sincronizar agora. Tente de novo em instantes.'],
  PLANILHAS_RODANDO: [409, 'Uma sincronização das planilhas já está rodando. Aguarde terminar.'],
  PLANILHAS_SEM_ADMIN: [503, 'A organização não tem administrador ativo para sincronizar.'],
};

export type ArquivosDasPlanilhas = Partial<Record<TipoPlanilha, { buffer: Buffer; nome: string }>>;

/**
 * Processa os arquivos recebidos (consolidado antes da Vivensis: a Vivensis não
 * cria ficha, então a empresa nova do consolidado já existe quando ela chega).
 * `organizacaoId` deve ser a configurada; grava só com PLANILHAS_GRAVAR=true.
 */
export async function sincronizarPlanilhasDaOrganizacao(organizacaoId: string, arquivos: ArquivosDasPlanilhas, forcar = false): Promise<ResumoPlanilha[]> {
  const configurada = organizacaoDasPlanilhas();
  if (!configurada) throw new PlanilhasIndisponiveis('PLANILHAS_SEM_CONFIG');
  if (organizacaoId !== configurada) throw new PlanilhasIndisponiveis('PLANILHAS_OUTRA_ORGANIZACAO');
  const admin = await semOrganizacao('planilhas da pasta de rede: usuário técnico', () =>
    prismaSemIsolamento.user.findFirst({
      where: { organizacaoId, perfil: 'ADMIN', ativo: true },
      orderBy: { criadoEm: 'asc' },
      select: { id: true, perfil: true },
    }),
  );
  if (!admin) throw new PlanilhasIndisponiveis('PLANILHAS_SEM_ADMIN');
  const trava = `org:${organizacaoId}:planilhas-dep:rodando`;
  const dono = await redis.set(trava, String(process.pid), 'EX', TRAVA_SEGUNDOS, 'NX').catch(() => {
    throw new PlanilhasIndisponiveis('PLANILHAS_SEM_TRAVA');
  });
  if (!dono) throw new PlanilhasIndisponiveis('PLANILHAS_RODANDO');
  try {
    return await comOrganizacao(
      organizacaoId,
      async () => {
        const resumos: ResumoPlanilha[] = [];
        for (const tipo of ['CONSOLIDADO', 'VIVENSIS'] as const) {
          const arquivo = arquivos[tipo];
          if (arquivo) resumos.push(await sincronizarPlanilha(tipo, arquivo, { gravar: env.PLANILHAS_GRAVAR, forcar }));
        }
        return resumos;
      },
      { id: admin.id, perfil: admin.perfil },
    );
  } finally {
    await redis.del(trava).catch(() => undefined);
  }
}
