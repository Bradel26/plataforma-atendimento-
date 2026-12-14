# Campo Starlink — Mapa e Dashboard no formato do site (Fase 3) — Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Campo Starlink ganha o Mapa no formato do site da Luisa e uma aba Dashboard com os 14 painéis dela, com os mesmos números, conferidos automaticamente contra o `/api/dashboard` dela a cada rodada do espelho.

**Architecture:** As regras dela viram funções puras na API (`campo/painel/`): classes (origem, pendência, status VSM), o cálculo do dashboard e a comparação com o dela. A API lê os cartões Starlink com `whereDaConsulta` (mesma carteira da Esteira), monta linhas, calcula e devolve; o web só desenha (SVG + Tailwind, sem biblioteca de gráfico). O Mapa existente (`MapaView.tsx`, SVG próprio) é adaptado: filtros, cores e apuração dela; bolinha continua no município (spec: não inventar coordenada). O espelho grava o texto bruto da origem e, ao fim de cada rodada, o resultado da conferência.

**Tech Stack:** Express + Prisma (migration SQL), React + Vite, vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-parceiros-starlink-igual-site-design.md` (Fases 3–5, "Fase 3").

**Regras do site dela:** levantadas de `fontes-externas/prospeccao-starlink/cloudflare/src/index.ts` (`construirWhere` 792-885, `/api/mapa` 2102-2141, `/api/dashboard` 2155-2349, `classeStatusVsm` 732-741), `public/static/app.js` (`renderApuracao` 1183-1377, `renderPainel` 1616-1715, `heatLevel` 1002) e `listas.ts`. Só leitura; nada é copiado do código dela, as fórmulas são reescritas.

## Global Constraints

- Esteira (TIM e Starlink), Gestão e CRM não mudam. As abas existentes do Campo (Prospecção, Conciliação) não mudam.
- Sem Rota e sem Gerencial. Sem biblioteca nova no web.
- Visibilidade: mesma carteira da Esteira (`whereDaConsulta('STARLINK', ...)`); gate `exigirStarlink` para Mapa e Dashboard.
- Nomes e cores dela: status comercial → amarelo `#e8b800` Aguardando contato, azul `#2f6fd0` Em atendimento, verde `#2e9e5b` Pronto para venda, vermelho `#cc3a26` Não interessado, laranja `#e8811f` Sem retorno, cinza `#9a948a` vazio/desconhecido. Calor das regiões: `#f1f3f6` (0), `#ffeda0`, `#fed976`, `#feb24c`, `#fd8d3c`, `#f03b20`, `#bd0026`.
- Constantes dela: `UNIVERSO_VSM = { GO: 220, MA: 170, PA: 287, TO: 120 }` (total 797); `EQUIPE_VENDAS = ['Leandro','Ronaldo','Luis Carlos','Mateus','Sunamita']`; `RESPONSAVEIS = ['Leandro','Ronaldo','Luis Carlos','Mateus','Sunamita','Elionay','Alessandra','Marcio Daniel']`; UFs do mapa PA, TO, MA, GO.
- Bolinha do Mapa no município do cadastro (já é assim), nunca coordenada inventada.
- vitest pelo PowerShell na raiz da worktree; typecheck `npx tsc -p apps/api/tsconfig.json --noEmit` e `npx tsc -b apps/web`. Migration: SQL escrito à mão em `apps/api/prisma/migrations/<timestamp>_.../migration.sql` (nunca `migrate dev` contra banco com dados).
- Nada publicado sem autorização.

## Review Focus

1. Cartão sem nenhum dado do site (criado na plataforma): entra no Dashboard como "Outros"/"Sem classificação"/"Não cadastrado ainda", nunca quebra o cálculo — teste na Task 3.
2. Valor estranho de pendência ("Falta treinar e contrato"): a classe segue a ordem de `else-if` dela (treinar+contrato antes de treinar) — teste na Task 2.
3. Série mensal com mês sem lead: % nulo (linha interrompida), não divisão por zero — teste na Task 3.
4. Site dela fora do ar no fim da rodada: a conferência falha sozinha e a rodada do espelho NÃO é marcada com erro — teste na Task 5.
5. Usuário com carteira própria (não gestor): Mapa e Dashboard mostram só a carteira dele, e a conferência (rodada como ADMIN) compara o total — conferido pelo uso de `whereDaConsulta` na Task 4 (teste com mock de `whereDaConsulta`).

