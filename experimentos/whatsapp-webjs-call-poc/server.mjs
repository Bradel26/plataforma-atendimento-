import express from 'express';
import { createServer } from 'node:http';
import { mkdir, writeFile, readdir, stat, readFile, lstat, readlink, unlink, rm, copyFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { hostname } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import wwebjs from 'whatsapp-web.js';
import { RecordingAnalysisQueue } from './analysis-queue.mjs';
import { LIMITE_SEM_CONEXAO_MS, semConexaoComWhatsapp, sessaoPresa } from './sessao-presa.mjs';
import { BYTES_POR_SEGUNDO, contarPalavras, dividirEmTrechos, dividirTexto, estimarConfianca, fracaoAtiva, juntarFalas, montarWav } from './analise-chamada.mjs';

const { Client, LocalAuth, MessageMedia } = wwebjs;

const HOST = process.env.WEBJS_HOST?.trim() || '127.0.0.1';
const PORT = Number(process.env.WEBJS_LOCAL_PORT || 4174);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.WEBJS_DATA_DIR || ROOT;
const AUTH_DIR = path.join(DATA_DIR, '.auth');
const RECORDINGS_DIR = path.join(DATA_DIR, 'recordings');
/*
 * Versao do WhatsApp Web. Padrao: a fixada abaixo (a unica com HTML em web-version-cache/).
 * WEBJS_WEB_VERSION=live carrega a versao ATUAL do WhatsApp Web, como o conector local sem
 * fixacao. Existe porque a Meta recusa o pareamento de versoes antigas: com a fixada de 23/10
 * o QR era emitido, mas o celular nao conseguia conectar (LOGOUT sem `authenticated`).
 * Para voltar ao comportamento anterior, remova a variavel.
 */
const WEB_VERSION_PADRAO = '2.3000.1051464192';
const WEB_VERSION_PEDIDA = (process.env.WEBJS_WEB_VERSION || '').trim();
const WEB_VERSION = WEB_VERSION_PEDIDA.toLowerCase() === 'live' ? null : (WEB_VERSION_PEDIDA || WEB_VERSION_PADRAO);
const WEB_CACHE_DIR = path.join(DATA_DIR, '.wwebjs_cache');
const WEB_CACHE_FILE = WEB_VERSION ? path.join(WEB_CACHE_DIR, `${WEB_VERSION}.html`) : null;
const OPCOES_DE_VERSAO_WEB = WEB_VERSION
  ? { webVersion: WEB_VERSION, webVersionCache: { type: 'local', path: WEB_CACHE_DIR } }
  : { webVersionCache: { type: 'none' } };
const LOCAL_ENV = path.resolve(ROOT, '../../apps/api/.env');
let localEnv = {};
try {
  const conteudo = await readFile(LOCAL_ENV, 'utf8');
  localEnv = Object.fromEntries(conteudo.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*(WPP_CONNECT_WEBHOOK_SECRET|WEBJS_LOCAL_TOKEN|WEBJS_INBOUND_WEBHOOK_URL|PORT|WEB_ORIGIN|TRANSCRICAO_LOCAL_URL|TRANSCRICAO_LOCAL_MODELO|LIGACAO_IA_OLLAMA_URL|LIGACAO_IA_OLLAMA_MODELO|OPORTUNIDADE_IA_OLLAMA_URL|OPORTUNIDADE_IA_OLLAMA_MODELO)\s*=\s*(.*)\s*$/);
    if (!match) return [];
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2').trim();
    return [[match[1], value]];
  }));
} catch { /* configuração pode ser injetada pelo processo */ }
const PLATFORM_TOKEN = process.env.WEBJS_LOCAL_TOKEN || localEnv.WEBJS_LOCAL_TOKEN || process.env.WPP_CONNECT_WEBHOOK_SECRET || localEnv.WPP_CONNECT_WEBHOOK_SECRET || '';
let webhookSecretPersistido = '';
try { webhookSecretPersistido = (await readFile(path.join(DATA_DIR, '.webhook-secret'), 'utf8')).trim(); } catch { /* configuracao pode vir do ambiente */ }
const WEBHOOK_SECRET = process.env.WPP_CONNECT_WEBHOOK_SECRET || localEnv.WPP_CONNECT_WEBHOOK_SECRET || webhookSecretPersistido;
const API_PORT = Number(process.env.API_PORT || localEnv.PORT || 3333);
const TRANSCRICAO_URL = process.env.TRANSCRICAO_LOCAL_URL || localEnv.TRANSCRICAO_LOCAL_URL || 'http://127.0.0.1:3334/v1/audio/transcriptions';
const TRANSCRICAO_MODELO = process.env.TRANSCRICAO_LOCAL_MODELO || localEnv.TRANSCRICAO_LOCAL_MODELO || 'base';
const OLLAMA_URL = process.env.LIGACAO_IA_OLLAMA_URL || localEnv.LIGACAO_IA_OLLAMA_URL || process.env.OPORTUNIDADE_IA_OLLAMA_URL || localEnv.OPORTUNIDADE_IA_OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODELO = process.env.LIGACAO_IA_OLLAMA_MODELO || localEnv.LIGACAO_IA_OLLAMA_MODELO || process.env.OPORTUNIDADE_IA_OLLAMA_MODELO || localEnv.OPORTUNIDADE_IA_OLLAMA_MODELO || 'qwen3:4b';
// O WhatsApp Web pode levar mais que 30s para carregar os módulos no servidor.
// Mantenha este limite acima de authTimeoutMs para não encerrar a sessão antes
// de a biblioteca concluir a injeção e emitir QR/ready.
const INICIALIZACAO_TIMEOUT_MS = Number(process.env.WEBJS_INITIALIZATION_TIMEOUT_MS || 180_000);
const AUTENTICACAO_PAGINA_TIMEOUT_MS = Number(process.env.WEBJS_AUTH_TIMEOUT_MS || 90_000);
// A primeira sincronizacao do historico do WhatsApp Web pode demorar mais que
// a emissao do QR. Nao encerre a sessao logo depois de o telefone autenticar.
const AUTENTICACAO_PRONTO_TIMEOUT_MS = Number(process.env.WEBJS_AUTH_READY_TIMEOUT_MS || 300_000);
const PULSO_PAGINA_INTERVALO_MS = Number(process.env.WEBJS_PAGE_PULSE_INTERVAL_MS || 10_000);
const PULSO_PAGINA_TIMEOUT_MS = Number(process.env.WEBJS_PAGE_PULSE_TIMEOUT_MS || 5_000);
const LIMPAR_LOCKS_DE_OUTRA_INSTANCIA = process.env.WEBJS_SINGLE_INSTANCE !== 'false';
const API_WEBHOOK = process.env.WEBJS_INBOUND_WEBHOOK_URL?.trim() || localEnv.WEBJS_INBOUND_WEBHOOK_URL || `http://127.0.0.1:${API_PORT}/api/webhooks/wppconnect`;

await mkdir(WEB_CACHE_DIR, { recursive: true });
if (WEB_CACHE_FILE) {
  try {
    await readFile(WEB_CACHE_FILE);
  } catch {
    await copyFile(path.join(ROOT, 'web-version-cache', `${WEB_VERSION}.html`), WEB_CACHE_FILE);
  }
}
console.info(`[whatsapp] versao do WhatsApp Web: ${WEB_VERSION || 'atual (live)'}`);

async function avisarEstadoNaPlataforma(sessao, estado, detalhe = null) {
  if (!WEBHOOK_SECRET) return;
  const endpoint = new URL(API_WEBHOOK);
  endpoint.searchParams.set('secret', WEBHOOK_SECRET);
  try {
    const resposta = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'session_status', session: sessao.nome, status: estado, detail: detalhe }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resposta.ok) console.warn(`[whatsapp:${sessao.nome}] API recusou atualizacao de estado; HTTP ${resposta.status}`);
  } catch (error) {
    console.warn(`[whatsapp:${sessao.nome}] API nao recebeu atualizacao de estado: ${error instanceof Error ? error.name : 'falha de rede'}`);
  }
}

const app = express();
const server = createServer(app);
const origemPermitida = (origem) => !origem || /^https?:\/\/(127\.0\.0\.1|localhost):5173$/.test(origem);
const wss = new WebSocketServer({
  server,
  path: '/audio',
  verifyClient: ({ origin, req }, done) => {
    const autorizado = HOST === '127.0.0.1' || req.headers.authorization === `Bearer ${PLATFORM_TOKEN}`;
    done(origemPermitida(origin) && autorizado, 403, 'Origem ou credencial nao autorizada');
  },
});
const sessoes = new Map();
const filaAnaliseGravacoes = new RecordingAnalysisQueue();
let encerrando = false;

function gravacaoPertenceASessao(nome, sessaoEsperada) {
  const resultado = /^sessao-([a-zA-Z0-9_-]{1,60})-chamada-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z(?:-(?:audio-completo|audio-remoto|microfone-atendente)\.wav)?$/.exec(nome);
  return resultado?.[1] === sessaoEsperada;
}

/** Registra no log se a pilha de chamadas do WhatsApp Web está ativa e o que o navegador enxerga de mídia. */
async function registrarDiagnosticoVoip(sessao, momento) {
  try {
    const page = sessao.client?.pupPage;
    if (!page) return;
    const estado = await page.evaluate(async () => {
      let pilha = 'indisponivel';
      try { pilha = window.require('WAWebVoipStackInterface').getVoipStackInterface() ? 'ativa' : 'nula'; } catch (e) { pilha = `erro: ${String(e?.message || e).slice(0, 80)}`; }
      let dispositivos = 'sem mediaDevices';
      try {
        const lista = navigator.mediaDevices ? await navigator.mediaDevices.enumerateDevices() : [];
        dispositivos = lista.length ? lista.map((d) => d.kind).join(',') : 'nenhum';
      } catch (e) { dispositivos = `erro: ${String(e?.message || e).slice(0, 80)}`; }
      return { pilha, dispositivos, sab: typeof SharedArrayBuffer, wasm: typeof WebAssembly, isolado: Boolean(window.crossOriginIsolated) };
    });
    console.info(`[whatsapp:${sessao.nome}] diagnostico VoIP (${momento}): pilha=${estado.pilha}; dispositivos=${estado.dispositivos}; SharedArrayBuffer=${estado.sab}; WebAssembly=${estado.wasm}; isolado=${estado.isolado}`);
  } catch (error) {
    console.warn(`[whatsapp:${sessao.nome}] diagnostico VoIP falhou (${momento}): ${String(error?.message || error).slice(0, 160)}`);
  }
}

function motivoLegivelDaQueda(reason) {
  const codigo = String(reason || '').trim().toUpperCase();
  if (codigo === 'CONFLICT') return 'Outra sessão do WhatsApp foi iniciada com este número.';
  if (codigo === 'UNPAIRED') return 'O telefone desvinculou esta sessão. Conecte novamente pelo QR.';
  if (codigo === 'TOS_BLOCK') return 'O WhatsApp encerrou a sessão por uma restrição da conta. Confira o aplicativo no celular.';
  if (codigo === 'LOGOUT') return 'A sessão foi encerrada no WhatsApp. Conecte novamente pelo QR.';
  return codigo ? `O WhatsApp encerrou a sessão (código: ${codigo}).` : 'O WhatsApp encerrou a sessão. Conecte novamente pelo QR.';
}

