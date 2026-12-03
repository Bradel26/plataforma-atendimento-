# Follow-up nas esteiras Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada card das esteiras TIM e Starlink ganha próxima ação, data de retorno e histórico de contatos; a Agenda da esteira mostra os grupos do follow-up (Vencidas, Para hoje, Próximos 7 dias, Futuros, Parados) e o Dashboard ganha a seção Follow-up.

**Architecture:** Colunas novas em `Credenciamento` mais a tabela `CredenciamentoContato`. Toda a regra de classificação em dias fica numa função pura (`followup.ts`), usada pela Agenda, pelo selo do menu e pelo dashboard. A escrita reaproveita `gravar()` de `vinculos.service.ts` (mesma transação, auditoria e regra de primeiro contato da nota).

**Tech Stack:** Prisma + PostgreSQL, Express + zod, vitest (testes unitários só de funções puras), React + Tailwind, Playwright (e2e) e `scripts/smoke-esteiras.mjs` (smoke opt-in) para o que depende de banco.

**Spec:** `docs/superpowers/specs/2026-12-03-esteiras-followup-design.md` (já aprovada). Protótipo descartável com o visual aprovado: `apps/web/src/pages/esteira/AgendaDemo.tsx` e `apps/web/src/pages/dashboard/FollowUpDemo.tsx` (sem commit; servem de referência de layout e são apagados na Task 9).

## Global Constraints

- Trabalho no worktree `.worktrees/esteiras-followup`, branch `feat/esteiras-followup` (base `local/esteiras-telefonia`). Nada de push, deploy ou tocar no Worker/D1 da equipe do site.
- Português do Brasil em toda interface e mensagem; identificadores novos em português sem acento, como o resto do módulo.
- Migration **só aditiva**, colunas anuláveis, escrita **à mão**. Nunca `prisma migrate dev` nem `--shadow-database-url` apontando para banco com dados. Aplicar no banco local só com confirmação do usuário (a base de dev é compartilhada e já foi suja por smoke tests).
- Tipos de contato (exatos): `Ligação`, `WhatsApp`, `E-mail`, `Visita`, `Reunião`, `Outro`.
- Grupos (exatos): `Vencidas`, `Para hoje`, `Próximos 7 dias`, `Agendamentos futuros (+7 dias)`, `Parados`. Limites: dif < 0 vencida; 0 hoje; 1 a 7 próximas; > 7 futuras; sem data = parados.
- Encerrado = etapa do tipo `SAIDA` (TIM_DESISTENCIA, TIM_DESCREDENCIADO, SL_NURTURE, SL_DESCARTADO). Vínculo arquivado nunca entra.
- Dia civil de `America/Sao_Paulo`; `hoje` calculado no servidor e enviado ao web.
- Registrar contato exige tipo, data, resumo, próxima ação e data da próxima ação; data do contato não pode ser futura; data da próxima ação pode ser passada. Texto e data da próxima ação andam juntos (os dois ou nenhum).
- Acesso: leitura exige `exigirOperacao('LEITURA')`, escrita `exigirOperacao('EDICAO')`; carteira pelo mesmo `whereDaConsulta` da Lista.
- Testes unitários rodam pelo **PowerShell** a partir da raiz do worktree: `npx vitest run <arquivo>` (no Git Bash a suíte falha ao ler a config). Typecheck: `npm run typecheck` na raiz.
- Cada modelo novo filho precisa entrar em `FILHAS` de `apps/api/src/lib/tenant.schema.test.ts`.

## Review Focus

1. Contato com data futura é recusado (400) e não grava nada.
2. Card em etapa de SAÍDA com próxima ação vencida **não** aparece nos grupos; conta só em `encerrados`.
3. Virada de dia: 23:30 em São Paulo (02:30 UTC do dia seguinte) ainda é o mesmo dia civil.
4. Registrar um contato com data anterior ao último contato não faz `ultimoContatoEm` regredir (vale o maior); a próxima ação do card passa a ser a do contato registrado, como no site.
5. Usuário sem acesso à operação ou fora da carteira: o `follow-up`, o `resumo` e a exclusão de contato não vazam nem alteram card alheio (404).

---

## File Structure

