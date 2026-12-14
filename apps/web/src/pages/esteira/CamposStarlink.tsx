import { useEffect, useState, type FormEvent } from 'react';
import type { CamposStarlink as Campos, EstruturaEsteira, VinculoDetalhe } from '../../lib/esteiraTypes';
import { Button, Input } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import { BotaoTriEstado } from './BotaoTriEstado';
import { CampoData, CampoLeitura, CampoNumero, CampoSelecao, CampoTexto, Secao } from './camposUi';
import { LEGENDA_STATUS } from '../campo/mapaCampo';
import { useAuth } from '../../features/auth/AuthProvider';
import { ORIGENS_ANTIGAS } from './origemStarlink';
import { AVISO_ESPELHO, CLASSE_DO_TOM, TOM_SITUACAO_CADASTRO, campoEditavel, secoesDoSite, travadoPeloEspelho } from './gavetaVinculo';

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
  const { temPerfil } = useAuth();
  // Cartão do site de prospecção: o que o espelho grava fica só leitura (a próxima rodada desfaria a edição).
  const pode = (nome: keyof Campos) => !leitura && campoEditavel(estrutura.colunas, nome) && !travadoPeloEspelho(vinculo, estrutura, nome);
  const doSite = secoesDoSite(c);
  const pontos = (() => {
    if (c.capacidadeVendasMes != null) return Math.max(10, Math.min(100, Math.round(c.capacidadeVendasMes / 10) * 10));
    let n = 0;
    if (c.segmento === 'TELECOM_ISP') n += 3;
    if (['INFORMATICA_ELETRONICOS', 'ENERGIA_SOLAR', 'SEGURANCA_ELETRONICA'].includes(c.segmento ?? '')) n += 1;
    if (c.trabalhaTelecom === true) n += 2;
    if (c.equipeTecnica === true) n += 1;
    if (c.expAntenas === true) n += 1;
    if (c.jaStarlink === true) n += 1;
    if (c.lojaFisica === true) n += 1;
    if ((c.qtdFiliais ?? 0) >= 3) n += 3; else if (c.qtdFiliais === 2) n += 2; else if (c.qtdFiliais === 1) n += 1;
    return n === 0 ? null : n >= 8 ? 100 : n >= 6 ? 80 : n >= 4 ? 50 : n >= 2 ? 30 : 10;
  })();
  const faixaCalculada = pontos === null ? null : (`MAIS_${pontos}` as Campos['faixaPotencial']);
  // Como no site: a sugestão só aparece quando difere da faixa gravada.
  const faixaSugerida = faixaCalculada && faixaCalculada !== c.faixaPotencial ? faixaCalculada : null;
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
            rotulo="Origem do contato"
            valor={c.origemLead}
            // As 7 do site; um valor antigo da plataforma só aparece no cartão que já o tem.
            opcoes={opcoes('origemLead').filter((o) => !ORIGENS_ANTIGAS.includes(o.valor as never) || o.valor === c.origemLead)}
            // Como no site (manual 2.2): só o admin troca a origem.
            desabilitado={!pode('origemLead') || !temPerfil('ADMIN')}
            dica={temPerfil('ADMIN') ? undefined : 'Só o administrador altera a origem.'}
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
          <CampoTexto rotulo="Produtos" valor={c.produtos} maximo={1000} desabilitado={!pode('produtos')} aoSalvar={(v) => salvarCampos({ produtos: v })} />
          <CampoTexto rotulo="Site / Instagram" valor={c.siteInstagram} maximo={500} desabilitado={!pode('siteInstagram')} aoSalvar={(v) => salvarCampos({ siteInstagram: v })} />
          <CampoNumero rotulo="Capacidade de vendas por mês" valor={c.capacidadeVendasMes} desabilitado={!pode('capacidadeVendasMes')} aoSalvar={(v) => salvarCampos({ capacidadeVendasMes: v })} />
          {faixaSugerida && <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 sm:col-span-2"><strong>💡 Sugestão de potencial: {pontos} vendas/mês</strong> <button type="button" disabled={!pode('faixaPotencial')} onClick={() => salvarCampos({ faixaPotencial: faixaSugerida })} className="ml-2 rounded bg-white px-2 py-1 font-semibold ring-1 ring-amber-300">{c.faixaPotencial ? 'Trocar' : 'Usar sugestão'}</button></div>}
          <CampoNumero rotulo="Quantidade de filiais" valor={c.qtdFiliais} desabilitado={!pode('qtdFiliais')} aoSalvar={(v) => salvarCampos({ qtdFiliais: v })} />
          {([['jaStarlink', 'Já vende Starlink'], ['expAntenas', 'Experiência com antenas'], ['equipeTecnica', 'Equipe técnica'], ['lojaFisica', 'Loja física'], ['possuiEstoque', 'Possui estoque']] as const).map(([campo, rotulo]) => (
            <BotaoTriEstado key={campo} rotulo={rotulo} valor={c[campo]} desabilitado={!pode(campo)} aoMudar={(v) => salvarCampos({ [campo]: v })} />
          ))}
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

      <Secao titulo="Status comercial">
        <div className="flex flex-wrap gap-2">
          {LEGENDA_STATUS.map(({ status, cor }) => {
            const ativo = c.statusComercial === status;
            return (
              <button
                key={status}
                type="button"
                disabled={!pode('statusComercial') || ativo}
                onClick={() => salvarCampos({ statusComercial: status })}
                aria-pressed={ativo}
                style={ativo ? { backgroundColor: cor, borderColor: cor } : { borderColor: cor }}
                className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-semibold disabled:cursor-not-allowed ${ativo ? 'text-white' : 'bg-white text-slate-700 disabled:opacity-50 dark:bg-slate-900 dark:text-slate-200'}`}
              >
                {!ativo && <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: cor }} />}
                {status}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-500">Situação do cadastro: <span className={`inline-flex rounded-full px-2 py-0.5 font-medium ${CLASSE_DO_TOM[c.situacaoCadastro ? TOM_SITUACAO_CADASTRO[c.situacaoCadastro] : 'cinza']}`}>{(c.situacaoCadastro === 'OUTRO' && c.situacaoCadastroObs) || (opcoes('situacaoCadastro').find((o) => o.valor === c.situacaoCadastro)?.rotulo ?? 'Sem situação')}</span></p>
      </Secao>

      <EnderecoConta vinculo={vinculo} leitura={leitura} />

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
      <FiliaisConta vinculo={vinculo} leitura={leitura} aoMudarQtd={(qtdFiliais) => salvarCampos({ qtdFiliais })} />
    </div>
  );
}

type Filial = { id: string; nome: string | null; cidade: string | null; uf: string | null; telefone: string | null };
function FiliaisConta({ vinculo, leitura, aoMudarQtd }: { vinculo: VinculoDetalhe; leitura: boolean; aoMudarQtd: (n: number) => void }) {
  const mostrar = useToast();
  const [filiais, setFiliais] = useState<Filial[]>([]);
  const [nome, setNome] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');
  const [telefone, setTelefone] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const base = `/esteiras/starlink/vinculos/${vinculo.id}/filiais`;
  useEffect(() => {
    if (!vinculo.parceiro.contaId) return;
    let ativo = true;
    api.get<{ filiais: Filial[] }>(base).then((r) => ativo && setFiliais(r.filiais)).catch(() => ativo && mostrar('erro', 'Não foi possível carregar as filiais')).finally(() => ativo && setCarregando(false));
    setCarregando(true);
    return () => { ativo = false; };
  }, [base, vinculo.parceiro.contaId, mostrar]);
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!nome.trim() && !cidade.trim()) return mostrar('erro', 'Informe o nome ou a cidade da filial');
    setOcupado(true);
    try {
      const r = await api.post<{ filial: Filial; qtdFiliais: number }>(base, { nome, cidade, uf, telefone });
      setFiliais((itens) => [...itens, r.filial]); setNome(''); setCidade(''); setUf(''); setTelefone(''); aoMudarQtd(r.qtdFiliais);
    } catch (e) { mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível salvar a filial'); }
    finally { setOcupado(false); }
  };
  const remover = async (f: Filial) => {
    if (!window.confirm(`Excluir a filial ${f.nome || f.cidade}?`)) return;
    setOcupado(true);
    try { const r = await api.del<{ qtdFiliais: number }>(`${base}/${f.id}`); setFiliais((itens) => itens.filter((x) => x.id !== f.id)); aoMudarQtd(r.qtdFiliais); }
    catch (e) { mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível excluir a filial'); }
    finally { setOcupado(false); }
  };
  return (
    <Secao titulo={`Filiais (${filiais.length})`}>
      {!vinculo.parceiro.contaId ? <p className="text-xs text-slate-500">Associe uma empresa para cadastrar filiais.</p> : (
        <>
          {carregando ? <p className="text-xs text-slate-500">Carregando…</p> : filiais.length === 0 ? <p className="text-xs text-slate-500">Nenhuma filial cadastrada.</p> : (
            <ul className="mb-3 divide-y divide-slate-100">{filiais.map((f) => <li key={f.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span>{[f.nome, [f.cidade, f.uf].filter(Boolean).join('/') , f.telefone].filter(Boolean).join(' · ')}</span>{!leitura && !vinculo.espelhado && <Button variante="neutro" tamanho="sm" disabled={ocupado} onClick={() => void remover(f)}>Excluir</Button>}</li>)}</ul>
          )}
          {!leitura && !vinculo.espelhado && <form onSubmit={(e) => void salvar(e)} className="grid gap-2 sm:grid-cols-2"><Input aria-label="Nome da filial" placeholder="Nome/identificação" value={nome} onChange={(e) => setNome(e.target.value)} /><Input aria-label="Cidade da filial" placeholder="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} /><Input aria-label="UF da filial" placeholder="UF" maxLength={2} value={uf} onChange={(e) => setUf(e.target.value.toUpperCase())} /><Input aria-label="Telefone da filial" placeholder="Telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} /><div><Button tamanho="sm" type="submit" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Adicionar filial'}</Button></div></form>}
          {vinculo.espelhado && <p className="text-xs text-amber-700">As filiais deste cartão são gerenciadas no site de prospecção.</p>}
        </>
      )}
    </Secao>
  );
}

function EnderecoConta({ vinculo, leitura }: { vinculo: VinculoDetalhe; leitura: boolean }) {
  const mostrar = useToast();
  const [conta, setConta] = useState(vinculo.parceiro);
  useEffect(() => setConta(vinculo.parceiro), [vinculo.parceiro]);
  const salvar = async (campo: string, valor: string | number | null) => {
    if (!conta.contaId) return;
    try { const r = await api.patch<VinculoDetalhe>(`/esteiras/starlink/vinculos/${vinculo.id}/empresa`, { [campo]: valor }); setConta(r.parceiro); }
    catch (e) { mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível salvar o cadastro da empresa'); }
  };
  const editavel = !leitura && !vinculo.espelhado && !!conta.contaId;
  return <Secao titulo="Endereço e cadastro da empresa">
    {!conta.contaId && <p className="text-xs text-slate-500">Associe uma empresa para editar endereço e localização.</p>}
    <div className="grid gap-2.5 sm:grid-cols-2">
      <CampoTexto rotulo="Nome fantasia" valor={conta.nomeFantasia ?? null} maximo={200} desabilitado={!editavel} aoSalvar={(v) => void salvar('nomeFantasia', v)} />
      <CampoTexto rotulo="Inscrição estadual" valor={conta.inscricaoEstadual ?? null} maximo={40} desabilitado={!editavel} aoSalvar={(v) => void salvar('inscricaoEstadual', v)} />
      <CampoTexto rotulo="Endereço" valor={conta.logradouro ?? null} maximo={200} desabilitado={!editavel} aoSalvar={(v) => void salvar('logradouro', v)} />
      <CampoTexto rotulo="Número" valor={conta.numero ?? null} maximo={30} desabilitado={!editavel} aoSalvar={(v) => void salvar('numero', v)} />
      <CampoTexto rotulo="Complemento" valor={conta.complemento ?? null} maximo={100} desabilitado={!editavel} aoSalvar={(v) => void salvar('complemento', v)} />
      <CampoTexto rotulo="Bairro" valor={conta.bairro ?? null} maximo={120} desabilitado={!editavel} aoSalvar={(v) => void salvar('bairro', v)} />
      <CampoTexto rotulo="CEP" valor={conta.cep ?? null} maximo={10} desabilitado={!editavel} aoSalvar={(v) => void salvar('cep', v)} />
      <CampoDecimal rotulo="Latitude" valor={conta.latitude ?? null} limite={90} desabilitado={!editavel} aoSalvar={(v) => void salvar('latitude', v)} />
      <CampoDecimal rotulo="Longitude" valor={conta.longitude ?? null} limite={180} desabilitado={!editavel} aoSalvar={(v) => void salvar('longitude', v)} />
    </div>
    {vinculo.espelhado && <p className="text-xs text-amber-700">Os dados deste cartão são gerenciados no site de prospecção.</p>}
  </Secao>;
}

function CampoDecimal({ rotulo, valor, limite, desabilitado, aoSalvar }: { rotulo: string; valor: number | null; limite: number; desabilitado: boolean; aoSalvar: (v: number | null) => void }) {
  const [texto, setTexto] = useState(valor == null ? '' : String(valor));
  useEffect(() => setTexto(valor == null ? '' : String(valor)), [valor]);
  return <label className="block text-xs font-medium text-slate-600">{rotulo}<Input className="mt-1" type="number" step="any" min={-limite} max={limite} value={texto} disabled={desabilitado} onChange={(e) => setTexto(e.target.value)} onBlur={() => { const n = texto.trim() ? Number(texto) : null; if ((n === null || (Number.isFinite(n) && Math.abs(n) <= limite)) && n !== valor) aoSalvar(n); else if (n !== null) setTexto(valor == null ? '' : String(valor)); }} /></label>;
}
