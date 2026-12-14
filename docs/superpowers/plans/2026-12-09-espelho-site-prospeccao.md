# Espelho do site de prospecção (Fase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cada 30 min a plataforma lê (só leitura) o site de prospecção da Luisa e mantém a Esteira Starlink, o histórico de contatos e a fila de Pendentes iguais aos dela.

**Architecture:** Módulo `apps/api/src/modules/campo/espelho/`: cliente HTTP do site dela (login por cookie), mapeamento puro empresa→cartão, casamento puro empresa↔cartão, serviço que grava pela via de importação da Esteira (`planejarImportacao` + gravação transacional) e um agendador com trava Redis. Começa em **modo simulação** (calcula e registra, não grava) até o usuário ligar a gravação.

**Tech Stack:** Express, Prisma/Postgres, Redis, vitest (rodar pelo PowerShell na raiz do worktree).

**Spec:** `docs/superpowers/specs/2026-12-09-parceiros-starlink-igual-site-design.md` (Fase 1). Código dela, só leitura: `C:\Users\kaua.tavares\fontes-externas\prospeccao-starlink\cloudflare\src\index.ts` e `listas.ts`.

## Global Constraints

- Nunca escrever no site dela: só `POST /login` e `GET`.
- Credenciais só por env: `SITE_ANTIGO_URL`, `SITE_ANTIGO_USUARIO`, `SITE_ANTIGO_SENHA`; sem as três o espelho não roda. Senha nunca em log nem em erro.
- `ESPELHO_GRAVAR` (`'true'|'false'`, padrão `'false'`): com `false` a rodada calcula, registra o resumo e não grava nada.
- Tabelas novas raiz com `organizacaoId @default("")` + CHECK `<> ''` e na lista `COM_ORGANIZACAO` de `apps/api/src/lib/prisma.ts`.
- Agendador: `setTimeout(120_000)` + `setInterval(30 min)`, registrado em `main.ts` (WORKER_EMBUTIDO) e `worker.ts`; trava Redis `org:<id>:espelho-site:rodando` falha-fechada (EX 1800).
- Empresa que some lá: cartão **arquivado** (`arquivadoEm`), nunca apagado.
- Cartões fundidos na plataforma continuam fundidos: vários ids dela podem apontar para o mesmo cartão.
- Histórico de contatos da plataforma nunca é apagado pelo espelho.
- Typecheck API `npx tsc -p tsconfig.json --noEmit` (em `apps/api`); web `npx tsc -b` (em `apps/web`).

## Review Focus

1. Lista vazia ou parcial vinda dela (sessão caída, erro 5xx, filtro de carteira) — não pode arquivar a base: abortar se vierem menos de 80% das empresas da última rodada boa.
2. Status dela voltando atrás (Não interessado → Em atendimento; Falta treinar depois de Sem pendência) — a cópia fiel tem de desfazer `perdido`/tri-estados mesmo com as travas da Esteira.
3. Primeira rodada com os 299 contatos já importados em 04/12 (prefixo `[Site de prospecção · …]`, sem id dela) — não duplicar.
4. Responsável com nome que não casa com usuário ("Luis Carlos" vs "Luís Carlos Silva") — casar sem acento/caixa e pelo primeiro+segundo nome; sem par, nunca deixar o cartão invisível.
5. Usuário Consulta sem visão geral: o site dela filtra por carteira quem não é admin/LOGINS_GERAL/perm_gerencial — o espelho tem de detectar (lista muito menor que a anterior ou 403 na ficha) e parar com erro claro.

---