API (`apps/api`):
- `prisma/schema.prisma` (modificar), `prisma/migrations/20261203120000_esteiras_followup/migration.sql` (criar), `src/lib/tenant.schema.test.ts` (modificar).
- `src/modules/esteira/followup.ts` (criar): regra pura. `followup.test.ts` (criar).
- `src/modules/esteira/followup.service.ts` (criar): consultas e escritas com Prisma.
- `src/modules/esteira/followup.indicadores.ts` (criar): indicador do dashboard, parte pura + parte com Prisma. `followup.indicadores.test.ts` (criar).
- `src/modules/esteira/esteiras.schemas.ts` (modificar) e `esteiras.schemas.test.ts` (modificar).
- `src/modules/esteira/esteiras.routes.ts` (modificar), `src/modules/esteira/vinculos.service.ts` (modificar), `src/modules/crm/credenciamentos.routes.ts` (modificar).

Web (`apps/web/src`):
- `lib/esteiraTypes.ts` (modificar), `lib/types.ts` (modificar: tipos do indicador).
- `pages/esteira/followUpEsteira.ts` (criar, puro) e `followUpEsteira.test.ts` (criar).
- `pages/esteira/AgendaView.tsx` (reescrever), `pages/esteira/ContatosVinculo.tsx` (criar), `pages/esteira/DetalheVinculo.tsx` (modificar).
- `components/layout/Sidebar.tsx` (modificar), `lib/useFollowUpPendentes.ts` (criar).
- `pages/dashboard/FollowUpPainel.tsx` (criar), `pages/DashboardsPage.tsx` (modificar).
- Apagar na Task 9: `AgendaDemo.tsx`, `dashboard/FollowUpDemo.tsx`.

Fora do app: `scripts/smoke-esteiras.mjs` (modificar), `tests/e2e/esteira.spec.ts` (modificar).

---

### Task 1: Modelo de dados e migration

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (model `Credenciamento` ~linha 1869; novo model junto de `CredenciamentoNota` ~linha 2977)
- Create: `apps/api/prisma/migrations/20261203120000_esteiras_followup/migration.sql`
- Modify: `apps/api/src/lib/tenant.schema.test.ts` (mapa `FILHAS`)

**Interfaces:**
- Produces: em `Credenciamento`: `proximaAcao String?`, `proximaAcaoEm DateTime? @db.Date`, `ultimoContatoEm DateTime? @db.Date`, relação `contatos CredenciamentoContato[]`, `@@index([organizacaoId, operacao, proximaAcaoEm])`. Novo `model CredenciamentoContato { id String @id @default(uuid()); credenciamentoId String; tipo String; data DateTime @db.Date; resumo String; proximaAcao String; proximaAcaoEm DateTime @db.Date; autorId String?; criadoEm DateTime @default(now()); credenciamento relation onDelete: Cascade; @@index([credenciamentoId, data]) @@map("credenciamento_contatos") }` com `@map` em snake_case como o resto do arquivo.

