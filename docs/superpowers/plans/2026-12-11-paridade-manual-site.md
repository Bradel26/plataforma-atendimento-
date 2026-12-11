# Paridade com o manual do site de prospecção (11/12/2026)

Fonte: `Manual_Site_Prospeccao_Starlink.docx` (Downloads do usuário), versão do site 5c3d6cd de 09/12.
Branch: `feat/paridade-manual-site` (worktree `.worktrees/agenda-enxuta`), base = prod 2c2ca7e.
**Não publicar sem autorização do usuário.** Roteiro de deploy: push na branch de release → workflow GHCR → docker pull → Redeploy.

Testes: `npx vitest run <arquivo>` pelo **PowerShell** (no Git Bash o vitest falha ao ler a config).
Typecheck: `npm run typecheck` (é `tsc -b`).

Marque `[x]` e anote o commit ao terminar cada item. Quem continuar (Codex) segue daqui.

## Bloco 1 — problemas reais

- [x] 1. Cartão salvo pela Prospecção nasce com status comercial "Aguardando contato", Status VSM "Não cadastrado ainda", pendência "Não cadastrado Vivensis" e microrregião (`apps/api/src/modules/campo/prospeccao/prospeccao.service.ts` `cadastrarAchado`) — `8c819f3`.
- [x] 2. Painel de apuração do Mapa respeita a microrregião (`apps/web/src/pages/campo/MapaView.tsx` ~116, `Indicadores marcadores={doMapa}`) — `798b34e`.
- [x] 3. Busca do Mapa: CNPJ, REV, nome fantasia, nome do contato, ignorando espaços (`mapaCampo.ts` `filtrarMarcadores` + marcador em `apps/api/src/modules/campo/mapa/mapa.service.ts`) — `0b56ce5`.
- [x] 4. Agenda: "REV452" acha "REV-452" (`apps/api/src/modules/esteira/filtros.ts` `condicaoDeBusca`) — `f9cca34`.
- [x] 5. Motivo de perda "Preço" não vira "Outro" (`apps/api/src/modules/campo/espelho/mapear.ts` MOTIVOS; enum `MotivoPerdaStarlink`) — `d60bc30`.
- [x] 6. Varredura da Receita bloqueia grandes redes (`varredura.service.ts` ~78, usar `nomeBloqueado`) — `f675825`.
- [x] 7. Contato em cartão espelhado não se desfaz na rodada seguinte do espelho — `9149ef1` (API bloqueia com 409; ficha orienta a registrar no site).

## Bloco 2 — conceitos do manual que faltam

Ficha
- [x] Sugestão de potencial 💡 (manual 2.5) com botão Usar/Trocar.
- [x] Filiais da empresa + Qtd. filiais = contagem (manual 4.5).
- [x] Segmento Móveis e eletro → canal Varejo + responsável Sunamita se vazio (4.3).
- [x] Campo "Responsável" no registro de contato (4.4).
- [x] Endereço, CEP, latitude/longitude na ficha.
- [x] Seletor de status comercial com 5 botões coloridos (4.1).
- [x] Situação do cadastro com cores (pílula) (2.4).

Cadastro feito na plataforma
- [x] Gera código REV sequencial (2.8).
- [x] Responsável pelo território quando vazio + microrregião automática (2.6).
- [x] Telefone: celular exige 9 após o DDD; mensagem "Use DDD + número" (2.7).

Mapa
- [x] Filtros no link (`?aba=mapa&uf=PA`).
- [x] Botão ⤢ (enquadrar pontos); destaque do ponto ao passar na lista; botão Exportar da lista filtrada.

Agenda
- [x] Etiqueta de Situação do cadastro no cartão; mensagem "Tudo em dia 🎉"; busca sem acento; Pendência VSM por trecho.

Conciliação
- [x] Ambíguos do espelho e correspondências ambíguas da importação entram na fila; importação pede resolver o par antes de repetir a linha. IDs VSM diferentes são protegidos também na fusão.
- [x] Cadastral: VSM vence Formulário; "já vendeu" = OU dos dois lados.
- [x] Tela pede motivo ao recusar.
- [x] Mestre sugerido: Formulário → sem ID VSM → mais antiga.

Importar/Modelo
- [x] Planilha modelo de 40 colunas.
- [x] Casar por CNPJ → ID VSM → razão+UF+cidade; campos comerciais só preenchem vazios.

Produtividade
- [x] Power BI embutido em seção recolhível.

## Bloco 3 — por último (decisões a confirmar com o usuário)
- [x] Carteira: manter a carteira atual por usuário, conforme decisão do usuário.
- [x] Origem: manter os tipos atuais, conforme decisão do usuário.

## Notas de andamento

Implementação retomada em 11/12/2026. Criada migração `20261211120000_ficha_starlink`; nenhuma migração foi aplicada e nada foi publicado. Verificação limitada a `git diff --check`; testes e typecheck não foram executados.

### Conclusão da revisão em 11/12/2026

O parágrafo anterior registra somente o primeiro commit (`fa5c0bf`). Na continuação foram corrigidos o schema da relação User/contato, a exclusão de filial, a autenticação do download do modelo, o reconhecimento e a gravação das 40 colunas, a proteção dos comerciais, as correspondências ambíguas e a busca REV na Agenda. Contagem de filiais agora é transacional.

Validações realizadas: Prisma Client gerado; typecheck de API, ponte e web aprovado; build da API e web aprovado; suíte completa com 240 arquivos e 2.775 testes aprovados; teste adicional dos comerciais (incluindo Não e zero) aprovado. `git diff --check` sem erros.

Limitação de ambiente: Docker Desktop local indisponível. A migração SQL não foi aplicada a banco local ou de produção e não houve validação visual autenticada com dados. A publicação continua pendente de autorização conforme o início deste documento.


Verificação do item 7: 948 testes passaram; typecheck de API, ponte e web passou. Revisão de segurança automática ficou indisponível (HTTP 429).

### Revisão do trabalho do Codex (11/12/2026, Claude)

Corrigido em `51e3030` (API) e no commit seguinte (tela):
- Migração renomeada para `20261211180000_ficha_starlink` (a original tinha data anterior à `20261211150000`, já aplicada em prod).
- Sequência do REV começa em **10000**: o site continua numerando os dele (maior + 1) e o espelho copia; com o mesmo critério aqui os códigos colidiriam.
- Status comercial, Status VSM, pendência, canal, prioridade e interesse só aceitam os valores das listas do site.
- Regra Móveis e eletro gravava canal `'Varejo'`, valor que não existe no site; agora `Varejo (ex.: Fujioka, Gazin...)`.
- Telefone do Novo parceiro aceita o 55 na frente.
- Fusão atualiza `telefoneNormalizado` junto com o telefone.
- "Responsável pelo contato" estava no formulário de reagendar; foi para o de registrar contato.
- Cores do site: botões de status com as cores das bolinhas do Mapa; Situação do cadastro com as 6 cores do manual (mapa único em `gavetaVinculo.ts`, usado na ficha e na Agenda); "Outro" mostra o texto original.
- Sugestão de potencial só aparece quando difere da faixa gravada.
- ⤢ enquadra as bolinhas visíveis (antes era igual ao ⌂ e ficava sobreposto aos controles); zoom máximo 16×.
- "Baixar modelo 40 colunas" saiu do Mapa e foi para a tela de importação da Esteira Starlink.

Validação: typecheck (api, ponte, web) e suíte completa, 240 arquivos e 2.781 testes.
Pendente: aplicar a migração (o entrypoint aplica no deploy), validação visual com dados, autorização para publicar.