---

### Task 1: Origem bruta no espelho, coluna da conferência e regravação única

**Files:**
- Create: `apps/api/prisma/migrations/20261210150000_campo_painel_conferencia/migration.sql`
- Modify: `apps/api/prisma/schema.prisma` (`CredenciamentoStarlink.origemContato String? @map("origem_contato")`, `EspelhoExecucao.conferencia Json?`)
- Modify: `apps/api/src/modules/esteira/starlink.ts` (`CAMPOS_STARLINK_VAZIO.origemContato: null`)
- Modify: `apps/api/src/modules/campo/espelho/mapear.ts` (`origemContato: texto(e.origem_contato)`)
- Test: `apps/api/src/modules/campo/espelho/mapear.test.ts`

**Interfaces:**
- Produces: `CamposStarlink.origemContato: string | null` (texto bruto dela, ex. "VSM Vivensis", "Formulário site", "Prospecção ativa"); `EspelhoExecucao.conferencia` (forma na Task 5).
- A migration termina com `UPDATE espelho_vinculos SET atualizado_em_dela = NULL;` para a próxima rodada regravar todos os cartões e preencher `origem_contato` (a rodada é incremental e pularia os que não mudaram).

- [ ] **Step 1:** teste `mapearEmpresa grava a origem bruta`: `mapearEmpresa(empresa({ origem_contato: ' VSM Vivensis ' })).campos.origemContato === 'VSM Vivensis'`; vazio → `null`.
- [ ] **Step 2:** `npx vitest run apps/api/src/modules/campo/espelho/mapear.test.ts` — Expected: FAIL.
- [ ] **Step 3:** schema, migration (ALTER TABLE `credenciamentos_starlink` ADD `origem_contato` TEXT; `espelho_execucoes` ADD `conferencia` JSONB; o UPDATE acima), `npx prisma generate` (em `apps/api`), vazio e mapeamento. `origemContato` entra em `CAMPOS_ESPELHADOS` sozinho (é chave de `CAMPOS_STARLINK_VAZIO`); colunas da Lista: `texto('origemContato', 'Origem (site)')` em `colunasDoSite`.
- [ ] **Step 4:** testes do espelho e da esteira — Expected: PASS; typecheck da API limpo.
- [ ] **Step 5:** commit `feat(campo): espelho grava a origem bruta do site e a execucao guarda a conferencia`.

### Task 2: Classes do site (puras)

**Files:**
- Create: `apps/api/src/modules/campo/painel/classes.ts`
- Test: `apps/api/src/modules/campo/painel/classes.test.ts`

