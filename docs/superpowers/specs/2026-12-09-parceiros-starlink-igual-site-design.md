# Starlink na plataforma no formato do site da Luisa, com espelho

Data: 2026-12-09 · Branch: `feat/mapa-starlink` (worktree `.worktrees/agenda-enxuta`)

## Por quê

A equipe Starlink trabalha no site de prospecção da Luisa
(`prospeccao-starlink.bradel.workers.dev`, Cloudflare Worker + D1; código em
`github.com/marketingbradel-crypto/prospeccao-starlink`) e está acostumada com
aquele formato. O usuário quer a plataforma **sempre alimentada** com o que entra
no site dela e **funcionando igual** nas telas que a equipe usa, **sem mudar tudo
na plataforma** ("tentando ao máximo equilibrar").

Sucesso = quem usa o site dela abre a plataforma e acha as mesmas informações,
filtros, números e abas; nada do que já funciona na plataforma some.

## Decisões do usuário (09/12)

1. **A Esteira continua** sendo a casa dos parceiros Starlink (Agenda, Kanban,
   Funil, Lista ficam). Ela **ganha as informações do site dela** que faltam
   (campos, filtros, etiquetas). TIM não muda.
2. **As outras abas dela vão para o "Campo Starlink", no formato dela:** Mapa,
   Dashboard, Follow-up, Prospecção, Produtividade, Conciliação — mesmo visual,
   filtros e números.
3. **Sem Rota e sem Gerencial.**
4. **Espelho permanente** a cada 30 min: o que entra ou muda no site dela
   (empresas, contatos, follow-ups, pendentes) chega à plataforma. A equipe
   continua alimentando o site dela; os campos que vêm do espelho ficam **só
   leitura** na plataforma (senão a rodada seguinte desfaz a edição). Campos só
   da plataforma (notas internas etc.) continuam editáveis. O espelho pode ser
   desligado apagando as variáveis no Coolify.
5. **Dados copiados para o banco da plataforma** e telas refeitas na plataforma
   (não proxy ao vivo, não código dela embutido).
6. **Busca:** Serper.dev (conta Bradel, plano grátis sem cartão, chave só no
   Coolify `SERPER_API_KEY`; nunca a chave dela) + base da Receita como
   complemento gratuito.

## Metas, não metas, anti-metas

Metas
- Esteira Starlink com os campos, filtros e etiquetas do site dela.
- Campo Starlink com as 6 abas dela no formato dela.
- Mesmos números que o site dela (conferência automática painel a painel).
- Espelho a cada 30 min, só leitura no site dela.

Não metas
- Rota, Gerencial, sincronização da pasta de rede, backup/segurança/usuários
  do site dela.
- Escrever qualquer coisa no site dela.
- Mudar telas da plataforma que não sejam Esteira Starlink e Campo Starlink.

Anti-metas
- Remover ou quebrar algo que já funciona (Esteira TIM, visões da Esteira,
  Gestão, CRM).
- Duplicar parceiros (casar com os 925 cartões já importados).
- Custo inesperado (o usuário não aceita API que possa cobrar).
- Inventar coordenada: bolinha no município do cadastro.

## Restrições

- Multi-tenant: tabelas novas com `organizacaoId` na lista `COM_ORGANIZACAO`.
- Credenciais do site dela: o usuário cria um usuário papel **Consulta** (RBAC
  dela: admin/operador/consulta) e põe `SITE_ANTIGO_URL`, `SITE_ANTIGO_USUARIO`,
  `SITE_ANTIGO_SENHA` no Coolify. Não passam pelo Claude. Sem elas o espelho não
  roda. Login: `POST /login` (form `user`, `pass`) → cookie httpOnly.
- VPS com pouca CPU: espelho incremental (ver abaixo).
- Deploy pelo roteiro GHCR → docker pull → Redeploy; publicar só com autorização.
- O código dela é lido só para entender regras e fórmulas; nada de chaves,
  segredos ou cópia de arquivos dela para a plataforma.

## O que o site dela expõe (lido em 09/12)

- `GET /api/empresas` → todas (985) de uma vez, ~65 campos (lista em
  `.playwright-mcp/site-luisa/formas-api.json`), com `atualizado_em`.
- `GET /api/contatos/:id`, `/api/follow-up`, `/api/dashboard`, `/api/bootstrap`
  (vocabulários + polígonos de 76 microrregiões), `/api/prospeccao/pendentes`
  (289), `/pesquisas`, `/cron-status` (provider serper; 10 cidades/dia + 5 em
  redes sociais), `/api/conciliacao`.
- Prints de cada aba: `.playwright-mcp/site-luisa/*.png`.

## O que a plataforma já tem

