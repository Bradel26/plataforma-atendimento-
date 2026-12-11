import 'dotenv/config';
import { z } from 'zod';
import { resolverTrustProxy } from './lib/trust-proxy';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  /**
   * Prefixo de TODA chave no Redis. Separa instalacoes que dividem o mesmo
   * servidor.
   *
   * Existe por causa de um defeito encontrado ao verificar a fila: o
   * `.env.production` gerado aponta para o mesmo Upstash do ambiente de
   * desenvolvimento, e a fila de trabalho e uma lista unica (`fila:prontos`).
   * O resultado e que o worker de producao consumia trabalho criado aqui,
   * achava o registro inexistente no banco dele e voltava em silencio — o
   * disparo de campanha ficava PENDENTE para sempre, sem erro em lugar nenhum.
   *
   * Prefixar por organizacao nao resolveria: o id da organizacao inicial e fixo
   * e igual nos dois bancos. A separacao tem de ser por instalacao.
   *
   * Em desenvolvimento o padrao e `dev`. Em producao fica vazio de proposito,
   * para nao abandonar trabalho ja enfileirado no deploy desta versao.
   */
  REDIS_PREFIXO: z.string().default(''),
  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET precisa de pelo menos 16 caracteres'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET precisa de pelo menos 16 caracteres'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  /** App Meta usado no Embedded Signup multiusuário de números WhatsApp. */
  META_APP_ID: z.string().default(''),
  META_APP_SECRET: z.string().default(''),
  META_EMBEDDED_SIGNUP_CONFIG_ID: z.string().default(''),
  META_EMBEDDED_SIGNUP_COEX_CONFIG_ID: z.string().default(''),
  META_WEBHOOK_VERIFY_TOKEN: z.string().default(''),
  META_GRAPH_API_VERSION: z.string().regex(/^v\d+\.0$/).default('v26.0'),
  /** Chave do serviço de transcrição automática das gravações de voz. */
  TRANSCRICAO_PROVEDOR: z.enum(['local', 'openai', 'desativada']).default('desativada'),
  TRANSCRICAO_LOCAL_URL: z.string().url().default('http://127.0.0.1:3334/v1/audio/transcriptions'),
  TRANSCRICAO_LOCAL_MODELO: z.string().min(1).default('base'),
  OPENAI_API_KEY: z.string().default(''),
  /**
   * Endereco publico desta API, usado onde a URL precisa ser absoluta e sair da
   * rede — o anexo que o motor de IA externo vai baixar, por exemplo. Vazio cai
   * em WEB_ORIGIN, que e o certo quando front e API estao no mesmo dominio.
   */
  PUBLIC_URL: z.string().default(''),
  /** Motor interno que recebe contexto comercial e devolve analise estruturada. */
  OPORTUNIDADE_IA_URL: z.string().url().optional(),
  OPORTUNIDADE_IA_TOKEN: z.string().min(16).optional(),
  /** Ollama na rede privada; quando definido, substitui o motor HTTP externo. */
  OPORTUNIDADE_IA_OLLAMA_URL: z.string().url().optional(),
  OPORTUNIDADE_IA_OLLAMA_MODELO: z.string().min(1).default('qwen3:4b'),
  /** Mesmo Ollama pode analisar chamadas; permite URL/modelo próprios para voz. */
  LIGACAO_IA_OLLAMA_URL: z.string().url().optional(),
  LIGACAO_IA_OLLAMA_MODELO: z.string().min(1).optional(),
  /**
   * Janela de contexto (tokens) do Ollama ao resumir uma ligacao. O texto vai em
   * blocos de ~1.800 tokens, entao 8192 sobra com folga. Cada token de contexto custa
   * memoria (qwen3:4b: ~150 KB/token; 16384 = ~2,4 GB alem do modelo). O conector le a
   * MESMA variavel.
   */
  LIGACAO_IA_NUM_CTX: z.coerce.number().int().min(2048).max(262144).default(8192),
  /** Assistente conversacional de consultas somente leitura ao CRM. */
  CRM_IA_OLLAMA_URL: z.string().url().optional(),
  CRM_IA_OLLAMA_MODELO: z.string().min(1).optional(),
  /** Prospecção do Campo Starlink (busca no Google Maps e redes sociais via Serper.dev). Sem ela, a busca fica indisponível. */
  SERPER_API_KEY: z.string().min(10).optional(),
  // Google Places (Text Search): fonte do Maps na Prospecção e na varredura diária (cota grátis mensal).
  PLACES_API_KEY: z.string().min(10).optional(),
  // Espelho do site de prospecção (só leitura). Sem as quatro, o espelho não roda.
  // A organização é explícita: os dados do site só podem entrar nela.
  ESPELHO_ORGANIZACAO_ID: z.string().min(1).optional(),
  SITE_ANTIGO_URL: z.string().url().optional(),
  SITE_ANTIGO_USUARIO: z.string().min(1).optional(),
  SITE_ANTIGO_SENHA: z.string().min(1).optional(),
  /** false: a rodada só calcula e registra o resumo, sem gravar nada (padrão). */
  ESPELHO_GRAVAR: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /**
   * Planilhas da pasta de rede (manual 13): o agente num computador da Bradel envia
   * o consolidado e a Vivensis com esta chave (Authorization: Bearer). Sem ela, a
   * rota responde 503. Organização: PLANILHAS_ORGANIZACAO_ID ou a do espelho.
   */
  PLANILHAS_TOKEN: z.string().min(32).optional(),
  PLANILHAS_ORGANIZACAO_ID: z.string().min(1).optional(),
  /** false: o envio só calcula e registra o que mudaria, sem gravar (padrão). */
  PLANILHAS_GRAVAR: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  OPORTUNIDADE_IA_ORGANIZACAO_ID: z.string().uuid().optional(),
  /**
   * Pasta do front compilado, relativa ao cwd da API. Quando ela existe, a
   * propria API serve o site — util onde outro proxy e o dono das portas e nao
   * ha subdominio para separar front e API.
   */
  STATIC_DIR: z.string().default('../web/dist'),
  /** Pasta do driver local de storage, relativa ao cwd da API. */
  STORAGE_DIR: z.string().default('./storage'),
  UPLOAD_MAX_MB: z.coerce.number().int().positive().max(100).default(10),
  /**
   * Proxies confiaveis para resolver o IP do cliente (X-Forwarded-For).
   * `false`, um numero de saltos (`1`) ou lista de IP/CIDR (`10.0.0.0/8`).
   * `true` continua aceito por compatibilidade, mas confia em todo o cabecalho
   * — ver `lib/trust-proxy.ts` e docs/seguranca/auditoria-seguranca.md.
   */
  TRUST_PROXY: z
    .string()
    .default('false')
    .superRefine((v, ctx) => {
      try {
        resolverTrustProxy(v);
      } catch (erro) {
        ctx.addIssue({ code: 'custom', message: erro instanceof Error ? erro.message : 'TRUST_PROXY invalido' });
      }
    }),
  /**
   * HSTS so pode ser enviado quando o endereco publico atende em HTTPS.
   * O dominio temporario sslip.io opera em HTTP e, se recebesse esse cabecalho,
   * o navegador gravaria a regra e passaria a trocar toda visita por HTTPS.
   */
  HSTS_ATIVO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /**
   * Worker da fila dentro do processo da API. Deixe ligado em desenvolvimento;
   * em producao desligue e suba `node dist/src/worker.js` como processo proprio,
   * senao um lote de campanha disputa CPU com quem esta sendo atendido.
   */
  WORKER_EMBUTIDO: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /**
   * Webchat (chat do site). Desligado por padrao desde 2026-10-05: sem ele, a
   * rota publica e o script do widget respondem 404 — um widget esquecido em
   * algum site nao cria conversa que ninguem ve.
   */
  WEBCHAT_ATIVO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Chave de 32 bytes em hex para cifrar segredos de canal em repouso. */
  SECRETS_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'SECRETS_KEY precisa ser 64 caracteres hex').optional(),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@plataforma.local'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('Admin@123'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Variaveis de ambiente invalidas:\n${issues}\n\nCopie apps/api/.env.example para apps/api/.env`);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';