**Interfaces:**
- Produces:
  - `type ClasseOrigem = 'VSM' | 'FORMULARIO' | 'OUTROS'`; `classeOrigem(origem: string | null): ClasseOrigem` — maiúsculas começa com "VSM" → VSM; minúsculas começa com "formul" → FORMULARIO; senão OUTROS.
  - `type ClassePendencia = 'SEM_CLASSIFICACAO' | 'NAO_CADASTRADO_VIVENSIS' | 'FALTA_TREINAR_CONTRATO' | 'FALTA_TREINAR' | 'FALTA_CONTRATO' | 'SEM_PENDENCIA'`; `classePendencia(p: string | null): ClassePendencia` — sobre `minúsculas(trim)`, nesta ordem: vazio ou "sem classificação" → SEM_CLASSIFICACAO; começa com "nao cadastr"/"não cadastr" → NAO_CADASTRADO_VIVENSIS; contém "treinar" e ("contrato" ou "assinar") → FALTA_TREINAR_CONTRATO; contém "treinar" → FALTA_TREINAR; contém "contrato" ou "assinar" → FALTA_CONTRATO; começa com "sem pend" → SEM_PENDENCIA; senão SEM_CLASSIFICACAO.
  - `type ClasseStatusVsm = 'APROVADO' | 'REPROVADO' | 'IMPOSSIBILITADO' | 'PENDENTE' | 'NAO_CADASTRADO'`; `classeStatusVsm(s: string | null)` — maiúsculas começa com "APROV" ou igual "CREDENCIADA" → APROVADO; começa com "REPROV" → REPROVADO; contém "IMPOSSIBILITADO" → IMPOSSIBILITADO; contém "PENDENTE" → PENDENTE; senão NAO_CADASTRADO.
  - `ROTULOS_PENDENCIA`, `ROTULOS_STATUS_VSM`, `ROTULOS_ORIGEM` (código → texto dela), `UNIVERSO_VSM`, `EQUIPE_VENDAS`, `RESPONSAVEIS_SITE`, `COR_DO_STATUS: Record<string, string>` (texto do status → hex; `corDoStatus(s)` com cinza por padrão), `nivelDeCalor(c: number, max: number): 0..6` (0 se c=0; c se max≤6; senão `clamp(round(c/max*6),1,6)`).

- [ ] **Step 1:** testes com os exemplos acima, incluindo: `classePendencia('Falta treinar e contrato') === 'FALTA_TREINAR_CONTRATO'`, `classePendencia('Não cadastrado Vivensis') === 'NAO_CADASTRADO_VIVENSIS'`, `classePendencia('xyz') === 'SEM_CLASSIFICACAO'`, `classeStatusVsm('Credenciada')` (maiúsculas iguais) → APROVADO, `classeStatusVsm('Impossibilitado de ser cadastrado')` → IMPOSSIBILITADO, `classeOrigem('Formulário site') === 'FORMULARIO'`, `classeOrigem(null) === 'OUTROS'`, `nivelDeCalor(3, 5) === 3`, `nivelDeCalor(10, 100) === 1`, `nivelDeCalor(0, 9) === 0`, `corDoStatus(null) === '#9a948a'`.
- [ ] **Step 2:** rodar — Expected: FAIL (módulo não existe).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): classes do site de prospeccao (origem, pendencia, status VSM)`.

### Task 3: Cálculo do Dashboard (puro)

**Files:**
- Create: `apps/api/src/modules/campo/painel/dashboard.ts`
- Test: `apps/api/src/modules/campo/painel/dashboard.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `type LinhaPainel = { id: string; nome: string; uf: string | null; cidade: string | null; status: string | null; pendenciaVsm: string | null; statusVsm: string | null; origem: string | null; responsavel: string | null; segmento: string | null /* rótulo */; faixa: string | null /* rótulo "10+ vendas/mês" */; vendasVsm: number | null; dataLead: Date | null; criadoEm: Date; dataCred: Date | null; idVsm: string | null; jaVendeu: boolean | null; telefone: string | null; canal: string | null; situacaoCadastro: string | null; trabalhaTelecom: boolean | null; jaStarlink: boolean | null; microrregiao: string | null }`.
  - `type ChipsDashboard = { origem?: ClasseOrigem[]; pendencia?: ClassePendencia[]; statusVsm?: ClasseStatusVsm[]; status?: string[]; responsavel?: string[] }` — OU dentro do grupo, E entre grupos. Ruling sobre a divergência dela (chip por texto exato × contagem por classe): aqui chip e contagem usam a mesma classe, para o card sempre bater com a lista.
  - `filtrarPorChips(linhas, chips): LinhaPainel[]`.
  - `calcularDashboard(linhas: LinhaPainel[], hoje: Date, leadsPorMes?: Record<string, number> | null): RespostaDashboard` com: `total`; `origem: Record<ClasseOrigem, number>`; `pendencia: Record<ClassePendencia, number>`; `statusVsm: Record<ClasseStatusVsm, number>`; `porStatus: Record<string, number>` (os 5 dela, zero incluído; vazio não entra); `vendasPorUf: Record<string, number>` (Σ vendasVsm > 0); `vendasPorConsultor: Record<string, number>` (só `EQUIPE_VENDAS`, zeros mantidos); `porUf`; `cobertura: Array<{ uf; mapeadas /* origem VSM */; universo; pct /* 1 casa */; totalUf; outras; formulario }>` para as 4 UFs + `mapeadasTotal`, `universoTotal`; `porFaixa: Array<[rotulo, n]>` nas 10 faixas em ordem + `semFaixa`; `porSegmento: Array<[rotulo ou '—', n]>` decrescente; `serieMensal: Array<{ mes: 'AAAA-MM'; leads: number; creds: number; pct: number | null }>`; `conversaoGeral: number | null`.
  - Série: leads pelo mês de `dataLead ?? criadoEm`; creds pelo mês de `dataCred` só com `idVsm` preenchido; contínua do primeiro mês até max(último, mês de `hoje`), cortada nos últimos 12; `leadsPorMes` (quando vier) substitui os leads; `pct = round(creds/leads*100)`, nulo se leads = 0; `conversaoGeral = round(Σcreds/Σleads*100)`, nulo se Σleads = 0.