async function prepararPerfilChrome(profileDir, nomeSessao) {
  await mkdir(profileDir, { recursive: true });
  const lockPath = path.join(profileDir, 'SingletonLock');
  let lockTarget;
  try {
    const lockStat = await lstat(lockPath);
    if (!lockStat.isSymbolicLink()) {
      throw new Error(`O perfil WhatsApp da sessão ${nomeSessao} contém um SingletonLock que não é link simbólico; verifique o volume antes de removê-lo.`);
    }
    lockTarget = await readlink(lockPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }

  const owner = path.basename(lockTarget);
  const separator = owner.lastIndexOf('-');
  const ownerHost = separator > 0 ? owner.slice(0, separator) : '';
  const ownerPid = separator > 0 ? Number(owner.slice(separator + 1)) : NaN;
  if (ownerHost === hostname() && Number.isInteger(ownerPid) && ownerPid > 0) {
    try {
      process.kill(ownerPid, 0);
      throw new Error(`O perfil WhatsApp da sessão ${nomeSessao} ainda está aberto pelo processo Chromium ${ownerPid}.`);
    } catch (error) {
      if (error?.code !== 'ESRCH') throw error;
    }
  } else if (!LIMPAR_LOCKS_DE_OUTRA_INSTANCIA) {
    throw new Error(`O perfil WhatsApp da sessão ${nomeSessao} está bloqueado pela instância ${owner || 'desconhecida'}.`);
  }

  // A implantação é de instância única. Se o bloqueio veio de outro hostname,
  // ele pertence ao container anterior, já encerrado durante o deploy.
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try {
      await unlink(path.join(profileDir, name));
      console.info(`[whatsapp:${nomeSessao}] removido bloqueio Chromium obsoleto (${name})`);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

const MARCADOR_CONECTADO = '.plataforma-conectado';
const marcarPerfilConectado = (profileDir) => writeFile(path.join(profileDir, MARCADOR_CONECTADO), new Date().toISOString(), 'utf8').catch(() => {});

/**
 * Perfil que nunca chegou a conectar (sem o marcador gravado no `ready`) e travou
 * ao carregar o WhatsApp Web esta corrompido ou meio autenticado: sem apagar, toda
 * nova tentativa trava do mesmo jeito. Perfil que ja conectou alguma vez nunca e
 * apagado aqui — uma falha de rede nao pode deslogar um vendedor ativo.
 */
async function descartarPerfilNuncaConectado(profileDir, nomeSessao) {
  try {
    await stat(path.join(profileDir, MARCADOR_CONECTADO));
    return;
  } catch { /* sem marcador: nunca conectou */ }
  try {
    await rm(profileDir, { recursive: true, force: true });
    console.warn(`[whatsapp:${nomeSessao}] perfil que nunca conectou foi descartado para a proxima tentativa gerar QR limpo`);
  } catch (error) {
    console.error(`[whatsapp:${nomeSessao}] nao foi possivel descartar o perfil:`, error);
  }
}

function obterSessao(nome = 'teste-local') {
  const identificador = String(nome || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(identificador)) throw new Error('Identificador de sessão inválido.');
  let sessao = sessoes.get(identificador);
  if (!sessao) {
    sessao = {
      nome: identificador,
      client: null,
      starting: null,
      currentCall: null,
      callInfo: null,
      micStream: null,
      recordingChunks: [],
      micRecordingChunks: [],
      status: 'desconectado',
      latestQr: null,
      retryAfter: 0,
      lastError: null,
      ultimoErroDaPagina: null,
      progressoDeCarregamento: null,
      estadoWeb: null,
      estadoWebDesde: null,
      peers: new Set(),
    };
    sessoes.set(identificador, sessao);
  }
  return sessao;
}

// whatsapp-web.js/Puppeteer can emit transient unhandled rejections while
// WhatsApp Web navigates between its QR, pairing, and chat views. A rejection
// here has no reliable session identity; tearing down every client caused a
// successful phone-side QR scan to be immediately invalidated. Session health
// is handled by each client's auth_failure/disconnected/initialize events.
process.on('unhandledRejection', (reason) => {
  const detail = reason instanceof Error ? reason : new Error(String(reason));
  console.error('Rejeição assíncrona do cliente WhatsApp (sessão preservada):', detail);
});

app.use((req, res, next) => {
  const origem = req.headers.origin;
  if (origemPermitida(origem)) {
    if (origem) res.setHeader('Access-Control-Allow-Origin', origem);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(origemPermitida(origem) ? 204 : 403);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/api/recordings', (req, res, next) => {
  if (HOST === '127.0.0.1') return next();
  return autenticarPlataforma(req, res, next);
});
app.get('/api/status', (req, res) => {
  const sessao = obterSessao(req.query.session || 'teste-local');
  res.json({ status: sessao.status, call: sessao.currentCall ? { ...sessao.callInfo, from: sessao.callInfo?.telefone || sessao.currentCall.from, isVideo: sessao.currentCall.isVideo, fromMe: sessao.currentCall.fromMe } : null });
});
app.get('/api/recordings', async (req, res) => {
  const sessao = obterSessao(req.query.session || 'teste-local');
  await mkdir(RECORDINGS_DIR, { recursive: true });
  const files = await readdir(RECORDINGS_DIR);
  const items = await Promise.all(files.filter((f) => gravacaoPertenceASessao(f, sessao.nome) && f.endsWith('.wav')).map(async (name) => ({ name, bytes: (await stat(path.join(RECORDINGS_DIR, name))).size })));
  res.json(items);
});
app.get('/api/recordings/:name/audio', async (req, res) => {
  const name = String(req.params.name || '');
  const sessao = obterSessao(req.query.session || 'teste-local');
  if (!gravacaoPertenceASessao(name, sessao.nome) || !name.endsWith('.wav')) return res.status(404).json({ error: 'Gravação não encontrada nesta linha.' });
  try {
    res.type('audio/wav').send(await readFile(path.join(RECORDINGS_DIR, name)));
  } catch (error) {
    if (error?.code === 'ENOENT') return res.sendStatus(404);
    return res.status(500).json({ error: 'Não foi possível ler a gravação local.' });
  }
});
const FORMATO_RESUMO = {
  type: 'object',
  properties: {
    resumo: { type: 'string' },
    pontosPrincipais: { type: 'array', items: { type: 'string' } },
    proximasAcoes: { type: 'array', items: { type: 'string' } },
    sentimento: { type: 'string', enum: ['POSITIVO', 'NEUTRO', 'NEGATIVO'] },
  },
  required: ['resumo', 'pontosPrincipais', 'proximasAcoes', 'sentimento'],
  additionalProperties: false,
};
const INSTRUCOES_RESUMO = 'Responda somente em português do Brasil. Você resume uma ligação de atendimento comercial entre um Cliente e um Atendente a partir da transcrição automática, que pode ter erros de reconhecimento. Regras: use SOMENTE o que está na transcrição; não invente nomes, números, produtos, datas ou valores; se um trecho for confuso, ignore-o em vez de interpretar; Nunca adivinhe nem corrija uma palavra duvidosa: não escreva "provavelmente", não coloque suposições entre parênteses e não troque uma palavra por outra parecida. Palavra que você não entendeu fica fora do resumo; se isso mudar o sentido, escreva apenas "trecho incompreensível". copie nomes e números exatamente como aparecem. O resumo tem de 2 a 4 frases objetivas sobre o que o cliente quer e o que foi combinado. proximasAcoes lista só compromissos ou pendências ditos na conversa, cada um curto e no imperativo, e fica vazia se não houver. sentimento é o do cliente.';

// Contexto de 8192 tokens: o texto vai em blocos de 6 mil caracteres (~1.800 tokens), que cabem com folga com o formato e a resposta, sem o Ollama
// truncar o início do texto. Descarregar o modelo logo após o resumo (keep_alive 0) devolve a memória ao Chromium e ao
// Whisper. Máquina menor pode reduzir por LIGACAO_IA_NUM_CTX.
const OLLAMA_NUM_CTX = Number(process.env.LIGACAO_IA_NUM_CTX) || 8192;
const OLLAMA_KEEP_ALIVE = process.env.LIGACAO_IA_KEEP_ALIVE?.trim() || '0';
const TENTATIVAS_RESUMO = 2;
const ESPERA_ENTRE_TENTATIVAS_MS = Number(process.env.LIGACAO_IA_ESPERA_TENTATIVA_MS) || 20_000;

async function chamarOllama(mensagens, timeoutMs = 240_000) {
  let ultimoErro;
  for (let tentativa = 1; tentativa <= TENTATIVAS_RESUMO; tentativa += 1) {
    try {
      const response = await fetch(new URL('/api/chat', OLLAMA_URL), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: OLLAMA_MODELO, stream: false, think: false, keep_alive: OLLAMA_KEEP_ALIVE, format: FORMATO_RESUMO, options: { temperature: 0, num_ctx: OLLAMA_NUM_CTX }, messages: mensagens }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`O resumo local respondeu HTTP ${response.status}.`);
      const envelope = await response.json();
      return JSON.parse(envelope.message?.content || '{}');
    } catch (error) {
      ultimoErro = error;
      console.warn(`[analise] resumo falhou (tentativa ${tentativa}/${TENTATIVAS_RESUMO}): ${String(error?.message || error).slice(0, 200)}`);
      if (tentativa < TENTATIVAS_RESUMO) await new Promise((resolve) => setTimeout(resolve, ESPERA_ENTRE_TENTATIVAS_MS));
    }
  }
  throw ultimoErro;
}

/** Estado dos motores da análise de ligações: log de inicialização e rota /api/platform/saude-analise. */
async function verificarMotoresDeAnalise() {
  const saudeWhisper = new URL(TRANSCRICAO_URL);
  saudeWhisper.pathname = '/health';
  saudeWhisper.search = '';
  const estado = {
    whisper: { ok: false, endereco: saudeWhisper.origin, modelo: TRANSCRICAO_MODELO },
    ollama: { ok: false, endereco: OLLAMA_URL, modelo: OLLAMA_MODELO, modeloInstalado: false },
  };
  try {
    estado.whisper.ok = (await fetch(saudeWhisper, { signal: AbortSignal.timeout(4_000) })).ok;
  } catch { /* serviço fora do ar: ok continua false */ }
  try {
    const resposta = await fetch(new URL('/api/tags', OLLAMA_URL), { signal: AbortSignal.timeout(4_000) });
    if (resposta.ok) {
      const dados = await resposta.json();
      estado.ollama.ok = true;
      estado.ollama.modeloInstalado = (dados.models || []).some((m) => m.name === OLLAMA_MODELO || m.model === OLLAMA_MODELO);
    }
  } catch { /* Ollama inacessível: ok continua false */ }
  return estado;
}

function registrarSaudeDaAnalise(estado) {
  if (estado.whisper.ok) console.info(`[analise] Whisper ok (${estado.whisper.endereco}, modelo ${estado.whisper.modelo})`);
  else console.warn(`[analise] ATENCAO: Whisper nao respondeu em ${estado.whisper.endereco}. Ligacoes ficam sem transcricao.`);
  if (!estado.ollama.ok) console.warn(`[analise] ATENCAO: Ollama nao respondeu em ${estado.ollama.endereco}. A transcricao sera salva, mas o resumo das ligacoes nao sera gerado. Defina LIGACAO_IA_OLLAMA_URL.`);
  else if (!estado.ollama.modeloInstalado) console.warn(`[analise] ATENCAO: Ollama ok, mas o modelo ${estado.ollama.modelo} nao esta instalado. Rode: ollama pull ${estado.ollama.modelo}`);
  else console.info(`[analise] Ollama ok (${estado.ollama.endereco}, modelo ${estado.ollama.modelo})`);
}

/** Resume o diálogo. Conversa grande é resumida por partes e depois unificada, para caber no contexto do modelo. */
// Numeros de 3+ digitos que o resumo cita e a fala NAO tem (ex.: "18000" virando "1800").
// Compara numeros inteiros, nao trechos: "1800" e substring de "18000". "30 dias" pode vir de "trinta dias": so 3+ digitos.
function numerosForaDaFala(resumo, dialogo) {
  const limpo = (t) => t.replace(/[.,]/g, '');
  const naFala = new Set((dialogo.match(/[0-9][0-9.,]*[0-9]|[0-9]/g) || []).map(limpo));
  const citados = (resumo.match(/[0-9][0-9.,]*[0-9]/g) || []).map(limpo).filter((n) => n.length >= 3);
  return [...new Set(citados)].filter((n) => !naFala.has(n));
}
const textoDoResumo = (a) => `${a?.resumo || ''} ${(a?.proximasAcoes || []).join(' ')}`;

/** Resume e confere os numeros: repete uma vez se algum nao existir na fala e, persistindo, avisa no proprio resumo. */
async function resumirComConferencia(dialogo) {
  let analise = await resumirDialogo(dialogo);
  let suspeitos = numerosForaDaFala(textoDoResumo(analise), dialogo);
  if (!suspeitos.length) return analise;
  try {
    const aviso = `Atenção: o resumo anterior citou os números ${suspeitos.join(', ')}, que NÃO estão na transcrição. Refaça copiando os números exatamente como aparecem; se não tiver certeza de um número, não o cite.`;
    analise = await resumirDialogo(dialogo, aviso);
  } catch { /* mantem o primeiro resumo e avisa abaixo */ }
  suspeitos = numerosForaDaFala(textoDoResumo(analise), dialogo);
  if (suspeitos.length) analise.resumo = `${analise.resumo || ''} [Conferir no áudio: o número ${suspeitos.join(', ')} citado neste resumo não aparece na transcrição.]`.trim();
  return analise;
}

async function resumirDialogo(dialogo, aviso = '') {
  const instrucoes = aviso ? `${INSTRUCOES_RESUMO} ${aviso}` : INSTRUCOES_RESUMO;
  const blocos = dividirTexto(dialogo, 6000); // ~1.700 tokens: cabe com instruções e resposta em 4096
  if (blocos.length === 1) {
    return chamarOllama([{ role: 'system', content: instrucoes }, { role: 'user', content: `Transcrição da ligação:\n\n${blocos[0]}` }]);
  }
  const anotacoes = [];
  for (const [i, bloco] of blocos.entries()) {
    const parcial = await chamarOllama([
      { role: 'system', content: `${instrucoes} Esta é a parte ${i + 1} de ${blocos.length} da mesma ligação; resuma apenas esta parte.` },
      { role: 'user', content: `Parte ${i + 1} da transcrição:\n\n${bloco}` },
    ]);
    anotacoes.push(`Parte ${i + 1}: ${parcial.resumo || ''}\nPontos: ${(parcial.pontosPrincipais || []).join('; ')}\nPendências: ${(parcial.proximasAcoes || []).join('; ')}\nSentimento do cliente: ${parcial.sentimento || 'NEUTRO'}`);
  }
  return chamarOllama([
    { role: 'system', content: `${instrucoes} Você recebe anotações de partes consecutivas da mesma ligação. Una em um único resumo, sem repetir, e junte as pendências sem duplicar.` },
    { role: 'user', content: anotacoes.join('\n\n') },
  ]);
}

/** Transcreve uma faixa em trechos de até 4 min, ignorando silêncio. Devolve a parte e as falas com tempo. */
async function transcreverFaixa(nome, quem) {
  let audio;
  try { audio = await readFile(path.join(RECORDINGS_DIR, nome)); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
  const pcm = audio.subarray(44);
  const falas = [];
  const alternativas = [];
  let idioma = null; let somaLogprob = 0; let pesoLogprob = 0; let semFala = 0; let somaSemFala = 0; let pesoSemFala = 0;
  for (const [ini, fim] of dividirEmTrechos(pcm)) {
    const trecho = pcm.subarray(ini, fim);
    // Trecho quase mudo: o Whisper inventa texto ("domingo, segunda, terça..."). Não envia.
    if (trecho.length < BYTES_POR_SEGUNDO || fracaoAtiva(trecho) < 0.02) continue;
    const form = new FormData();
    form.append('model', TRANSCRICAO_MODELO);
    form.append('language', process.env.TRANSCRICAO_IDIOMA || 'pt'); // sem isso o Whisper detecta o idioma errado em trechos curtos
    form.append('file', new Blob([new Uint8Array(montarWav(trecho))], { type: 'audio/wav' }), nome);
    let response;
    try {
      response = await fetch(TRANSCRICAO_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(300_000) });
    } catch {
      const error = new Error('Transcrição local indisponível. Inicie o serviço Whisper e tente novamente.');
      error.statusCode = 503;
      throw error;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !String(payload.text || '').trim()) {
      const motivo = String(payload.detail || payload.error || '');
      if (/no speech detected|sem fala|nenhuma fala/i.test(motivo)) continue;
      const error = new Error(motivo || 'Transcription failed.');
      error.statusCode = response.status || 502;
      throw error;
    }
    const deslocamento = ini / BYTES_POR_SEGUNDO;
    const segmentos = Array.isArray(payload.segments) && payload.segments.length
      ? payload.segments
      : [{ start: 0, end: (fim - ini) / BYTES_POR_SEGUNDO, text: String(payload.text) }];
    for (const segmento of segmentos) falas.push({ quem, inicio: deslocamento + Number(segmento.start || 0), fim: deslocamento + Number(segmento.end || 0), texto: String(segmento.text || '') });
    if (payload.avgLogprob != null) { somaLogprob += payload.avgLogprob * trecho.length; pesoLogprob += trecho.length; }
    semFala = Math.max(semFala, payload.noSpeechProb ?? 0);
    somaSemFala += (payload.noSpeechMedia ?? payload.noSpeechProb ?? 0) * trecho.length; pesoSemFala += trecho.length;
    idioma ||= payload.language || null;
    if (Array.isArray(payload.alternatives)) alternativas.push(...payload.alternatives);
  }
  if (!falas.length) return null;
  const parte = {
    speaker: quem, text: falas.map((f) => f.texto.trim()).join(' ').trim(), file: nome, language: idioma,
    avgLogprob: pesoLogprob ? somaLogprob / pesoLogprob : null, noSpeechProb: semFala,
    noSpeechMedia: pesoSemFala ? somaSemFala / pesoSemFala : null, alternatives: alternativas,
  };
  return { parte, falas };
}

async function analisarGravacao(base) {
  const analysisPath = path.join(RECORDINGS_DIR, `${base}.analysis.json`);
  try {
    const cached = JSON.parse(await readFile(analysisPath, 'utf8'));
    if (cached.analysisVersion === 2 && String(cached.resumo || '').trim() && cached.confiancaTranscricao !== 'BAIXA') return cached; // BAIXA nao fica em cache: tentar de novo refaz
  } catch { /* ainda não existe análise salva */ }

  const parts = [];
  const todasAsFalas = [];
  for (const [nome, quem] of [[`${base}-audio-remoto.wav`, 'Cliente'], [`${base}-microfone-atendente.wav`, 'Atendente']]) {
    const faixa = await transcreverFaixa(nome, quem);
    if (!faixa) continue;
    parts.push(faixa.parte);
    todasAsFalas.push(...faixa.falas);
  }
  if (!parts.length) {
    const name = `${base}-audio-completo.wav`;
    try {
      const audio = await readFile(path.join(RECORDINGS_DIR, name));
      const form = new FormData();
      form.append('model', TRANSCRICAO_MODELO);
      form.append('language', process.env.TRANSCRICAO_IDIOMA || 'pt');
      form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), name);
      const response = await fetch(TRANSCRICAO_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(300_000) });
      const payload = await response.json().catch(() => ({}));
      const texto = String(payload.text || '').trim();
      if (response.ok && texto) parts.push({ speaker: 'Conversa', text: texto, file: name, language: payload.language || null, avgLogprob: payload.avgLogprob ?? null, noSpeechProb: payload.noSpeechProb ?? null, alternatives: Array.isArray(payload.alternatives) ? payload.alternatives : [] });
    } catch { /* keep the audio even if transcription is unavailable */ }
  }
  if (!parts.length) {
    const result = {
      analysisVersion: 2, base, transcript: '', transcriptOriginal: '', parts: [], transcricaoPt: '',
      confiancaTranscricao: 'BAIXA', trechosIncertos: [], correcoesAplicadas: [],
      resumo: 'N\u00e3o foi poss\u00edvel identificar fala nesta grava\u00e7\u00e3o. O \u00e1udio foi salvo; escute-o antes de registrar qualquer conclus\u00e3o.',
      pontosPrincipais: [], proximasAcoes: [], sentimento: null,
      analyzedAt: new Date().toISOString(), engine: 'Whisper local \u2014 sem fala identific\u00e1vel',
    };
    await writeFile(analysisPath, JSON.stringify(result, null, 2), 'utf8');
    return result;
  }

  // A transcrição oficial é o texto do Whisper em ordem cronológica. O modelo de linguagem só resume: nunca reescreve a conversa.
  const transcript = todasAsFalas.length ? juntarFalas(todasAsFalas) : parts.map((part) => `${part.speaker}: ${part.text}`).join('\n\n');
  const palavras = contarPalavras(transcript);
  const confiancaTranscricao = estimarConfianca(parts, palavras);
  let analysis;
  if (palavras < 12) {
    // Pouca fala: resumir seria inventar.
    analysis = { resumo: 'N\u00e3o foi poss\u00edvel gerar um resumo confi\u00e1vel a partir do trecho de fala reconhecido. Consulte o \u00e1udio e a transcri\u00e7\u00e3o antes de registrar conclus\u00f5es.', pontosPrincipais: [], proximasAcoes: [], sentimento: null };
  } else {
    try {
      analysis = await resumirComConferencia(transcript);
    } catch {
      analysis = { resumo: 'A transcri\u00e7\u00e3o foi salva, mas o resumo n\u00e3o ficou dispon\u00edvel. Confira o \u00e1udio antes de tirar conclus\u00f5es.', pontosPrincipais: [], proximasAcoes: [], sentimento: null };
    }
  }
  if (!String(analysis.resumo || '').trim()) {
    analysis.resumo = 'N\u00e3o foi poss\u00edvel gerar um resumo confi\u00e1vel a partir do trecho de fala reconhecido. Consulte o \u00e1udio e a transcri\u00e7\u00e3o antes de registrar conclus\u00f5es.';
  }
  const result = {
    analysisVersion: 2, base, transcript, transcriptOriginal: transcript, transcricaoPt: transcript, parts,
    trechosIncertos: [], correcoesAplicadas: [], ...analysis, confiancaTranscricao,
    analyzedAt: new Date().toISOString(), engine: `Whisper + resumo Ollama ${OLLAMA_MODELO} · confiança estimada ${confiancaTranscricao}`,
  };
  await writeFile(analysisPath, JSON.stringify(result, null, 2), 'utf8');
  return result;
}

