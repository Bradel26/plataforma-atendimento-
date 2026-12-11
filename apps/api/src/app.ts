import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './env';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler';
import { authRoutes } from './modules/auth/auth.routes';
import { brandingRoutes } from './modules/branding/branding.routes';
import { contactsRoutes } from './modules/contacts/contacts.routes';
import { botsRoutes } from './modules/bots/bots.routes';
import { iaRoutes } from './modules/bots/ia.routes';
import { integracoesRoutes } from './modules/integrations/tokens.routes';
import { campanhasRoutes } from './modules/campaigns/campaigns.routes';
import { channelsRoutes } from './modules/channels/channels.routes';
import { ponteRoutes } from './modules/channels/ponte.routes';
import { wppconnectWebhookRoutes } from './modules/channels/wppconnect.webhook.routes';
import { providerWebhooksRoutes } from './modules/channels/webhooks/webhooks.routes';
import { webhooksRoutes } from './modules/channels/webhooks.routes';
import { vozRoutes, vozWebhookRoutes } from './modules/voice/voice.routes';
import { conversationsRoutes } from './modules/conversations/conversations.routes';
import { quickRepliesRoutes } from './modules/quick-replies/quick-replies.routes';
import { accountsRoutes } from './modules/crm/accounts.routes';
import { dadosRoutes } from './modules/dados/dados.routes';
import { metricsRoutes } from './modules/metrics/metrics.routes';
import { vendedoresRoutes } from './modules/metrics/vendedores.routes';
import { relatoriosRoutes } from './modules/reports/reports.routes';
import { escalasRoutes } from './modules/shifts/shifts.routes';
import { pesquisasPublicasRoutes, pesquisasRoutes } from './modules/surveys/surveys.routes';
import { catalogsRoutes, productsRoutes } from './modules/crm/catalog.routes';
import { leadsRoutes } from './modules/crm/leads.routes';
import { tagsRoutes } from './modules/crm/tags.routes';
import { comercialRoutes } from './modules/crm/comercial.routes';
import { metasRoutes } from './modules/crm/metas.routes';
import { produtividadeRoutes } from './modules/crm/produtividade.routes';
import { visoesRoutes } from './modules/crm/visoes.routes';
import { camposCustomizadosRoutes } from './modules/crm/campos-customizados.routes';
import { buscaRoutes } from './modules/busca/busca.routes';
import { consumoIaRoutes } from './modules/ia/consumo.routes';
import { funnelsRoutes, opportunitiesRoutes } from './modules/crm/opportunities.routes';
import { credenciamentosRoutes } from './modules/crm/credenciamentos.routes';
import { esteirasRoutes } from './modules/esteira/esteiras.routes';
import { campoRoutes } from './modules/campo/campo.routes';
import { planilhasAgenteRoutes } from './modules/campo/planilhas/planilhas.routes';
import { preferenciasRoutes } from './modules/esteira/preferencias.routes';
import { cicloParceiroRoutes } from './modules/crm/cicloParceiro.routes';
import { produtosInstaladosRoutes } from './modules/crm/produtos-instalados.routes';
import { atividadesRoutes, fichaRoutes } from './modules/crm/ficha.routes';
import { arquivosRoutes } from './modules/files/files.routes';
import { widgetRoutes } from './modules/widget/widget.routes';
import { lgpdRoutes } from './modules/lgpd/lgpd.routes';
import { healthRoutes } from './modules/health/health.routes';
import { queuesRoutes } from './modules/queues/queues.routes';
import { filiaisRoutes } from './modules/filiais/filiais.routes';
import { usersRoutes } from './modules/users/users.routes';
import { permissoesModuloRoutes } from './modules/permissoes/permissoesModulo.routes';
import { ticketsRoutes } from './modules/tickets/tickets.routes';
import { webchatRoutes } from './modules/webchat/webchat.routes';
import { fluxosRoutes } from './modules/fluxos/fluxos.routes';
import { assistenteCrmRoutes } from './modules/crm/assistente.routes';

