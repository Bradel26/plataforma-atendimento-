import { describe, it, expect } from 'vitest';
import { COLUNAS_MODELO_STARLINK } from './modeloStarlink';
import { COLUNAS } from './colunas';
import { mapearCabecalhos, validarLinha } from './planilhas';

describe('modelo Starlink', () => {
  it('reconhece todas as 40 colunas sem ignorar dados', () => {
    expect(COLUNAS_MODELO_STARLINK).toHaveLength(40);
    const mapa = mapearCabecalhos(COLUNAS_MODELO_STARLINK, COLUNAS.STARLINK);
    expect(Object.entries(mapa).filter(([, v]) => !v)).toEqual([]);
  });
  it('converte coordenadas negativas, inteiros e perfil e aceita identidade por cadastro', () => {
    const bruta = { 'Razão social': 'Empresa teste', Cidade: 'Belém', UF: 'PA', Latitude: '-1,45', Longitude: '-48.5', 'Qtd. filiais': '3', 'Equipe técnica?': 'Sim', 'ID VSM': '42' };
    const mapa = mapearCabecalhos(Object.keys(bruta), COLUNAS.STARLINK);
    const r = validarLinha('STARLINK', bruta, mapa);
    expect(r.erros).toEqual([]);
    expect(r.cadastro).toEqual({ latitude: -1.45, longitude: -48.5 });
    expect(r.campos).toMatchObject({ qtdFiliais: 3, equipeTecnica: true });
    expect(r.parceiro).toMatchObject({ nome: 'Empresa teste', idVsm: '42' });
  });
});