app.post('/api/recordings/:base/analyze', async (req, res) => {
  const base = String(req.params.base || '');
  if (!/^sessao-[a-zA-Z0-9_-]{1,60}-chamada-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z$/.test(base)) return res.status(400).json({ error: 'Identificador de gravação inválido.' });
  try {
    const resultado = await filaAnaliseGravacoes.run(
      base,
      () => [...sessoes.values()].some((sessao) => Boolean(sessao.currentCall)),
      () => analisarGravacao(base),
    );
    res.json(resultado);
  } catch (error) {
    res.status(error?.statusCode || 500).json({ error: error?.message || 'Não foi possível analisar a gravação.' });
  }
});
async function iniciarCliente(nomeSessao = 'teste-local') {
  if (encerrando) return { ok: false, status: 'encerrando', error: 'O conector está reiniciando. Atualize a página em alguns segundos.' };
  const sessao = obterSessao(nomeSessao);
  if (sessao.retryAfter > Date.now()) return { ok: false, status: sessao.status, error: sessao.lastError };
  if (sessao.client) return { ok: true, status: sessao.status };
  if (sessao.starting) return sessao.starting;
  const inicializacao = (async () => {
    sessao.status = 'conectando';
    sessao.lastError = null;
    broadcast(sessao, { type: 'status', data: sessao.status });
    console.info(`[whatsapp:${sessao.nome}] inicializacao iniciada`);
    await mkdir(AUTH_DIR, { recursive: true });
    const clientId = sessao.nome === 'teste-local' ? 'teste-local' : `linha-${sessao.nome}`;
    const profileDir = path.join(AUTH_DIR, `session-${clientId}`);
    await prepararPerfilChrome(profileDir, sessao.nome);
    const client = new Client({
      authStrategy: new LocalAuth({ clientId, dataPath: AUTH_DIR }),
      ...OPCOES_DE_VERSAO_WEB,
      authTimeoutMs: AUTENTICACAO_PAGINA_TIMEOUT_MS,
      // Em container não há placa de áudio nem câmera: sem dispositivos de mídia falsos o WhatsApp Web não liga a pilha
      // de chamadas (getVoipStackInterface() devolve nulo e nem ligar nem atender funciona). O áudio real da chamada
      // não passa por aqui: o conector injeta o próprio fluxo (setupCallMediaStream).
      puppeteer: { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
    });
    const thisClient = client;
    sessao.client = client;
    let diagnosticosDaPaginaInstalados = false;
    let intervaloPulsoPagina = null;
    let pulsoPaginaEmCurso = null;
    let encerramentoSolicitado = null;
    let ultimoPulsoPagina = 'ainda não executado';
    const pararPulsoPagina = () => {
      if (intervaloPulsoPagina) clearInterval(intervaloPulsoPagina);
      intervaloPulsoPagina = null;
    };
    const instalarDiagnosticosDaPagina = () => {
      const page = client.pupPage;
      if (!page || diagnosticosDaPaginaInstalados) return;
      diagnosticosDaPaginaInstalados = true;
      page.on('pageerror', (error) => {
        const detalhe = `${error?.name || 'Erro'}: ${String(error?.message || error).slice(0, 500)}`;
        sessao.ultimoErroDaPagina = detalhe;
        console.error(`[whatsapp:${sessao.nome}] erro JavaScript na página: ${detalhe}`);
      });
      page.on('requestfailed', (request) => {
        const url = new URL(request.url());
        const erro = request.failure()?.errorText || 'falha sem detalhe';
        const detalhe = `${url.hostname}${url.pathname} (${erro})`.slice(0, 500);
        sessao.ultimoErroDaPagina = `Requisição falhou: ${detalhe}`;
        console.warn(`[whatsapp:${sessao.nome}] requisição da página falhou: ${detalhe}`);
      });
      const registrarQuedaDaPagina = (detalheTecnico, motivoLegivel) => {
        console.error(`[whatsapp:${sessao.nome}] Chromium informou queda da página: ${detalheTecnico}`);
        if (sessao.client !== thisClient || sessao.status !== 'conectado' || encerramentoSolicitado) return;
        encerramentoSolicitado = 'queda inesperada da página';
        sessao.status = 'desconectado';
        sessao.lastError = motivoLegivel;
        sessao.retryAfter = Date.now() + 60_000;
        sessao.latestQr = null;
        sessao.client = null;
        encerrarChamadaPendente(sessao);
        broadcast(sessao, { type: 'status', data: sessao.status });
        void avisarEstadoNaPlataforma(sessao, 'disconnected', motivoLegivel);
        void thisClient.destroy().catch(() => {});
      };
      page.on('error', (error) => registrarQuedaDaPagina(
        String(error?.message || error).slice(0, 300),
        'O WhatsApp Web travou e a sessão foi interrompida. Tente conectar novamente pelo QR.',
      ));
      page.on('close', () => {
        console.warn(`[whatsapp:${sessao.nome}] página do WhatsApp Web fechada; estado=${sessao.status}; encerramento=${encerramentoSolicitado || 'não solicitado'}`);
        registrarQuedaDaPagina('page.close', 'A página do WhatsApp Web fechou inesperadamente. Conecte novamente pelo QR.');
      });
      client.pupBrowser?.on('disconnected', () => {
        console.warn(`[whatsapp:${sessao.nome}] Chromium desconectado; estado=${sessao.status}; encerramento=${encerramentoSolicitado || 'não solicitado'}`);
        registrarQuedaDaPagina('browser.disconnected', 'O navegador do WhatsApp foi encerrado inesperadamente. Conecte novamente pelo QR.');
      });
    };
    const sondarPagina = () => {
      if (sessao.client !== thisClient || sessao.status === 'conectado') return;
      const page = thisClient.pupPage;
      if (!page) {
        ultimoPulsoPagina = 'página indisponível';
        console.warn(`[whatsapp:${sessao.nome}] pulso da página indisponível; Chromium ainda não expôs a aba`);
        return;
      }
      if (pulsoPaginaEmCurso) {
        const decorrido = Date.now() - pulsoPaginaEmCurso.iniciadoEm;
        if (decorrido >= PULSO_PAGINA_TIMEOUT_MS && Date.now() - pulsoPaginaEmCurso.ultimoAvisoEm >= PULSO_PAGINA_INTERVALO_MS) {
          pulsoPaginaEmCurso.ultimoAvisoEm = Date.now();
          ultimoPulsoPagina = `sem resposta há ${decorrido}ms`;
          console.warn(`[whatsapp:${sessao.nome}] pulso da página continua sem resposta há ${decorrido}ms; nenhum novo evaluate será enfileirado`);
        }
        return;
      }

      const pulso = { iniciadoEm: Date.now(), ultimoAvisoEm: 0 };
      pulsoPaginaEmCurso = pulso;
      const avaliacao = Promise.resolve().then(() => page.evaluate(() => {
        const possuiModulo = (nome) => {
          try { return typeof window.require === 'function' && Boolean(window.require(nome)); }
          catch { return false; }
        };
        return {
          version: typeof window.Debug?.VERSION === 'string' ? window.Debug.VERSION : null,
          readyState: document.readyState,
          wwebjs: typeof window.WWebJS !== 'undefined',
          connModel: possuiModulo('WAWebConnModel'),
          meUser: possuiModulo('WAWebUserPrefsMeUser'),
        };
      }));
      const timeout = setTimeout(() => {
        if (pulsoPaginaEmCurso !== pulso) return;
        pulso.ultimoAvisoEm = Date.now();
        ultimoPulsoPagina = `sem resposta após ${PULSO_PAGINA_TIMEOUT_MS}ms`;
        console.warn(`[whatsapp:${sessao.nome}] pulso da página sem resposta após ${PULSO_PAGINA_TIMEOUT_MS}ms`);
      }, PULSO_PAGINA_TIMEOUT_MS);
      timeout.unref?.();
      Promise.resolve(avaliacao)
        .then((resultado) => {
          if (sessao.client !== thisClient || pulsoPaginaEmCurso !== pulso) return;
          const duracao = Date.now() - pulso.iniciadoEm;
          ultimoPulsoPagina = `respondeu em ${duracao}ms`;
          console.info(`[whatsapp:${sessao.nome}] pulso da página: respondeu em ${duracao}ms; versão=${resultado.version || 'desconhecida'}; readyState=${resultado.readyState}; WWebJS=${resultado.wwebjs}; WAWebConnModel=${resultado.connModel}; WAWebUserPrefsMeUser=${resultado.meUser}`);
        })
        .catch((error) => {
          if (sessao.client !== thisClient || pulsoPaginaEmCurso !== pulso) return;
          const tipo = String(error?.name || 'erro').slice(0, 80);
          ultimoPulsoPagina = `avaliação falhou (${tipo})`;
          console.warn(`[whatsapp:${sessao.nome}] pulso da página falhou; tipo=${tipo}`);
        })
        .finally(() => {
          clearTimeout(timeout);
          if (pulsoPaginaEmCurso === pulso) pulsoPaginaEmCurso = null;
        });
    };
    const iniciarPulsoPagina = () => {
      if (intervaloPulsoPagina) return;
      sondarPagina();
      intervaloPulsoPagina = setInterval(sondarPagina, PULSO_PAGINA_INTERVALO_MS);
      intervaloPulsoPagina.unref?.();
    };
    let timeoutInicializacao;
    const limparTimeout = () => {
      if (timeoutInicializacao) clearTimeout(timeoutInicializacao);
      timeoutInicializacao = null;
    };
    const aguardarProximoEstado = (estado, timeoutMs = INICIALIZACAO_TIMEOUT_MS) => {
      limparTimeout();
      timeoutInicializacao = setTimeout(() => {
        if (sessao.client !== thisClient || sessao.status === 'conectado') return;
        encerramentoSolicitado = `timeout ${estado}`;
        pararPulsoPagina();
        const diagnostico = [
          sessao.estadoWeb ? `estado=${sessao.estadoWeb}` : null,
          sessao.progressoDeCarregamento != null ? `carregamento=${sessao.progressoDeCarregamento}%` : null,
          sessao.ultimoErroDaPagina ? `último erro da página=${sessao.ultimoErroDaPagina}` : null,
          `pulso=${ultimoPulsoPagina}`,
        ].filter(Boolean).join('; ');
        const message = `Tempo limite ao inicializar WhatsApp (${estado}); ${diagnostico || 'a página não informou erro ou estado adicional'}.`;
        console.error(`[whatsapp:${sessao.nome}] ${message}`);
        sessao.status = 'erro';
        sessao.lastError = message;
        sessao.retryAfter = Date.now() + 60_000;
        sessao.latestQr = null;
        broadcast(sessao, { type: 'error', data: message });
        void avisarEstadoNaPlataforma(sessao, 'failed', 'O WhatsApp Web não concluiu a conexão no tempo esperado. Tente conectar novamente pelo QR.');
        sessao.client = null;
        thisClient.destroy().catch((error) => console.error(`[whatsapp:${sessao.nome}] falha ao encerrar cliente apos timeout:`, error))
          .finally(() => descartarPerfilNuncaConectado(profileDir, sessao.nome));
      }, timeoutMs);
      timeoutInicializacao.unref?.();
    };
    aguardarProximoEstado('conectando');
    client.on('qr', async (qr) => {
      if (sessao.client !== thisClient) return;
      console.info(`[whatsapp:${sessao.nome}] QR emitido`);
      aguardarProximoEstado('leitura do QR');
      try {
        const imagemQr = await QRCode.toDataURL(qr);
        if (sessao.client !== thisClient) return;
        sessao.status = 'aguardando QR';
        sessao.latestQr = imagemQr;
        broadcast(sessao, { type: 'status', data: sessao.status });
        broadcast(sessao, { type: 'qr', data: sessao.latestQr });
      } catch (error) {
        console.error(`[whatsapp:${sessao.nome}] falha ao gerar imagem do QR:`, error);
      }
    });
    client.on('authenticated', () => {
      if (sessao.client !== thisClient) return;
      instalarDiagnosticosDaPagina();
      console.info(`[whatsapp:${sessao.nome}] telefone autenticado; aguardando WhatsApp Web pronto`);
      iniciarPulsoPagina();
      aguardarProximoEstado('finalizacao da autenticacao', AUTENTICACAO_PRONTO_TIMEOUT_MS);
      sessao.status = 'autenticado';
      broadcast(sessao, { type: 'status', data: sessao.status });
      void avisarEstadoNaPlataforma(sessao, 'connected');
    });
    client.on('ready', () => {
      if (sessao.client !== thisClient) return;
      limparTimeout();
      pararPulsoPagina();
      sessao.retryAfter = 0;
      sessao.lastError = null;
      sessao.ultimoErroDaPagina = null;
      sessao.progressoDeCarregamento = null;
      sessao.estadoWeb = null;
      sessao.estadoWebDesde = null;
      console.info(`[whatsapp:${sessao.nome}] sessao pronta`);
      setTimeout(() => { if (sessao.client === thisClient) void registrarDiagnosticoVoip(sessao, 'apos ficar pronta'); }, 30_000);
      sessao.status = 'conectado';
      sessao.latestQr = null;
      void marcarPerfilConectado(profileDir);
      broadcast(sessao, { type: 'status', data: sessao.status });
    });
    client.on('loading_screen', (percent, message) => {
      if (sessao.client !== thisClient) return;
      sessao.progressoDeCarregamento = Number.isFinite(percent) ? percent : null;
      console.info(`[whatsapp:${sessao.nome}] carregamento do WhatsApp Web: ${sessao.progressoDeCarregamento ?? 'desconhecido'}% (${String(message || 'sem descrição').slice(0, 80)})`);
    });
    client.on('change_state', (state) => {
      if (sessao.client !== thisClient) return;
      const estado = String(state || 'desconhecido');
      if (estado !== sessao.estadoWeb) sessao.estadoWebDesde = Date.now();
      sessao.estadoWeb = estado;
      console.info(`[whatsapp:${sessao.nome}] estado interno do WhatsApp Web: ${sessao.estadoWeb}`);
    });
    client.on('auth_failure', (message) => {
      if (sessao.client !== thisClient) return;
      limparTimeout();
      encerramentoSolicitado = 'falha de autenticação';
      pararPulsoPagina();
      const detail = String(message || 'falha sem detalhe informado');
      console.error(`[whatsapp:${sessao.nome}] falha de autenticacao: ${detail}`);
      sessao.status = 'falha de autenticacao';
      sessao.lastError = detail;
      sessao.retryAfter = Date.now() + 60_000;
      sessao.latestQr = null;
      broadcast(sessao, { type: 'error', data: detail });
      void avisarEstadoNaPlataforma(sessao, 'failed', 'Falha de autenticação do WhatsApp. Tente conectar novamente pelo QR.');
      sessao.client = null;
      thisClient.destroy().catch((error) => console.error(`[whatsapp:${sessao.nome}] falha ao fechar cliente nao autenticado:`, error));
    });
    client.on('disconnected', (reason) => {
      if (sessao.client !== thisClient) return;
      limparTimeout();
      encerramentoSolicitado = 'sessão desconectada';
      pararPulsoPagina();
      console.warn(`[whatsapp:${sessao.nome}] sessao desconectada: ${String(reason || 'motivo nao informado')}`);
      sessao.status = 'desconectado';
      sessao.lastError = String(reason || 'WhatsApp desconectado');
      sessao.retryAfter = Date.now() + 60_000;
      sessao.latestQr = null;
      encerrarChamadaPendente(sessao);
      broadcast(sessao, { type: 'status', data: `${sessao.status}: ${reason}` });
      void avisarEstadoNaPlataforma(sessao, 'disconnected', motivoLegivelDaQueda(reason));
      if (sessao.client === thisClient) sessao.client = null;
      thisClient.destroy().catch((error) => console.error(`[whatsapp:${sessao.nome}] falha ao fechar cliente WhatsApp:`, error));
    });
    client.on('message', (message) => {
      console.info(`[whatsapp:${sessao.nome}] WhatsApp Web sinalizou mensagem recebida; tipo=${message.type || 'desconhecido'}, texto=${Boolean(message.body?.trim())}`);
      broadcast(sessao, { type: 'message', data: { from: message.from, body: message.body, timestamp: message.timestamp, fromMe: false } });
      void entregarMensagemNaPlataforma(sessao, message, false);
    });
    client.on('message_create', (message) => {
      if (message.fromMe) {
        broadcast(sessao, { type: 'message', data: { from: message.to, body: message.body, timestamp: message.timestamp, fromMe: true } });
        void entregarMensagemNaPlataforma(sessao, message, true);
      }
    });
    client.on('call', async (call) => {
      sessao.currentCall = call;
      sessao.recordingChunks = [];
      sessao.micRecordingChunks = [];
      const iniciadoEm = new Date().toISOString();
      // O WhatsApp entrega o par da chamada como @lid (id interno). Resolve o telefone real.
      const parChamada = String(call.fromMe ? (call.to || '') : (call.from || ''));
      const telefoneResolvido = parChamada.endsWith('@lid') ? await telefoneDoRemetente(client, parChamada) : null;
      const telefone = call.fromMe && sessao.numeroDiscado ? sessao.numeroDiscado : (telefoneResolvido || parChamada.replace(/@(c\.us|lid)$/i, ''));
      sessao.callInfo = { callId: String(call.id?._serialized || call.id || randomUUID()), direcao: call.fromMe ? 'SAINTE' : 'ENTRANTE', telefone, iniciadoEm, atendidoEm: null, encerradoEm: null, status: 'CHAMANDO', encerrando: false };
      broadcast(sessao, { type: 'call', data: { ...sessao.callInfo, from: telefone, isVideo: call.isVideo, fromMe: call.fromMe, canHandleLocally: call.canHandleLocally } });
      call.on?.('end', async () => { await encerrarChamada(sessao, call); });
      if (!call.fromMe) {
        // Ninguém atendeu: após o tempo de toque do WhatsApp a chamada vira perdida mesmo sem o evento "end".
        if (sessao.timerToque) clearTimeout(sessao.timerToque);
        sessao.timerToque = setTimeout(() => {
          sessao.timerToque = null;
          if (sessao.currentCall === call && sessao.callInfo && !sessao.callInfo.atendidoEm && !sessao.callInfo.encerrando) {
            console.warn(`[whatsapp:${sessao.nome}] chamada recebida sem resposta; marcada como perdida`);
            void encerrarChamada(sessao, call);
          }
        }, Number(process.env.WEBJS_TEMPO_TOQUE_MS) || 60_000);
      }
    });
    client.initialize().catch((error) => {
      limparTimeout();
      console.error(`[whatsapp:${sessao.nome}] falha em initialize():`, error);
      if (sessao.client !== thisClient) return;
      sessao.status = 'erro';
      sessao.lastError = error instanceof Error ? error.message : String(error);
      sessao.retryAfter = Date.now() + 60_000;
      sessao.latestQr = null;
      broadcast(sessao, { type: 'error', data: sessao.lastError });
      void avisarEstadoNaPlataforma(sessao, 'failed', 'O conector não conseguiu iniciar a sessão do WhatsApp. Tente novamente pelo QR.');
      sessao.client = null;
      thisClient.destroy().catch((destroyError) => console.error(`[whatsapp:${sessao.nome}] falha ao encerrar inicializacao:`, destroyError))
        .finally(() => descartarPerfilNuncaConectado(profileDir, sessao.nome));
    });
    return { ok: true, status: sessao.status };
  })();
  sessao.starting = inicializacao;
  try { return await inicializacao; }
  catch (error) {
    sessao.status = 'erro';
    sessao.lastError = error instanceof Error ? error.message : String(error);
    sessao.retryAfter = Date.now() + 60_000;
    console.error(`[whatsapp:${sessao.nome}] falha ao preparar sessao:`, error);
    broadcast(sessao, { type: 'error', data: sessao.lastError });
    throw error;
  }
  finally { if (sessao.starting === inicializacao) sessao.starting = null; }
}
// Midia recebida (audio, foto, video, documento): o conector baixa e manda o binario
// em base64 no webhook. Falha ou tamanho acima do limite NAO impedem a mensagem:
// ela segue sem anexo e a plataforma registra o rotulo ("[audio recebido]").
const MIDIA_MAX_BYTES = Number(process.env.WEBJS_MEDIA_MAX_BYTES) || 10 * 1024 * 1024;
const MIDIA_TIMEOUT_MS = 25_000;
async function baixarMidiaDaMensagem(sessao, message) {
  if (!message.hasMedia) return null;
  try {
    const media = await Promise.race([
      message.downloadMedia(),
      new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error('tempo esgotado ao baixar a midia')), MIDIA_TIMEOUT_MS)),
    ]);
    if (!media?.data) return null;
    const bytes = Math.floor((media.data.length * 3) / 4);
    if (bytes > MIDIA_MAX_BYTES) {
      console.warn(`[whatsapp:${sessao.nome}] midia acima do limite (${Math.round(bytes / 1024 / 1024)} MB); enviada sem anexo; tipo=${message.type}`);
      return null;
    }
    console.info(`[whatsapp:${sessao.nome}] midia baixada; tipo=${message.type}, mimetype=${media.mimetype}, ${Math.round(bytes / 1024)} KB`);
    return { mimetype: media.mimetype || 'application/octet-stream', nome: media.filename || null, base64: media.data };
  } catch (error) {
    console.warn(`[whatsapp:${sessao.nome}] nao foi possivel baixar a midia; tipo=${message.type}:`, error instanceof Error ? error.message : error);
    return null;
  }
}
async function entregarMensagemNaPlataforma(sessao, message, fromMe) {
  if (!message?.id?._serialized) {
    console.warn(`[whatsapp:${sessao.nome}] evento de mensagem sem identificador; não encaminhado`);
    return;
  }
  if (!WEBHOOK_SECRET) {
    console.error(`[whatsapp:${sessao.nome}] recebimento indisponível: segredo do webhook não configurado`);
    return;
  }

  const endpoint = new URL(API_WEBHOOK);
  endpoint.searchParams.set('secret', WEBHOOK_SECRET);
  // Remetente `@lid` chega sem telefone; resolve o numero real para a API
  // ligar a conversa ao contato ja cadastrado (campo `telefoneContato`).
  // Em mensagem enviada pelo proprio dono (celular), o contato e o DESTINATARIO (`to`), nao o
  // remetente. Sem resolver o telefone dele, um chat `@lid` virava um cadastro novo, sem telefone,
  // duplicado do contato que ja existia.
  const telefoneContato = await telefoneDoRemetente(sessao.client, fromMe ? message.to : message.from);
  const payload = {
    event: 'onmessage', session: sessao.nome, id: message.id._serialized,
    from: message.from, chatId: message.from, to: message.to || null, body: message.body || '',
    fromMe, isGroupMsg: Boolean(message.from?.endsWith('@g.us')),
    type: message.type || 'chat', notifyName: message._data?.notifyName || null,
    telefoneContato,
  };
  // Midia tambem das mensagens que o dono enviou pelo celular (audio, foto...): a plataforma
  // as espelha no historico. O eco do que a propria plataforma enviou e descartado la pelo id.
  const midia = await baixarMidiaDaMensagem(sessao, message);
  if (midia) payload.midia = midia;
  console.info(`[whatsapp:${sessao.nome}] encaminhando evento; remetente=${message.from?.endsWith('@lid') ? 'lid' : 'telefone'}, telefoneResolvido=${Boolean(telefoneContato)}`);
  const tentativas = 3;

  for (let tentativa = 1; tentativa <= tentativas; tentativa += 1) {
    let resposta;
    let resultado = {};
    try {
      resposta = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(payload.midia ? 45_000 : 10_000),
      });
      resultado = await resposta.json().catch(() => ({}));
    } catch (error) {
      if (tentativa < tentativas) {
        await new Promise((resolve) => setTimeout(resolve, tentativa * 500));
        continue;
      }
      console.error(`[whatsapp:${sessao.nome}] webhook da plataforma inacessível após ${tentativas} tentativas:`, error instanceof Error ? error.message : error);
      return;
    }

    if (resposta.ok) {
      if (resultado?.ignorada === true) {
        console.warn(`[whatsapp:${sessao.nome}] API ignorou evento recebido; sessão=${sessao.nome}, tipo=${payload.type}, fromMe=${fromMe}, grupo=${payload.isGroupMsg}`);
      } else {
        console.info(`[whatsapp:${sessao.nome}] mensagem encaminhada à plataforma; HTTP ${resposta.status}, duplicada=${resultado?.duplicada === true}`);
      }
      return;
    }

    const codigo = typeof resultado?.error?.code === 'string' ? resultado.error.code : null;
    const temporario = resposta.status === 429 || resposta.status >= 500;
    if (temporario && tentativa < tentativas) {
      await new Promise((resolve) => setTimeout(resolve, tentativa * 500));
      continue;
    }
    console.error(`[whatsapp:${sessao.nome}] API recusou mensagem recebida; HTTP ${resposta.status}${codigo ? `, código=${codigo}` : ''}, tentativa=${tentativa}`);
    return;
  }
}

