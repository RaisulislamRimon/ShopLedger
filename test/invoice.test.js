'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');

function item(name, hsn, price, gstRate) {
  return {
    name,
    sku: name.toUpperCase().replace(/ /g, '-'),
    hsn,
    price,
    qty: 1,
    gstRate
  };
}

function order(id, items, coupon) {
  return { id, items, coupon: coupon || '' };
}

function assertCurrentFigures(currentOrder, expectedInvoice, expectedCheckout) {
  const invoiceFigures = invoice.computeInvoiceFigures(currentOrder);
  const checkoutFigures = pricing.computeTotals(currentOrder.items, currentOrder.coupon);

  assert.deepEqual(invoiceFigures, expectedInvoice);
  assert.deepEqual({
    subtotal: checkoutFigures.subtotal,
    discount: checkoutFigures.discount,
    tax: checkoutFigures.tax,
    cgst: checkoutFigures.cgst,
    sgst: checkoutFigures.sgst,
    total: checkoutFigures.total
  }, expectedCheckout);
}

test('CURRENT BEHAVIOUR: #1001 invoice uses supplied 5% and 12% rates without a coupon', function () {
  const currentOrder = order(1001, [
    item('Rice', '1006', 640, 5),
    item('Ghee', '0405', 380, 12)
  ]);

  assertCurrentFigures(currentOrder, {
    subtotal: 1020,
    discount: 0,
    tax: 77.6,
    cgst: 38.8,
    sgst: 38.8,
    total: 1097.6,
    rows: [
      { name: 'Rice', sku: 'RICE', hsn: '1006', qty: 1, price: 640, gstPercent: 5, line: 640, lineTax: 32 },
      { name: 'Ghee', sku: 'GHEE', hsn: '0405', qty: 1, price: 380, gstPercent: 12, line: 380, lineTax: 45.6 }
    ]
  }, {
    subtotal: 1020,
    discount: 0,
    tax: 77.6,
    cgst: 38.8,
    sgst: 38.8,
    total: 1097.6
  });
});

test('CURRENT BEHAVIOUR: #1002 SAVE10 invoice matches checkout discount and GST', function () {
  const currentOrder = order(1002, [
    item('Rice', '1006', 500, 5),
    item('Ghee', '0405', 100, 12)
  ], 'SAVE10');

  assertCurrentFigures(currentOrder, {
    subtotal: 600,
    discount: 60,
    tax: 33.3,
    cgst: 16.65,
    sgst: 16.65,
    total: 573.3,
    rows: [
      { name: 'Rice', sku: 'RICE', hsn: '1006', qty: 1, price: 500, gstPercent: 5, line: 500, lineTax: 22.5 },
      { name: 'Ghee', sku: 'GHEE', hsn: '0405', qty: 1, price: 100, gstPercent: 12, line: 100, lineTax: 10.8 }
    ]
  }, {
    subtotal: 600,
    discount: 60,
    tax: 33.3,
    cgst: 16.65,
    sgst: 16.65,
    total: 573.3
  });
});

test('CURRENT BEHAVIOUR: #1004 invoice caps SAVE10 at ₹150 before tax', function () {
  const currentOrder = order(1004, [
    item('Rice', '1006', 1000, 5),
    item('Ghee', '0405', 1240, 12)
  ], 'SAVE10');

  assertCurrentFigures(currentOrder, {
    subtotal: 2240,
    discount: 150,
    tax: 185.49,
    cgst: 92.75,
    sgst: 92.74,
    total: 2275.49,
    rows: [
      { name: 'Rice', sku: 'RICE', hsn: '1006', qty: 1, price: 1000, gstPercent: 5, line: 1000, lineTax: 46.65 },
      { name: 'Ghee', sku: 'GHEE', hsn: '0405', qty: 1, price: 1240, gstPercent: 12, line: 1240, lineTax: 138.84 }
    ]
  }, {
    subtotal: 2240,
    discount: 150,
    tax: 185.49,
    cgst: 92.75,
    sgst: 92.74,
    total: 2275.49
  });
});

test('CURRENT BEHAVIOUR: #1008 all-18% invoice without a coupon', function () {
  const currentOrder = order(1008, [
    item('Tea', '0902', 250, 18),
    item('Coffee', '0901', 250, 18)
  ]);

  assertCurrentFigures(currentOrder, {
    subtotal: 500,
    discount: 0,
    tax: 90,
    cgst: 45,
    sgst: 45,
    total: 590,
    rows: [
      { name: 'Tea', sku: 'TEA', hsn: '0902', qty: 1, price: 250, gstPercent: 18, line: 250, lineTax: 45 },
      { name: 'Coffee', sku: 'COFFEE', hsn: '0901', qty: 1, price: 250, gstPercent: 18, line: 250, lineTax: 45 }
    ]
  }, {
    subtotal: 500,
    discount: 0,
    tax: 90,
    cgst: 45,
    sgst: 45,
    total: 590
  });
});

test('CORRECT BEHAVIOUR: #1004 invoice figures and per-line GST match checkout', function () {
  const items = [
    item('Rice', '1006', 1000, 5),
    item('Ghee', '0405', 1240, 12)
  ];
  // Placed orders store HSN, not gstRate; resolve the slab from the HSN.
  items.forEach(function (line) { delete line.gstRate; });
  const currentOrder = order(1004, items, 'SAVE10');
  const invoiceFigures = invoice.computeInvoiceFigures(currentOrder);
  const checkoutFigures = pricing.computeTotals(currentOrder.items, currentOrder.coupon);

  assert.deepEqual({
    subtotal: invoiceFigures.subtotal,
    discount: invoiceFigures.discount,
    tax: invoiceFigures.tax,
    cgst: invoiceFigures.cgst,
    sgst: invoiceFigures.sgst,
    total: invoiceFigures.total,
    lines: invoiceFigures.rows.map(function (row) {
      return { gstPercent: row.gstPercent, tax: row.lineTax };
    })
  }, {
    subtotal: checkoutFigures.subtotal,
    discount: checkoutFigures.discount,
    tax: checkoutFigures.tax,
    cgst: checkoutFigures.cgst,
    sgst: checkoutFigures.sgst,
    total: checkoutFigures.total,
    lines: checkoutFigures.lines.map(function (line) {
      return { gstPercent: line.gstPercent, tax: line.tax };
    })
  });
});