import { resolverTrustProxy } from './lib/trust-proxy';

export function createApp() {
  const app = express();

  // Atras de proxy reverso o IP real vem no X-Forwarded-For; sem isto, o limite
  // por IP contaria todo mundo como o mesmo cliente (o proprio proxy).
  const proxy = resolverTrustProxy(env.TRUST_PROXY);
  if (proxy.valor !== false) app.set('trust proxy', proxy.valor);
  if (proxy.modoLegado && env.NODE_ENV === 'production') {
    console.warn(
      '[seguranca] TRUST_PROXY=true confia em todo o X-Forwarded-For: um cliente pode forjar o IP e escapar do limite de tentativas. ' +
        'Defina o numero de saltos (ex.: TRUST_PROXY=1) ou os CIDRs dos proxies. Ver docs/seguranca/auditoria-seguranca.md.',
    );
  }

  // Nao anuncie HSTS nem forceHTTPS antes de haver HTTPS de verdade: os dois
  // fazem o navegador reescrever a visita para HTTPS, inclusive no dominio
  // temporario — e como so o front (servido por esta API) tem HTTPS real, a
  // troca quebra o carregamento dos proprios assets (JS/CSS) da pagina.
  app.use(
    helmet({
      strictTransportSecurity: env.HSTS_ATIVO ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'blob:'],
          // O cadastro incorporado usa o SDK do Facebook no Atendimento.
          // Sem estas origens, o CSP impede o SDK e o botão fica carregando.
          scriptSrc: ["'self'", 'https://connect.facebook.net'],
          frameSrc: ["'self'", 'https://www.facebook.com', 'https://web.facebook.com'],
          connectSrc: ["'self'", 'https://connect.facebook.net', 'https://www.facebook.com', 'https://web.facebook.com', 'https://graph.facebook.com'],
          upgradeInsecureRequests: env.HSTS_ATIVO ? [] : null,
        },
      },
    }),
  );
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  // O webhook da Meta valida assinatura sobre o corpo BRUTO — precisa vir antes
  // do express.json, que consumiria o stream e reserializaria o payload.
  /*
   * A ponte do WhatsApp nao oficial entra ANTES de `/api/webhooks`.
   *
   * `webhooksRoutes` casa `/:canal`, entao `/api/webhooks/ponte/...` cairia nele
   * como se "ponte" fosse um canal — e a resposta seria "canal nao suportado" em
   * vez da rota certa.
   */
  app.use('/api/webhooks/ponte', ponteRoutes);
  // Mesmo motivo do comentario acima sobre `ponteRoutes`: precisa vir antes de
  // `webhooksRoutes`, que casa `/:canal` e trataria "wppconnect" como nome de
  // canal da Meta. Body parseado localmente pelo proprio router (nao precisa
  // do corpo bruto: a autenticacao aqui e por segredo em query string, nao
  // HMAC sobre os bytes).
  app.use('/api/webhooks/wppconnect', wppconnectWebhookRoutes);
  // Entrada generica dos `ChannelProvider` (WAHA hoje). Antes de `webhooksRoutes`
  // pelo mesmo motivo das duas acima; corpo cru parseado pelo proprio router.
  app.use('/api/webhooks/providers', providerWebhooksRoutes);
  app.use('/api/webhooks', webhooksRoutes);
  // A assinatura do provedor de voz e sobre os parametros do formulario, nao
  // sobre o corpo bruto — mas a rota fica aqui junto dos outros webhooks para o
  // express.json nao consumir o stream antes do urlencoded do proprio router.
  app.use('/api/webhooks/voz', vozWebhookRoutes);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (env.NODE_ENV !== 'test') {
    // `morgan('dev')` registra `req.originalUrl`, incluindo query strings.
    // O WPPConnect recebe um segredo legado na query e ele nao pode ir para
    // logs de aplicacao. `req.path` mantem rota/status/latencia sem parametros.
    app.use(
      morgan((tokens, req, res) =>
        [
          tokens.method?.(req, res) ?? '-',
          req.path,
          tokens.status?.(req, res) ?? '-',
          `${tokens['response-time']?.(req, res) ?? '-'} ms`,
          '-',
          tokens.res?.(req, res, 'content-length') ?? '-',
        ].join(' '),
      ),
    );
  }

  /*
   * Nada da API entra em cache por padrao.
   *
   * O Express manda ETag e nenhum Cache-Control, e sem Cache-Control o
   * navegador aplica frescor heuristico: depois de gravar algo e recarregar a
   * pagina, o GET podia ser servido do cache com o valor de ANTES. Quem mexeu na
   * configuracao via a alteracao desaparecer.
   *
   * As rotas que se beneficiam de cache definem o proprio cabecalho depois desta
   * linha e vencem: o anexo assinado (`/api/arquivos`) e o script do widget.
   */
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Servido em /api para caber numa unica tag <script> no site do cliente.
  if (env.WEBCHAT_ATIVO) app.use('/api', widgetRoutes);
  app.use('/api/arquivos', arquivosRoutes);
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/usuarios', usersRoutes);
  app.use('/api/permissoes-modulo', permissoesModuloRoutes);
  app.use('/api/filas', queuesRoutes);
  app.use('/api/filiais', filiaisRoutes);
  app.use('/api/branding', brandingRoutes);
  app.use('/api/conversas', conversationsRoutes);
  app.use('/api/mensagens-rapidas', quickRepliesRoutes);
  app.use('/api/fluxos', fluxosRoutes);
  app.use('/api/contatos', contactsRoutes);
  if (env.WEBCHAT_ATIVO) app.use('/api/webchat', webchatRoutes);
  app.use('/api/contas', accountsRoutes);
  app.use('/api/leads', leadsRoutes);
  app.use('/api/tags', tagsRoutes);
  app.use('/api/oportunidades', opportunitiesRoutes);
  app.use('/api/credenciamentos', credenciamentosRoutes);
  app.use('/api/esteiras', esteirasRoutes);
  // Campo Starlink: mapa (rota e prospecção depois), modulo proprio.
  app.use('/api/campo', campoRoutes);
  // Agente da pasta de rede: autentica pela chave própria, sem sessão (ver planilhas.routes.ts).
  app.use('/api/planilhas-dep', planilhasAgenteRoutes);
  app.use('/api/preferencias', preferenciasRoutes);
  // Ciclo de vida do parceiro apos o credenciamento.
  app.use('/api/ciclo-parceiro', cicloParceiroRoutes);
  app.use('/api/comercial', comercialRoutes);
  app.use('/api/metas', metasRoutes);
  // Matriz de produtividade (item 3.3).
  app.use('/api/produtividade', produtividadeRoutes);
  // Visoes salvas (item 6.1).
  app.use('/api/visoes-salvas', visoesRoutes);
  app.use('/api/campos-customizados', camposCustomizadosRoutes);
  app.use('/api/busca', buscaRoutes);
  app.use('/api/assistente-crm', assistenteCrmRoutes);
  // Medidor de consumo (item 6.8). Nome diferente do motor de IA em
  // `/api/bots/ia`, que e a ponte para o plugin externo.
  app.use('/api/ia', consumoIaRoutes);
  app.use('/api/funis', funnelsRoutes);
  // Base instalada (item 5.1).
  app.use('/api/produtos-instalados', produtosInstaladosRoutes);
  app.use('/api/produtos', productsRoutes);
  app.use('/api/catalogos', catalogsRoutes);
  app.use('/api/ficha', fichaRoutes);
  app.use('/api/atividades', atividadesRoutes);
  app.use('/api/protocolos', ticketsRoutes);
  app.use('/api/dados', dadosRoutes);
  app.use('/api/canais', channelsRoutes);
  app.use('/api/metricas', metricsRoutes);
  app.use('/api/vendedores', vendedoresRoutes);
  app.use('/api/relatorios', relatoriosRoutes);
  app.use('/api/escalas', escalasRoutes);
  app.use('/api/pesquisas', pesquisasRoutes);
  // Publico: o cliente responde a pesquisa por link, sem conta na plataforma.
  app.use('/api/avaliacao', pesquisasPublicasRoutes);
  app.use('/api/lgpd', lgpdRoutes);
  app.use('/api/voz', vozRoutes);
  app.use('/api/campanhas', campanhasRoutes);
  // Antes de /api/bots: aquele router aplica requireAuth em tudo, e o motor de
  // IA autentica por token de integracao, nao por sessao de usuario.
  app.use('/api/bots/ia', iaRoutes);
  app.use('/api/bots', botsRoutes);
  app.use('/api/integracoes', integracoesRoutes);

  // O front, quando servido por este processo (ver servirFront).
  const comFront = servirFront(app);
  if (comFront) console.log(`Front servido por esta API a partir de ${env.STATIC_DIR}`);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Serve o front compilado pelo proprio processo da API.
 *
 * Existe para o caso em que nao ha um nginx nosso na frente — VPS onde outro
 * proxy (Traefik do Coolify, por exemplo) e o dono das portas 80 e 443, e nao
 * ha subdominio proprio para separar front e API em dois enderecos.
 *
 * Fica desligado quando a pasta nao existe, que e o caso em desenvolvimento (o
 * Vite serve o front) e no deploy com nginx separado. Ligar sem querer nao
 * quebra nada; nao ligar quando precisa deixaria o site fora do ar.
 */