### Task 1: Esquema (colunas da ficha dela, ligação, execuções, contatos espelhados)

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261210090000_espelho_site_prospeccao/migration.sql`
- Modify: `apps/api/src/lib/prisma.ts` (COM_ORGANIZACAO)
- Modify: `apps/api/src/env.ts`
- Test: `apps/api/src/lib/prisma.test.ts` (já confere a lista; acrescentar os modelos novos se o teste listar)

**Interfaces:**
- Produces: modelos `EspelhoVinculo`, `EspelhoExecucao`; colunas novas em `CredenciamentoStarlink` e `CredenciamentoContato`; env `SITE_ANTIGO_URL?`, `SITE_ANTIGO_USUARIO?`, `SITE_ANTIGO_SENHA?`, `ESPELHO_GRAVAR` (`'true'|'false'`, default `'false'`, transform boolean).

- [ ] **Step 1:** `CredenciamentoStarlink` ganha (todas opcionais, nomes `@map` em snake_case):
  `statusComercial String?`, `statusVsm String?` (status_vivensis dela, texto), `pendenciaVsm String?`, `canal String?`, `idVsm String?`, `codigoRev String?`, `prioridade String?`, `interesseParceiro String?`, `capacidadeVendasMes Int?`, `jaStarlink Boolean?`, `expAntenas Boolean?`, `equipeTecnica Boolean?`, `lojaFisica Boolean?`, `qtdFiliais Int?`, `possuiEstoque Boolean?`, `produtos String?`, `microrregiao String?`, `siteInstagram String?`, `inscricaoEstadual String?`, `respNome String?`, `respCargo String?`, `respTelefone String?`, `respWhatsapp String?`, `respEmail String?`, `responsavelTexto String?`, `dataLead/dataApresentacao/dataInteresse/dataCadastro/dataInicioCred/dataCred/dataPrimeiraVenda/dataUltimaVenda DateTime? @db.Date`, `ativacoesMes Int?`, `ativacoesAcum Int?`.
  Atualizar `CAMPOS_STARLINK_VAZIO` em `modules/esteira/starlink.ts` com todos `null`.
- [ ] **Step 2:** `CredenciamentoContato`: `proximaAcao String?`, `proximaAcaoEm DateTime? @db.Date`, `idSiteAntigo Int? @map("id_site_antigo")`, `@@unique([credenciamentoId, idSiteAntigo])`. Ajustar os tipos que quebrarem no typecheck (web e API) tratando nulo como "sem próxima ação".
- [ ] **Step 3:** `EspelhoVinculo` (`espelho_vinculos`): `id`, `organizacaoId`, `idSiteAntigo Int`, `credenciamentoId String` (FK cascade), `atualizadoEmDela String?`, `criadoEm`; `@@unique([organizacaoId, idSiteAntigo])`, `@@index([credenciamentoId])`.
  `EspelhoExecucao` (`espelho_execucoes`): `id`, `organizacaoId`, `iniciadaEm`, `terminadaEm DateTime?`, `simulacao Boolean`, `empresasDela Int`, `criados Int`, `atualizados Int`, `arquivados Int`, `contatosNovos Int`, `pendentesNovos Int`, `pendentesRemovidos Int`, `ambiguos Json` (lista `{idDela, nome, candidatos: string[]}`), `semResponsavel Json` (lista de nomes), `erro String?`; `@@index([organizacaoId, iniciadaEm])`.
- [ ] **Step 4:** Migration SQL à mão (colunas aditivas, CHECK `organizacao_id <> ''` nas duas tabelas), modelos em `COM_ORGANIZACAO`, relações em `Organizacao`/`Credenciamento`.
- [ ] **Step 5:** Run: `npx prisma validate` e `npx prisma generate` em `apps/api`; typecheck API e web. Expected: sem erros.
- [ ] **Step 6:** Run suite (PowerShell, raiz): `npx vitest run`. Expected: tudo passa.
- [ ] **Step 7: Commit** `feat(campo): esquema do espelho do site de prospeccao`.

### Task 2: Cliente do site dela

**Files:**
- Create: `apps/api/src/modules/campo/espelho/cliente.ts`
- Test: `apps/api/src/modules/campo/espelho/cliente.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type EmpresaSiteAntigo = { id: number; atualizado_em: string; [campo: string]: unknown };
  export type ContatoSiteAntigo = { id: number; data: string | null; tipo: string | null; responsavel: string | null; resumo: string | null; proxima_acao: string | null; proxima_acao_data: string | null; criado_por?: string | null };
  export type PendenteSiteAntigo = { id: number; nome: string; tipo: string | null; endereco: string | null; cidade: string; uf: string; telefone: string | null; whatsapp: string | null; site: string | null; fonte: string | null; lat: number | null; lng: number | null; chave: string | null; encontrado_em: string; microrregiao: string | null; responsavel: string | null };
  export type ClienteSiteAntigo = {
    listarEmpresas(): Promise<EmpresaSiteAntigo[]>;
    contatosDa(id: number): Promise<ContatoSiteAntigo[]>; // GET /api/empresas/:id → .contatos
    listarPendentes(): Promise<PendenteSiteAntigo[]>;
  };
  export function criarClienteSiteAntigo(cfg: { url: string; usuario: string; senha: string }, f?: typeof fetch): ClienteSiteAntigo;
  export class ErroSiteAntigo extends Error { codigo: 'LOGIN_RECUSADO' | 'SEM_ACESSO' | 'FORA_DO_AR' | 'RESPOSTA_INVALIDA' }
  ```

- [ ] **Step 1: Testes** (fetch falso):
  - `faz login com form user/pass e reaproveita o cookie psl_auth`: 1º GET dispara `POST <url>/login` com `content-type: application/x-www-form-urlencoded`, `redirect: 'manual'`; resposta 302 com `set-cookie: psl_auth=abc; HttpOnly…`; GETs seguintes enviam `cookie: psl_auth=abc` e não refazem login.
  - `refaz o login uma vez quando a sessão cai`: GET responde 401 (ou 302 para `/login`) → novo login → repete; segunda falha → `ErroSiteAntigo('SEM_ACESSO')`.
  - `login recusado vira LOGIN_RECUSADO sem a senha na mensagem`: login 401 → erro cujo `message` não contém a senha.
  - `403 na ficha vira SEM_ACESSO` (carteira).
  - `resposta não JSON vira RESPOSTA_INVALIDA`; erro de rede/5xx → `FORA_DO_AR`.
  - `contatosDa` devolve `[]` quando a ficha não tem `contatos`.
- [ ] **Step 2:** Run `npx vitest run apps/api/src/modules/campo/espelho/cliente.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar. Timeout 30 s por requisição (`AbortSignal.timeout`). URL sem barra final.
- [ ] **Step 4:** Run o teste → PASS.
- [ ] **Step 5: Commit** `feat(campo): cliente somente leitura do site de prospeccao`.

