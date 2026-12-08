# Mapa na esteira Starlink — desenho curto

## Por quê
A equipe Starlink usa o mapa do site de prospecção (Worker da colega) para ver onde
estão os parceiros. A gestora pediu que Mapa, Prospecção e Rota venham para a
plataforma, dentro da esteira Starlink, no formato que o pessoal já conhece. Este é
o primeiro dos três (não depende da sincronização das planilhas).

## Objetivos / não objetivos
- Objetivo: visão "Mapa" na esteira Starlink com o mesmo comportamento do mapa dela:
  visão geral PA/TO/MA/GO com calor por microrregião e bolinhas por etapa; ao filtrar
  um estado, o detalhe do estado com nome e total de cada microrregião.
- Clique na microrregião abre a Lista filtrada pelas cidades dela; clique na bolinha
  abre o cartão do parceiro. Arrastar e zoom.
- Respeita os filtros da esteira e a carteira do usuário (mesma `whereDaConsulta`).
- Não objetivo: TIM, mapa de ruas, geocodificação por endereço, outros estados.
- Anti-objetivo: parceiro sumir sem aviso — quem não tem cidade reconhecida entra num
  contador "sem localização no mapa".

## Abordagens
1. **Reaproveitar a geometria SVG dela (escolhida)**: idêntico ao que usam, sem custo
   nem serviço externo; arquivo dividido (visão geral ~150 KB, estados 360–590 KB,
   carregados sob demanda).
2. Leaflet + OpenStreetMap: diferente do que conhecem, depende de servidor de tiles.
3. Só tabela por microrregião: não atende ao pedido.

## Como
- Dados: `geo.json` dela dividido em `apps/web/public/geo/overview.json`,
  `contornos.json` e `{uf}.json`; o índice município→microrregião (100 KB) vai para a API.
- API: `GET /esteiras/:operacao/mapa` (só STARLINK; TIM 404), mesmos filtros e carteira.
  Busca id, nome, etapa e UF/cidade (contato, senão conta), resolve a microrregião pelo
  índice (nome normalizado sem acento) e devolve: `regioes` {`UF|MR`: total, prontos},
  `marcadores` (id, nome, uf, cidade, microrregiao, etapa), `semLocalizacao`, `max`.
  Posição das bolinhas (centroide + espalhamento) é calculada na API como no dela.
- Web: `MapaView` (SVG puro, React), opção "Mapa" no seletor só na Starlink.
  Cores das bolinhas pela etapa (cores de dados de `lib/viz`), legenda.
- Testes: agregação (função pura) e normalização de município; typecheck; conferência
  no navegador local.

## Mudança (08/12, depois do plano): módulo próprio "Campo Starlink"
O usuário decidiu tirar o Mapa da Esteira: Mapa, Rota e Prospecção ficam num módulo
separado, **Campo Starlink** (`/campo`, chave de permissão `campo`, abas Mapa / Rota /
Prospecção — as duas últimas "em construção"). Consequências:
- API: `GET /api/campo/mapa` (requireAuth + requireModulo('campo') + acesso à Starlink),
  mesma consulta (filtros + carteira). Código em `apps/api/src/modules/campo/`.
- Menu: só aparece para quem tem o módulo E acesso à Starlink; não-ADMIN precisa ser
  liberado em Configurações › Permissões.
- Clique na microrregião lista os parceiros dela embaixo do mapa (como no site dela),
  em vez de pular para a Lista da Esteira. Filtros: estado e grupos de etapa (legenda).
- Abrir o cartão do parceiro usa a gaveta da Esteira: só para quem também tem o módulo Esteira.