function servirFront(app: Express) {
  const pasta = resolve(process.cwd(), env.STATIC_DIR);
  if (!existsSync(join(pasta, 'index.html'))) return false;

  /**
   * O Webchat vive num iframe dentro do site do cliente. Servido por nginx isso
   * era automatico — arquivo estatico nao passa pelo helmet. Servido por aqui,
   * passa: o helmet manda X-Frame-Options SAMEORIGIN e frame-ancestors 'self',
   * e o widget para de carregar em qualquer dominio que nao seja o nosso.
   *
   * Entao esta rota, e so ela, libera o enquadramento. As demais continuam
   * protegidas contra clickjacking.
   */
  const liberarEnquadramento = (res: express.Response) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "base-uri 'self'",
        "font-src 'self' https: data:",
        "form-action 'self'",
        // A unica diferenca em relacao ao padrao do helmet.
        'frame-ancestors *',
        "img-src 'self' data:",
        "object-src 'none'",
        "script-src 'self'",
        "script-src-attr 'none'",
        "style-src 'self' https: 'unsafe-inline'",
        // Mesmo cuidado do helmet acima: sem HTTPS real, essa diretiva forca o
        // navegador a trocar os assets do proprio widget por HTTPS e quebra o
        // carregamento no dominio temporario.
        ...(env.HSTS_ATIVO ? ['upgrade-insecure-requests'] : []),
      ].join(';'),
    );
  };

  // O bundle tem hash no nome: pode ser cacheado para sempre. O index nunca,
  // senao o navegador fica preso numa versao apontando para arquivos que nao
  // existem mais.
  app.use(
    express.static(pasta, {
      index: false,
      setHeaders: (res, caminho) => {
        if (caminho.includes(`${sep}assets${sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );

  // SPA: qualquer rota que nao seja da API devolve o index e o React resolve o
  // caminho. Precisa vir depois de todas as rotas /api, e antes do 404.
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.path.startsWith('/webchat')) liberarEnquadramento(res);
    res.sendFile(join(pasta, 'index.html'));
  });

  return true;
}