### Task 3: Mapeamento empresa dela → cartão (puro)

**Files:**
- Create: `apps/api/src/modules/campo/espelho/mapear.ts`
- Test: `apps/api/src/modules/campo/espelho/mapear.test.ts`

**Interfaces:**
- Consumes: `EmpresaSiteAntigo` (Task 2); `CamposStarlink`, `SEGMENTOS`, `SITUACOES_CADASTRO`, `FAIXAS_POTENCIAL` (`modules/esteira/starlink.ts`).
- Produces:
  ```ts
  export type CartaoEspelhado = {
    parceiro: { nome: string; empresa: string | null; cnpj?: string; telefone?: string; email?: string; cidade?: string; uf?: string };
    campos: Partial<CamposStarlink>;           // trilho + colunas novas da Task 1
    vinculo: { observacoes: string | null; proximaAcao: string | null; proximaAcaoEm: Date | null; ultimoContatoEm: Date | null };
    responsavelNome: string | null;
  };
  export function mapearEmpresa(e: EmpresaSiteAntigo): CartaoEspelhado;
  export function dataDela(v: unknown): Date | null; // 'YYYY-MM-DD' (ou ISO) → Date UTC 00:00; texto livre/ inválido → null
  ```

Regras (cópia fiel — todo campo vem do valor dela, `null` quando vazio):