- [ ] **Step 1: Write the failing test** — em `tenant.schema.test.ts` acrescente `CredenciamentoContato: 'Credenciamento'` em `FILHAS` (junto de `CredenciamentoNota`), **sem** o model ainda.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/lib/tenant.schema.test.ts` (PowerShell). Expected: FAIL dizendo que a entrada de `FILHAS` não existe no schema.
- [ ] **Step 3: Edit `schema.prisma`** com as colunas e o model acima, seguindo o estilo de `CredenciamentoNota`.
- [ ] **Step 4: Escrever a migration SQL à mão** no mesmo estilo da criação de `credenciamento_notas` (`20261023120000_esteiras_operacao/migration.sql`, linhas 122-132 e 198): `ALTER TABLE "credenciamentos" ADD COLUMN` das três colunas, índice `(organizacao_id, operacao, proxima_acao_em)`, `CREATE TABLE "credenciamento_contatos"`, índice `(credenciamento_id, data)` e FK com `ON DELETE CASCADE`.
- [ ] **Step 5: Run** `npx prisma validate` e `npx prisma generate` em `apps/api` e depois `npx vitest run apps/api/src/lib/tenant.schema.test.ts`. Expected: validate OK; teste PASS.
- [ ] **Step 6: Pedir confirmação ao usuário** e só então aplicar no banco local com `npx prisma migrate deploy` (em `apps/api`). Expected: a migration aparece como aplicada em `npx prisma migrate status`.
- [ ] **Step 7: Commit** `feat(esteiras): colunas de follow-up e tabela de contatos`.

---

### Task 2: Regra pura do follow-up

**Files:**
- Create: `apps/api/src/modules/esteira/followup.ts`
- Test: `apps/api/src/modules/esteira/followup.test.ts`

**Interfaces:**
- Produces (todas exportadas de `followup.ts`):
  - `TIPOS_CONTATO: readonly ['Ligação','WhatsApp','E-mail','Visita','Reunião','Outro']` e `type TipoContato`.
  - `diaCivil(d: Date): string` → `'YYYY-MM-DD'` no fuso `America/Sao_Paulo`.
  - `diasEntre(deISO: string, ateISO: string): number` (com sinal, `ate - de`).
  - `type CartaoFollowUp = { proximaAcaoEm: string | null; ultimoContatoEm: string | null; encerrado: boolean }`
  - `type ItemFollowUp<T> = T & { diasAtraso: number | null; diasPara: number | null; diasSemContato: number | null }`
  - `type GruposFollowUp<T> = { vencidas: ItemFollowUp<T>[]; paraHoje: ItemFollowUp<T>[]; proximas: ItemFollowUp<T>[]; futuras: ItemFollowUp<T>[]; parados: ItemFollowUp<T>[]; encerrados: number }`
  - `classificarFollowUp<T extends CartaoFollowUp>(cartoes: T[], hoje: string): GruposFollowUp<T>`
  - `type ContatoEntrada = { tipo: string; data: string; resumo: string; proximaAcao: string; proximaAcaoEm: string }` e `validarContato(e: Partial<Record<keyof ContatoEntrada, unknown>>, hoje: string): { ok: true; valor: ContatoEntrada } | { ok: false; faltando: string[] }`
  - `maiorData(a: string | null, b: string): string`.

- [ ] **Step 1: Write the failing tests** em `followup.test.ts`, usando `hoje = '2026-12-03'`:
  - `diaCivil(new Date('2026-12-04T02:30:00Z'))` é `'2026-12-03'` (Review Focus 3) e `diaCivil(new Date('2026-12-04T03:00:00Z'))` é `'2026-12-04'`.
  - classificação: `proximaAcaoEm` `'2026-12-02'`→vencidas (`diasAtraso` 1), `'2026-12-03'`→paraHoje, `'2026-12-04'` e `'2026-12-10'`→proximas (`diasPara` 1 e 7), `'2026-12-11'`→futuras (8), `null`→parados.
  - `encerrado: true` com ação vencida não entra em nenhum grupo e `encerrados` é 1 (Review Focus 2).
  - ordenação: vencidas por maior atraso primeiro; proximas e futuras por menor `diasPara`; parados com `ultimoContatoEm: null` (nunca contatado) primeiro, depois por mais dias sem contato; paraHoje por `ultimoContatoEm` mais antigo primeiro.
  - `diasSemContato` é `null` quando nunca contatado.
  - `validarContato`: faltando lista os campos vazios por rótulo (`'Tipo'`, `'Data'`, `'Resumo'`, `'Próxima ação'`, `'Data da próxima ação'`); `data: '2026-12-04'` com hoje `'2026-12-03'` devolve `faltando` contendo `'Data do contato não pode ser futura'` (Review Focus 1); tipo fora de `TIPOS_CONTATO` é recusado; `proximaAcaoEm` passada é aceita.
  - `maiorData('2026-12-05','2026-12-01')` é `'2026-12-05'` e `maiorData(null,'2026-12-01')` é `'2026-12-01'` (Review Focus 4).
- [ ] **Step 2: Run** `npx vitest run apps/api/src/modules/esteira/followup.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implement** as funções acima em `followup.ts`. `diaCivil` usa `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })`. Sem dependência de Prisma.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** `feat(esteiras): regra pura de classificacao do follow-up`.

---

### Task 3: Escrita — registrar, excluir e reagendar contato

