# Follow-up nas esteiras (TIM e Starlink) — desenho

Data: 2026-12-03. Base: branch `local/esteiras-telefonia` (46d548d). Trabalho no branch `feat/esteiras-followup`, worktree `.worktrees/esteiras-followup`.

## Intenção e porquê

A equipe da Bradel que gerencia o site de prospecção Starlink (`prospeccao-starlink.bradel.workers.dev`, código em `github.com/marketingbradel-crypto/prospeccao-starlink`, pasta `cloudflare/`) acompanha os parceiros por um **follow-up**: cada empresa tem uma "próxima ação" com data, e a tela mostra o que está vencido, o que é para hoje, o que vem nos próximos dias e quem está parado sem ação agendada. Nenhum parceiro some do radar.

A esteira da plataforma (`/esteira/:operacao?visao=agenda`) hoje não tem isso. A visão Agenda só separa "paradas" e "em dia" pelos **dias na etapa**. O pedido: trazer a mesma lógica para a esteira e adaptar os dashboards para mostrar os dados do follow-up.

## Como o follow-up de origem funciona (fonte: `cloudflare/src/index.ts` rota `/api/follow-up` e `public/static/app.js`)

- Por empresa: `proxima_acao` (texto), `proxima_acao_data`, `data_ultimo_contato`.
- Grupos por diferença de dias entre hoje e `proxima_acao_data`: **Vencidas** (< 0), **Para hoje** (0), **Próximos 7 dias** (1–7), **Futuras** (> 7), **Parados** (sem ação agendada; ordenados por mais dias sem contato, "nunca contatado" no topo). Hoje: ordenado por prioridade; vencidas: mais atrasadas primeiro.
- Status "Não interessado" e "Sem retorno" saem do radar e são contados à parte. Uma linha de reconciliação mostra: base na carteira · em acompanhamento · encerrados (base = em acompanhamento + encerrados).
- Registrar um contato exige tipo, data, resumo, próxima ação e data da próxima ação. Ao salvar grava o histórico de contatos e atualiza, na empresa, último contato e próxima ação/data. Assim ninguém fica sem destino.
- Badge na aba = vencidas + hoje. Consultor de carteira só vê a própria carteira (travado no backend).
- Filtros: busca, responsável, UF, status, origem, potencial e outros.

## Como a plataforma é hoje (verificado no código)

- Card = `Credenciamento` (`apps/api/prisma/schema.prisma`), com `operacao` TIM ou STARLINK. Não tem próxima ação, data de retorno nem último contato próprio. Tem `ultimaInteracaoEm`, `estagioDesde` e `notas` (`CredenciamentoNota`).
- `AgendaView.tsx` consome `GET /esteiras/:operacao/lista` ordenado por `diasNaEtapa`, e usa `parado` (dias na etapa acima do limite da etapa) para agrupar.
- Nota (`adicionarNota`, `vinculos.service.ts`) conta como interação e, na Starlink, a primeira nota carimba `primeiroContatoEm` e move o card de Aguardando para Em atendimento.
- Visibilidade por carteira e por operação já é aplicada no backend (`politicaCredenciamentos`, `whereDaConsulta`, `acesso.ts`).
- Dashboards: `PainelOperacoes.tsx`, `GestaoPage.tsx`, `DesempenhoPage.tsx`, alimentados por `credenciamentos.indicadores.ts` e `indicadoresEsteira.ts` (regras puras). O papel de cada card vem da chave da etapa, não do nome.
- A agenda do CRM (`AgendaDaSemana`, `Activity`) é separada e **não** entra neste trabalho.

## Objetivos

1. Cada card da esteira passa a ter próxima ação, data da próxima ação e data do último contato, e a Agenda mostra os cinco grupos do follow-up.
2. Registrar contato pela gaveta do card (tipo, data, resumo, próxima ação, data), com histórico de contatos e atualização do card na mesma transação.
3. Dashboards com os indicadores do follow-up.
4. Mesma regra de acesso por carteira, aplicada no backend.

