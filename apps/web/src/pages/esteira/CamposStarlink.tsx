import type { CamposStarlink as Campos, EstruturaEsteira, VinculoDetalhe } from '../../lib/esteiraTypes';
import { BotaoTriEstado } from './BotaoTriEstado';
import { CampoData, CampoLeitura, CampoNumero, CampoSelecao, Secao } from './camposUi';
import { AVISO_ESPELHO, campoEditavel, secoesDoSite, travadoPeloEspelho } from './gavetaVinculo';

type TriEstado =
  | 'cnpjApto'
  | 'mei'
  | 'altCnae'
  | 'vsm'
  | 'treinamento'
  | 'parceiro'
  | 'contrato'
  | 'prontoVenda'
  | 'perdido'
  | 'jaVendeu'
  | 'trabalhaTelecom';

const TRILHO: ReadonlyArray<{ campo: TriEstado; rotulo: string; dica?: string }> = [
  { campo: 'cnpjApto', rotulo: 'CNPJ apto', dica: 'Leva a Em credenciamento' },
  { campo: 'vsm', rotulo: 'VSM' },
];
const DEPOIS_DA_VIVENSIS: ReadonlyArray<{ campo: TriEstado; rotulo: string; dica?: string }> = [
  { campo: 'treinamento', rotulo: 'Treinamento', dica: 'Exige CNPJ apto, VSM e Vivensis aprovado' },
  { campo: 'parceiro', rotulo: 'Parceiro (convertido)' },
  { campo: 'contrato', rotulo: 'Contrato assinado' },
  { campo: 'prontoVenda', rotulo: 'Pronto p/ venda' },
];
const DESVIOS: ReadonlyArray<{ campo: TriEstado; rotulo: string }> = [
  { campo: 'mei', rotulo: 'Quer abrir MEI' },
  { campo: 'altCnae', rotulo: 'Alteração de CNAE' },
];

/**
 * Campos da Starlink (spec 4.6/5.2). A etapa é derivada no servidor: cada
 * gravação devolve o vínculo com a etapa nova. Tri-estado com `BotaoTriEstado`
 * (clicar no ativo volta a vazio); nada aqui converte `null` em NÃO.
 */