| Dela | Plataforma |
|---|---|
| nome_fantasia ‖ razao_social | parceiro.nome; razao_social → parceiro.empresa |
| cnpj (só dígitos, 14) | parceiro.cnpj (inválido → omitido) |
| whatsapp ‖ telefone_comercial | parceiro.telefone |
| origem_contato | origemLead: Indicação→INDICACAO, Evento→EVENTO, Formulário→FORMULARIO, VSM / VSM Vivensis→VSM, Prospecção comercial (consultor) / Prospecção automática sistema / Rota…→PROSPECCAO_ATIVA; outro→null |
| faixa_potencial "N+ vendas/mês" | faixaPotencial `MAIS_N` |
| segmento / pendencia_cadastro(+_obs) | segmento / situacaoCadastro(+Obs) pelos rótulos de `SEGMENTOS`/`SITUACOES_CADASTRO` |
| status_vivensis | statusVsm (texto); vivensisStatus: Aprovado→APROVADO, Reprovado→REPROVADO, Pendente→PENDENTE, outro→null; vsm: Aprovado→true, senão null |
| pendencia_vsm | pendenciaVsm (texto) e trilho: Sem pendência → cnpjApto, treinamento, parceiro, contrato = true; Falta assinar contrato → cnpjApto, treinamento, parceiro = true, contrato=false; Falta treinar → cnpjApto=true, treinamento=false, contrato=true; Falta treinar e assinar contrato → cnpjApto=true, treinamento=false, contrato=false; outro → treinamento/parceiro/contrato = null |
| status | statusComercial (texto); Pronto para venda → prontoVenda=true; Em atendimento → primeiroContatoEm = data_primeiro_contato ‖ data_ultimo_contato ‖ data_lead; Não interessado → perdido=true, motivoPerda pelo motivo_perda; Sem retorno → perdido=true, motivoPerda=NAO_RESPONDEU; demais → perdido=false, motivoPerda=null, prontoVenda=null |
| motivo_perda | Preço→OUTRO, Sem interesse→SEM_INTERESSE, Concorrência→OUTRO_PARCEIRO, Sem perfil→SEM_PERFIL, Não respondeu→NAO_RESPONDEU, Outro→OUTRO; vazio com perdido → SEM_INTERESSE |
| ja_vendeu / vendas_vsm / instalacoes_vsm / trabalha_telecom | jaVendeu / vendasVsm / instalacoesVsm / trabalhaTelecom (0/1 → boolean) |
| demais da Task 1 | coluna de mesmo sentido (0/1 → boolean; números → Int; datas por `dataDela`) |
| observacoes, proxima_acao, proxima_acao_data, data_ultimo_contato | vinculo.* |
| responsavel | responsavelNome (trim) |

- [ ] **Step 1: Testes** — um por linha da tabela com valores reais dela, mais: `status volta de Não interessado para Em atendimento limpa perdido e motivo` (perdido=false, motivoPerda=null); `proxima_acao_data "semana que vem" vira null`; `cnpj com 13 dígitos é omitido`; `campos vazios viram null, nunca undefined` (para a cópia fiel sobrescrever).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(campo): mapeamento da ficha do site de prospeccao para o cartao Starlink`.

### Task 4: Casamento empresa dela ↔ cartão e responsável (puro)

**Files:**
- Create: `apps/api/src/modules/campo/espelho/casar.ts`
- Test: `apps/api/src/modules/campo/espelho/casar.test.ts`

**Interfaces:**
- Consumes: `chaveDoTelefone`, `similaridadeDeNome` (`modules/campo/conciliacao/conciliacao.ts`); `CartaoEspelhado` (Task 3).
- Produces:
  ```ts
  export type CartaoParaCasar = { id: string; cnpj: string | null; telefones: string[]; nomes: string[]; cidade: string | null; uf: string | null };
  export type Casamento = { ligados: Array<{ idDela: number; credenciamentoId: string }>; novos: number[]; ambiguos: Array<{ idDela: number; nome: string; candidatos: string[] }> };
  export function casarEmpresas(empresas: Array<{ idDela: number; cartao: CartaoEspelhado }>, cartoes: CartaoParaCasar[], vinculos: Map<number, string>): Casamento;
  export function casarResponsavel(nome: string | null, usuarios: Array<{ id: string; nome: string }>): string | null;
  ```
- Regras: (1) vínculo já gravado vence; (2) CNPJ igual; (3) chave de telefone igual; (4) `similaridadeDeNome ≥ 0.9` **e** mesma cidade+UF (sem acento/caixa). No primeiro critério que achar algo: 1 candidato → ligado; >1 → ambíguo (não liga, não cria). Nenhum → novo. Um cartão pode receber vários ids. `casarResponsavel`: compara sem acento/caixa/espaços extras; iguais, ou o nome dela é prefixo por palavras do nome do usuário ("Luis Carlos" ↔ "Luís Carlos Silva"); 0 ou >1 → null.
- [ ] **Step 1: Testes:** `vínculo gravado vence CNPJ`; `dois ids dela no mesmo cartão (fundido) ligam os dois`; `CNPJ casa`; `telefone casa quando não há CNPJ`; `dois cartões com o mesmo telefone → ambíguo`; `nome parecido em outra cidade → novo`; `Luis Carlos casa com Luís Carlos Silva`; `"Mateus" com dois usuários Mateus → null`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementar. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat(campo): casamento das empresas do site com os cartoes`.

