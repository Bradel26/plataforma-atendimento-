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
- [ ] Sugestão de potencial 💡 (manual 2.5) com botão Usar/Trocar.
- [ ] Filiais da empresa + Qtd. filiais = contagem (manual 4.5).
- [ ] Segmento Móveis e eletro → canal Varejo + responsável Sunamita se vazio (4.3).
- [ ] Campo "Responsável" no registro de contato (4.4).
- [ ] Endereço, CEP, latitude/longitude na ficha.
- [ ] Seletor de status comercial com 5 botões coloridos (4.1).
- [ ] Situação do cadastro com cores (pílula) (2.4).

Cadastro feito na plataforma
- [ ] Gera código REV sequencial (2.8).
- [ ] Responsável pelo território quando vazio + microrregião automática (2.6).
- [ ] Telefone: celular exige 9 após o DDD; mensagem "Use DDD + número" (2.7).

Mapa
- [ ] Filtros no link (`?aba=mapa&uf=PA`).
- [ ] Botão ⤢ (enquadrar pontos); destaque do ponto ao passar na lista; botão Exportar da lista filtrada.

Agenda
- [ ] Etiqueta de Situação do cadastro no cartão; mensagem "Tudo em dia 🎉"; busca sem acento; Pendência VSM por trecho.

Conciliação
- [ ] Ambíguos do espelho e da importação entram na fila.
- [ ] Cadastral: VSM vence Formulário; "já vendeu" = OU dos dois lados.
- [ ] Tela pede motivo ao recusar.
- [ ] Mestre sugerido: Formulário → sem ID VSM → mais antiga.

Importar/Modelo
- [ ] Planilha modelo de 40 colunas.
- [ ] Casar por CNPJ → ID VSM → razão+UF+cidade; comercial só preenche vazio.

Produtividade
- [ ] Power BI embutido em seção recolhível.

## Bloco 3 — por último (decisões a confirmar com o usuário)
- [ ] Carteira: no site, Mapa/Dashboard/Produtividade/Exportar mostram a base inteira.
- [ ] Origem: separar Prospecção comercial (consultor) / automática sistema / Rota-visita.

## Notas de andamento


Verificação do item 7: 948 testes passaram; typecheck de API, ponte e web passou. Revisão de segurança automática ficou indisponível (HTTP 429).
