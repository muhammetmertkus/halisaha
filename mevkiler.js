export const MEVKI_ADLARI = {
  KL: 'Kaleci', DF: 'Defans', OS: 'Orta saha', FV: 'Forvet',
};
export const MEVKILER = Object.keys(MEVKI_ADLARI);
export const HATLAR = ['K', 'D', 'O', 'F'];
export const HAT_KODU = { K: 'KL', D: 'DF', O: 'OS', F: 'FV' };
const ESKI_KODLAR = {
  ...HAT_KODU,
  SLB: 'DF', SĞB: 'DF', STP: 'DF', LBR: 'DF',
  SLA: 'OS', SĞA: 'OS', SLK: 'OS', SĞK: 'OS', DOS: 'OS', OOS: 'OS', OA: 'OS', GÖ: 'OS',
  SLF: 'FV', SĞF: 'FV', GF: 'FV', SF: 'FV',
};
export const mevkiKodu = (m) => ESKI_KODLAR[m] ?? m;
export const mevkiGrubu = (m) => ({ KL: 'K', DF: 'D', OS: 'O', FV: 'F' })[mevkiKodu(m)] ?? null;