/**
 * Producao nao sobe com os valores de exemplo.
 *
 * O .env.example existe para o dia 1 e a chance de ele virar producao por
 * descuido e real — e um segredo de JWT publicado no repositorio permite forjar
 * token de administrador. Melhor recusar o arranque do que atender com ele.
 */
if (isProd) {
  const suspeito = (valor: string) => /troque|exemplo|dev-|change-?me|secret123/i.test(valor);
  const problemas: string[] = [];

  if (suspeito(env.JWT_ACCESS_SECRET)) problemas.push('JWT_ACCESS_SECRET ainda e um valor de exemplo');
  if (suspeito(env.JWT_REFRESH_SECRET)) problemas.push('JWT_REFRESH_SECRET ainda e um valor de exemplo');
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problemas.push('JWT_ACCESS_SECRET e JWT_REFRESH_SECRET precisam ser diferentes');
  }
  if (env.SEED_ADMIN_PASSWORD === 'Admin@123') problemas.push('SEED_ADMIN_PASSWORD ainda e a senha de exemplo');
  if (env.WEB_ORIGIN.includes('localhost')) problemas.push('WEB_ORIGIN aponta para localhost');

  if (problemas.length > 0) {
    console.error(
      `Configuração insegura para produção:\n${problemas.map((p) => `  - ${p}`).join('\n')}\n\n` +
        'Gere segredos com: openssl rand -hex 32',
    );
    process.exit(1);
  }
}