**Files:**
- Modify: `apps/api/src/modules/esteira/esteiras.schemas.ts` e `esteiras.schemas.test.ts`
- Modify: `apps/api/src/modules/esteira/vinculos.service.ts` (`ColunasDoVinculo`, `auditoriaDaGravacao`, `montarBase`, `montarDetalhe`, `adicionarNota`, `editarCampos`)
- Create: `apps/api/src/modules/esteira/followup.service.ts` (parte de escrita)
- Modify: `apps/api/src/modules/esteira/esteiras.routes.ts`

**Interfaces:**
- Consumes: `TIPOS_CONTATO`, `validarContato`, `maiorData`, `diaCivil` (Task 2); `gravar`, `carregarVisivel`, `concluir`, `Gravacao` (privados de `vinculos.service.ts`; exportar `carregarVisivel`, `gravar`, `concluir`, `Gravacao` ou colocar `registrarContato`/`excluirContato` dentro de `vinculos.service.ts`, o que for menor).
- Produces:
  - `contatoSchema` (zod): `{ tipo: z.enum(TIPOS_CONTATO), data: YYYY-MM-DD, resumo: trim 1..5000, proximaAcao: trim 1..500, proximaAcaoEm: YYYY-MM-DD }` e `type ContatoInput`.
  - `edicaoComum` ganha `proximaAcao: z.string().trim().max(500).nullable().optional()` e `proximaAcaoEm: YYYY-MM-DD nullable optional`; um `refine` recusa texto sem data e data sem texto (mensagem `'Informe a próxima ação e a data juntas'`).
  - `registrarContato(operacao: Operacao, id: string, input: ContatoInput): Promise<VinculoDetalhe>`; `excluirContato(operacao: Operacao, id: string, contatoId: string): Promise<VinculoDetalhe>`.
  - `VinculoResumo` ganha `proximaAcao: string | null`, `proximaAcaoEm: string | null`, `ultimoContatoEm: string | null` (datas `YYYY-MM-DD`); `VinculoDetalhe` ganha `contatos: Array<{ id: string; tipo: string; data: string; resumo: string; proximaAcao: string; proximaAcaoEm: string; autorId: string | null; criadoEm: string }>` (mais recente primeiro por `data` desc, `criadoEm` desc).
  - Rotas: `POST /:operacao/vinculos/:id/contatos` (201, `{ vinculo }`, EDICAO), `DELETE /:operacao/vinculos/:id/contatos/:contatoId` (200, `{ vinculo }`, EDICAO). `PATCH /:operacao/vinculos/:id` passa a aceitar `proximaAcao`/`proximaAcaoEm`.

- [ ] **Step 1: Write the failing tests** em `esteiras.schemas.test.ts`: `contatoSchema` aceita um corpo completo; recusa tipo `'Fax'`, resumo vazio e data fora do formato; o schema de edição recusa só texto, só data, e aceita os dois nulos (limpar) e os dois preenchidos.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/modules/esteira/esteiras.schemas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** os schemas.
- [ ] **Step 4: Run** o mesmo teste. Expected: PASS.
- [ ] **Step 5: Em `vinculos.service.ts`:** (a) adicionar `proximaAcao`/`proximaAcaoEm` a `ColunasDoVinculo` e ao snapshot "antes" de `auditoriaDaGravacao` (para a edição ser auditada); (b) incluir os três campos novos em `montarBase` e `contatos` em `montarDetalhe` (ordem acima); (c) extrair a regra de "primeiro contato" de `adicionarNota` para um helper interno `gravacaoDoPrimeiroContato(v: VinculoDb, usuarioId: string, agora: Date): Gravacao` usado pela nota e pelo contato (mesma travessia Aguardando → Em atendimento na Starlink); (d) `editarCampos` repassa `proximaAcao`/`proximaAcaoEm` em `vinculo` (texto vazio vira `null`).
- [ ] **Step 6: Implement `registrarContato`:** `validarContato` com `diaCivil(new Date())` (400 com a lista `faltando`); numa única `prisma.$transaction`, criar o `CredenciamentoContato` (`autorId` = usuário atual) e chamar `gravar` com `vinculo: { proximaAcao, proximaAcaoEm, ultimoContatoEm: maiorData(atual, data) }` mais o primeiro contato da Starlink; depois `concluir(id, agora, false)`. `ColunasDoVinculo` precisa também de `ultimoContatoEm`.
- [ ] **Step 7: Implement `excluirContato`:** carregar o vínculo com `carregarVisivel` (404 se de outro alcance, Review Focus 5), apagar só o contato do próprio vínculo (404 se não for dele), gravar linha de auditoria (`campo: 'contato_excluido'`, via `auditoriaExtra`), **sem** recalcular o card.
- [ ] **Step 8: Adicionar as duas rotas** em `esteiras.routes.ts`, no padrão da rota de notas.
- [ ] **Step 9: Run** `npm run typecheck` e `npx vitest run apps/api/src/modules/esteira`. Expected: sem erros e suíte do módulo PASS.
- [ ] **Step 10: Commit** `feat(esteiras): registrar, excluir e reagendar contato do vinculo`.