app.post('/api/connect', async (req, res) => {
  try { res.json(await iniciarCliente(String(req.body?.session || 'teste-local'))); }
  catch (error) { res.status(500).json({ error: error.message }); }
});
app.post('/api/send', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client || sessao.status !== 'conectado') return res.status(409).json({ error: 'Conecte a linha primeiro.' });
  const phone = String(req.body.phone || '').replace(/\D/g, '');
  const body = String(req.body.body || '').trim();
  if (!phone || !body) return res.status(400).json({ error: 'Informe o telefone com código do país e a mensagem.' });
  try { const sent = await sessao.client.sendMessage(`${phone}@c.us`, body); res.json({ ok: true, id: sent.id?._serialized }); }
  catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/call', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client || sessao.status !== 'conectado') return res.status(409).json({ error: 'Conecte a linha primeiro.' });
  const phone = String(req.body.phone || '').replace(/\D/g, '');
  if (!phone) return res.status(400).json({ error: 'Informe o telefone com código do país.' });
  try {
    // The experimental call implementation resolves the phone to its current
    // WhatsApp ID itself. Passing an explicit @c.us JID bypasses that lookup
    // and can fail with "No LID for user" on linked-device accounts.
    sessao.callInfo = null;
    sessao.recordingChunks = [];
    sessao.micRecordingChunks = [];
    sessao.numeroDiscado = phone;
    sessao.currentCall = await sessao.client.call(phone, { waitForAnswer: true, answerTimeout: 45000 });
    if (!sessao.currentCall?.id) {
      sessao.currentCall = null;
      void registrarDiagnosticoVoip(sessao, 'ligacao sem chamada ativa');
      return res.status(409).json({ error: 'O WhatsApp não retornou uma chamada ativa. Confira o número e tente novamente.' });
    }
    if (!sessao.callInfo) {
      const iniciadoEm = new Date().toISOString();
      sessao.callInfo = { callId: String(sessao.currentCall.id?._serialized || sessao.currentCall.id || randomUUID()), direcao: 'SAINTE', telefone: phone, iniciadoEm, atendidoEm: null, encerradoEm: null, status: 'CHAMANDO', encerrando: false };
      broadcast(sessao, { type: 'call', data: { ...sessao.callInfo, from: phone, fromMe: true } });
    }
    if (!(await sessao.currentCall.isConnected())) {
      await sessao.currentCall.end().catch(() => {});
      await encerrarChamada(sessao, sessao.currentCall);
      return res.status(408).json({ error: 'A outra pessoa não atendeu. A chamada não foi conectada.' });
    }
    marcarChamadaAtendida(sessao);
    broadcast(sessao, { type: 'call-connecting', data: { ...sessao.callInfo, from: phone } });
    await startRemoteAudio(sessao, sessao.currentCall);
    broadcast(sessao, { type: 'call-active', data: { ...sessao.callInfo, from: phone } });
    res.json({ ok: true, ...sessao.callInfo });
  }
  catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/call/:action', async (req, res) => {
  const sessao = obterSessao(req.body?.session || req.query.session || 'teste-local');
  if (!sessao.currentCall) return res.status(409).json({ error: 'Não há chamada ativa.' });
  try {
    if (req.params.action === 'accept') {
      const accepted = await sessao.currentCall.accept();
      if (accepted === false) return res.status(409).json({ error: 'O WhatsApp não aceitou a chamada.' });
      const connected = await waitUntilConnected(sessao.currentCall);
      if (!connected) return res.status(408).json({ error: 'A chamada não conectou após atender.' });
      marcarChamadaAtendida(sessao);
      broadcast(sessao, { type: 'call-connecting', data: { ...sessao.callInfo, from: sessao.callInfo?.telefone || sessao.currentCall.from } });
      await startRemoteAudio(sessao, sessao.currentCall);
      broadcast(sessao, { type: 'call-active', data: { ...sessao.callInfo, from: sessao.callInfo?.telefone || sessao.currentCall.from } });
    } else if (req.params.action === 'reject') await sessao.currentCall.reject();
    else if (req.params.action === 'hangup') await sessao.currentCall.end();
    else return res.status(404).json({ error: 'Ação desconhecida.' });
    if (req.params.action !== 'accept') await encerrarChamada(sessao, sessao.currentCall);
    res.json({ ok: true });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

function autenticarPlataforma(req, res, next) {
  const cabecalho = req.headers.authorization || '';
  if (!PLATFORM_TOKEN || cabecalho !== `Bearer ${PLATFORM_TOKEN}`) return res.status(401).json({ error: 'Acesso local não autorizado.' });
  next();
}
app.use('/api/platform', autenticarPlataforma);
app.get('/api/platform/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/platform/saude-analise', async (_req, res) => {
  res.json(await verificarMotoresDeAnalise());
});

app.get('/api/platform/status', (req, res) => {
  const sessao = obterSessao(req.query.session || 'teste-local');
  if (!sessao.client) {
    void iniciarCliente(sessao.nome).catch((error) => broadcast(sessao, { type: 'error', data: error.message }));
  }
  res.json({ status: sessao.status, error: sessao.lastError, connected: sessao.status === 'conectado', telefone: sessao.client?.info?.wid?.user || null, call: sessao.currentCall ? { ...sessao.callInfo, from: sessao.callInfo?.telefone || sessao.currentCall.from, isVideo: sessao.currentCall.isVideo, fromMe: sessao.currentCall.fromMe } : null });
});
app.get('/api/platform/avatar', async (req, res) => {
  const sessao = obterSessao(req.query.session || 'teste-local');
  // Com o WhatsApp Web fora do ar a busca so gera "sendIq called before startComms".
  if (semConexaoComWhatsapp(sessao)) return res.status(409).json({ error: 'A linha está sem conexão com o WhatsApp.' });
  const informado = String(req.query.numero || '').trim();
  if (!informado) return res.status(400).json({ error: 'Informe o telefone ou identificador do contato.' });
  try {
    let id;
    if (informado.toLowerCase().endsWith('@lid')) {
      id = informado;
    } else {
      const telefone = informado.replace(/@c\.us$|@s\.whatsapp\.net$/i, '').replace(/\D/g, '');
      if (!/^\d{10,15}$/.test(telefone)) return res.status(400).json({ error: 'Telefone inválido.' });
      const encontrado = await sessao.client.getNumberId(telefone);
      if (!encontrado?._serialized) return res.sendStatus(404);
      id = encontrado._serialized;
    }
    const contato = await sessao.client.getContactById(id);
    const url = await contato?.getProfilePicUrl?.();
    if (typeof url !== 'string' || !url) return res.sendStatus(404);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.json({ url });
  } catch (error) {
    // 404 fica so para "sem foto"; erro do WhatsApp Web e outra coisa e precisa
    // aparecer no log (antes virava 404 calado e nao dava para saber a causa).
    const final = informado.replace(/\D/g, '').slice(-4);
    console.warn(`[avatar] sessao=${sessao.nome} contato=...${final}: ${error?.message || error}`);
    return res.status(502).json({ error: 'Falha ao buscar a foto no WhatsApp Web.' });
  }
});
app.get('/api/platform/qr', async (req, res) => {
  const sessao = obterSessao(req.query.session || 'teste-local');
  try {
    await iniciarCliente(sessao.nome);
    res.json({ qr: sessao.status === 'conectado' ? null : sessao.latestQr || null, connected: sessao.status === 'conectado', status: sessao.status, motivo: sessao.latestQr || sessao.status === 'conectado' ? null : sessao.lastError || `Sessão ${sessao.status}` });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
// O 9o digito movel do Brasil varia entre contas (12 ou 13 digitos). Gera o numero
// digitado e a variante; quem liga tenta na ordem. NAO usar `getNumberId().user`:
// ele pode devolver um identificador interno (LID), que `client.call` recusa.
function candidatosParaLigar(digitado) {
  const candidatos = [digitado];
  if (digitado.startsWith('55')) {
    const ddd = digitado.slice(2, 4);
    const local = digitado.slice(4);
    if (local.length === 8) candidatos.push(`55${ddd}9${local}`);
    else if (local.length === 9 && local.startsWith('9')) candidatos.push(`55${ddd}${local.slice(1)}`);
  }
  return candidatos;
}
app.post('/api/platform/call', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client || sessao.status !== 'conectado') return res.status(409).json({ error: 'Conecte o WhatsApp pelo Atendimento primeiro.' });
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  if (!phone) return res.status(400).json({ error: 'Informe o telefone com código do país.' });
  try {
    const proprio = String(sessao.client.info?.wid?.user || '');
    const candidatos = candidatosParaLigar(phone);
    if (proprio && candidatos.includes(proprio)) {
      return res.status(400).json({ error: 'Esse é o número da própria linha conectada: o WhatsApp não permite ligar para si mesmo.' });
    }
    sessao.callInfo = null;
    sessao.recordingChunks = [];
    sessao.micRecordingChunks = [];
    sessao.currentCall = null;
    let ultimoErro = null;
    for (const numero of candidatos) {
      try {
        sessao.numeroDiscado = numero;
        sessao.currentCall = await sessao.client.call(numero, { waitForAnswer: true, answerTimeout: 45000 });
        if (numero !== phone) console.info(`[whatsapp:${sessao.nome}] ligacao feita com a variante do 9o digito; digitado ${phone.length} digitos, usado ${numero.length}`);
        break;
      } catch (erro) {
        ultimoErro = erro;
        // So troca de variante quando o WhatsApp diz que o numero nao existe; qualquer outro erro e real.
        if (!/not registered on WhatsApp/i.test(String(erro?.message || ''))) throw erro;
      }
    }
    if (!sessao.currentCall && ultimoErro) {
      console.warn(`[whatsapp:${sessao.nome}] ligacao recusada: numero nao esta no WhatsApp; tentados=${candidatos.map((n) => `${n.length}dig`).join(',')}`);
      return res.status(404).json({ error: 'Esse número não está registrado no WhatsApp. Confira o DDD e o 9º dígito.' });
    }
    if (!sessao.currentCall?.id) {
      sessao.currentCall = null;
      void registrarDiagnosticoVoip(sessao, 'ligacao sem chamada ativa');
      return res.status(409).json({ error: 'O WhatsApp não retornou uma chamada ativa. Confira o número e tente novamente.' });
    }
    if (!sessao.callInfo) {
      const iniciadoEm = new Date().toISOString();
      sessao.callInfo = { callId: String(sessao.currentCall.id?._serialized || sessao.currentCall.id || randomUUID()), direcao: 'SAINTE', telefone: phone, iniciadoEm, atendidoEm: null, encerradoEm: null, status: 'CHAMANDO', encerrando: false };
      broadcast(sessao, { type: 'call', data: { ...sessao.callInfo, from: phone, fromMe: true } });
    }
    if (!(await sessao.currentCall.isConnected())) {
      await sessao.currentCall.end().catch(() => {});
      await encerrarChamada(sessao, sessao.currentCall);
      return res.status(408).json({ error: 'A outra pessoa não atendeu. A chamada não foi conectada.' });
    }
    marcarChamadaAtendida(sessao);
    broadcast(sessao, { type: 'call-connecting', data: { ...sessao.callInfo, from: phone } });
    await startRemoteAudio(sessao, sessao.currentCall);
    broadcast(sessao, { type: 'call-active', data: { ...sessao.callInfo, from: phone } });
    res.json({ ok: true, ...sessao.callInfo });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/platform/call/:action', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.currentCall) return res.status(409).json({ error: 'Não há chamada ativa.' });
  try {
    if (req.params.action === 'accept') {
      const accepted = await sessao.currentCall.accept();
      if (accepted === false) return res.status(409).json({ error: 'O WhatsApp não aceitou a chamada.' });
      if (!(await waitUntilConnected(sessao.currentCall))) return res.status(408).json({ error: 'A chamada não conectou após atender.' });
      broadcast(sessao, { type: 'call-connecting', data: { from: sessao.callInfo?.telefone || sessao.currentCall.from } });
      await startRemoteAudio(sessao, sessao.currentCall);
      broadcast(sessao, { type: 'call-active', data: { ...sessao.callInfo, from: sessao.callInfo?.telefone || sessao.currentCall.from } });
    } else if (req.params.action === 'reject') await sessao.currentCall.reject();
    else if (req.params.action === 'hangup') await sessao.currentCall.end();
    else return res.status(404).json({ error: 'Ação desconhecida.' });
    if (req.params.action !== 'accept') await encerrarChamada(sessao, sessao.currentCall);
    res.json({ ok: true });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/platform/recordings/:base/analyze', async (req, res) => {
  const sessao = obterSessao(req.query.session || req.body?.session || '');
  const base = String(req.params.base || '');
  if (!gravacaoPertenceASessao(base, sessao.nome) || base.endsWith('.wav')) {
    return res.status(404).json({ error: 'Gravação não encontrada nesta linha.' });
  }
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/api/recordings/${encodeURIComponent(base)}/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${PLATFORM_TOKEN}` },
    });
    res.status(response.status).json(await response.json().catch(() => ({})));
  } catch { res.status(503).json({ error: 'Não foi possível iniciar a análise da gravação.' }); }
});
app.get('/api/platform/recordings/:name/audio', async (req, res) => {
  const sessao = obterSessao(req.query.session || '');
  const name = String(req.params.name || '');
  if (!gravacaoPertenceASessao(name, sessao.nome) || !name.endsWith('.wav')) {
    return res.status(404).json({ error: 'Gravação não encontrada nesta linha.' });
  }
  try { res.type('audio/wav').send(await readFile(path.join(RECORDINGS_DIR, name))); }
  catch (error) { if (error?.code === 'ENOENT') return res.sendStatus(404); res.status(500).json({ error: 'Não foi possível ler a gravação.' }); }
});
// Limites por etapa, sempre menores que o timeout da API (60 s em
// webjs-local.provider.ts), para o erro claro do conector chegar antes do
// "operation was aborted" da API. O limite NAO cancela a operacao dentro do
// WhatsApp Web: um envio que estourou o tempo ainda pode sair.
const LIMITE_RESOLVER_MS = 15_000;
const LIMITE_ENVIAR_MS = 30_000;
const LIMITE_TELEFONE_REMETENTE_MS = 5_000;
const TEMPO_RETENCAO_IDEMPOTENCIA_MS = 24 * 60 * 60_000;
const enviosIdempotentes = new Map();
const ARQUIVO_IDEMPOTENCIA = path.join(DATA_DIR, '.webjs-send-idempotency.json');
const telefonesPorLid = new WeakMap();

let gravacaoEnvios = Promise.resolve();
async function persistirEnviosIdempotentes() {
  const snapshot = [...enviosIdempotentes].map(([chave, envio]) => ({
    chave, fingerprint: envio.fingerprint, status: envio.status,
    expiraEm: envio.expiraEm, resultado: envio.resultado,
  }));
  const proxima = gravacaoEnvios.then(async () => {
    const temporario = `${ARQUIVO_IDEMPOTENCIA}.tmp`;
    await writeFile(temporario, JSON.stringify(snapshot), 'utf8');
    await rename(temporario, ARQUIVO_IDEMPOTENCIA);
  });
  gravacaoEnvios = proxima.catch(() => {});
  await proxima;
}

try {
  const salvos = JSON.parse(await readFile(ARQUIVO_IDEMPOTENCIA, 'utf8'));
  if (Array.isArray(salvos)) {
    for (const salvo of salvos) {
      if (!salvo || typeof salvo.chave !== 'string' || typeof salvo.fingerprint !== 'string' ||
          !['pending', 'completed', 'uncertain', 'failed'].includes(salvo.status) ||
          !Number.isFinite(salvo.expiraEm) || salvo.expiraEm <= Date.now()) continue;
      // Um pending após reinício pode ter sido entregue pelo WhatsApp. Bloqueie
      // o retry ambíguo em vez de mandar a mesma mensagem novamente.
      const status = salvo.status === 'pending' ? 'uncertain' : salvo.status;
      enviosIdempotentes.set(salvo.chave, {
        fingerprint: salvo.fingerprint, status, expiraEm: salvo.expiraEm,
        resultado: salvo.resultado ?? null, promessa: null,
      });
    }
  }
} catch { /* primeiro boot: ainda não existe registro de envios */ }

class EtapaExpirou extends Error {
  constructor(etapa, ms) {
    super(`O WhatsApp nao concluiu a etapa "${etapa}" em ${Math.round(ms / 1000)}s.`);
    this.etapa = etapa;
  }
}

function comTempoLimite(promessa, ms, etapa) {
  let timer;
  const limite = new Promise((_, rejeitar) => { timer = setTimeout(() => rejeitar(new EtapaExpirou(etapa, ms)), ms); });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));
}

function respostaDeFalhaNoEnvio(res, error) {
  if (error instanceof EtapaExpirou && error.etapa === 'enviar') {
    // Pode ter saido mesmo assim: o atendente precisa conferir antes de reenviar.
    return res.status(504).json({ error: `${error.message} A mensagem pode ter sido enviada; confira no WhatsApp antes de reenviar.` });
  }
  if (error instanceof EtapaExpirou) return res.status(504).json({ error: error.message });
  return res.status(400).json({ error: error.message });
}

function limparEnviosIdempotentes() {
  const agora = Date.now();
  for (const [chave, envio] of enviosIdempotentes) {
    if (envio.status !== 'pending' && envio.expiraEm <= agora) enviosIdempotentes.delete(chave);
  }
}

function fingerprintDoEnvio(sessao, numero, texto) {
  return createHash('sha256').update(`${sessao}\0${numero}\0${texto}`).digest('hex');
}

async function enviarTextoIdempotente(sessao, numero, texto, chaveIdempotencia) {
  if (!chaveIdempotencia) {
    const destino = await comTempoLimite(resolverDestinoWhatsapp(sessao.client, numero), LIMITE_RESOLVER_MS, 'resolver destinatario');
    const sent = await comTempoLimite(sessao.client.sendMessage(destino, texto), LIMITE_ENVIAR_MS, 'enviar');
    return { idExterno: sent.id?._serialized || null };
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(chaveIdempotencia)) {
    throw new Error('Chave de idempotencia invalida.');
  }

  limparEnviosIdempotentes();
  const chave = `${sessao.nome}:${chaveIdempotencia}`;
  const fingerprint = fingerprintDoEnvio(sessao.nome, numero, texto);
  let envio = enviosIdempotentes.get(chave);
  if (envio && envio.fingerprint !== fingerprint) {
    const erro = new Error('Esta chave de envio ja foi usada com outro destinatario ou texto.');
    erro.status = 409;
    throw erro;
  }
  if (envio?.status === 'completed') return envio.resultado;
  if (envio?.status === 'uncertain' || envio?.status === 'pending') {
    if (envio.status === 'uncertain') {
      const erro = new Error('O envio anterior pode ter sido concluido. Confira a conversa no WhatsApp antes de tentar novamente.');
      erro.status = 409;
      throw erro;
    }
    return envio.promessa;
  }

  envio = { fingerprint, status: 'pending', expiraEm: Date.now() + TEMPO_RETENCAO_IDEMPOTENCIA_MS, resultado: null, promessa: null };
  enviosIdempotentes.set(chave, envio);
  envio.promessa = (async () => {
    try {
      await persistirEnviosIdempotentes();
      const destino = await comTempoLimite(resolverDestinoWhatsapp(sessao.client, numero), LIMITE_RESOLVER_MS, 'resolver destinatario');
      const envioReal = Promise.resolve(sessao.client.sendMessage(destino, texto));
      // Mantem o resultado se a resposta HTTP expirar mas o WhatsApp Web concluir depois.
      envioReal.then((sent) => {
        envio.status = 'completed';
        envio.resultado = { idExterno: sent.id?._serialized || null };
        envio.expiraEm = Date.now() + TEMPO_RETENCAO_IDEMPOTENCIA_MS;
        void persistirEnviosIdempotentes().catch(() => console.error(`[whatsapp:${sessao.nome}] nao foi possivel persistir o resultado do envio idempotente`));
      }, () => {
        if (envio.status === 'uncertain') {
          envio.status = 'failed';
          void persistirEnviosIdempotentes().catch(() => {});
        }
      });
      const sent = await comTempoLimite(envioReal, LIMITE_ENVIAR_MS, 'enviar');
      envio.status = 'completed';
      envio.resultado = { idExterno: sent.id?._serialized || null };
      envio.expiraEm = Date.now() + TEMPO_RETENCAO_IDEMPOTENCIA_MS;
      await persistirEnviosIdempotentes();
      return envio.resultado;
    } catch (error) {
      let erroParaRetornar = error instanceof Error ? error : new Error(String(error));
      if (error instanceof EtapaExpirou && error.etapa === 'enviar') {
        envio.status = 'uncertain';
      } else if (envio.status === 'completed') {
        // O WhatsApp confirmou o envio, mas o registro persistente falhou.
        // Preserve a chave como ambígua; nunca permita que um retry envie de novo.
        envio.status = 'uncertain';
        erroParaRetornar = new Error('O envio pode ter sido concluído, mas não foi possível confirmar o registro. Confira a conversa antes de tentar novamente.');
        erroParaRetornar.status = 409;
      } else {
        envio.status = 'failed';
      }
      envio.expiraEm = Date.now() + TEMPO_RETENCAO_IDEMPOTENCIA_MS;
      await persistirEnviosIdempotentes().catch(() => {});
      throw erroParaRetornar;
    }
  })();
  try {
    return await envio.promessa;
  } catch (error) {
    if (envio.status === 'failed') {
      enviosIdempotentes.delete(chave);
      await persistirEnviosIdempotentes().catch(() => {});
    }
    throw error;
  }
}

async function resolverDestinoWhatsapp(client, identificador) {
  const informado = String(identificador || '').trim();
  if (!informado) throw new Error('Informe um numero de WhatsApp valido.');

  // Um `@lid` veio de uma mensagem recebida: a conversa ja existe no WhatsApp
  // Web com esse ID. Converter para telefone criaria uma conversa paralela.
  if (informado.endsWith('@lid')) return informado;

  const telefone = informado.replace(/@c\.us$|@s\.whatsapp\.net$/i, '').replace(/\D/g, '');
  if (!/^\d{8,15}$/.test(telefone)) {
    throw new Error('Informe um telefone com codigo do pais (55 + DDD + numero).');
  }
  // queryWidExists (dentro do getNumberId) confirma o numero e preenche o
  // mapa telefone -> LID; sem isso, findOrCreateLatestChat lanca "No LID for user".
  const id = await client.getNumberId(telefone);
  if (!id?._serialized) throw new Error('Este numero nao foi encontrado no WhatsApp. Confira o codigo do pais e o telefone.');
  // Prefere o LID: e por ele que as respostas do cliente chegam.
  const par = (await client.getContactLidAndPhone([id._serialized]).catch(() => []))[0];
  if (par?.lid) {
    let mapa = telefonesPorLid.get(client);
    if (!mapa) { mapa = new Map(); telefonesPorLid.set(client, mapa); }
    mapa.set(par.lid, telefone);
  }
  return par?.lid || id._serialized;
}

/** Telefone real (so digitos) de um remetente `@lid`, ou null. Nunca lanca. */
async function telefoneDoRemetente(client, remetente) {
  if (!client || !String(remetente || '').endsWith('@lid')) return null;
  try {
    const par = (await comTempoLimite(client.getContactLidAndPhone([remetente]), LIMITE_TELEFONE_REMETENTE_MS, 'telefone do remetente'))[0];
    const digitos = String(par?.pn || '').replace(/@c\.us$|@s\.whatsapp\.net$/i, '').replace(/\D/g, '');
    if (digitos) return digitos;
  } catch {
    // Usa o mapeamento obtido quando a plataforma iniciou conversa pelo telefone.
  }
  return telefonesPorLid.get(client)?.get(remetente) ?? null;
}

app.post('/api/platform/mensagens', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client || sessao.status !== 'conectado') return res.status(409).json({ error: 'Conecte o WhatsApp pelo Atendimento primeiro.' });
  const numero = String(req.body?.numero || '').trim();
  const texto = String(req.body?.texto || '').trim();
  const chaveIdempotencia = typeof req.body?.chaveIdempotencia === 'string' ? req.body.chaveIdempotencia.trim() : '';
  if (!numero || !texto) return res.status(400).json({ error: 'Informe o destinatário e a mensagem.' });
  const inicio = Date.now();
  console.info(`[whatsapp:${sessao.nome}] envio iniciado; identificador=${numero.endsWith('@lid') ? 'lid' : numero.includes('@') ? 'jid' : 'telefone'}`);
  try {
    const resultado = await enviarTextoIdempotente(sessao, numero, texto, chaveIdempotencia);
    console.info(`[whatsapp:${sessao.nome}] mensagem enviada em ${Date.now() - inicio}ms`);
    res.json(resultado);
  }
  catch (error) {
    console.warn(`[whatsapp:${sessao.nome}] falha no envio apos ${Date.now() - inicio}ms${error instanceof EtapaExpirou ? `; etapa=${error.etapa}` : ''}: ${error.message}`);
    if (Number.isInteger(error.status)) res.status(error.status).json({ error: error.message });
    else respostaDeFalhaNoEnvio(res, error);
  }
});
function recusaDeFormatoDoWhatsapp(erro) {
  if (erro instanceof EtapaExpirou) return false;
  const texto = String(erro?.message || '').trim();
  return texto.length <= 3 || /m[ií]dia|media|mime|format|unsupported|invalid/i.test(texto);
}
app.post('/api/platform/arquivos', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client || sessao.status !== 'conectado') return res.status(409).json({ error: 'Conecte o WhatsApp pelo Atendimento primeiro.' });
  try {
    const numero = String(req.body?.numero || '').trim();
    const base64 = String(req.body?.base64 || '');
    if (!numero || !base64) return res.status(400).json({ error: 'Informe o destinatário e o arquivo.' });
    const destino = await comTempoLimite(resolverDestinoWhatsapp(sessao.client, numero), LIMITE_RESOLVER_MS, 'resolver destinatario');
    const media = new MessageMedia(String(req.body?.tipo || 'application/octet-stream'), base64, String(req.body?.nome || 'arquivo'));
    // Audio em ogg/opus (a API converte antes de mandar) sai como MENSAGEM DE VOZ, com a onda sonora.
    const tipoDoArquivo = String(req.body?.tipo || '');
    const comoVoz = /^audio\//i.test(tipoDoArquivo) && /ogg/i.test(tipoDoArquivo);
    const legenda = String(req.body?.legenda || '');
    console.info(`[whatsapp:${sessao.nome}] arquivo para envio: tipo=${tipoDoArquivo} tamanho=${Math.round(base64.length * 0.75)}B voz=${comoVoz}`);
    // O WhatsApp Web recusa alguns formatos com o erro generico "t". Em vez de perder o audio,
    // desce a escada: voz -> audio comum -> documento. So a ultima falha vira erro.
    const tentativas = [
      ...(comoVoz ? [{ rotulo: 'voz', opcoes: { sendAudioAsVoice: true } }] : []),
      { rotulo: 'normal', opcoes: {} },
      ...(/^audio\//i.test(tipoDoArquivo) ? [{ rotulo: 'documento', opcoes: { sendMediaAsDocument: true } }] : []),
    ];
    let sent = null;
    let ultimoErro = null;
    for (const tentativa of tentativas) {
      try {
        sent = await comTempoLimite(sessao.client.sendMessage(destino, media, { caption: legenda, ...tentativa.opcoes }), LIMITE_ENVIAR_MS, 'enviar');
        if (tentativa.rotulo !== tentativas[0].rotulo) console.warn(`[whatsapp:${sessao.nome}] arquivo enviado como ${tentativa.rotulo} (a primeira tentativa foi recusada)`);
        break;
      } catch (erroDaTentativa) {
        ultimoErro = erroDaTentativa;
        console.warn(`[whatsapp:${sessao.nome}] envio de arquivo como ${tentativa.rotulo} recusado: ${erroDaTentativa.message}`);
        // So troca de formato quando o erro prova que o WhatsApp NAO aceitou a mensagem: a
        // recusa de formato do WhatsApp Web ("t", ou texto de midia/formato invalido), que
        // acontece antes do envio. Qualquer outro erro (tempo esgotado, rede, sessao) e
        // ambiguo: reenviar poderia entregar o audio duas vezes ao cliente.
        if (!recusaDeFormatoDoWhatsapp(erroDaTentativa)) break;
      }
    }
    if (!sent) throw ultimoErro;
    res.json({ idExterno: sent.id?._serialized || null });
  } catch (error) {
    console.warn(`[whatsapp:${sessao.nome}] falha no envio de arquivo${error instanceof EtapaExpirou ? `; etapa=${error.etapa}` : ''}: ${error.message}`);
    respostaDeFalhaNoEnvio(res, error);
  }
});
app.post('/api/platform/desconectar', async (req, res) => {
  const sessao = obterSessao(req.body?.session || 'teste-local');
  if (!sessao.client) return res.json({ ok: true });
  try { await sessao.client.logout(); await sessao.client.destroy(); sessao.client = null; sessao.status = 'desconectado'; sessao.latestQr = null; broadcast(sessao, { type: 'status', data: sessao.status }); res.json({ ok: true }); }
  catch (error) { res.status(400).json({ error: error.message }); }
});

wss.on('connection', (socket, request) => {
  const url = new URL(request.url || '/', `http://${HOST}:${PORT}`);
  const sessao = obterSessao(url.searchParams.get('session') || 'teste-local');
  sessao.peers.add(socket);
  socket.on('message', async (payload, isBinary) => {
    if (!isBinary) return;
    if (!sessao.currentCall || !(await sessao.currentCall.isConnected?.())) return;
    sessao.micRecordingChunks.push(Buffer.from(payload));
    if (!sessao.micStream) {
      sessao.micStream = new PassThrough();
      sessao.currentCall.playAudioStream(sessao.micStream, { sampleRate: 16000 }).catch((error) => broadcast(sessao, { type: 'error', data: `Áudio do microfone: ${error.message}` })).finally(() => { sessao.micStream = null; });
    }
    if (!sessao.micStream.destroyed) sessao.micStream.write(payload);
  });
  socket.on('close', () => sessao.peers.delete(socket));
  socket.send(JSON.stringify({ type: 'status', data: sessao.status }));
  if (sessao.latestQr) socket.send(JSON.stringify({ type: 'qr', data: sessao.latestQr }));
});

function broadcast(sessao, value) { const text = JSON.stringify(value); for (const peer of sessao.peers) if (peer.readyState === WebSocket.OPEN) peer.send(text); }
function broadcastBinary(sessao, value) { for (const peer of sessao.peers) if (peer.readyState === WebSocket.OPEN) peer.send(value, { binary: true }); }
function stopMic(sessao) { sessao.micStream?.end(); sessao.micStream = null; }
async function startRemoteAudio(sessao, call) {
  if (!call?.id) throw new Error('A chamada não possui um identificador ativo.');
  if (!(await call.isConnected())) throw new Error('O áudio só fica disponível depois que a outra pessoa atende.');
  const stream = await call.getAudioStream();
  stream.on('data', (pcm) => { sessao.recordingChunks.push(Buffer.from(pcm)); broadcastBinary(sessao, pcm); });
  stream.on('end', async () => { await encerrarChamada(sessao, call); });
  stream.on('error', (error) => broadcast(sessao, { type: 'error', data: `Áudio remoto: ${error.message}` }));
}
async function waitUntilConnected(call, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await call.isConnected()) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}
function marcarChamadaAtendida(sessao) {
  if (!sessao.callInfo) return;
  sessao.callInfo.atendidoEm ||= new Date().toISOString();
  sessao.callInfo.status = 'EM_ANDAMENTO';
}
/** Sessão caiu (logout/Chromium fechou) com chamada pendente: encerra como perdida para a tela não ficar presa em "Tocando". */
function encerrarChamadaPendente(sessao) {
  if (!sessao.callInfo || sessao.callInfo.encerrando || sessao.callInfo.encerradoEm) return;
  console.warn(`[whatsapp:${sessao.nome}] sessão caiu com chamada pendente; encerrando como ${sessao.callInfo.atendidoEm ? 'concluída' : 'não atendida'}`);
  void encerrarChamada(sessao, sessao.currentCall);
}

async function encerrarChamada(sessao, call) {
  const info = sessao.callInfo;
  if (!info || info.encerrando) return;
  info.encerrando = true;
  if (sessao.timerToque) { clearTimeout(sessao.timerToque); sessao.timerToque = null; }
  stopMic(sessao);
  info.encerradoEm = new Date().toISOString();
  info.status = info.atendidoEm ? 'COMPLETADA' : 'NAO_ATENDIDA';
  info.duracao = info.atendidoEm ? Math.max(0, Math.round((Date.parse(info.encerradoEm) - Date.parse(info.atendidoEm)) / 1000)) : 0;
  broadcast(sessao, { type: 'call-ended', data: { ...info } });
  try {
    await persistRecording(sessao);
  } catch (error) {
    console.error(`[whatsapp:${sessao.nome}] falha ao salvar gravação da chamada:`, error);
    broadcast(sessao, { type: 'error', data: 'A chamada foi encerrada, mas houve uma falha ao salvar o áudio.' });
  } finally {
    if (!call || sessao.currentCall === call) sessao.currentCall = null;
  }
}
async function persistRecording(sessao) {
  if (!sessao.recordingChunks.length && !sessao.micRecordingChunks.length) return;
  const remote = Buffer.concat(sessao.recordingChunks);
  const local = Buffer.concat(sessao.micRecordingChunks);
  const info = sessao.callInfo ? { ...sessao.callInfo } : null;
  sessao.recordingChunks = [];
  sessao.micRecordingChunks = [];
  await mkdir(RECORDINGS_DIR, { recursive: true });
  const base = `sessao-${sessao.nome}-chamada-${new Date().toISOString().replaceAll(':', '-')}`;
  const saveWav = async (name, pcm, channels = 1) => {
    if (!pcm.length) return;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8); header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22); header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000 * channels, 28); header.writeUInt16LE(2 * channels, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
    await writeFile(path.join(RECORDINGS_DIR, name), Buffer.concat([header, pcm]));
    broadcast(sessao, { type: 'recording', data: { name, bytes: pcm.length } });
  };
  const frames = Math.max(Math.floor(remote.length / 2), Math.floor(local.length / 2));
  if (frames > 0) {
    const stereo = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i += 1) {
      const offset = i * 2;
      // As faixas podem terminar em momentos diferentes. Buffer.copy lança
      // ERR_OUT_OF_RANGE se sourceStart ultrapassar o tamanho da faixa curta.
      // O Buffer estéreo já começa zerado, então amostras ausentes ficam em silêncio.
      if (offset < remote.length) remote.copy(stereo, i * 4, offset, Math.min(offset + 2, remote.length));
      if (offset < local.length) local.copy(stereo, i * 4 + 2, offset, Math.min(offset + 2, local.length));
    }
    await saveWav(`${base}-audio-completo.wav`, stereo, 2);
  }
  await saveWav(`${base}-audio-remoto.wav`, remote);
  await saveWav(`${base}-microfone-atendente.wav`, local);
  broadcast(sessao, { type: 'recordings-ready', data: { ...(info || {}), base, files: [`${base}-audio-completo.wav`, `${base}-audio-remoto.wav`, `${base}-microfone-atendente.wav`].filter((_, index) => [frames > 0, remote.length > 0, local.length > 0][index]) } });
}