- Esteira Starlink: `Credenciamento` + `CredenciamentoStarlink` (origemLead,
  faixaPotencial, vivensisStatus, jaVendeu, vendasVsm, instalacoesVsm, segmento,
  situacaoCadastro(+Obs), trabalhaTelecom, trilho derivado), responsável,
  observações, próxima ação; 925 cartões vindos do site dela, sem o id dela.
- Campo Starlink: Mapa, Conciliação, Prospecção (Receita + Serper/Places),
  Pendentes (origem SITE_ANTIGO prevista).
- Gestão → Produtividade.

## Abordagens consideradas

1. **Copiar os dados e refazer as telas na plataforma (escolhida).**
2. Telas consultando o site dela ao vivo — morre quando o site sair. Descartada.
3. Trazer o código das telas dela — outra stack, código dela. Descartada.
4. (Primeira versão deste doc) Módulo novo substituindo a Esteira Starlink —
   descartada pelo usuário: mudaria demais a plataforma.

## Desenho

### Fase 1 — Espelho

- Agendador 30/30 min (`setTimeout`+`setInterval`, em `main.ts` e `worker.ts`,
  trava Redis falha-fechada), só com as três variáveis.
- Login → `GET /api/empresas` (1 requisição).
- Ligação: tabela `espelho_vinculos (organizacaoId, idSiteAntigo, credenciamentoId)`;
  um cartão pode ter vários ids dela (os 35 já fundidos continuam fundidos; o
  espelho nunca recria duplicado fundido aqui). Primeira rodada casa os 925 por
  CNPJ, depois telefone, depois nome+cidade (regras da Conciliação); ambíguos vão
  para lista de conferência; sem par → cartão novo.
- Cópia fiel incremental: empresa com `atualizado_em` diferente do último visto é
  regravada nos campos espelhados. Etapa da Esteira continua derivada dos campos
  da plataforma; o status comercial dela é guardado como campo próprio.
- Responsável: casa por nome com usuário da plataforma; sem par → texto + lista
  "responsável sem usuário" para a gestão.
- Contatos: `GET /api/contatos/:id` só das empresas que mudaram (primeira carga em
  lotes com pausa); acrescentados pela chave do contato dela, nunca apaga
  histórico da plataforma; campos de próxima ação aceitam vazio para espelhados.
- Pendentes: `/api/prospeccao/pendentes` → `prospeccao_pendentes` origem
  SITE_ANTIGO; os que sumiram de lá saem da fila aqui.
- Empresa que sumiu de lá: cartão arquivado, não apagado.
- `espelho_execucoes`: início, fim, criadas, atualizadas, arquivadas, erros;
  visível para a gestão.
- Primeira tarefa: confirmar que o papel Consulta lê empresas, contatos e
  pendentes.

### Fase 2 — Esteira Starlink com as informações dela

- Colunas novas em `CredenciamentoStarlink`: statusComercial (5 valores dela),
  pendenciaVsm, canal, idVsm, codigoRev, prioridade, interesseParceiro,
  capacidadeVendasMes, jaStarlink, expAntenas, equipeTecnica, lojaFisica,
  qtdFiliais, possuiEstoque, produtos, microrregiao, datas do funil dela,
  ativacoesMes/Acum, siteInstagram, inscricaoEstadual, contato do responsável
  (nome, cargo, telefone, whatsapp, email), responsavelTexto.
- Ficha do cartão mostra esses campos (só leitura quando espelhados, com aviso
  "vem do site de prospecção").
- Filtros e etiquetas da Esteira Starlink com os nomes dela (status comercial,
  pendência VSM, situação do cadastro, potencial, canal, já vendeu, origem).
- Visões Agenda/Kanban/Funil/Lista e Esteira TIM inalteradas.

### Fases 3–5 — Abas do Campo Starlink no formato dela

- **Fase 3:** Mapa no formato dela (11 filtros + atalhos, apuração por estado,
  tabela "Empresas (N)") e **Dashboard** (14 painéis, chips-filtro).
- **Fase 4:** **Follow-up** (Vencidas, Para hoje, Próximos 7 dias, Futuros,
  Parados; 11 filtros) e **Produtividade** (pódio, ranking, instaladores sem
  venda, Exportar Excel).
- **Fase 5:** **Prospecção** (Serper principal + Receita; histórico; pendentes)
  e **Conciliação** no formato dela.
- Fórmulas copiadas das regras do código dela; durante o espelho, cada painel é
  conferido automaticamente contra `/api/dashboard` e `/api/follow-up` dela
  (relatório de diferenças).
- Serper: varredura automática da plataforma **desligada enquanto a dela roda**
  (as pendentes dela chegam pelo espelho; a cota grátis é única). Busca manual
  usa o Serper. Acabou a cota → aviso + só Receita; nunca contrata.

## Deixado para o construtor

- Formato das colunas e migrations; tamanho de lote e pausa da primeira carga.
- Componentes React reaproveitados vs. novos, desde que o visual bata com os prints.