---

### Task 4: Leitura — `follow-up` da Agenda e `resumo` do menu

**Files:**
- Modify: `apps/api/src/modules/esteira/followup.service.ts` (parte de leitura)
- Modify: `apps/api/src/modules/esteira/esteiras.routes.ts`

**Interfaces:**
- Consumes: `classificarFollowUp`, `diaCivil` (Task 2); `whereDaConsulta`, `inclusao`, `montarLinha` (de `consultas.service.ts` e `vinculos.service.ts`); `acessoDoUsuarioAtual` (de `acesso.ts`).
- Produces:
  - `followUp(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaFollowUp>` com `RespostaFollowUp = { hoje: string; total: number; baseTotal: number; encerrados: number; vencidas; paraHoje; proximas; futuras; parados: ItemFollowUp<VinculoLinha>[]; contagem: { vencidas: number; paraHoje: number; proximas: number; futuras: number; parados: number } }`. As listas obedecem a `filtros`; `baseTotal`, `encerrados` e `contagem` **ignoram** os filtros de tela, só o escopo (carteira/operação) (decisão da spec).
  - `resumoDoFollowUp(): Promise<{ vencidas: number; hoje: number }>`: soma das operações em que o usuário tem ao menos LEITURA (`urgentes = vencidas + hoje`).
  - Rotas: `GET /:operacao/follow-up` (LEITURA, mesmos filtros da Lista via `filtrosDa(req)`), `GET /follow-up/resumo` (sem `:operacao`, registrada **antes** das rotas `/:operacao/*`).
- Cada item leva `proximaAcao`, `proximaAcaoEm`, `ultimoContatoEm` de `VinculoLinha` (Task 3) e `encerrado` = `estagio.tipoEtapa === 'SAIDA'`.

- [ ] **Step 1: Implement `followUp`:** uma consulta com `whereDaConsulta(operacao, filtros, agora)` para as listas e outra, sem filtros de tela, para o escopo; ambas com `include: inclusao`. Mapear cada vínculo para `{ ...montarLinha(v, agora), encerrado }`, converter as colunas `@db.Date` para `YYYY-MM-DD` (`toISOString().slice(0, 10)`), e chamar `classificarFollowUp`.
- [ ] **Step 2: Implement `resumoDoFollowUp`** reaproveitando a mesma função por operação permitida; usuário sem nenhuma operação recebe `{ vencidas: 0, hoje: 0 }`.
- [ ] **Step 3: Adicionar as duas rotas.**
- [ ] **Step 4: Run** `npm run typecheck`. Expected: sem erros.
- [ ] **Step 5: Smoke manual** com a API local de pé: `GET /api/esteiras/starlink/follow-up` (admin logado no navegador) devolve `baseTotal` igual ao total da Lista sem filtros e `total + encerrados === baseTotal`. Anotar o resultado no commit.
- [ ] **Step 6: Commit** `feat(esteiras): endpoints de follow-up e resumo de pendencias`.

---

### Task 5: Indicadores do dashboard

**Files:**
- Create: `apps/api/src/modules/esteira/followup.indicadores.ts`, `followup.indicadores.test.ts`
- Modify: `apps/api/src/modules/crm/credenciamentos.routes.ts`