- [ ] **Step 1: Testes:** 3 linhas de exemplo → `origem` {VSM:1, FORMULARIO:1, OUTROS:1}; linha sem nenhum campo do site → OUTROS, SEM_CLASSIFICACAO, NAO_CADASTRADO, `semFaixa` 1, segmento '—'; `vendasPorConsultor` tem as 5 chaves mesmo zeradas e ignora "Elionay"; cobertura PA com 2 VSM → `pct` 0.7 (2/287); série com fev sem lead e 1 cred → `pct` nulo; `leadsPorMes` substitui; série > 12 meses corta; `filtrarPorChips` com `origem:['VSM'], status:['Em atendimento']` é E entre grupos.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): calculo do dashboard com as formulas do site de prospeccao`.

### Task 4: Rotas do Dashboard e linhas do painel

**Files:**
- Create: `apps/api/src/modules/campo/painel/painel.service.ts`
- Modify: `apps/api/src/modules/campo/campo.routes.ts`
- Test: `apps/api/src/modules/campo/painel/painel.service.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3; `whereDaConsulta` de `esteira/consultas.service.ts`.
- Produces:
  - `linhasDoPainel(): Promise<LinhaPainel[]>` — `prisma.credenciamento.findMany({ where: await whereDaConsulta('STARLINK', {}), select: ... })`, nome da conta senão do contato, cidade/UF do contato senão da conta, `responsavel = starlink.responsavelTexto ?? responsavel.nome`, segmento/faixa por rótulo (`SEGMENTOS`, `FAIXAS_POTENCIAL`), telefone do contato.
  - `parseChips(query): ChipsDashboard` — query CSV `origem`, `pendencia`, `statusVsm`, `status`, `responsavel`; código desconhecido → 400 (zod).
  - `GET /api/campo/dashboard?<chips>` (`exigirStarlink`) → `RespostaDashboard`, com `leadsPorMes` da última conferência com dados dela (Task 5; nulo antes dela existir).
  - `GET /api/campo/dashboard/empresas?<chips>&cartao=<grupo>:<valor>` → `{ empresas: Array<Pick<LinhaPainel,'id'|'nome'|'cidade'|'uf'|'status'|'responsavel'|'telefone'>> }` — o drill dos painéis 1–4 (`cartao` = `origem:VSM`, `pendencia:FALTA_TREINAR`, `statusVsm:APROVADO` ou `status:Em atendimento`).