### Task 5: Gravação espelhada na Esteira

**Files:**
- Modify: `apps/api/src/modules/esteira/vinculos.service.ts` (nova exportada, ao lado de `importarVinculo`)
- Modify: `apps/api/src/modules/esteira/starlink.ts` (se necessário: aplicar sem travas)
- Test: `apps/api/src/modules/esteira/espelhar.test.ts` (mock de prisma no padrão de `vinculos.service.test.ts`)

**Interfaces:**
- Consumes: `CartaoEspelhado` (Task 3).
- Produces:
  ```ts
  export const MOTIVO_ESPELHO = 'Espelho do site de prospecção';
  export async function espelharVinculo(alvo: { credenciamentoId: string } | null, cartao: CartaoEspelhado, responsavelId: string | null): Promise<{ id: string; resultado: 'CRIADO' | 'ATUALIZADO' | 'SEM_MUDANCA' }>;
  ```
- Comportamento: sem usuário logado (roda no agendador): carteira = toda a organização, `usuarioId` nulo na auditoria/histórico. Campos Starlink são **substituídos** pelos dela (sem `aplicarTravas`: cópia fiel pode desmarcar); etapa = `derivarEtapaStarlink(campos)`; movimento registrado com tipo `IMPORTACAO` e motivo `MOTIVO_ESPELHO`; responsável só muda se `responsavelId` não for nulo; `responsavelTexto` sempre gravado. `alvo` nulo cria conta/contato/cartão como `importarVinculo` faz (CNPJ → conta). Sem diferença → `SEM_MUDANCA`, nada gravado. Cartão arquivado é reativado (`arquivadoEm = null`) se a empresa voltar a existir.
- [ ] **Step 1: Testes:** `substitui tri-estado true por false (Sem pendência → Falta treinar)`; `Não interessado → Em atendimento desfaz a perda e move a etapa`; `sem diferença não grava nem cria histórico`; `responsavelId nulo mantém o responsável atual`; `cria cartão novo com CNPJ na etapa derivada`.
- [ ] **Step 2:** Run `npx vitest run apps/api/src/modules/esteira/espelhar.test.ts` → FAIL. **Step 3:** Implementar reaproveitando `planejarParceiro`/`criarComPlano`/`gravar`. **Step 4:** PASS + suite da esteira.
- [ ] **Step 5: Commit** `feat(esteira): gravacao espelhada do cartao Starlink`.

### Task 6: Serviço da rodada

**Files:**
- Create: `apps/api/src/modules/campo/espelho/espelho.service.ts`
- Test: `apps/api/src/modules/campo/espelho/espelho.service.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5; `importarPendentes` (`modules/campo/prospeccao/varredura.service.ts`).
- Produces:
  ```ts
  export type ResumoEspelho = { simulacao: boolean; empresasDela: number; criados: number; atualizados: number; arquivados: number; contatosNovos: number; pendentesNovos: number; pendentesRemovidos: number; ambiguos: number; semResponsavel: string[] };
  export async function rodarEspelho(cliente: ClienteSiteAntigo, opcoes: { gravar: boolean; loteContatos?: number }): Promise<ResumoEspelho>;
  ```
- Passos (dentro do tenant): cria `EspelhoExecucao`; `listarEmpresas`; **guarda**: se `< 80%` de `empresasDela` da última execução sem erro → erro `LISTA_INCOMPLETA`, nada gravado; mapeia; casa; para cada empresa nova ou com `atualizado_em` ≠ `EspelhoVinculo.atualizadoEmDela`: `espelharVinculo` + upsert do vínculo; contatos das alteradas (primeira rodada: no máximo `loteContatos` = 60 empresas por rodada, as demais nas seguintes) gravados com `idSiteAntigo`; contato sem id que case com um já existente do mesmo cartão por mesma `data` e resumo contendo o resumo dela é **ligado** (grava o `idSiteAntigo` nele), não duplicado; tipo dela → `tipo`, autor dela no começo do resumo `[Site de prospecção · <criado_por>]`; arquiva cartões cujos ids dela sumiram todos (e só se a guarda passou); pendentes: `importarPendentes` com chave `site:<id>`, e remove da fila os `SITE_ANTIGO` ainda não revisados que não vieram; fecha a execução com o resumo (ou `erro`). Com `gravar=false` faz tudo até antes da primeira escrita de negócio e só grava a `EspelhoExecucao`.
- [ ] **Step 1: Testes:** `simulação não grava cartão, contato nem pendente`; `lista com 50% da anterior aborta com LISTA_INCOMPLETA e não arquiva`; `empresa sem mudança não é regravada`; `contato importado em 04/12 é ligado, não duplicado`; `empresa sumida arquiva o cartão`; `ambíguo vai para a execução e não cria cartão`; `primeira rodada busca contatos de no máximo 60 empresas`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(campo): rodada do espelho do site de prospeccao`.