**Interfaces:**
- Consumes: `classificarFollowUp`, `diasEntre` (Task 2); `painelSchema` (`credenciamentos.schemas.ts`, mesma janela `desde` do painel); `filtrosBase`/`funisPermitidos` de `credenciamentos.indicadores.ts` para o escopo.
- Produces:
  - `type IndicadorFollowUp = { operacao: Operacao; vencidas: number; paraHoje: number; proximas: number; futuras: number; parados: number; encerrados: number; contatosPorTipo: Record<string, number>; diasMedioSemContato: number | null; diasMedioSemContatoParados: number | null; responsaveis: Array<{ id: string | null; nome: string; vencidas: number; paraHoje: number; atrasoMedio: number | null; contatos: number; semAcao: number }> }`
  - `indicadoresDeFollowUp(entrada: { cartoes: Array<CartaoFollowUp & { responsavelId: string | null; responsavelNome: string | null }>; contatos: Array<{ tipo: string; autorId: string | null; autorNome: string | null }> }, hoje: string): Omit<IndicadorFollowUp, 'operacao'>` (pura).
  - `followUpDoPainel(desde: Date): Promise<IndicadorFollowUp[]>` (Prisma) e rota `GET /api/credenciamentos/follow-up?desde=` → `{ operacoes: IndicadorFollowUp[] }`.

- [ ] **Step 1: Write the failing tests** (função pura): com 3 cartões em acompanhamento (1 vencida há 4 dias do dono A, 1 para hoje do dono A, 1 sem ação do dono B) e 1 encerrado: `vencidas 1`, `paraHoje 1`, `parados 1`, `encerrados 1`; `diasMedioSemContato` é a média só dos em acompanhamento; linha do responsável A tem `vencidas 1`, `atrasoMedio 4`; `contatos` conta por `autorId` (um contato de B num cartão de A soma em B); `contatosPorTipo` agrupa por tipo; lista vazia devolve zeros e `null` nas médias (sem divisão por zero).
- [ ] **Step 2: Run** `npx vitest run apps/api/src/modules/esteira/followup.indicadores.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `indicadoresDeFollowUp` e `followUpDoPainel` (um funil por operação permitida, mesmo escopo e `filtrosBase` do `painelOperacoes`) e a rota.
- [ ] **Step 4: Run** o teste, depois `npm run typecheck`. Expected: PASS e sem erros.
- [ ] **Step 5: Commit** `feat(esteiras): indicadores de follow-up para o dashboard`.

---

### Task 6: Agenda real (web)

**Files:**
- Modify: `apps/web/src/lib/esteiraTypes.ts`
- Create: `apps/web/src/pages/esteira/followUpEsteira.ts`, `followUpEsteira.test.ts`
- Modify: `apps/web/src/pages/esteira/AgendaView.tsx`

**Interfaces:**
- Consumes: `GET /esteiras/:operacao/follow-up` (Task 4); `queryDosFiltros`, `parametroDaOperacao`, `PropsDaVisao` (`estadoEsteira.ts`).
- Produces:
  - Em `esteiraTypes.ts`: tipos `RespostaFollowUp` e `ItemFollowUp` espelhando a API, `VinculoResumo` com os três campos novos e `VinculoDetalhe.contatos`.
  - `GRUPOS_FOLLOWUP: Array<{ chave: 'vencidas'|'paraHoje'|'proximas'|'futuras'|'parados'; titulo: string; dica: string; tom: 'vermelho'|'ambar'|'azul'|'cinza'; borda: string }>` com os títulos e dicas exatos da spec; `rotuloPrazo(item: { diasAtraso: number | null; diasPara: number | null; diasSemContato: number | null }): { tom: 'vermelho'|'ambar'|'azul'|'cinza'; texto: string }` (`'5d em atraso'`, `'hoje'`, `'em 3d'`, `'12d sem contato'`, `'nunca contatado'`).

- [ ] **Step 1: Write the failing tests** em `followUpEsteira.test.ts`: `rotuloPrazo` para atraso 5, hoje (`diasPara: 0`), em 3, 12 dias sem contato e `diasSemContato: null`; `GRUPOS_FOLLOWUP` tem as cinco chaves na ordem da spec.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/esteira/followUpEsteira.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `followUpEsteira.ts` e os tipos.
- [ ] **Step 4: Run** o teste. Expected: PASS.
- [ ] **Step 5: Reescrever `AgendaView.tsx`** a partir de `AgendaDemo.tsx` (layout aprovado), trocando os dados em memória por `api.get<RespostaFollowUp>('/esteiras/<op>/follow-up?<queryDosFiltros>')`, com carregando/erro/vazio como a versão atual (`SkeletonBloco`, `Alerta`, `EmptyState`), a linha de reconciliação (`baseTotal`, `total`, `encerrados`) e o clique abrindo `DetalheVinculo` como hoje. Manter a pílula `Nd parado` de dias na etapa. Remover o seletor `?demo=1` do arquivo.
- [ ] **Step 6: Run** `npm run typecheck` e abrir `http://localhost:5174/esteira/starlink?visao=agenda`. Expected: sem erros; com a base local a Luisa aparece em **Parados** como "nunca contatado".
- [ ] **Step 7: Commit** `feat(esteiras): agenda com os grupos do follow-up`.

