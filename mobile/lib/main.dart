import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

class StockItemModel {
  const StockItemModel({
    required this.id,
    required this.sku,
    required this.barcode,
    required this.name,
    required this.quantityOnHand,
    required this.sellingPriceCents,
  });

  final String id;
  final String sku;
  final String barcode;
  final String name;
  final int quantityOnHand;
  final int sellingPriceCents;

  factory StockItemModel.fromJson(Map<String, dynamic> json) {
    final stock = json['branchStock'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return StockItemModel(
      id: json['id'] as String,
      sku: json['sku'] as String,
      barcode: json['barcode'] as String,
      name: json['name'] as String,
      quantityOnHand: (stock['quantityOnHand'] as num?)?.toInt() ?? 0,
      sellingPriceCents: (json['sellingPriceCents'] as num).toInt(),
    );
  }
}

class InventoryRepository {
  InventoryRepository({required this.baseUrl, http.Client? client}) : _http = client ?? http.Client();
  final String baseUrl;
  final http.Client _http;
  String? accessToken;
  String? branchId;

  Future<StockItemModel> lookupBarcode(String code) async {
    final res = await _http.get(
      Uri.parse('$baseUrl/products/barcode/${Uri.encodeComponent(code)}'),
      headers: <String, String>{
        if (accessToken != null) 'Authorization': 'Bearer $accessToken',
        if (branchId != null) 'X-Branch-Id': branchId!,
      },
    );
    if (res.statusCode >= 300) throw Exception('SKU not found ($code)');
    return StockItemModel.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }
}

void main() {
  const url = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:4009/api/v1');
  runApp(StockLedgerMobileApp(repo: InventoryRepository(baseUrl: url)));
}

class StockLedgerMobileApp extends StatefulWidget {
  const StockLedgerMobileApp({super.key, required this.repo});
  final InventoryRepository repo;

  @override
  State<StockLedgerMobileApp> createState() => _StockLedgerMobileAppState();
}

class _StockLedgerMobileAppState extends State<StockLedgerMobileApp> {
  final TextEditingController _barcodeCtrl = TextEditingController(text: '8901058000123');
  StockItemModel? _scanned;
  String? _error;

  Future<void> _lookup() async {
    setState(() => _error = null);
    try {
      final item = await widget.repo.lookupBarcode(_barcodeCtrl.text.trim());
      setState(() => _scanned = item);
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'StockLedger Scanner',
      theme: ThemeData(useMaterial3: true, colorSchemeSeed: const Color(0xFF059669)),
      home: Scaffold(
        appBar: AppBar(title: const Text('StockLedger Inventory Scanner')),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            children: <Widget>[
              TextField(
                controller: _barcodeCtrl,
                decoration: const InputDecoration(labelText: 'Scan EAN-13 / SKU', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  key: const ValueKey<String>('lookup_barcode_btn'),
                  onPressed: _lookup,
                  icon: const Icon(Icons.qr_code_scanner),
                  label: const Text('Lookup Branch Stock'),
                ),
              ),
              if (_error != null) Text(_error!, style: const TextStyle(color: Colors.red)),
              if (_scanned != null)
                Card(
                  margin: const EdgeInsets.only(top: 16),
                  child: ListTile(
                    title: Text(_scanned!.name),
                    subtitle: Text('SKU ${_scanned!.sku} · On hand: ${_scanned!.quantityOnHand}'),
                    trailing: Text('\$${(_scanned!.sellingPriceCents / 100).toStringAsFixed(2)}'),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