- [ ] **Step 1:** testes com `prisma` e `whereDaConsulta` mockados: o `where` passado é o de `whereDaConsulta('STARLINK', {})`; `responsavelTexto` tem prioridade sobre o usuário; `parseChips({ origem: 'VSM,XYZ' })` lança; drill `cartao=pendencia:FALTA_TREINAR` devolve só essas.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** implementar; registrar as rotas antes das rotas de conciliação.
- [ ] **Step 4:** rodar + typecheck — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): rotas do dashboard e drill dos cartoes`.

### Task 5: Conferência automática contra o site dela

**Files:**
- Create: `apps/api/src/modules/campo/painel/conferencia.ts`
- Modify: `apps/api/src/modules/campo/espelho/cliente.ts` (`dashboard(): Promise<DashboardDela>` lendo `/api/dashboard`)
- Modify: `apps/api/src/modules/campo/espelho/espelho.service.ts` (depois de fechar os números da rodada, só com `gravar`)
- Modify: `apps/api/src/modules/campo/campo.routes.ts` (`GET /campo/espelho` devolve `conferencia` da última execução)
- Test: `apps/api/src/modules/campo/painel/conferencia.test.ts`, `apps/api/src/modules/campo/espelho/espelho.service.test.ts`

**Interfaces:**
- Produces: `type Conferencia = { em: string; total: { dela: number; nossa: number }; diferencas: Array<{ painel: string; chave: string; dela: number; nossa: number }>; leadsPorMes: Record<string, number> | null; erro?: string }`; `compararDashboard(dela: DashboardDela, nossa: RespostaDashboard): Conferencia['diferencas']` — compara total, origem (`origem_vsm/_formulario/_outros`), as 6 pendências (`pend_*`, `sem_pendencia`), os 5 `vsm_*`, `por_status`, `por_uf`, `vendas_por_uf`, `vendas_por_consultor`, `por_faixa` + `sem_faixa`, `por_segmento`, `cobertura_vsm[].mapeadas/formulario`, e os `creds` da `serie_mensal`; só entram os pares diferentes. `leadsPorMes` = `serie_mensal` dela (mês → leads), guardado para o Dashboard (ela substitui leads por um volume manual que só aparece no `/api/dashboard`).
- Na rodada: `try { conferencia = compararDashboard(await cliente.dashboard(), calcularDashboard(await linhasDoPainel(), new Date())) } catch (e) { conferencia = { erro: codigo } }` — falha da conferência **não** marca a rodada com erro; grava em `espelhoExecucao.conferencia`.

- [ ] **Step 1:** testes: números iguais → `diferencas` vazio; `vendas_por_consultor.Mateus` 3×2 → uma diferença `{ painel: 'Venda por consultor', chave: 'Mateus', dela: 3, nossa: 2 }`; na rodada, `cliente.dashboard` rejeitando → execução terminada sem `erro` e com `conferencia.erro`; simulação (`gravar: false`) não confere.
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar + typecheck — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): conferencia automatica do dashboard contra o site a cada rodada`.

### Task 6: Mapa — dados no formato dela (API)

**Files:**
- Modify: `apps/api/src/modules/campo/mapa/mapa.ts`, `mapa.service.ts`
- Test: `apps/api/src/modules/campo/mapa/mapa.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `MarcadorMapa` ganha `status: string | null`, `cor: string` (`corDoStatus`), `pendenciaClasse: ClassePendencia`, `origemClasse: ClasseOrigem`, `canal: string | null`, `responsavelSite: string | null`, `telefone: string | null`, `jaStarlink: boolean | null`, `faixa: string | null` (rótulo). `regioes[*]` ganha `credenciados` (status "Pronto para venda"); `prontos` continua. Nada é removido.
- [ ] **Step 1:** teste em `agregarMapa`: marcador com `statusComercial 'Em atendimento'` → `cor '#2f6fd0'`; sem status → cinza; `credenciados` conta "Pronto para venda".
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** implementar (select do serviço ganha os campos do site).
- [ ] **Step 4:** rodar — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): mapa devolve status, cor e classes do site de prospeccao`.

### Task 7: Mapa — tela no formato dela (web)

**Files:**
- Modify: `apps/web/src/pages/campo/mapaCampo.ts`, `MapaView.tsx`
- Test: `apps/web/src/pages/campo/mapaCampo.test.ts`