---

### Task 7: Gaveta — contatos e reagendamento (web)

**Files:**
- Create: `apps/web/src/pages/esteira/ContatosVinculo.tsx`
- Modify: `apps/web/src/pages/esteira/DetalheVinculo.tsx` (tipo `Aba`, lista de abas ~linha 34-38, render ~linha 211)

**Interfaces:**
- Consumes: `POST /esteiras/:operacao/vinculos/:id/contatos`, `DELETE .../contatos/:contatoId` e `PATCH .../vinculos/:id` (Task 3); `TIPOS_CONTATO` replicado no web em `followUpEsteira.ts` (`TIPOS_CONTATO_WEB`, mesmos seis valores).
- Produces: `ContatosVinculo({ detalhe, leitura, base, aoAtualizar }: { detalhe: VinculoDetalhe; leitura: boolean; base: string; aoAtualizar: (d: VinculoDetalhe) => void })`, mesma assinatura de `AbaNotas`.

- [ ] **Step 1: Implement `ContatosVinculo`** a partir do formulário do `AgendaDemo.tsx`: aviso da próxima ação atual (vermelho se vencida), os cinco campos obrigatórios com `max={hoje}` na data do contato, erros listados como no site, histórico de contatos (mais recente primeiro) com botão de excluir (`ConfirmDialog`), botão "Remover próxima ação" que chama `PATCH` com os dois campos `null`. `leitura` esconde o formulário e os botões.
- [ ] **Step 2: Em `DetalheVinculo.tsx`** adicionar a aba `contatos` ("Contatos") antes de "Notas" e renderizar `ContatosVinculo`; o retorno da API substitui o detalhe aberto (como `AbaNotas`).
- [ ] **Step 3: Run** `npm run typecheck`. Expected: sem erros.
- [ ] **Step 4: Verificação no navegador** (5174, Starlink, Agenda): abrir um card, registrar um contato com próxima ação em 3 dias e ver o card sair de Parados/Vencidas e entrar em Próximos 7 dias; tentar data de contato futura e ver o campo recusar. **Isto grava na base local** — pedir confirmação ao usuário e usar um parceiro de teste (`[TESTE]`), apagando-o depois.
- [ ] **Step 5: Commit** `feat(esteiras): aba de contatos e reagendamento na gaveta`.

---

### Task 8: Selo do menu e seção do Dashboard (web)

**Files:**
- Create: `apps/web/src/lib/useFollowUpPendentes.ts`, `apps/web/src/pages/dashboard/FollowUpPainel.tsx`
- Modify: `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/pages/DashboardsPage.tsx`, `apps/web/src/lib/types.ts`
- Modify: `apps/web/src/pages/esteira/followUpEsteira.ts` e `followUpEsteira.test.ts` (consolidação)

**Interfaces:**
- Consumes: `GET /esteiras/follow-up/resumo` (Task 4) e `GET /credenciamentos/follow-up?desde=` (Task 5); `IndicadorFollowUp` espelhado em `types.ts`.
- Produces:
  - `useFollowUpPendentes(): number` (soma `vencidas + hoje`, 0 em erro, atualiza ao navegar e a cada 5 min).
  - `consolidarFollowUp(ops: IndicadorFollowUp[]): Omit<IndicadorFollowUp, 'operacao'>` (soma contagens e `contatosPorTipo`, médias ponderadas, responsáveis unidos por `id`) em `followUpEsteira.ts`.
  - `FollowUpPainel({ desde }: { desde: string })`.

