# Esteira Starlink com as informações do site — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Esteira Starlink mostra, filtra e etiqueta os campos que o espelho já copia do site da Luisa, com os nomes dela, e trava na tela o que vem do espelho.

**Architecture:** As colunas já existem em `CredenciamentoStarlink` e o espelho (Fase 1, em produção) já as grava. Esta fase é só leitura e apresentação: colunas da Lista (`colunas.ts`), filtros (`filtros.ts`), etiquetas (`movimento.ts`), um sinal `espelhado` no detalhe e `camposEspelhados` na estrutura; no web, tipos, estado dos filtros e a ficha (`CamposStarlink.tsx`, `DetalheVinculo.tsx`). Sem migration.

**Tech Stack:** Express + Prisma + zod (API), React + Vite (web), vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-parceiros-starlink-igual-site-design.md` (seção "Fase 2").

## Global Constraints

- TIM não muda: colunas, filtros, etiquetas e ficha da TIM ficam idênticos.
- Visões Agenda/Kanban/Funil/Lista continuam; nada some da Esteira Starlink.
- Os campos que só o site dela tem são **só leitura** na plataforma (não entram no schema de edição). Os campos já editáveis continuam editáveis em cartão **não** espelhado; em cartão espelhado ficam travados com o aviso exato: "Este dado vem do site de prospecção: altere lá, a plataforma copia em até 30 minutos."
- Rótulos e valores com os nomes dela (`listas.ts` do site dela): status comercial `Aguardando contato | Em atendimento | Pronto para venda | Não interessado | Sem retorno`; status VSM `Aprovado | Reprovado | Impossibilitado de ser cadastrado | Pendente | Não cadastrado ainda`; pendência VSM `Sem pendência | Falta assinar contrato | Falta treinar | Falta treinar e assinar contrato | Não cadastrado Vivensis | Sem classificação`; canal `Varejo (ex.: Fujioka, Gazin...) | Alaide | Bradel | Outro meio`; prioridade `Alta | Média | Baixa`; interesse `Sim | Talvez | A avaliar | Não`.
- Filtros usam **códigos** (A–Z, `_`) na URL, nunca o texto dela (o canal "Varejo (ex.: Fujioka, Gazin...)" tem vírgula e a lista na query é CSV).
- vitest roda pelo PowerShell a partir da raiz da worktree (`npx vitest run <arquivo>`); typecheck API `npx tsc -p apps/api/tsconfig.json --noEmit`, web `npx tsc -b apps/web`.
- Nada é publicado em produção sem autorização do usuário.

## Review Focus

1. Canal com vírgula: filtrar por "Varejo" pela URL tem de casar só o canal Varejo (códigos, não texto) — teste na Task 2.
2. Cartão não espelhado (criado pela plataforma ou espelho desligado): ficha editável como hoje, sem aviso — teste na Task 4 (API) e Task 6 (helper web).
3. Favorito salvo/URL antiga com filtros de antes continuam válidos; código desconhecido numa URL é descartado pelo web, não quebra a lista — teste na Task 5.
4. Pendência "Sem classificação": no banco é nulo ou o texto; o filtro casa os dois — teste na Task 2.
5. Arrastar no Kanban um cartão espelhado: o 409 `CAMPO_ESPELHADO` aparece com a mensagem (não um erro genérico) — conferir no `DialogoMovimento` durante a Task 6; se a mensagem do servidor não aparecer, ajustar ali.

---

### Task 1: Vocabulário do site e colunas da Lista

**Files:**
- Modify: `apps/api/src/modules/esteira/starlink.ts`
- Modify: `apps/api/src/modules/esteira/colunas.ts` (`especificasStarlink`)
- Test: `apps/api/src/modules/esteira/colunas.test.ts`

**Interfaces:**
- Produces (em `starlink.ts`): `STATUS_COMERCIAL`, `STATUS_VSM_SITE`, `PENDENCIAS_VSM`, `CANAIS_SITE`, cada um `Record<string /*código*/, string /*texto dela*/>`, códigos: `AGUARDANDO | EM_ATENDIMENTO | PRONTO_VENDA | NAO_INTERESSADO | SEM_RETORNO`; `APROVADO | REPROVADO | IMPOSSIBILITADO | PENDENTE | NAO_CADASTRADO`; `SEM_PENDENCIA | FALTA_CONTRATO | FALTA_TREINAR | FALTA_TREINAR_CONTRATO | NAO_CADASTRADO_VIVENSIS | SEM_CLASSIFICACAO`; `VAREJO | ALAIDE | BRADEL | OUTRO_MEIO`.
- Produces: colunas Starlink novas, todas `editavel: false`, chave = nome do campo em `CamposStarlink`: `statusComercial` (rótulo "Status comercial", `padrao: true`), `statusVsm` ("Status VSM"), `pendenciaVsm` ("Pendência VSM", `padrao: true`), `canal`, `idVsm` ("ID VSM"), `codigoRev` ("Código REV"), `prioridade`, `interesseParceiro` ("Interesse"), `capacidadeVendasMes` ("Capacidade de vendas/mês", numero), `jaStarlink`/`expAntenas`/`equipeTecnica`/`lojaFisica`/`possuiEstoque` (booleano3), `qtdFiliais` (numero), `produtos`, `microrregiao` ("Microrregião"), `siteInstagram` ("Site / Instagram"), `inscricaoEstadual`, `respNome` ("Contato: nome"), `respCargo`, `respTelefone`, `respWhatsapp`, `respEmail`, `responsavelTexto` ("Responsável no site"), as 8 datas (`dataLead` "Data do lead", `dataApresentacao`, `dataInteresse`, `dataCadastro`, `dataInicioCred` "Início do credenciamento", `dataCred` "Credenciado em", `dataPrimeiraVenda`, `dataUltimaVenda`; tipo data), `ativacoesMes`, `ativacoesAcum` (numero). Os textos dela são colunas `texto` (o valor guardado é o texto dela, não o código).

- [ ] **Step 1: Teste que falha** — em `colunas.test.ts`, `it('Starlink tem as colunas do site de prospecção, só leitura')`: para cada chave acima, `COLUNAS.STARLINK.find(c => c.chave === k)` existe, `editavel === false`, `campo === undefined`; `statusComercial` e `pendenciaVsm` com `padrao: true`; `valorDaColuna(fonte com campos.statusComercial='Em atendimento', 'statusComercial') === 'Em atendimento'`; `COLUNAS.TIM` sem nenhuma dessas chaves.
- [ ] **Step 2:** rodar `npx vitest run apps/api/src/modules/esteira/colunas.test.ts` — Expected: FAIL (coluna não encontrada).
- [ ] **Step 3:** constantes em `starlink.ts`; colunas com `deCampo('starlink', { ..., editavel: false })`.
- [ ] **Step 4:** rodar o mesmo teste — Expected: PASS; rodar `npx vitest run apps/api/src/modules/esteira` — Expected: PASS.
- [ ] **Step 5:** commit `feat(esteira): colunas da Lista Starlink com os campos do site de prospecção`.

### Task 2: Filtros com os nomes dela

**Files:**
- Modify: `apps/api/src/modules/esteira/filtros.ts`
- Test: `apps/api/src/modules/esteira/filtros.test.ts`

**Interfaces:**
- Consumes: códigos da Task 1.
- Produces: `FiltrosEsteira.starlink` ganha `statusComercial?: string[]`, `statusVsm?: string[]`, `pendenciaVsm?: string[]`, `situacaoCadastro?: SituacaoCadastroStarlink[]`, `canal?: string[]` (códigos) e `jaVendeu?: boolean`. Query: mesmos nomes, CSV de códigos; código fora do vocabulário → `ZodError` (400). `FILTROS_ESPECIFICOS.STARLINK` ganha, nesta ordem depois dos atuais: Status comercial, Status VSM, Pendência VSM, Situação do cadastro, Canal (todos `enum`, `multiplo: true`, opções código→texto) e Já vendeu (`booleano`).

- [ ] **Step 1: Testes que falham** em `filtros.test.ts`:
  - `parseFiltros({ statusComercial: 'EM_ATENDIMENTO,SEM_RETORNO' })` → `{ starlink: { statusComercial: ['EM_ATENDIMENTO','SEM_RETORNO'] } }`; `parseFiltros({ canal: 'Varejo' })` lança.
  - `whereDosFiltros('STARLINK', { starlink: { canal: ['VAREJO'] } }, agora)` contém `{ starlink: { is: { canal: { in: ['Varejo (ex.: Fujioka, Gazin...)'] } } } }`.
  - `pendenciaVsm: ['SEM_CLASSIFICACAO']` gera `OR` com `pendenciaVsm: null`, `pendenciaVsm: 'Sem classificação'` e `starlink: { is: null }`.
  - `jaVendeu: false` gera `NOT: { starlink: { is: { jaVendeu: true } } }`; `true` gera `{ starlink: { is: { jaVendeu: true } } }`.
  - `FILTROS_ESPECIFICOS.TIM` igual ao de antes (snapshot das chaves `['dep','trafegoPago','vendaLiberada']`).
- [ ] **Step 2:** `npx vitest run apps/api/src/modules/esteira/filtros.test.ts` — Expected: FAIL.
- [ ] **Step 3:** schema zod com `z.enum(códigos)`, conversão código→texto em `condicoesStarlink`, opções em `FILTROS_ESPECIFICOS`.
- [ ] **Step 4:** mesmo teste — Expected: PASS.
- [ ] **Step 5:** commit `feat(esteira): filtros Starlink com status comercial, status e pendência VSM, situação do cadastro, canal e já vendeu`.

### Task 3: Etiquetas com os nomes dela

**Files:**
- Modify: `apps/api/src/modules/esteira/movimento.ts` (`etiquetasDoVinculo`)
- Test: `apps/api/src/modules/esteira/vinculos.test.ts` (`describe('etiquetasDoVinculo')`)

**Interfaces:**
- Produces: etiquetas Starlink nesta ordem, só as preenchidas: `statusComercial`; `pendenciaVsm` (exceto "Sem classificação"); `statusVsm`, senão o rótulo de `vivensisStatus`; `VSM` só se `vsm === true` e `statusVsm` nulo; `Potencial <faixa>`; captação. TIM inalterada.

- [ ] **Step 1: Testes que falham:** `sl({ statusComercial: 'Em atendimento', pendenciaVsm: 'Falta treinar', statusVsm: 'Aprovado', vsm: true, faixaPotencial: 'MAIS_10', tipoCaptacao: 'LEAD_INBOUND' })` → `['Em atendimento','Falta treinar','Aprovado','Potencial 10+','Lead inbound']` (usar o rótulo real de `FAIXAS_POTENCIAL.MAIS_10`); `pendenciaVsm: 'Sem classificação'` não vira etiqueta; o caso antigo sem campos do site (`tipoCaptacao, vsm, vivensisStatus`) continua dando captação, VSM e Vivensis (reordenado conforme a regra).
- [ ] **Step 2:** `npx vitest run apps/api/src/modules/esteira/vinculos.test.ts -t etiquetasDoVinculo` — Expected: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo teste — Expected: PASS.
- [ ] **Step 5:** commit `feat(esteira): etiquetas Starlink com status e pendência do site de prospecção`.

### Task 4: Detalhe sabe que é espelhado; estrutura diz quais campos

**Files:**
- Modify: `apps/api/src/modules/esteira/vinculos.service.ts` (`VinculoDetalhe`, `montarDetalhe`)
- Modify: `apps/api/src/modules/esteira/consultas.service.ts` (`EstruturaEsteira`, `estruturaDaEsteira`)
- Modify: `apps/api/src/modules/esteira/importacao.ts` (exportar `CAMPOS_TRAVADOS_NO_ESPELHO`)
- Test: `apps/api/src/modules/esteira/espelhar.test.ts`, teste de serviço existente que cobre `obterVinculo` (procure com `grep -l obterVinculo apps/api/src/**/*.test.ts`)

**Interfaces:**
- Produces: `VinculoDetalhe.espelhado: boolean` (= `cartaoEspelhado(v.id)` para STARLINK; `false` para TIM, sem consulta). `EstruturaEsteira.camposEspelhados: string[]` = `CAMPOS_TRAVADOS_NO_ESPELHO` para STARLINK (`[...CAMPOS_ESPELHADOS, 'observacoes', 'proximaAcao', 'proximaAcaoEm']`, a mesma lista que `camposEspelhadosNaEdicao` usa — refatorar para usar a constante), `[]` para TIM.

- [ ] **Step 1: Testes que falham:** `CAMPOS_TRAVADOS_NO_ESPELHO` contém `statusComercial`, `observacoes`, `proximaAcao` e não contém `tipoCaptacao`, `mei`, `altCnae`; detalhe de cartão Starlink com `espelhoVinculo.count` = 1 e espelho ativo → `espelhado: true`; com espelho inativo (sem `ESPELHO_GRAVAR`) → `false`; TIM → `false` e `espelhoVinculo.count` não é chamado.
- [ ] **Step 2:** rodar os dois arquivos de teste — Expected: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** testes — Expected: PASS; `npx tsc -p apps/api/tsconfig.json --noEmit` limpo.
- [ ] **Step 5:** commit `feat(esteira): detalhe Starlink informa cartão espelhado e a estrutura lista os campos travados`.

### Task 5: Web — tipos e estado dos filtros

**Files:**
- Modify: `apps/web/src/lib/esteiraTypes.ts` (`CamposStarlink` com os campos novos, `VinculoDetalhe.espelhado`, `EstruturaEsteira.camposEspelhados`, `FiltrosEsteira.starlink` com as chaves da Task 2)
- Modify: `apps/web/src/pages/esteira/estadoEsteira.ts` (`normalizarFiltros`, `queryDosFiltros`)
- Test: `apps/web/src/pages/esteira/estadoEsteira.test.ts`

**Interfaces:**
- Consumes: códigos da Task 1 e chaves da Task 2 (o web repete as listas de códigos, como já faz com `VIVENSIS`/`FAIXAS`).

- [ ] **Step 1: Testes que falham:** `normalizarFiltros({ canal: 'VAREJO,XYZ', jaVendeu: 'true' })` → `{ starlink: { canal: ['VAREJO'], jaVendeu: true } }`; `queryDosFiltros({ starlink: { statusComercial: ['EM_ATENDIMENTO'], pendenciaVsm: ['SEM_CLASSIFICACAO'] } }).toString()` contém `statusComercial=EM_ATENDIMENTO` e `pendenciaVsm=SEM_CLASSIFICACAO`; um favorito antigo `{ starlink: { vivensis: ['PENDENTE'] } }` continua igual; `quantosFiltros` conta os novos.
- [ ] **Step 2:** `npx vitest run apps/web/src/pages/esteira/estadoEsteira.test.ts` — Expected: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** teste — Expected: PASS; `npx tsc -b apps/web` limpo.
- [ ] **Step 5:** commit `feat(esteira): web entende os filtros e campos do site de prospecção`.

### Task 6: Web — ficha do cartão

**Files:**
- Modify: `apps/web/src/pages/esteira/gavetaVinculo.ts` (helpers puros)
- Modify: `apps/web/src/pages/esteira/CamposStarlink.tsx`
- Modify: `apps/web/src/pages/esteira/DetalheVinculo.tsx`
- Test: `apps/web/src/pages/esteira/gavetaVinculo.test.ts`

**Interfaces:**
- Produces: `travadoPeloEspelho(detalhe: VinculoDetalhe, estrutura: EstruturaEsteira, nome: string): boolean` (= `detalhe.espelhado && estrutura.camposEspelhados.includes(nome)`); `secoesDoSite(c: CamposStarlink): Array<{ titulo: string; itens: Array<{ rotulo: string; valor: string }> }>` — só itens preenchidos, seção sem itens some; seções: "Comercial" (status comercial, status VSM, pendência VSM, canal, prioridade, interesse, ID VSM, código REV), "Perfil" (capacidade/mês, já Starlink, exp. antenas, equipe técnica, loja física, filiais, estoque, produtos, microrregião, site/Instagram, inscrição estadual), "Contato do parceiro" (nome, cargo, telefone, WhatsApp, e-mail), "Funil no site" (as 8 datas em `dd/mm/aaaa`, ativações mês/acumulado, responsável no site). Booleanos viram "Sim"/"Não"; nulo some.

- [ ] **Step 1: Testes que falham:** `travadoPeloEspelho` verdadeiro só com `espelhado` e campo na lista (cartão não espelhado → falso para `statusComercial` e `observacoes`); `secoesDoSite` com só `statusComercial` e `dataCred: '2026-11-03T00:00:00.000Z'` → duas seções, valor da data `03/11/2026` (sem deslocar o dia por fuso); campos todos nulos → `[]`.
- [ ] **Step 2:** `npx vitest run apps/web/src/pages/esteira/gavetaVinculo.test.ts` — Expected: FAIL.
- [ ] **Step 3:** helpers; em `CamposStarlink`, `pode(nome)` passa a exigir `!travadoPeloEspelho(...)`, faixa de aviso no topo quando `vinculo.espelhado` com o texto exato das Global Constraints, e as `secoesDoSite` em `CampoLeitura` abaixo das seções atuais; em `DetalheVinculo`, "Mover para…", observações e próxima ação desabilitados quando travados. Conferir o item 5 da Review Focus no `DialogoMovimento`.
- [ ] **Step 4:** teste — Expected: PASS; suíte inteira `npx vitest run` — Expected: tudo verde; `npx tsc -b apps/web` limpo.
- [ ] **Step 5:** commit `feat(esteira): ficha Starlink mostra os campos do site e trava o que vem do espelho`.