**Interfaces:**
- Produces: `FiltroMapa` com os filtros dela, nesta ordem: Estado, Microrregião, Segmento, Status comercial, Potencial, Pendência (VSM) (classe), Situação do cadastro, Já fez venda?, Responsável (nomes do site), Canal; atalhos (caixas) "Só pronto p/ venda" (status = Pronto para venda), "Só potenciais" (status ∈ Aguardando contato, Em atendimento), "Internet / Telecom" (`trabalhaTelecom || jaStarlink`); busca em nome, cidade, telefone. `apuracao(marcadores, metrica: 'EMPRESAS'|'CONTATADAS'|'QUALIFICADAS'|'VENDAS')` → por UF `{ valor, vsm, universo, pct, outras }` com as regras dela (Contatadas: status preenchido e ≠ Aguardando contato; Qualificadas: Em atendimento ou Pronto para venda; Vendas: `jaVendeu`; Empresas: % = VSM ÷ universo). Bolinha com `cor` do marcador; legenda com as 5 cores dela. Tabela "Empresas (N)" sem limite de 300, colunas: Empresa (✓ se vendeu), Cidade/UF, Segmento, Potencial, Status (bolinha), Contato, Responsável; ordem por nome. Ruling: os filtros "grupo da etapa" e "origem" saem do Mapa (ela não tem; a etapa continua na Esteira).
- [ ] **Step 1:** testes de `filtrarMarcadores` (cada filtro novo e os 3 atalhos) e de `apuracao` (as 4 métricas, % VSM do PA com 2 VSM = 0.7).
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** implementar helpers e a tela.
- [ ] **Step 4:** rodar + `npx tsc -b apps/web` — Expected: PASS.
- [ ] **Step 5:** commit `feat(campo): mapa no formato do site de prospeccao`.

### Task 8: Aba Dashboard (web)

**Files:**
- Create: `apps/web/src/pages/campo/painelCampo.ts`, `DashboardView.tsx`
- Modify: `apps/web/src/pages/campo/CampoPage.tsx` (aba `dashboard` entre Mapa e Prospecção)
- Test: `apps/web/src/pages/campo/painelCampo.test.ts`

**Interfaces:**
- Consumes: `GET /campo/dashboard`, `/campo/dashboard/empresas`, `/campo/espelho` (só gestão vê a linha da conferência).
- Produces: `queryDosChips(chips): string`; `barras(pares: Array<[string, number]>, foraDaEscala?: string[]): Array<{ rotulo; n; largura /* 0–100 */ }>`; `acumulado(serie): Array<{ mes; leads; creds; pct }>`; `corDaCobertura(pct)`: ≥80 verde, ≥40 amarelo, senão laranja. A tela: 5 grupos de chips (Origem, Status Vivensis, Status VSM, Status comercial, Consultor) e os 14 painéis na ordem dela (Origem dos leads; Status Vivensis; Status VSM; Status comercial; Venda por estado; Venda por consultor; Por status comercial; Distribuição por estado; Cobertura VSM por estado; Captação por formulário por estado; Por potencial de vendas/mês; Por segmento; Evolução mensal; Conversão de leads em credenciamentos). Cartões dos painéis 1–4 abrem a lista do drill; clicar numa empresa abre a gaveta da Esteira (`DetalheVinculo`, como o Mapa já faz). Para gestão: linha "Conferência com o site: igual" ou "N diferenças" com a lista.
- [ ] **Step 1:** testes dos 4 helpers (barra "Sem classificação" fora da escala; `pct` nulo vira linha interrompida; `corDaCobertura(79.9)` amarelo).
- [ ] **Step 2:** rodar — Expected: FAIL.
- [ ] **Step 3:** helpers e tela.
- [ ] **Step 4:** suíte inteira `npx vitest run` + typecheck web e API — Expected: verde.
- [ ] **Step 5:** commit `feat(campo): aba Dashboard no formato do site de prospeccao`.
