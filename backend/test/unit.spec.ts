import { computeEan13CheckDigit } from '../src/modules/catalog/catalog.module';
import { calculatePosLineTotals } from '../src/modules/pos/pos.module';

describe('StockLedger POS Arithmetic & EAN-13 Unit Tests', () => {
  it('computes exact minor-unit line tax and net totals cleanly', () => {
    const res = calculatePosLineTotals(
      [
        { unitPriceCents: 1499, quantity: 2, taxRateBps: 500 },
        { unitPriceCents: 5900, quantity: 1, discountCents: 400, taxRateBps: 1800 },
      ],
      100,
    );
    expect(res.subtotalCents).toBe(8898);
    expect(res.discountCents).toBe(500);
    expect(res.taxCents).toBe(150 + 990);
    expect(res.totalCents).toBe(8898 - 500 + 150 + 990);
  });

  it('computes deterministic valid EAN-13 check digits', () => {
    const code = computeEan13CheckDigit('890105800012');
    expect(code).toBe('8901058000122');
  });
});