- [ ] **Step 1: Write the failing tests** de `consolidarFollowUp`: soma de duas operações (vencidas, parados, encerrados), `contatosPorTipo` somado, atraso médio de um responsável presente nas duas operações ponderado pelas vencidas (ex.: 3 vencidas a 3,0 dias e 1 a 7,0 dias → 4,0), `null` ponderado corretamente quando só uma operação tem dado.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/esteira/followUpEsteira.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `consolidarFollowUp` (extrair a lógica `somar` do `FollowUpDemo.tsx`). Run o teste. Expected: PASS.
- [ ] **Step 4: Implement `FollowUpPainel`** a partir do `FollowUpDemo.tsx` (mesmo layout, seletor TIM + Starlink / TIM / Starlink), trocando o dado fictício pela API; o texto "Contatos registrados" passa a dizer "no período" e usa a janela `desde` do Dashboard; sem operações, a seção não aparece (como `PainelOperacoes`). Montar em `DashboardsPage.tsx` logo após `<PainelOperacoes />`.
- [ ] **Step 5: Selo no `Sidebar.tsx`:** no item `/esteira`, mostrar o número de `useFollowUpPendentes()` quando > 0, com `aria-label` ("N pendências de follow-up"), visível também com o menu recolhido.
- [ ] **Step 6: Run** `npm run typecheck` e abrir `http://localhost:5174/dashboards`. Expected: sem erros; a seção aparece e os totais batem com a Agenda sem filtros.
- [ ] **Step 7: Commit** `feat(esteiras): secao Follow-up no dashboard e selo no menu`.

---

### Task 9: Limpeza do protótipo, smoke, e2e e verificação final

**Files:**
- Delete: `apps/web/src/pages/esteira/AgendaDemo.tsx`, `apps/web/src/pages/dashboard/FollowUpDemo.tsx`; remover o import e o `<FollowUpDemo />` de `DashboardsPage.tsx`.
- Modify: `scripts/smoke-esteiras.mjs`, `tests/e2e/esteira.spec.ts`

**Interfaces:**
- Consumes: todas as rotas das Tasks 3 a 5.

- [ ] **Step 1: Apagar os dois arquivos de protótipo** e as referências. Run `npm run typecheck`. Expected: sem erros e sem `?demo=1` em lugar nenhum (`grep -rn "demo" apps/web/src/pages/esteira apps/web/src/pages/dashboard` vazio).
- [ ] **Step 2: Smoke** — em `scripts/smoke-esteiras.mjs`, depois do roteiro existente e usando o parceiro `[TESTE]` que ele já cria: registrar contato válido (201 e o card sai de Parados), data futura (400), usuário só-TIM tentando `GET /starlink/follow-up` e `DELETE` de contato (404, Review Focus 5), `GET /follow-up` com `total + encerrados === baseTotal`, contato com data antiga não regride `ultimoContatoEm` (Review Focus 4). **Rodar só com confirmação do usuário** (`SMOKE_ESTEIRAS=1 SMOKE_DB_HOST_PERMITIDO=<host>`), porque grava na base de dev real.
- [ ] **Step 3: E2E** — em `tests/e2e/esteira.spec.ts` acrescentar o fluxo: abrir Agenda, abrir um parceiro, registrar contato com próxima ação em 3 dias e ver o parceiro em "Próximos 7 dias".
- [ ] **Step 4: Verificação completa** no PowerShell, na raiz do worktree: `npm run typecheck` e `npx vitest run`. Expected: tipos sem erro; toda a suíte PASS (relatar qualquer falha com a saída).
- [ ] **Step 5: Commit** `chore(esteiras): remove prototipo, acrescenta smoke e e2e do follow-up`.
- [ ] **Step 6: Entrega** — resumir ao usuário: o que mudou por arquivo, a migration (nome e que ainda não foi para produção), o que foi ou não rodado (smoke e e2e) e o que depende dele (push, deploy). **Não** fazer push nem deploy.