### Task 7: Agendador, rotas e trava de edição

**Files:**
- Create: `apps/api/src/modules/campo/espelho/espelho.agendador.ts` (+ `.test.ts`)
- Modify: `apps/api/src/main.ts`, `apps/api/src/worker.ts`, `apps/api/src/modules/campo/campo.routes.ts`, `apps/api/src/modules/esteira/vinculos.service.ts` (`editarCampos`, `moverVinculo`), `apps/api/src/modules/campo/prospeccao/varredura.service.ts` (`fontesDaVarredura`)
- Test: `apps/api/src/modules/campo/espelho/espelho.agendador.test.ts`, `apps/api/src/modules/esteira/espelhar.test.ts`

**Interfaces:**
- Produces: `rodarEspelhoDasOrganizacoes(agora?: Date): Promise<void>`; `GET /api/campo/espelho` (gestão: últimas 10 execuções + `configurado`, `gravando`); `POST /api/campo/espelho/rodar` (gestão; 409 `ESPELHO_RODANDO`, 503 `ESPELHO_SEM_CONFIG`/`ESPELHO_SEM_TRAVA`).
- Regras: roda em toda organização ativa (mesma lição de a1fc4fb: não filtrar por `usuarios_operacoes`) — com uma única config de site, só a organização que já tem cartões Starlink (`credenciamento.some({operacao:'STARLINK'})`). Edição na plataforma de campo que o espelho grava, num cartão com `EspelhoVinculo`, → 409 `CAMPO_ESPELHADO` ("Este dado vem do site de prospecção"); notas e campos só da plataforma seguem livres. Com `SITE_ANTIGO_URL` configurado, `fontesDaVarredura().maps` = false (varredura Serper da plataforma desligada enquanto a dela roda).
- [ ] **Step 1: Testes:** `sem as três variáveis não roda`; `trava ocupada não roda`; `organização sem cartões Starlink não roda`; `editar statusComercial de cartão espelhado → 409 CAMPO_ESPELHADO`; `adicionar nota em cartão espelhado continua permitido`; `com SITE_ANTIGO_URL a varredura não usa o Maps`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; suite completa; typecheck API e web.
- [ ] **Step 5: Commit** `feat(campo): agenda o espelho do site de prospeccao e trava campos espelhados`.

### Task 8: Ligar em produção (com o usuário)

- [ ] Usuário cria no site dela o usuário `espelho-plataforma`, papel Consulta, com permissão Gerencial (para ver todas as carteiras), entra uma vez para trocar a senha padrão, e põe as três variáveis no Coolify (`ESPELHO_GRAVAR` fica `false`).
- [ ] Publicar (autorização do usuário), esperar a primeira execução, ler `GET /api/campo/espelho`: conferir `empresasDela` = 985, ligados/novos/ambíguos, `semResponsavel`.
- [ ] Mostrar o resumo ao usuário; com o aval dele, `ESPELHO_GRAVAR=true` + Redeploy; conferir a rodada seguinte e a Esteira (contagem de cartões, uma ficha conferida lado a lado com a dela).