## Não objetivos

- Cadência automática (sequência de toques por etapa), lembretes ou notificações push/WhatsApp.
- Integrar com `Activity` / agenda semanal do CRM.
- Importar as empresas ou contatos do site da Starlink (pode virar pedido futuro).
- Alterar o Worker, o banco D1 ou a conta Cloudflare da equipe do site. Nenhuma credencial dela é necessária.
- Publicar em produção. Este trabalho termina em código testado no branch; push e deploy só quando o usuário pedir.

## Anti-objetivos

- Um parceiro sumir da Agenda por falta de data. Todo card não encerrado cai em algum grupo.
- Editar observação ou nota zerar o "tempo parado" ou mexer na próxima ação.
- Consultor ver follow-up de carteira alheia.

## Abordagens consideradas

1. **Campos próprios no card + tabela de contatos (escolhida pelo usuário).** Colunas novas em `Credenciamento` e modelo `CredenciamentoContato` para o histórico. É o modelo do site de origem; Agenda e dashboards leem direto.
2. Reaproveitar `Activity` (tarefa com prazo). Integra com a agenda semanal do CRM, mas `Activity` não se liga ao card e exigiria FK nova e a semântica de tarefa. Descartada pelo usuário.

## Desenho

### Dados (migration só aditiva, colunas anuláveis)

Em `Credenciamento`:
- `proximaAcao String?`, `proximaAcaoEm DateTime? @db.Date` (data sem hora), `ultimoContatoEm DateTime? @db.Date`.
- Índice `[organizacaoId, operacao, proximaAcaoEm]`.

Novo `CredenciamentoContato`: `id`, `credenciamentoId` (cascade), `tipo` (Ligação, WhatsApp, E-mail, Visita, Reunião, Outro), `data` (date), `resumo`, `proximaAcao`, `proximaAcaoEm`, `autorId`, `criadoEm`. Exclusão de um contato apaga só o registro do histórico; não recalcula o card.

Datas são tratadas no dia civil de America/Sao_Paulo (mesmo critério do `AgendaDaSemana`).

### API (`/api/esteiras/:operacao/...`, mesmo `requireModulo('esteira')` e níveis de acesso)

- `GET /follow-up`: retorna `{ hoje, total, baseTotal, encerrados, vencidas, hoje_list, proximas, futuras, parados, contagem }`, com os mesmos filtros da Lista (busca, responsável, UF, etapa…). Grupos calculados por função pura `classificarFollowUp(cards, hoje)` (testável). Cards em etapa de SAÍDA contam em `encerrados`, não nos grupos. Escopo da carteira aplicado pelo mesmo `where` da Lista.
- `POST /vinculos/:id/contatos`: valida os cinco campos obrigatórios (como no site), grava contato + atualiza `ultimoContatoEm`, `proximaAcao`, `proximaAcaoEm`, `ultimaInteracaoEm` na mesma transação, e aplica a mesma regra de "primeiro contato" da nota na Starlink. Exige nível EDICAO.
- `DELETE /vinculos/:id/contatos/:contatoId`.
- `PATCH /vinculos/:id` aceita editar próxima ação/data diretamente (reagendar sem registrar contato), com auditoria em `CredenciamentoAuditoria`.
- O detalhe do vínculo passa a incluir `contatos`.

### Agenda (web)

`AgendaView.tsx` troca "Precisam de atenção / Em dia" pelos grupos **Vencidas, Para hoje, Próximos 7 dias, Agendamentos futuros, Parados**, mais a linha de reconciliação e a barra de filtros existente. O cartão mostra a próxima ação (▸ texto), "Nd em atraso / em Nd / Nd sem contato / nunca contatado" e mantém a pílula de dias na etapa e a borda de urgência. Cuidado de nomenclatura: o "Parados" do follow-up significa "sem ação agendada"; a pílula "Nd parado" continua significando dias na etapa e o rótulo do card deixa essa diferença clara.