// Fecha o Chrome da linha presa e abre de novo com o login salvo (sem QR). A
// plataforma recebe "disconnected" agora e "connected" quando autenticar.
async function reabrirSessaoPresa(sessao) {
  const client = sessao.client;
  if (!client || encerrando) return;
  const minutos = Math.round((Date.now() - sessao.estadoWebDesde) / 60_000);
  console.warn(`[whatsapp:${sessao.nome}] sessao presa: WhatsApp Web em ${sessao.estadoWeb} ha ${minutos} min com status "conectado"; reabrindo`);
  sessao.client = null;
  sessao.status = 'desconectado';
  sessao.lastError = `WhatsApp Web sem conexão (${sessao.estadoWeb}) há ${minutos} min; reabrindo a sessão.`;
  sessao.estadoWeb = null;
  sessao.estadoWebDesde = null;
  sessao.latestQr = null;
  encerrarChamadaPendente(sessao);
  broadcast(sessao, { type: 'status', data: sessao.status });
  void avisarEstadoNaPlataforma(sessao, 'disconnected', 'O WhatsApp perdeu a conexão; o conector está reabrindo a sessão.');
  await client.destroy().catch((error) => console.error(`[whatsapp:${sessao.nome}] falha ao fechar sessao presa:`, error));
  sessao.retryAfter = 0;
  await iniciarCliente(sessao.nome).catch((error) => console.error(`[whatsapp:${sessao.nome}] falha ao reabrir sessao presa:`, error));
}
const reabrindo = new Set();
setInterval(() => {
  for (const sessao of sessoes.values()) {
    if (reabrindo.has(sessao.nome) || !sessaoPresa(sessao)) continue;
    reabrindo.add(sessao.nome);
    void reabrirSessaoPresa(sessao).finally(() => reabrindo.delete(sessao.nome));
  }
}, Math.min(30_000, LIMITE_SEM_CONEXAO_MS)).unref();

server.listen(PORT, HOST, () => {
  console.log(`POC local: http://${HOST}:${PORT}`);
  // Whisper e Ollama sobem junto (ou antes) no container: espera um pouco e registra o estado no log.
  setTimeout(() => { void verificarMotoresDeAnalise().then(registrarSaudeDaAnalise).catch(() => {}); }, 20_000).unref();
});

async function encerrar(signal) {
  if (encerrando) return;
  encerrando = true;
  console.info(`Encerrando conector WhatsApp (${signal}); fechando sessões do Chromium.`);
  const timeoutForcado = setTimeout(() => process.exit(1), 15_000);
  timeoutForcado.unref?.();
  for (const sessao of sessoes.values()) {
    stopMic(sessao);
    for (const peer of sessao.peers) peer.terminate();
  }
  await Promise.allSettled([...sessoes.values()].map(async (sessao) => {
    const client = sessao.client;
    sessao.client = null;
    if (client) await client.destroy();
  }));
  wss.close();
  server.close(() => {
    clearTimeout(timeoutForcado);
    process.exit(0);
  });
}

process.once('SIGTERM', () => void encerrar('SIGTERM'));
process.once('SIGINT', () => void encerrar('SIGINT'));