export function CamposStarlink({
  vinculo,
  estrutura,
  leitura,
  salvarCampos,
}: {
  vinculo: VinculoDetalhe;
  estrutura: EstruturaEsteira;
  leitura: boolean;
  salvarCampos: (campos: Partial<Campos>) => void;
}) {
  const c = vinculo.campos as Campos;
  // Cartão do site de prospecção: o que o espelho grava fica só leitura (a próxima rodada desfaria a edição).
  const pode = (nome: keyof Campos) => !leitura && campoEditavel(estrutura.colunas, nome) && !travadoPeloEspelho(vinculo, estrutura, nome);
  const doSite = secoesDoSite(c);
  const opcoes = (chave: string) => estrutura.colunas.find((col) => col.chave === chave)?.opcoes ?? [];
  const tri = (item: { campo: TriEstado; rotulo: string; dica?: string }) => (
    <BotaoTriEstado
      key={item.campo}
      rotulo={item.rotulo}
      dica={item.dica}
      valor={c[item.campo]}
      desabilitado={!pode(item.campo)}
      aoMudar={(v) => salvarCampos({ [item.campo]: v })}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      {vinculo.espelhado && (
        <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {AVISO_ESPELHO}
        </p>
      )}
      <Secao titulo="Entrada">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <CampoSelecao
            rotulo="Captação"
            valor={c.tipoCaptacao}
            opcoes={opcoes('tipoCaptacao')}
            desabilitado={!pode('tipoCaptacao')}
            aoSalvar={(v) => salvarCampos({ tipoCaptacao: v as Campos['tipoCaptacao'] })}
          />
          <CampoSelecao
            rotulo="Origem do lead"
            valor={c.origemLead}
            opcoes={opcoes('origemLead')}
            desabilitado={!pode('origemLead')}
            aoSalvar={(v) => salvarCampos({ origemLead: v as Campos['origemLead'] })}
          />
          <CampoSelecao
            rotulo="Potencial (vendas/mês)"
            valor={c.faixaPotencial}
            opcoes={opcoes('faixaPotencial')}
            desabilitado={!pode('faixaPotencial')}
            dica="Capacidade estimada de vendas por mês."
            aoSalvar={(v) => salvarCampos({ faixaPotencial: v as Campos['faixaPotencial'] })}
          />
          <CampoData
            rotulo="Primeiro contato"
            valor={c.primeiroContatoEm}
            desabilitado={!pode('primeiroContatoEm')}
            dica="A primeira nota também registra o contato."
            aoSalvar={(v) => salvarCampos({ primeiroContatoEm: v })}
          />
        </div>
      </Secao>

      <Secao titulo="Perfil da empresa">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <CampoSelecao
            rotulo="Segmento"
            valor={c.segmento}
            opcoes={opcoes('segmento')}
            desabilitado={!pode('segmento')}
            aoSalvar={(v) => salvarCampos({ segmento: v as Campos['segmento'] })}
          />
          <CampoSelecao
            rotulo="Situação do cadastro"
            valor={c.situacaoCadastro}
            opcoes={opcoes('situacaoCadastro')}
            desabilitado={!pode('situacaoCadastro')}
            dica="Pendência cadastral no Vivensis. Não muda a etapa."
            aoSalvar={(v) => salvarCampos({ situacaoCadastro: v as Campos['situacaoCadastro'] })}
          />
          {c.situacaoCadastroObs && <CampoLeitura rotulo="Situação (texto original)">{c.situacaoCadastroObs}</CampoLeitura>}
        </div>
        {tri({
          campo: 'trabalhaTelecom',
          rotulo: 'Trabalha com internet / telecom',
          dica: 'Já atua com internet, telecom ou tecnologia: perfil mais aderente para revender Starlink.',
        })}
      </Secao>

      <Secao titulo="Credenciamento">
        <div className="divide-y divide-slate-100">{TRILHO.map(tri)}</div>
        <CampoSelecao
          rotulo="Vivensis"
          valor={c.vivensisStatus}
          opcoes={opcoes('vivensisStatus')}
          desabilitado={!pode('vivensisStatus')}
          dica="Reprovado marca o parceiro como perdido (motivo: Reprovado na Vivensis)."
          aoSalvar={(v) => salvarCampos({ vivensisStatus: v as Campos['vivensisStatus'] })}
        />
      </Secao>

      <Secao titulo="Trilho">
        <div className="divide-y divide-slate-100">{DEPOIS_DA_VIVENSIS.map(tri)}</div>
      </Secao>

      <Secao titulo="Vendas">
        {tri({ campo: 'jaVendeu', rotulo: 'Já fez venda', dica: 'Marque quando o parceiro fechar a primeira venda. Não muda a etapa.' })}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <CampoNumero
            rotulo="Vendas concluídas (VSM)"
            valor={c.vendasVsm}
            desabilitado={!pode('vendasVsm')}
            dica="Entra na Produtividade da Gestão."
            // Venda registrada é venda feita: marca "Já fez venda" junto, se ainda não estiver.
            aoSalvar={(v) => salvarCampos(v && v > 0 && c.jaVendeu !== true ? { vendasVsm: v, jaVendeu: true } : { vendasVsm: v })}
          />
          <CampoNumero
            rotulo="Instalações executadas (VSM)"
            valor={c.instalacoesVsm}
            desabilitado={!pode('instalacoesVsm')}
            aoSalvar={(v) => salvarCampos({ instalacoesVsm: v })}
          />
        </div>
      </Secao>

      <Secao titulo="Desvios">
        <div className="divide-y divide-slate-100">{DESVIOS.map(tri)}</div>
      </Secao>

      <Secao titulo="Perda">
        {tri({ campo: 'perdido', rotulo: 'Perdido', dica: 'Sim pede o motivo; Não reabre e limpa o motivo' })}
        <CampoSelecao
          rotulo="Motivo da perda"
          valor={c.motivoPerda}
          opcoes={estrutura.motivosPerda.map((m) => ({
            valor: m.valor,
            rotulo: `${m.rotulo} (${m.classe === 'RECUPERAVEL' ? 'Nurture' : 'Descartado'})`,
          }))}
          semVazio
          desabilitado={!pode('motivoPerda') || c.perdido !== true}
          dica={c.perdido === true ? 'A classe do motivo decide entre Nurture e Descartado.' : 'Só para parceiro perdido.'}
          aoSalvar={(v) => v && salvarCampos({ motivoPerda: v as Campos['motivoPerda'] })}
        />
      </Secao>

      {doSite.map((s) => (
        <Secao key={s.titulo} titulo={`${s.titulo} (site de prospecção)`}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {s.itens.map((i) => (
              <CampoLeitura key={i.rotulo} rotulo={i.rotulo}>
                {i.valor}
              </CampoLeitura>
            ))}
          </div>
        </Secao>
      ))}
    </div>
  );
}
