import { describe, expect, it } from 'vitest';
import { candidatoDaReceita, chaveDaCidade, consertarAcentos, escolherDaCidade, gruposDoTermo, lerEstabelecimento, type EmpresaReceita } from './receita';

/** Linha do arquivo Estabelecimentos da Receita (30 colunas, separadas por ";"). */
function linha(n: Partial<Record<number, string>>): string[] {
  const c = Array.from({ length: 30 }, () => '');
  Object.assign(c, {
    0: '12345678', 1: '0001', 2: '95', 3: '1', 4: 'SAT NORTE', 5: '02', 10: '20190315', 11: '6190699', 12: '',
    13: 'RUA', 14: 'DAS FLORES', 15: '10', 17: 'CENTRO', 18: '68500000', 19: 'PA', 20: '0427',
    21: '94', 22: '33221100', 23: '94', 24: '991234567', 27: 'CONTATO@SATNORTE.COM.BR',
  }, n);
  return c;
}

const municipios = new Map([['0427', 'MARABA']]);

describe('lerEstabelecimento', () => {
  it('ativa, num dos 4 estados e com CNAE de interesse: vira empresa com CNPJ completo', () => {
    expect(lerEstabelecimento(linha({}), municipios)).toEqual({
      cnpj: '12345678000195',
      nomeFantasia: 'SAT NORTE',
      cnaePrincipal: '6190699',
      grupo: 'TELECOM',
      prioridade: 1,
      uf: 'PA',
      municipio: 'MARABA',
      endereco: 'RUA DAS FLORES, 10 - CENTRO',
      cep: '68500000',
      telefone: '(94) 99123-4567',
      telefone2: '(94) 3322-1100',
      email: 'contato@satnorte.com.br',
      inicioAtividade: '2019-03-15',
    });
  });

  it('loja e conserto de celular ficam fora (só satélite, internet e segurança)', () => {
    expect(lerEstabelecimento(linha({ 11: '4752100' }), municipios)).toBeNull();
    expect(lerEstabelecimento(linha({ 11: '9512600' }), municipios)).toBeNull();
  });

  it('vale a atividade principal; secundária só conta quando é satélite', () => {
    expect(lerEstabelecimento(linha({ 11: '4711302', 12: '4789099,6130200' }), municipios)).toMatchObject({ cnaePrincipal: '4711302', grupo: 'SATELITE' });
    // supermercado com "comércio de telefonia" ou "segurança" de secundária: fora
    expect(lerEstabelecimento(linha({ 11: '4711302', 12: '4752100,8020001' }), municipios)).toBeNull();
    expect(lerEstabelecimento(linha({ 11: '8020001' }), municipios)).toMatchObject({ grupo: 'SEGURANCA', prioridade: 2 });
  });

  it('fora: baixada/inapta, outro estado, sem CNAE de interesse', () => {
    expect(lerEstabelecimento(linha({ 5: '08' }), municipios)).toBeNull();
    expect(lerEstabelecimento(linha({ 19: 'SP' }), municipios)).toBeNull();
    expect(lerEstabelecimento(linha({ 11: '4711302', 12: '' }), municipios)).toBeNull();
  });
});

const empresa = (n: Partial<EmpresaReceita>): EmpresaReceita => ({
  cnpj: '1', razaoSocial: 'X LTDA', nomeFantasia: '', cnaePrincipal: '6190699', grupo: 'TELECOM', prioridade: 1,
  uf: 'PA', municipio: 'MARABA', endereco: '', cep: '', telefone: '(94) 99123-4567', telefone2: '', email: '', inicioAtividade: '2020-01-01',
  ...n,
});

describe('escolherDaCidade', () => {
  it('prioridade do CNAE, depois quem tem celular, depois a mais antiga; no máximo N', () => {
    const lista = [
      empresa({ cnpj: 'a', grupo: 'SEGURANCA', prioridade: 2 }),
      empresa({ cnpj: 'b', prioridade: 1, telefone: '(94) 3322-1100', inicioAtividade: '2010-01-01' }),
      empresa({ cnpj: 'c', prioridade: 1, inicioAtividade: '2021-01-01' }),
      empresa({ cnpj: 'd', prioridade: 1, inicioAtividade: '2015-01-01' }),
      empresa({ cnpj: 'e', prioridade: 1, telefone: '' }),
    ];
    expect(escolherDaCidade(lista, 3).map((e) => e.cnpj)).toEqual(['d', 'c', 'b']);
  });
});

describe('candidatoDaReceita', () => {
  it('nome fantasia quando há, senão a razão social; cidade com acento vem do mapa; CNPJ junto', () => {
    const c = candidatoDaReceita(empresa({ cnpj: '12345678000195', razaoSocial: 'SAT NORTE LTDA', nomeFantasia: 'SAT NORTE' }), 'Marabá');
    expect(c).toMatchObject({
      nome: 'Sat Norte',
      cidade: 'Marabá',
      uf: 'PA',
      cnpj: '12345678000195',
      razaoSocial: 'SAT NORTE LTDA',
      whatsapp: true,
      origem: 'RECEITA',
      fonte: '',
    });
    expect(c.tipo).toContain('Telecomunicações');
    expect(candidatoDaReceita(empresa({ razaoSocial: 'JOSE DA SILVA 12345678000', nomeFantasia: '' }), 'Marabá').nome).toBe('Jose da Silva');
  });
});

describe('gruposDoTermo', () => {
  it('palavras do termo apontam os grupos de CNAE; termo de nome não aponta nenhum', () => {
    expect(gruposDoTermo('revenda Starlink')).toEqual(['SATELITE', 'TELECOM']);
    expect(gruposDoTermo('instalação de CFTV e câmeras')).toEqual(['SEGURANCA']);
    expect(gruposDoTermo('provedor de internet')).toEqual(['TELECOM']);
    expect(gruposDoTermo('loja de celular')).toEqual([]);
    expect(gruposDoTermo('Digisat')).toEqual([]);
    expect(gruposDoTermo('')).toEqual([]);
  });
});

describe('chaveDaCidade', () => {
  it('casa o nome da Receita (maiúsculas, sem acento) com a chave do mapa', () => {
    expect(chaveDaCidade('PA', 'MARABA')).toBe('PA|maraba');
    expect(chaveDaCidade('pa', 'Marabá')).toBe('PA|maraba');
    // a Receita escreve diferente do mapa
    expect(chaveDaCidade('TO', 'COUTO DE MAGALHAES')).toBe('TO|couto magalhaes');
    expect(chaveDaCidade('MA', 'PINDARE MIRIM')).toBe('MA|pindare-mirim');
  });
});

describe('consertarAcentos', () => {
  it('desfaz o acento codificado duas vezes que vem no arquivo da Receita; o resto fica igual', () => {
    expect(consertarAcentos('SÃ\u0083O FRANCISCO')).toBe('SÃO FRANCISCO');
    expect(consertarAcentos('CENTRO DE CONVENÃ\u0087Ã\u0095ES')).toBe('CENTRO DE CONVENÇÕES');
    expect(consertarAcentos('SÃO PAULO')).toBe('SÃO PAULO');
    expect(consertarAcentos('RUA A')).toBe('RUA A');
  });

  it('é aplicado ao ler o estabelecimento', () => {
    const e = lerEstabelecimento(linha({ 17: 'FÃ\u0081TIMA', 4: 'JOÃ\u0083O SAT' }), municipios);
    expect(e).toMatchObject({ nomeFantasia: 'JOÃO SAT', endereco: 'RUA DAS FLORES, 10 - FÁTIMA' });
  });
});
