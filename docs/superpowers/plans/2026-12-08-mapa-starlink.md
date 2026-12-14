# Mapa na esteira Starlink — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Visão "Mapa" na esteira Starlink (PA/TO/MA/GO, calor por microrregião, bolinhas por etapa), igual à do site de prospecção.

**Architecture:** A geometria SVG do site da colega é dividida em arquivos estáticos do web (carregados sob demanda); a API ganha `GET /api/esteiras/:operacao/mapa` que agrega os vínculos do escopo (filtros + carteira) por `UF|microrregião` usando o índice de municípios. O web desenha o SVG em React puro.

**Tech Stack:** Express + Prisma (API), React + Vite + Tailwind (web), vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-mapa-starlink-design.md`

## Global Constraints

- Só STARLINK; TIM recebe 404 na rota e não vê a opção "Mapa".
- Escopo = `whereDaConsulta(operacao, filtros, agora)` (filtros + carteira + operações permitidas).
- UF/cidade do parceiro: a do contato, senão a da conta (igual ao card).
- Cores de dados só de `lib/viz` (`SERIES`/`ESTADO`), nunca da marca.
- Fonte dos dados geográficos: `scratchpad/prospec-atual/cloudflare/src/geo.json` e `public/static/state-outlines.json` (somente leitura; nada é escrito no Worker/D1 dela).
- vitest pelo PowerShell na raiz da worktree; typecheck por `npm run typecheck`.

## Review Focus

- Cidade com acento/caixa diferente ("Marabá", "MARABA ") → deve casar com `PA|maraba`.
- Cidade sem UF ou UF fora dos 4 estados → conta em `semLocalizacao`, não quebra.
- Mesmo nome de município em dois estados (ex.: "Palmeiras" GO/TO) → usa a UF do parceiro.
- Carteira vazia / filtros que zeram → mapa vazio com `max: 0`, sem divisão por zero no calor.
- Muitos parceiros na mesma microrregião → bolinhas espalhadas (espiral), não empilhadas.

---

### Task 1: Dados geográficos divididos

**Files:**
- Create: `scripts/geo/dividir-geo.mjs`
- Create (gerados, commitados): `apps/web/public/geo/visao-geral.json`, `apps/web/public/geo/{pa,to,ma,go}.json`, `apps/api/src/modules/esteira/mapa/geo-indice.json`

**Interfaces:**
- Produces:
  - `visao-geral.json`: `{ w, h, regioes: [{ n, uf, d, cx, cy }], contornos: { [UF]: d } }` (contornos de `state-outlines.json`).
  - `{uf}.json`: `{ uf, nome, w, h, municipios: [{ n, rg, d }], regioes: [{ n, d, lx, ly }] }` (cópia de `states[uf]`).
  - `geo-indice.json`: `{ municipios: { "PA|maraba": { municipio, regiao } }, centroides: { "PA|Marabá": [cx, cy] } }` (centroide da microrregião no SVG da visão geral).

- [ ] **Step 1:** Escrever o script (`node scripts/geo/dividir-geo.mjs <geo.json> <state-outlines.json>`), lendo os caminhos por argumento.
- [ ] **Step 2:** Rodar e conferir: 4 arquivos de estado, `geo-indice.json` com 745 municípios, `visao-geral.json` < 200 KB.
- [ ] **Step 3:** Commit `feat(esteira): geometria do mapa Starlink (PA/TO/MA/GO)`.

### Task 2: Agregação do mapa (função pura)

**Files:**
- Create: `apps/api/src/modules/esteira/mapa/mapa.ts`
- Test: `apps/api/src/modules/esteira/mapa/mapa.test.ts`

**Interfaces:**
- Produces:
  - `normalizarMunicipio(s: string): string` — sem acento, minúsculo, trim, espaços colapsados.
  - `type PontoMapa = { id: string; nome: string; uf: string | null; cidade: string | null; etapa: string }`
  - `type RespostaMapa = { regioes: Record<string, { uf: string; microrregiao: string; total: number; prontos: number }>; marcadores: Array<{ id; nome; uf; cidade; microrregiao; etapa; x: number; y: number }>; semLocalizacao: number; max: number }`
  - `agregarMapa(pontos: PontoMapa[]): RespostaMapa` — `prontos` conta etapa `SL_PRONTO_VENDA`; chave `UF|microrregião`; posição = centroide + espiral (k-ésimo ponto do grupo: ângulo `k*2.4`, raio `1.6*sqrt(k)`), arredondada a 0,1.

- [ ] **Step 1: Testes que falham**
  - `normalizarMunicipio(' Marabá ') === 'maraba'`; `'SÃO  FÉLIX do Xingu'` → `'sao felix do xingu'`.
  - `agregarMapa([{uf:'PA',cidade:'Marabá',etapa:'SL_PRONTO_VENDA',…},{uf:'pa',cidade:'MARABA',etapa:'SL_AGUARDANDO',…}])` → `regioes['PA|Marabá'].total === 2`, `prontos === 1`, `max === 2`, dois marcadores com x/y diferentes.
  - Sem cidade, UF `SP`, ou cidade desconhecida → `semLocalizacao === 3`, sem marcadores.
  - `agregarMapa([])` → `{ regioes: {}, marcadores: [], semLocalizacao: 0, max: 0 }`.
- [ ] **Step 2:** `npx vitest run apps/api/src/modules/esteira/mapa` → FAIL.
- [ ] **Step 3:** Implementar importando `geo-indice.json`.
- [ ] **Step 4:** Rodar → PASS.
- [ ] **Step 5:** Commit.

### Task 3: Rota `GET /api/esteiras/:operacao/mapa`

**Files:**
- Create: `apps/api/src/modules/esteira/mapa/mapa.service.ts`
- Modify: `apps/api/src/modules/esteira/esteiras.routes.ts` (junto às consultas, padrão de `/produtividade`: TIM → 404 antes de `exigirOperacao('LEITURA')`)

**Interfaces:**
- Consumes: `agregarMapa`, `whereDaConsulta`.
- Produces: `mapaDaOperacao(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaMapa>` — `prisma.credenciamento.findMany({ where, select: { id, contato: { nome, cidade, uf }, conta: { nome, cidade, uf }, estagio: { chave } } })`, monta `PontoMapa` (nome conta senão contato; cidade/uf contato senão conta), cache com `cacheDaEsteira` (60 s, chave org+usuário+filtros, como a Agenda).

- [ ] **Step 1:** Implementar serviço e rota.
- [ ] **Step 2:** `npm run typecheck` → sem erros; suíte da esteira (`npx vitest run apps/api/src/modules/esteira`) → PASS.
- [ ] **Step 3:** Commit.

### Task 4: Visão "Mapa" no web

**Files:**
- Modify: `apps/web/src/pages/esteira/estadoEsteira.ts` (`Visao` + `'mapa'`; `VISOES` inclui `'mapa'`; `visoesDaOperacao(op)` sem `'mapa'` na TIM)
- Modify: `apps/web/src/pages/esteira/EsteiraPage.tsx` (opções filtradas por `visoesDaOperacao`; visão `mapa` na TIM cai em `agenda`)
- Modify: `apps/web/src/lib/esteiraTypes.ts` (`RespostaMapa`)
- Create: `apps/web/src/pages/esteira/MapaView.tsx`, `apps/web/src/pages/esteira/mapaEsteira.ts`
- Test: `apps/web/src/pages/esteira/mapaEsteira.test.ts`, `estadoEsteira.test.ts`

**Interfaces:**
- Produces (`mapaEsteira.ts`):
  - `nivelDeCalor(total: number, max: number): 0..6` — igual ao dela (`max<=6` → `min(6,total)`; senão `round(total/max*6)` limitado a 1..6; 0 se total 0).
  - `corDaEtapa(chave: string): string` — Aguardando→SERIES[3], Em atendimento→SERIES[0], credenciamento/treinamento/parceiro/contrato→SERIES[4], Pronto p/ venda→ESTADO.bom, desvios→ESTADO.atencao, saídas→ESTADO.neutro.
  - `cidadesDaMicrorregiao(geoUf, microrregiao): string[]` — nomes dos municípios (`rg === microrregiao`).

- [ ] **Step 1: Testes que falham:** `nivelDeCalor(0,10)===0`, `(3,4)===3`, `(10,10)===6`, `(1,100)===1`; `estadoDaUrl('?visao=mapa').visao==='mapa'`; `visoesDaOperacao('TIM')` não contém `'mapa'`.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar `mapaEsteira.ts`, tipos e estado.
- [ ] **Step 4:** `MapaView`: busca `/esteiras/starlink/mapa?<queryDosFiltros>`; sem filtro de UF único → visão geral (`/geo/visao-geral.json`), com exatamente uma UF dos 4 → `/geo/{uf}.json` (cache em memória do módulo). Calor por classe de opacidade sobre `ESTADO.grave`; bolinhas só na visão geral; tooltip (nome, cidade·UF, etapa); clique na microrregião → `irPara('lista', {...filtros, ufs:[uf], cidades: cidadesDaMicrorregiao})` (na visão geral, buscar o `{uf}.json` antes); clique na bolinha → abre o cartão (mesmo mecanismo da Lista). Arrastar/zoom por `viewBox` (roda + arrasto). Legenda das etapas e aviso "N parceiros sem localização no mapa".
- [ ] **Step 5:** Testes → PASS; `npm run typecheck` → OK.
- [ ] **Step 6:** Commit.

### Task 5: Conferência

- [ ] **Step 1:** Suíte completa (`npx vitest run` pelo PowerShell) e `npm run typecheck`.
- [ ] **Step 2:** Abrir no navegador local a esteira Starlink → Mapa: visão geral, filtro de um estado, clique em microrregião, clique em bolinha. Print para o usuário.
- [ ] **Step 3:** Sem push: pedir autorização para publicar.