A gaveta (`DetalheVinculo`) ganha o formulário "Registrar contato" e a linha do tempo de contatos.

Badge do item de esteira no menu: vencidas + hoje da operação, dentro da carteira do usuário.

### Dashboards

Seção "Follow-up" em `PainelOperacoes` (por operação ou consolidado, como o seletor existente), e detalhe em `GestaoPage`:
- Contagem de vencidas, hoje, próximos 7 dias, futuras, parados e encerrados, batendo com a reconciliação da Agenda.
- Cobertura: % de cards em acompanhamento com próxima ação agendada.
- Vencidas por responsável e dias médios de atraso.
- Contatos registrados no período (por tipo e por responsável) e dias médios sem contato.
Os indicadores reusam as regras puras de `indicadoresEsteira.ts` (papel por chave, "em fluxo" exclui saídas).

### Testes

Unitários da `classificarFollowUp` (limites de 0, 7 e 8 dias, fuso, sem data, saídas, ordenação), testes de API (permissão, carteira, transação do contato, regra de primeiro contato Starlink) e um e2e curto do fluxo registrar contato → card muda de grupo. Vitest roda pelo PowerShell.

## Decisões minhas (a conferir)

- Vale para **TIM e Starlink**, não só Starlink: o modelo é do `Credenciamento` e a Agenda é compartilhada.
- Registrar contato conta como "primeiro contato" na Starlink, igual à nota.
- `ultimoContatoEm` é uma data informada pelo usuário no contato, separada de `ultimaInteracaoEm` (que também muda com movimentos e notas).
- Cards já existentes começam sem próxima ação e caem em "Parados" (nunca contatados no topo), como no site.
- Produção hoje não tem cadastros reais das esteiras, então não há backfill.

## Regras fechadas após a revisão do desenho

Respondidas pelo código (`catalogo.ts`, `movimento.ts`):
- **Encerrado = etapa do tipo SAÍDA**: TIM Desistência e Descredenciado; Starlink Nurture e Descartado. Todas as demais etapas, inclusive credenciado e ativo (Venda liberada, Acompanhamento, Pronto p/ venda), ficam em acompanhamento, como no site de origem, onde só "Não interessado" e "Sem retorno" saem. Nurture e Descredenciado continuam alcançáveis pelos Acompanhamentos já existentes (reativáveis).
- Vínculo arquivado nunca entra (já é regra da Lista).

Decisões minhas:
- **Filtros e reconciliação:** a reconciliação (base · em acompanhamento · encerrados) é sempre do escopo do usuário (carteira e operação), **sem** os filtros de tela. Os filtros só reduzem as listas dos grupos. Assim o dashboard, que não tem filtros, bate com a Agenda sem filtro.
- **"Responsável":** é o responsável do card (dono da carteira) em "vencidas por responsável". Nos contatos registrados, há duas contagens separadas: por quem registrou (`autorId`) e total por card.
- **Consolidado:** é a soma das operações que o usuário pode ver (`acesso.ts`), nunca de uma operação sem acesso. Usuário com uma só operação vê só ela.
- **Data de hoje:** calculada no servidor em America/Sao_Paulo e enviada pelo `/follow-up`. A data do contato não pode ser futura. A data da próxima ação pode ser passada (vira Vencida na hora, como no site).
- **PATCH de reagendar:** texto e data andam juntos. Limpar os dois é permitido e o card volta para Parados. Texto sem data ou data sem texto é rejeitado (400).
- **Excluir contato:** exige EDICAO, grava auditoria e não recalcula o card (como no site). Se o contato excluído era o mais recente, o card mantém os valores até o próximo registro ou reagendamento.
- **Borda de urgência do cartão:** passa a seguir o grupo (vermelha = vencida, âmbar = hoje, verde = demais). A pílula "Nd parado" de dias na etapa continua, separada.

## O que fica para quem constrói

Nomes finais de colunas e rótulos, ajuste visual dos cartões, layout dos gráficos do dashboard e quais filtros extras da Starlink (origem, potencial) entram já nesta entrega.
