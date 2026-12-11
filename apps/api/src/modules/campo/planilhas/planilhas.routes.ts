/**
 * Rota do agente da pasta de rede (`/api/planilhas-dep`): o script agendado num
 * computador da Bradel envia o consolidado oficial e a planilha Vivensis
 * (multipart: `consolidado`, `vivensis`, `forcar` opcional). Sem sessão de
 * usuário: autentica pela chave PLANILHAS_TOKEN (Authorization: Bearer), antes
 * de ler o corpo. A organização é a configurada, nunca uma pedida.
 */
import { Router, type RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { asyncHandler } from '../../../http/async-handler';
import { limitar } from '../../../http/middleware/rate-limit';
import { AppError, badRequest } from '../../../lib/errors';
import { env } from '../../../env';
import { invalidarCachesDaEsteira } from '../../esteira/cachesDaEsteira';
import { LIMITE_ARQUIVO_BYTES } from './leitura';
import {
  chaveDoAgenteConfere,
  ERROS_DAS_PLANILHAS,
  organizacaoDasPlanilhas,
  PlanilhasIndisponiveis,
  sincronizarPlanilhasDaOrganizacao,
  type ArquivosDasPlanilhas,
} from './planilhas.agente';

const EXTENSOES = /\.(xlsx|xlsm)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_ARQUIVO_BYTES, files: 2, fields: 4 },
  fileFilter: (_req, arquivo, aceitar) => {
    if (EXTENSOES.test(arquivo.originalname)) return aceitar(null, true);
    aceitar(badRequest('Envie as planilhas .xlsx/.xlsm da pasta de rede'));
  },
});

/** Recebe `consolidado` e `vivensis` (um arquivo cada); o estouro de tamanho vira 400. */
export const receberPlanilhas: RequestHandler = (req, res, next) =>
  upload.fields([
    { name: 'consolidado', maxCount: 1 },
    { name: 'vivensis', maxCount: 1 },
  ])(req, res, (erro: unknown) => {
    if (erro instanceof MulterError && erro.code === 'LIMIT_FILE_SIZE') return next(badRequest('Planilha acima de 15 MB'));
    if (erro instanceof MulterError) return next(badRequest('Envie só os campos "consolidado" e "vivensis"'));
    next(erro);
  });

/** Os arquivos do multipart; nenhum → 400. */
export function arquivosDoPedido(req: Parameters<RequestHandler>[0]): ArquivosDasPlanilhas {
  const campos = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
  const de = (campo: string) => {
    const f = campos[campo]?.[0];
    return f ? { buffer: f.buffer, nome: f.originalname } : undefined;
  };
  const arquivos: ArquivosDasPlanilhas = {};
  const consolidado = de('consolidado');
  const vivensis = de('vivensis');
  if (consolidado) arquivos.CONSOLIDADO = consolidado;
  if (vivensis) arquivos.VIVENSIS = vivensis;
  if (!consolidado && !vivensis) throw badRequest('Envie o consolidado e/ou a planilha Vivensis');
  return arquivos;
}

/** Roda e traduz a indisponibilidade para a resposta HTTP. */
export async function sincronizarDoPedido(organizacaoId: string, arquivos: ArquivosDasPlanilhas, forcar: boolean) {
  try {
    const resumos = await sincronizarPlanilhasDaOrganizacao(organizacaoId, arquivos, forcar);
    if (resumos.some((r) => !r.simulacao && (r.criados || r.atualizados))) invalidarCachesDaEsteira();
    return { gravando: env.PLANILHAS_GRAVAR, resumos };
  } catch (err) {
    if (!(err instanceof PlanilhasIndisponiveis)) throw err;
    const [status, mensagem] = ERROS_DAS_PLANILHAS[err.codigo];
    throw new AppError(status, err.codigo, mensagem);
  }
}

const exigirChaveDoAgente: RequestHandler = (req, _res, next) => {
  if (!env.PLANILHAS_TOKEN || !organizacaoDasPlanilhas()) return next(new AppError(503, 'PLANILHAS_SEM_CONFIG', ERROS_DAS_PLANILHAS.PLANILHAS_SEM_CONFIG[1]));
  const cabecalho = req.headers.authorization ?? '';
  const chave = /^Bearer\s+(.+)$/i.exec(cabecalho)?.[1]?.trim();
  if (!chaveDoAgenteConfere(chave)) return next(new AppError(401, 'CHAVE_INVALIDA', 'Chave do agente inválida'));
  next();
};

export const planilhasAgenteRoutes = Router();

planilhasAgenteRoutes.post(
  '/',
  // Chave errada conta para o limite: tentativa de adivinhar a chave para cedo.
  limitar({ nome: 'planilhas-agente', janelaSegundos: 15 * 60, maximo: 20 }),
  exigirChaveDoAgente,
  receberPlanilhas,
  asyncHandler(async (req, res) => {
    const arquivos = arquivosDoPedido(req);
    const forcar = String((req.body as Record<string, unknown> | undefined)?.forcar ?? '') === '1';
    res.json(await sincronizarDoPedido(organizacaoDasPlanilhas()!, arquivos, forcar));
  }),
);
