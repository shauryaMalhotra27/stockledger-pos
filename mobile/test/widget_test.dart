import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:stockledger_mobile/main.dart';

class _FakeInventoryRepository extends InventoryRepository {
  _FakeInventoryRepository() : super(baseUrl: 'http://localhost:4009/api/v1');

  @override
  Future<StockItemModel> lookupBarcode(String code) async {
    return const StockItemModel(
      id: 'p1',
      sku: 'COF-ESP-500',
      barcode: '8901058000123',
      name: 'Artisan Espresso Beans 500g',
      quantityOnHand: 32,
      sellingPriceCents: 1499,
    );
  }
}

void main() {
  testWidgets('Barcode scanner lookup renders live branch quantity', (WidgetTester tester) async {
    await tester.pumpWidget(StockLedgerMobileApp(repo: _FakeInventoryRepository()));
    await tester.tap(find.byKey(const ValueKey<String>('lookup_barcode_btn')));
    await tester.pumpAndSettle();

    expect(find.text('Artisan Espresso Beans 500g'), findsOneWidget);
    expect(find.textContaining('On hand: 32'), findsOneWidget);
  });
}
